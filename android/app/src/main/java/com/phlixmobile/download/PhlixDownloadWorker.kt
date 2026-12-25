// android/app/src/main/java/com/phlixmobile/download/PhlixDownloadWorker.kt
//
// S-native-13 (phlix-mobile-native-012): the Android download engine moves
// from a bare `thread{}` inside the bridge module to a WorkManager
// OneTimeWorkRequest. That is the finding this step closes: a bare thread
// dies with the process — background kills, app updates and low memory all
// silently abandoned in-flight downloads, and the MainApplication comment
// advertised "background downloader" the implementation could not deliver.
// WorkManager persists the work, re-drives it after restart, and can run it
// as a foreground service while the app is backgrounded (API 34 dataSync).
//
// The download LAW is unchanged, transcribed obligation-for-obligation from
// the pre-WorkManager body: `.part` staging with validated atomic publish
// (phlix-mobile-native-002), Range resume honoured only on a 206 whose
// Content-Range starts at exactly our offset (phlix-mobile-native-003),
// byte-count validation before COMPLETE (native-002), generation-owned
// identity-keyed exits and cancel/pause silence (S-native-08), the 512KiB
// progress throttle and the gated EVENT_* contract
// (phlix-mobile-native-031). The JS surface in
// src/services/DownloadService.ts is byte-identical across this change.
//
// S-mnative-033 (finding mobile-native-035): the foreground-conversion
// wait in doWork is bound at 2s (was 10s) — on a loaded system the old
// bound taxed first-byte time by up to ten seconds for a notification —
// and the failure arm LOGS instead of swallowing. The fail-soft law is
// unchanged either way: the stream proceeds whether or not the
// promotion lands.
//
// S-mnative-013 (finding mobile-native-013): the progress throttle grows a
// second watermark leg. The 512KiB byte gate alone lets a 20MB/s stream
// cross the bridge ~38 times per second per task; EVENT_PROGRESS now fires
// only when BOTH >=512KiB AND >=250ms have passed since the last emit,
// measured on SystemClock.elapsedRealtime() (monotonic since boot — a
// wall-clock jump can never freeze or flood the bridge). A fresh segment
// seeds the time watermark at 0, so the FIRST emit rides the byte leg
// alone — the same open-leg law as iOS's `?? 0` seed (PhlixDownloader.swift
// didWriteData). The forced final EVENT_PROGRESS at settle stays
// unconditional.
//
// S-mnative-002 (finding mobile-native-002): transient faults get a
// bounded, backed-off re-drive instead of a dead row. An IOException
// (every OkHttp connect/read/timeout break surfaces as one) or an HTTP
// 5xx arms Result.retry() while runAttemptCount < MAX_ATTEMPTS - 1, on
// the EXPONENTIAL backoff the one shared work spec sets through the real
// WorkRequest.Builder overload setBackoffCriteria(BackoffPolicy, Long,
// TimeUnit) (10s seed, doubling). Past the ceiling the transient arm degrades
// into exactly the terminal behavior it came from: finishError +
// Result.failure(). The verdicts stay terminal and un-retried: HTTP
// 4xx, containment and scheme refusals, the foreign-range fail-closed,
// byte-count validation, publish failure. Cancel/pause keep their
// silent exits — a user flag can never arm a retry.
//
// S-native-13 fix1 (review r1 MAJOR-1/MAJOR-2/MINOR-1): the foreground
// contract is COMPLETED here — getForegroundInfo() is overridden so the
// SystemForegroundService restore path re-presents the same promotion the
// live worker shows (the androidx default throws). The facade now marks a
// superseded generation cancelled BEFORE its REPLACE enqueue, because a
// scheduler stop reaches onStopped unflagged and unflagged exits are
// error-arms by law. And a pause armed while work sits in the constraint
// queue binds at registry install instead of being silently dropped.
//
// UNTESTED-in-CI: no device/emulator run exists in this environment. The
// compile and merged-manifest gates are the verification floor.
package com.phlixmobile.download

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequest
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.util.concurrent.TimeUnit

