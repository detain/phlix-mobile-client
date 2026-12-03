// android/app/src/main/java/com/phlixmobile/download/PhlixDownloaderModule.kt
//
// UNTESTED-in-CI: no device/emulator build runs in this environment. The JS
// layer (src/services/DownloadService.ts) falls back to a simulated downloader
// when this native module is absent, so the app stays functional without it.
//
// Method signatures, event names and payload keys are kept IDENTICAL to the iOS
// module (ios/LocalPods/PhlixPlayer/PhlixDownloader.swift) and the TS interface
// (src/native/types.ts: PhlixDownloaderInterface + DOWNLOAD_EVENTS).
package com.phlixmobile.download

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

class PhlixDownloaderModule(
    private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

    companion object {
        // Event names — MUST match DOWNLOAD_EVENTS in src/native/types.ts.
        private const val EVENT_PROGRESS = "PhlixDownloadProgress"
        private const val EVENT_COMPLETE = "PhlixDownloadComplete"
        private const val EVENT_ERROR = "PhlixDownloadError"
        private const val EVENT_PAUSED = "PhlixDownloadPaused"
        private const val PROGRESS_THROTTLE_BYTES = 512 * 1024L
        // phlix-mobile-native-003: the single-range response form
        // "bytes <start>-<end>/<total>" (total may be *). Parsed only to
        // honour/measure a resume — never to fabricate one.
        private val CONTENT_RANGE = Regex("bytes (\\d+)-(\\d+)/(\\d+|\\*)")
    }

    override fun getName(): String = "PhlixDownloader"

    // taskId -> control flags for the running download thread.
    private val controls = ConcurrentHashMap<String, Control>()

    // Listener gate — Android counterpart to the iOS module's RCTEventEmitter
    // startObserving/stopObserving -> `hasListeners` flag
    // (ios/LocalPods/PhlixPlayer/PhlixDownloader.swift). RN's
    // NativeEventEmitter calls addListener(eventName) once per JS
    // subscription and removeListeners(count) as subscriptions are torn
    // down; counting them here yields the same hasListeners semantics, so
    // EVENT_* emits stay gated identically on both platforms.
    private val listenerCount = AtomicInteger(0)

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .build()
    }

    private class Control {
        @Volatile var cancelled = false
        @Volatile var paused = false
        @Volatile var downloadedBytes = 0L
        // S-data-02 (phlix-mobile-data-007): the containment-validated
        // destination this control's stream owns. Cancel reads it to unlink
        // what the writer leaves behind — the registry used to be pure
        // flags, so a cancelled task orphaned its `.part` (and, in a
        // rename race, its final file) on disk with no row left to name it.
        @Volatile var destFile: File? = null
    }

    override fun getConstants(): MutableMap<String, Any> {
        val docs = reactContext.filesDir?.absolutePath ?: ""
        return hashMapOf("documentsPath" to docs)
    }

    private fun emit(name: String, body: WritableMap) {
        // Contract symmetry with iOS (PhlixDownloader.swift emit helper:
        // `guard hasListeners else { return }`). Frames produced while no JS
        // listener is observing are dropped on both platforms.
        if (listenerCount.get() <= 0) {
            return
        }
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(name, body)
    }

    /**
     * phlix-mobile-native-036 — bridge-level path containment. Canonicalizes
     * the JS-supplied bridge path and returns it as a File only when it
     * resolves under documents root
     * (the `reactContext.filesDir` that [getConstants] publishes to JS as
     * `documentsPath`); null fail-closes, including the root itself and an
     * empty/unreadable root. Root and candidate both go through
     * `File.canonicalFile`, so lexical (`..`) traversal and symlink
     * redirection normalize identically on both sides of the prefix test.
     * JS already sanitizes its honest write paths
     * (DownloadService.getLocalPath + the downloadStore restore gate); this
     * is the SECOND layer at the bridge: without it, exploited or
     * supply-chained in-app JS gains arbitrary write/delete anywhere in the
     * app sandbox through the two filesystem entry points below.
     */
    private fun containedDestination(localPath: String): File? {
        if (localPath.isEmpty()) {
            return null
        }
        val root = try {
            reactContext.filesDir?.canonicalFile
        } catch (e: IOException) {
            null
        } ?: return null
        val candidate = try {
            File(localPath).canonicalFile
        } catch (e: IOException) {
            null
        } ?: return null
        return if (candidate.path.startsWith(root.path + File.separator)) candidate else null
    }

    @ReactMethod
    fun startDownload(
        taskId: String,
        url: String,
        localPath: String,
        resumeOffset: Double,
        totalBytesHint: Double
    ) {
        // phlix-mobile-native-036: contain the destination BEFORE any
        // bookkeeping or filesystem work. A refusal rides the existing
        // EVENT_ERROR contract (JS handleNativeError marks the task failed);
        // no control is registered for a rejected path. EVENT_COMPLETE still
        // echoes the JS-supplied `localPath` verbatim below, so the JS
        // restore-gate equality law (downloadStore.isContainedLocalPath)
        // keeps holding on every honest path.
        val dest = containedDestination(localPath)
        if (dest == null) {
            finishError(taskId, "Download rejected: path does not resolve under documents root")
            return
        }

        // phlix-mobile-native-004: validate the URL on the caller thread,
        // BEFORE the bare thread{} below exists. OkHttp's builder throws
        // IllegalArgumentException (NOT an IOException) for a non-http(s)
        // scheme or an unparsable URL, and an uncaught exception on a plain
        // Kotlin thread reaches the default handler — which kills the app
        // process. A bad URL is therefore a refused task, same shape as the
        // 036 path guard: an EVENT_ERROR contract, no control registered.
        // toHttpUrlOrNull folds the IllegalArgumentException into null
        // (okhttp3.HttpUrl.Companion, OkHttp 4.x).
        val httpUrl = url.toHttpUrlOrNull()
        if (httpUrl == null) {
            finishError(taskId, "Download rejected: not a valid http(s) URL")
            return
        }

        // Replace any prior control for this taskId.
        controls[taskId]?.cancelled = true
        val control = Control().apply {
            downloadedBytes = resumeOffset.toLong()
            destFile = dest
        }
        controls[taskId] = control

        thread(name = "phlix-dl-$taskId") {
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
                // The store treats resumeOffset as "already downloaded";
                // trust the on-disk .part length for where to continue
                // writing (the final path is not a resume source anymore).
                var offset = if (resumeOffset.toLong() > 0 && part.exists()) part.length() else 0L

                val builder = Request.Builder().url(httpUrl)
                if (offset > 0) {
                    builder.header("Range", "bytes=$offset-")
                }

                httpClient.newCall(builder.build()).execute().use { response ->
                    if (!response.isSuccessful) {
                        finishError(taskId, "HTTP ${response.code}")
                        return@thread
                    }
                    val body = response.body ?: run {
                        finishError(taskId, "Empty response body")
                        return@thread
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
                                finishError(
                                    taskId,
                                    "Server returned a content range we did not ask for"
                                )
                                return@thread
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
                        totalBytesHint.toLong() > 0 -> totalBytesHint.toLong()
                        rangeTotal > 0 -> rangeTotal
                        bodyLength > 0 -> offset + bodyLength
                        else -> 0L
                    }

                    var written = offset
                    control.downloadedBytes = written
                    var lastEmitted = written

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
                                    return@thread
                                }
                                if (control.paused) {
                                    control.downloadedBytes = written
                                    emit(EVENT_PAUSED, Arguments.createMap().apply {
                                        putString("taskId", taskId)
                                        putDouble("downloadedBytes", written.toDouble())
                                    })
                                    return@thread
                                }
                                val read = input.read(buffer)
                                if (read < 0) break
                                raf.write(buffer, 0, read)
                                written += read
                                control.downloadedBytes = written
                                if (written - lastEmitted >= PROGRESS_THROTTLE_BYTES) {
                                    lastEmitted = written
                                    emit(EVENT_PROGRESS, Arguments.createMap().apply {
                                        putString("taskId", taskId)
                                        putDouble("downloadedBytes", written.toDouble())
                                        putDouble("totalBytes", totalBytes.toDouble())
                                    })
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
                        finishError(taskId, "Incomplete download: $written of $totalBytes bytes")
                        return@thread
                    }

                    // phlix-mobile-native-002: atomic publish — rename(2)
                    // within one private directory is atomic on Android, so
                    // the final path is whole-or-absent at every moment.
                    if (!part.renameTo(dest)) {
                        finishError(taskId, "Could not publish download file")
                        return@thread
                    }

                    controls.remove(taskId)
                    emit(EVENT_PROGRESS, Arguments.createMap().apply {
                        putString("taskId", taskId)
                        putDouble("downloadedBytes", written.toDouble())
                        putDouble("totalBytes", totalBytes.toDouble())
                    })
                    emit(EVENT_COMPLETE, Arguments.createMap().apply {
                        putString("taskId", taskId)
                        putString("localPath", localPath)
                    })
                }
            } catch (e: Throwable) {
                // phlix-mobile-native-004: the sole catch used to be
                // IOException; any RuntimeException or Error on this bare
                // thread{} reached Kotlin's default handler and killed the
                // app process. Every escape now lands as an EVENT_ERROR task
                // failure the JS lane can show. Cancel/pause stay silent
                // lanes (JS owns their UX, the control flags prove intent).
                if (controls[taskId]?.cancelled != true && controls[taskId]?.paused != true) {
                    finishError(taskId, e.message ?: "Download failed")
                }
            }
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

    private fun finishError(taskId: String, message: String) {
        controls.remove(taskId)
        emit(EVENT_ERROR, Arguments.createMap().apply {
            putString("taskId", taskId)
            putString("error", message)
        })
    }

    @ReactMethod
    fun pauseDownload(taskId: String) {
        controls[taskId]?.paused = true
    }

    @ReactMethod
    fun resumeDownload(taskId: String) {
        // Resume is driven by the JS layer re-issuing startDownload with the
        // resumeOffset; no-op here beyond clearing a lingering pause flag.
        controls[taskId]?.paused = false
    }

    @ReactMethod
    fun cancelDownload(taskId: String) {
        // S-data-02 (phlix-mobile-data-007): capture the control BEFORE
        // removal so the owned destination survives the un-register; the
        // writer thread sees `cancelled` at its next chunk and returns, so
        // the unlink below may race a still-open `.part` handle — POSIX
        // makes that safe (the write goes to an unlinked inode and the
        // space is reclaimed on close; any late rename fails and folds into
        // the finishError path the cancel already won).
        val control = controls[taskId]
        control?.cancelled = true
        controls.remove(taskId)
        control?.destFile?.let { unlinkOwned(it) }
    }

    /**
     * S-data-02 (phlix-mobile-data-007) — the cancel lane's own byte sweep.
     * dest arrives containment-validated (it is the startDownload guard's
     * result); both candidates go: the `.part` the stream writes into (the
     * normal case) and the final path (the rename-vs-cancel race). A
     * missing file is success; a delete failure is never re-thrown into the
     * bridge — the cancel contract is the flag + the row, the sweep is the
     * honesty tax on top.
     */
    private fun unlinkOwned(dest: File) {
        try {
            val part = File(dest.path + ".part")
            if (part.exists()) {
                part.delete()
            }
            if (dest.exists()) {
                dest.delete()
            }
        } catch (e: Exception) {
            // Swallowed by design — see the doc comment.
        }
    }

    @ReactMethod
    fun deleteFile(localPath: String, promise: Promise) {
        // phlix-mobile-native-036: same containment law as startDownload — a
        // JS-supplied escape path resolves to NOTHING this bridge will touch.
        // JS deleteDownload already swallows this rejection and prunes the
        // store entry, which is the correct outcome for an escaping path: no
        // honest download lives outside the documents root.
        val file = containedDestination(localPath)
        if (file == null) {
            promise.reject(
                "path_not_allowed",
                "Delete rejected: path does not resolve under documents root",
            )
            return
        }
        try {
            // S-data-02 (phlix-mobile-data-007): the clear/cancel lanes name
            // the row's FINAL path, but a stream that never reached its
            // rename lives at `<final>.part`. Sweep both candidates — the
            // sibling is containment-safe by construction (same directory,
            // derived from an already-validated path).
            val part = File(file.path + ".part")
            if (part.exists()) {
                part.delete()
            }
            if (file.exists()) {
                file.delete()
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("delete_failed", e.message, e)
        }
    }

    // Required for RN's NativeEventEmitter on Android. These are the
    // module-side hooks equivalent to iOS RCTEventEmitter's
    // startObserving/stopObserving overrides: the JS layer (DownloadService
    // -> NativeEventEmitter.addListener) drives them as subscriptions come
    // and go, and emit() gates on the resulting count (hasListeners parity,
    // phlix-mobile-native-031).
    @ReactMethod
    fun addListener(eventName: String) {
        listenerCount.incrementAndGet()
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Decrement by the reported count, floored at zero so a stray
        // removeListeners can never drive the gate negative.
        listenerCount.updateAndGet { (it - count).coerceAtLeast(0) }
    }
}