class PhlixDownloadWorker(
    context: Context,
    params: WorkerParameters
) : Worker(context, params) {

    companion object {
        // Persisted input keys. resumeOffset/totalBytesHint are Long here;
        // the bridge receives Double and truncates with the same
        // `.toLong()` the pre-WorkManager thread applied.
        private const val KEY_TASK_ID = "task_id"
        private const val KEY_URL = "url"
        private const val KEY_LOCAL_PATH = "local_path"
        private const val KEY_RESUME_OFFSET = "resume_offset"
        private const val KEY_TOTAL_BYTES_HINT = "total_bytes_hint"

        // S-native-08 sizes carried unchanged.
        private const val PROGRESS_THROTTLE_BYTES = 512 * 1024L

        // S-mnative-013: dual watermark, time leg — a PROGRESS frame needs
        // >=512KiB (above) AND >=250ms (here) since the last emit. Caps a
        // 20MB/s stream near 4 events/s per task.
        private const val PROGRESS_THROTTLE_MS = 250L

        // phlix-mobile-native-003: the single-range response form
        // "bytes <start>-<end>/<total>" (total may be *). Parsed only to
        // honour/measure a resume — never to fabricate one.
        private val CONTENT_RANGE = Regex("bytes (\\d+)-(\\d+)/(\\d+|\\*)")

        // The foreground notification — S-native-13's own surface, kept
        // separate from the notifee JS channels ('phlix-general' /
        // 'phlix-playback') because the worker may run while no JS context
        // exists at all.
        private const val NOTIFICATION_ID = 513
        private const val CHANNEL_ID = "phlix-downloads"

        // S-mnative-033 (mobile-native-035): bounded wait for the
        // foreground promotion. 2s keeps the FGS transition ahead of
        // first bytes on a healthy system while a loaded one pays at
        // most two seconds of TTFB, not ten.
        private const val FOREGROUND_PROMOTION_TIMEOUT_SECONDS = 2L
        private const val TAG = "PhlixDownloadWorker"

        // S-mnative-002 (mobile-native-002): bounded retry. Five drives
        // total — the first run plus four backoff retries — then the
        // transient arms fall through to the terminal behavior they came
        // from. runAttemptCount is 0 on the first run, so the gate is
        // `runAttemptCount < MAX_ATTEMPTS - 1` (canRetryTransient()).
        private const val MAX_ATTEMPTS = 5

        // Exponential backoff seed. WorkManager enforces a 10s floor on
        // this value (WorkRequest.MIN_BACKOFF_MILLIS = 10_000); 10s doubles
        // to 20s/40s/80s across the retry budget — minutes of recovery for
        // a flaky network, never a hot loop.
        private const val BACKOFF_MIN_MILLIS = 10_000L

        // Process-wide HTTP client, same timeouts as the pre-WorkManager
        // module instance (S-native-08 / phlix-mobile-native-015 law kept:
        // the Call travels on the control so cancel can interrupt it).
        private val httpClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(30, TimeUnit.SECONDS)
                .readTimeout(60, TimeUnit.SECONDS)
                .build()
        }

        /**
         * The single work-spec builder shared with the facade. Unique work
         * series name is the taskId (the facade enqueues with
         * ExistingWorkPolicy.REPLACE). S-native-13 fix1 (MAJOR-2) truth:
         * the scheduler arm alone does NOT supersede honestly — a REPLACE
         * stop arrives through onStopped WITHOUT the cancelled flag, so the
         * facade also marks a live control cancelled before this enqueue
         * (registry.supersedeRunning); install() stays as the worker-start
         * backstop for a generation the facade could not see.
         */
        fun buildRequest(
            taskId: String,
            url: String,
            localPath: String,
            resumeOffset: Long,
            totalBytesHint: Long
        ): OneTimeWorkRequest {
            return OneTimeWorkRequestBuilder<PhlixDownloadWorker>()
                .setInputData(
                    workDataOf(
                        KEY_TASK_ID to taskId,
                        KEY_URL to url,
                        KEY_LOCAL_PATH to localPath,
                        KEY_RESUME_OFFSET to resumeOffset,
                        KEY_TOTAL_BYTES_HINT to totalBytesHint,
                    )
                )
                .setConstraints(
                    Constraints.Builder()
                        .setRequiredNetworkType(NetworkType.CONNECTED)
                        .build()
                )
                // S-mnative-002 (mobile-native-002): the re-drive pacing
                // for the Result.retry() arms below. EXPONENTIAL: each
                // successive retry doubles from the seed. It rides the
                // ONE shared spec builder, so every enqueue path — fresh
                // start and facade REPLACE alike — carries it.
                .setBackoffCriteria(
                    BackoffPolicy.EXPONENTIAL,
                    BACKOFF_MIN_MILLIS,
                    TimeUnit.MILLISECONDS,
                )
                .build()
        }
    }

    // The control this worker instance owns, for onStopped to interrupt.
    // Reference-shared only with this generation; the registry slot may
    // already point elsewhere.
    @Volatile
    private var control: PhlixDownloadRegistry.Control? = null

    override fun doWork(): Result {
        val taskId = inputData.getString(KEY_TASK_ID) ?: return Result.failure()
        val url = inputData.getString(KEY_URL) ?: return Result.failure()
        val localPath = inputData.getString(KEY_LOCAL_PATH) ?: return Result.failure()
        val resumeOffset = inputData.getLong(KEY_RESUME_OFFSET, 0L)
        val totalBytesHint = inputData.getLong(KEY_TOTAL_BYTES_HINT, 0L)

        // S-native-13 defense-in-depth: persisted input re-enters through a
        // path that never passed the bridge guards (a headless restart
        // re-drives whatever was enqueued). Re-apply the SAME laws here —
        // containment against this process's filesDir, and the http(s)
        // parse — so a tampered work spec refuses like a tampered call
        // would. A refusal emits the existing EVENT_ERROR contract and
        // touches no registry slot (phlix-mobile-native-014 refusal law).
        val dest = PhlixDownloadRegistry.containedDestination(
            applicationContext.filesDir,
            localPath
        )
        if (dest == null) {
            PhlixDownloadRegistry.emitError(
                taskId,
                "Download rejected: path does not resolve under documents root"
            )
            return Result.failure()
        }
        val httpUrl = url.toHttpUrlOrNull()
        if (httpUrl == null) {
            PhlixDownloadRegistry.emitError(taskId, "Download rejected: not a valid http(s) URL")
            return Result.failure()
        }

        val workerControl = PhlixDownloadRegistry.Control().apply {
            downloadedBytes = resumeOffset
            destFile = dest
        }
        control = workerControl
        // S-native-08 supersede law, now at worker-start: any prior
        // generation still trickling bytes under this id is flagged and its
        // call interrupted before ours begins.
        PhlixDownloadRegistry.install(taskId, workerControl)

        // S-native-13: present as a foreground service while the app is
        // backgrounded. Fail-soft BY DESIGN — a notification the platform
        // refuses (channel policy, permission timing, an older device) must
        // not abort the durable background job WorkManager exists to run;
        // the download continues either way. The SAME buildForegroundInfo()
        // feeds the platform getForegroundInfo() contract below, so the
        // SystemForegroundService restore path re-presents this exact
        // notification (S-native-13 fix1, MAJOR-1).
        try {
            // The public promotion API in this artifact is the async one
            // (Worker's blocking setForeground is restricted internals);
            // S-mnative-033: the bound is 2s (was 10s) so a slow system
            // can never tax first-byte time by a full notification
            // handshake's worth of seconds. Proceed on timeout either
            // way — the fail-soft law is about the stream, not the wait.
            setForegroundAsync(buildForegroundInfo())
                .get(FOREGROUND_PROMOTION_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        } catch (e: Throwable) {
            // S-mnative-033 (mobile-native-035): logged, not swallowed
            // silently. The download still proceeds (fail-soft law), but
            // a failed promotion means the run may be subject to
            // background-execution limits — logcat is where that
            // downgrade becomes visible instead of vanishing.
            Log.w(TAG, "Foreground promotion failed; download proceeds without FGS", e)
            // S-mnative-005 (RN-003 facet): logcat is field-visible, not
            // JS-observable — the acceptance names the gap. The failed
            // promotion now also rides an explicit EVENT_CONSTRAINT frame
            // (advisory: never queued for replay, see the registry doc) so
            // the JS lane can mark the degradation on the task instead of
            // the constraint vanishing into the process log.
            PhlixDownloadRegistry.emitConstraint(
                taskId,
                "foreground_promotion_failed",
                e.message ?: e.javaClass.simpleName
            )
        }

        return runDownload(taskId, httpUrl, localPath, dest, totalBytesHint, workerControl)
    }

    /**
     * S-native-13 fix1 (MAJOR-1) — the completed dataSync foreground
     * contract. WorkManager calls getForegroundInfo (via
     * getForegroundInfoAsync) whenever it must (re-)establish the
     * foreground service WITHOUT the in-worker promotion path having run —
     * the SystemForegroundService restore/short-overrun restart after a
     * process reclaim, exactly the survival scenario this step exists for.
     * The androidx Worker DEFAULT implementation THROWS
     * IllegalStateException, so this override is not decoration: without
     * it foreground promotion cannot be re-established after a restart.
     * Both callers share ONE builder, so the restore presents the same
     * honest id/notification pair the live promotion does.
     */
    override fun getForegroundInfo(): ForegroundInfo = buildForegroundInfo()

    /**
     * The single ForegroundInfo build shared by the in-worker promotion
     * (fail-soft try/catch at the call site) and the platform override:
     * quiet LOW-importance channel, ongoing frame, the stable
     * NOTIFICATION_ID the FGS must re-adopt. Null-guarded throughout —
     * the system-service lookup degrades to the builder's own defaults
     * rather than throwing across the platform contract.
     *
     * S-mnative-024 (finding mobile-native-026): the frame names its file.
     * The title used to be the fixed literal "Downloading" with the bare
     * filename as text — a shade full of concurrent downloads could not be
     * told apart and carried no progress. The title is now the download's
     * file name (the localPath tail — the worker knows the path, never the
     * server item row) and the text the honest percent, seeded from the
     * persisted resume offset + total hint so even the SystemForeground-
     * Service restore path re-presents a meaningful frame before the first
     * throttled update lands.
     */
    private fun buildForegroundInfo(): ForegroundInfo {
        ensureNotificationChannel(applicationContext)
        val notification = buildNotification(
            inputData.getLong(KEY_RESUME_OFFSET, 0L),
            inputData.getLong(KEY_TOTAL_BYTES_HINT, 0L)
        )
        return ForegroundInfo(NOTIFICATION_ID, notification)
    }

    /**
     * S-mnative-024: the one notification shape — file title + progress
     * text — shared by the ForegroundInfo build (promotion AND platform
     * restore, via buildForegroundInfo) and the throttled in-flight updates
     * below, so every re-present of id [NOTIFICATION_ID] says the same
     * thing in the same words.
     */
    private fun buildNotification(written: Long, totalBytes: Long): Notification {
        val localPath = inputData.getString(KEY_LOCAL_PATH) ?: ""
        return NotificationCompat.Builder(applicationContext, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(localPath.substringAfterLast(File.separatorChar))
            .setContentText(downloadProgressText(written, totalBytes))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    /**
     * S-mnative-024: progress prose. With a known total, the percent
     * (clamped 0..100 — a resume offset may legitimately exceed a stale
     * hint); with an unknown total (0 or less) the honest "Downloading"
     * with no fake number.
     */
    private fun downloadProgressText(written: Long, totalBytes: Long): String {
        if (totalBytes <= 0L) {
            return "Downloading"
        }
        val percent = ((written * 100L) / totalBytes).coerceIn(0L, 100L)
        return "Downloading $percent%"
    }

    /**
     * S-mnative-024: re-present the ongoing FGS frame with the live
     * percent, riding the SAME id the promotion adopted so the platform
     * updates in place. Called from the dual-watermark progress arm only —
     * at most ~4/s per task, and only while the promotion actually landed.
     * Fail-soft like the promotion itself: a notification the platform
     * refuses must never abort the durable download.
     */
    private fun updateProgressNotification(written: Long, totalBytes: Long) {
        try {
            val manager = applicationContext.getSystemService(NotificationManager::class.java) ?: return
            manager.notify(NOTIFICATION_ID, buildNotification(written, totalBytes))
        } catch (e: Throwable) {
            Log.w(TAG, "Progress notification update failed; download proceeds", e)
        }
    }

    /**
     * onStopped fires when WorkManager cancels or interrupts the work
     * (constraint loss, explicit cancelUniqueWork from the facade, forced
     * stop). Interrupting the in-flight Call mirrors the cancel path's
     * immediate-exit law instead of the 60s timeout pace. Constraint-loss
     * interruption deliberately does NOT set the cancelled flag — the user
     * did not cancel; the stream failure that follows reaches the existing
     * IOException/finishError arm, the same EVENT_ERROR UX a dropped
     * network produced before WorkManager existed. cancelDownload marks
     * its flag BEFORE calling cancelUniqueWork, so a user cancel still
     * exits silently.
     */
    override fun onStopped() {
        control?.call?.cancel()
    }

    /**
     * S-mnative-002 (finding mobile-native-002): the ONE gate every
     * transient verdict passes through before it may arm Result.retry().
     * Three laws, all required:
     *  - the attempt ceiling: runAttemptCount is 0 on the first drive, so
     *    the gate `runAttemptCount < MAX_ATTEMPTS - 1` lets the first
     *    MAX_ATTEMPTS-1 drives arm a retry — MAX_ATTEMPTS drives in total;
     *    on the last allowed drive the transient arms fall back
     *    to the terminal finishError/failure behavior they came from;
     *  - identity: only the generation that still owns the registry slot
     *    may re-drive — a superseded worker's retry would fight the
     *    replacement for the same row (S-native-08 law);
     *  - user intent: a cancel or pause flag is a stop, not a hiccup.
     */
    private fun canRetryTransient(taskId: String, control: PhlixDownloadRegistry.Control): Boolean =
        runAttemptCount < MAX_ATTEMPTS - 1 &&
            PhlixDownloadRegistry.ownsSlot(taskId, control) &&
            !control.cancelled &&
            !control.paused

    private fun runDownload(
        taskId: String,
        httpUrl: HttpUrl,
        localPath: String,
        dest: File,
        totalBytesHint: Long,
        control: PhlixDownloadRegistry.Control
    ): Result {
        try {
            // `dest` is the validated canonical file from above — the
            // writer touches nothing that did not contain first.
            dest.parentFile?.mkdirs()
            // phlix-mobile-native-002: the stream NEVER writes the final
            // path in place. Bytes land on `<dest>.part`; a file at the
            // real name appears only via the validated atomic rename at
            // completion. A crash mid-stream leaves a resumable .part,
            // never a half-written "downloaded" file.
            val part = File(dest.path + ".part")
            // The store treats resumeOffset as "already downloaded" for
            // its own bookkeeping; the on-disk .part length is the resume
            // authority on EVERY drive — fresh enqueue and Result.retry()
            // re-drive alike. A re-drive reuses the SAME persisted input
            // data, so resumeOffset alone would pin every retry to byte 0
            // and truncate the partial bytes; part.length() is what this
            // generation actually wrote. The 206/Content-Range check below
            // stays the authority to trust that length with, and the final
            // path is not a resume source anymore.
            var offset = if (part.exists()) part.length() else 0L

            val builder = Request.Builder().url(httpUrl)
            if (offset > 0) {
                builder.header("Range", "bytes=$offset-")
            }

            // S-native-08 (phlix-mobile-native-015): register the Call
            // on the control before executing it, so cancel/replace can
            // interrupt a blocked read.
            val call = httpClient.newCall(builder.build())
            control.call = call
            call.execute().use { response ->
                if (!response.isSuccessful) {
                    // S-mnative-002 (mobile-native-002): a 5xx is the
                    // server saying "not right now" — transient by wire
                    // semantics. Re-drive on the backoff curve while this
                    // generation may still retry; NO finishError, because
                    // a retry is not a verdict and the JS row must stay
                    // alive. 4xx (and every other non-2xx) is the server
                    // saying "no" — terminal, exactly as before.
                    if (response.code in 500..599 && canRetryTransient(taskId, control)) {
                        Log.w(
                            TAG,
                            "Transient HTTP ${response.code}; retrying (drive ${runAttemptCount + 1} of $MAX_ATTEMPTS used)",
                        )
                        return Result.retry()
                    }
                    PhlixDownloadRegistry.finishError(taskId, control, "HTTP ${response.code}")
                    return Result.failure()
                }
                val body = response.body ?: run {
                    PhlixDownloadRegistry.finishError(taskId, control, "Empty response body")
                    return Result.failure()
                }
                // phlix-mobile-native-003: the resume arm is trusted ONLY
                // when the server actually honored the Range — a 206 whose
                // Content-Range starts at exactly our offset. A 200 carries
                // the whole representation again: restart from 0 and let
                // the body rewrite from the top (setLength truncates any
                // stale .part tail). A 206 for some OTHER range is bytes
                // that fit nowhere honest — fail closed rather than seek
                // into corruption and inflate the total.
                val contentRange = response.header("Content-Range")
                if (offset > 0L) {
                    val resumeValid = response.code == 206 &&
                        contentRangeStartsAt(contentRange, offset)
                    if (!resumeValid) {
                        if (response.code == 206) {
                            PhlixDownloadRegistry.finishError(
                                taskId,
                                control,
                                "Server returned a content range we did not ask for"
                            )
                            return Result.failure()
                        }
                        offset = 0L
                    }
                }
                val bodyLength = body.contentLength()
                val rangeTotal = contentRangeTotal(contentRange)
                // Total = the caller's hint when it has one; else the
                // server-declared full-entity length (Content-Range);
                // else (bytes already validly on disk) + (bytes sent).
                val totalBytes = when {
                    totalBytesHint > 0 -> totalBytesHint
                    rangeTotal > 0 -> rangeTotal
                    bodyLength > 0 -> offset + bodyLength
                    else -> 0L
                }

                var written = offset
                control.downloadedBytes = written
                var lastEmitted = written
                // S-mnative-013: time watermark, fresh-segment open leg —
                // 0 means "no emit yet", so the first PROGRESS rides the
                // byte leg alone (elapsedRealtime is ms since boot; a device
                // up for less than 250ms just waits, harmlessly).
                var lastEmitAtMs = 0L

                RandomAccessFile(part, "rw").use { raf ->
                    // Discard any bytes past the (validated) resume point
                    // — stale tail from a previous attempt must not ride
                    // into the published file.
                    raf.setLength(offset)
                    raf.seek(offset)
                    body.byteStream().use { input ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            if (control.cancelled) {
                                // S-native-08 silent exit: the user
                                // cancelled; JS owns the UX.
                                return Result.success()
                            }
                            if (control.paused) {
                                control.downloadedBytes = written
                                PhlixDownloadRegistry.emit(
                                    PhlixDownloadRegistry.EVENT_PAUSED,
                                    pausedMap(taskId, written)
                                )
                                return Result.success()
                            }
                            val read = input.read(buffer)
                            if (read < 0) break
                            raf.write(buffer, 0, read)
                            written += read
                            control.downloadedBytes = written
                            // S-mnative-013 dual watermark: bytes AND time.
                            val nowMs = SystemClock.elapsedRealtime()
                            if (written - lastEmitted >= PROGRESS_THROTTLE_BYTES &&
                                nowMs - lastEmitAtMs >= PROGRESS_THROTTLE_MS
                            ) {
                                lastEmitted = written
                                lastEmitAtMs = nowMs
                                PhlixDownloadRegistry.emit(
                                    PhlixDownloadRegistry.EVENT_PROGRESS,
                                    progressMap(taskId, written, totalBytes)
                                )
                                // S-mnative-024 (finding mobile-native-026):
                                // the same dual-watermark arm that paces the
                                // bridge now re-presents the ongoing FGS
                                // frame with the live percent — the shade
                                // names its file and says how far along it
                                // is, instead of freezing on the seed text.
                                updateProgressNotification(written, totalBytes)
                            }
                        }
                    }
                }

                // phlix-mobile-native-002: EOF is not completion.
                // COMPLETE requires the byte count to validate against
                // the known total; a shortfall (truncated stream,
                // mismatched Range bookkeeping) is an honest EVENT_ERROR.
                // totalBytes <= 0 means the total was genuinely unknown
                // (no hint, no length, chunked) — the only case that may
                // complete unvalidated. The .part STAYS on disk for a
                // later resume; orphan cleanup is the cancel/delete lane.
                val validated = totalBytes <= 0L || written == totalBytes
                if (!validated) {
                    PhlixDownloadRegistry.finishError(
                        taskId,
                        control,
                        "Incomplete download: $written of $totalBytes bytes"
                    )
                    return Result.failure()
                }

                // S-native-08 (phlix-mobile-native-015): re-read the
                // cancel flag before publishing. A cancel that landed
                // during the final chunks already removed the row in JS
                // and swept these paths; renaming now and emitting
                // COMPLETE would bless bytes the cancel lane is
                // concurrently deleting. Leave silently — the worker's
                // finally closes the slot, and the cancel owns the row.
                if (control.cancelled) {
                    return Result.success()
                }

                // phlix-mobile-native-002: atomic publish — rename(2)
                // within one private directory is atomic on Android, so
                // the final path is whole-or-absent at every moment.
                if (!part.renameTo(dest)) {
                    PhlixDownloadRegistry.finishError(taskId, control, "Could not publish download file")
                    return Result.failure()
                }

                // S-native-08 (phlix-mobile-native-015): the post-
                // publish re-read closes the rename-vs-unlink window.
                // If cancel marked the control after the check above,
                // its sweep either already took the fresh final file
                // (nothing left to do) or lands next moment on the
                // path THIS lane just created — so finish cancel's job
                // here: an owned-but-unrowed file must not survive as
                // an orphan. Still no COMPLETE frame: the user
                // cancelled, and JS dropped the row.
                if (control.cancelled) {
                    PhlixDownloadRegistry.unlinkOwned(dest)
                    return Result.success()
                }

                // S-native-08 (phlix-mobile-native-014): identity sweep
                // BEFORE the emit arms. A generation the registry has
                // already forgotten (id re-issued while this worker
                // ran) stays silent — the replacement owns the row and
                // any emits here would corrupt its state. And once our
                // own slot is closed, the cancel lane finds no entry to
                // sweep against the published file.
                if (!PhlixDownloadRegistry.removeIfOwned(taskId, control)) {
                    return Result.success()
                }
                PhlixDownloadRegistry.emit(
                    PhlixDownloadRegistry.EVENT_PROGRESS,
                    progressMap(taskId, written, totalBytes)
                )
                // EVENT_COMPLETE still echoes the JS-supplied `localPath`
                // verbatim — the JS restore-gate equality law
                // (downloadStore.isContainedLocalPath) keeps holding.
                // S-mnative-005 (finding mobile-native-005): the frame rides
                // the durable terminal lane — queued until JS acks it, so a
                // completion landing with no listener replays on attach
                // instead of stranding the row 'downloading'.
                PhlixDownloadRegistry.emitTerminal(
                    PhlixDownloadRegistry.EVENT_COMPLETE,
                    Arguments.createMap().apply {
                        putString("taskId", taskId)
                        putString("localPath", localPath)
                    }
                )
                return Result.success()
            }
        } catch (e: Throwable) {
            // S-mnative-002 (mobile-native-002): the transient family.
            // OkHttp surfaces every connect break, read timeout and
            // mid-stream cut as an IOException (SocketTimeoutException is
            // one) — while attempts remain AND this generation still owns
            // its slot AND the user neither cancelled nor paused, hand the
            // work back to WorkManager for a backed-off re-drive. The
            // .part on disk makes the next drive a Range resume. A cancel
            // lands here too (call.cancel() throws IOException("Canceled"))
            // — the flags below keep it on the silent lane, never a retry
            // the user asked to stop. Constraint loss interrupts WITHOUT
            // the flags (onStopped law): its IOException retries, which is
            // exactly what the CONNECTED constraint wants.
            if (e is IOException && canRetryTransient(taskId, control)) {
                Log.w(
                    TAG,
                    "Transient download fault; retrying (drive ${runAttemptCount + 1} of $MAX_ATTEMPTS used)",
                    e,
                )
                return Result.retry()
            }
            // phlix-mobile-native-004: every escape from the download body
            // lands as a task failure the JS lane can show. Cancel/pause
            // stay silent lanes (JS owns their UX, the control flags prove
            // intent). Past the attempt ceiling the transient family
            // falls through to THIS terminal behavior unchanged.
            //
            // S-native-08 (phlix-mobile-native-014/015): the guard
            // consults THIS worker's own control, never the taskId slot
            // — a re-issue replaces the slot's occupant, and a cancel
            // deliberately leaves its flagged entry registered until the
            // worker exits, so an id-lookup probe would answer for
            // someone else's download and fire a spurious EVENT_ERROR.
            // Not our slot, our cancel, or our pause: leave silently;
            // whoever holds the slot owns the row.
            if (PhlixDownloadRegistry.ownsSlot(taskId, control) && !control.cancelled && !control.paused) {
                PhlixDownloadRegistry.finishError(taskId, control, e.message ?: "Download failed")
            }
            return Result.failure()
        } finally {
            // S-native-08 (phlix-mobile-native-015): worker exit is the
            // single sweeper of the slot this control occupies. The
            // two-argument remove is identity-keyed, so a superseded
            // worker never evicts the live generation it replaced on its
            // way out, and a cancelled entry — which cancel now
            // intentionally keeps registered — dies exactly here.
            PhlixDownloadRegistry.removeIfOwned(taskId, control)
        }
    }

    // phlix-mobile-native-003: a resume is honoured only when the server
    // said 206 AND the declared range starts exactly at the offset we
    // asked to continue from. Group 1 is the range start.
    private fun contentRangeStartsAt(header: String?, offset: Long): Boolean {
        val match = header?.let { CONTENT_RANGE.matchEntire(it) } ?: return false
        val start = match.groupValues[1].toLongOrNull() ?: return false
        return start == offset
    }

    // Full-entity length from the Content-Range `/<total>` field; -1 when
    // the header is absent, malformed, or the total is unknown (`*`).
    private fun contentRangeTotal(header: String?): Long {
        val match = header?.let { CONTENT_RANGE.matchEntire(it) } ?: return -1L
        return match.groupValues[3].toLongOrNull() ?: -1L
    }

    private fun progressMap(taskId: String, written: Long, totalBytes: Long): WritableMap =
        Arguments.createMap().apply {
            putString("taskId", taskId)
            putDouble("downloadedBytes", written.toDouble())
            putDouble("totalBytes", totalBytes.toDouble())
        }

    private fun pausedMap(taskId: String, written: Long): WritableMap =
        Arguments.createMap().apply {
            putString("taskId", taskId)
            putDouble("downloadedBytes", written.toDouble())
        }

    private fun ensureNotificationChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return
        }
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        // Idempotent: re-creating an existing channel id is a no-op.
        // Importance LOW keeps the download notification quiet; this native
        // channel is S-native-13's own surface, never a notifee channel.
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "Downloads", NotificationManager.IMPORTANCE_LOW)
        )
    }
}
