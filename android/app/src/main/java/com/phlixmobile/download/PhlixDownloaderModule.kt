// android/app/src/main/java/com/phlixmobile/download/PhlixDownloaderModule.kt
//
// UNTESTED-in-CI: no device/emulator build runs in this environment. When
// this native module is absent, the JS layer (src/services/DownloadService.ts)
// fails the download LOUDLY with the named missing-module reason — MW-027
// removed the old simulated-downloader fallback, so no build fakes a
// completed offline file.
//
// Method signatures, event names and payload keys are kept IDENTICAL to the iOS
// module (ios/LocalPods/PhlixPlayer/PhlixDownloader.swift) and the TS interface
// (src/native/types.ts: PhlixDownloaderInterface + DOWNLOAD_EVENTS).
//
// S-native-13 (phlix-mobile-native-012): this file is now the BRIDGE FACADE
// only — guards, the enqueue, and control handoff. The durable download runs
// on a WorkManager OneTimeWorkRequest (PhlixDownloadWorker), not a bare
// process-bound thread, so background kills and restarts re-drive it; the
// taskId control registry and the JS-listener emit gate are process-wide
// (PhlixDownloadRegistry) because workers outlive any module instance. The
// pre-WorkManager engine ran every download on a bare `thread{}` that died
// with the process — the "background downloader" this module's header used
// to advertise was foreground-only in truth; that claim is what this step
// makes real.
package com.phlixmobile.download

import androidx.work.ExistingWorkPolicy
import androidx.work.WorkManager
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.io.File

class PhlixDownloaderModule(
    private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

    init {
        // S-native-13: workers emit through the process-wide registry; the
        // ReactContext handoff happens once at module construction. Frame
        // gating stays the JS-listener count (hasListeners parity,
        // phlix-mobile-native-031) carried on the registry.
        PhlixDownloadRegistry.attach(reactContext)
    }

    override fun getName(): String = "PhlixDownloader"

    override fun getConstants(): MutableMap<String, Any> {
        val docs = reactContext.filesDir?.absolutePath ?: ""
        return hashMapOf("documentsPath" to docs)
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
        // bookkeeping, filesystem work or scheduling. A refusal rides the
        // existing EVENT_ERROR contract (JS handleNativeError marks the task
        // failed); nothing is registered or enqueued for a rejected path —
        // and per S-native-08 (phlix-mobile-native-014) the refusal must not
        // touch the registry either: a same-id download that IS live keeps
        // its slot when this one is refused. The worker's EVENT_COMPLETE
        // still echoes the JS-supplied `localPath` verbatim, so the JS
        // restore-gate equality law (downloadStore.isContainedLocalPath)
        // keeps holding on every honest path.
        val dest = PhlixDownloadRegistry.containedDestination(reactContext.filesDir, localPath)
        if (dest == null) {
            PhlixDownloadRegistry.emitError(
                taskId,
                "Download rejected: path does not resolve under documents root"
            )
            return
        }

        // phlix-mobile-native-004: validate the URL on the caller thread,
        // BEFORE anything is scheduled. OkHttp's builder throws
        // IllegalArgumentException (NOT an IOException) for a non-http(s)
        // scheme or an unparsable URL; an uncaught exception anywhere down
        // the line kills the process. A bad URL is therefore a refused task,
        // same shape as the 036 path guard: an EVENT_ERROR contract, no work
        // scheduled. toHttpUrlOrNull folds the IllegalArgumentException into
        // null (okhttp3.HttpUrl.Companion, OkHttp 4.x).
        val httpUrl = url.toHttpUrlOrNull()
        if (httpUrl == null) {
            PhlixDownloadRegistry.emitError(taskId, "Download rejected: not a valid http(s) URL")
            return
        }

        // S-native-13: durable scheduling replaces the bare thread. The
        // unique work series name is the taskId; ExistingWorkPolicy.REPLACE
        // supersedes any not-yet-started prior generation at the scheduler
        // level. S-native-13 fix1 (MAJOR-2) restores the base-era
        // caller-time half: mark a live control cancelled and interrupt its
        // Call BEFORE the enqueue, so the superseded exit is SILENT. A
        // REPLACE stop reaches the worker only via onStopped, which
        // interrupts WITHOUT the flag (classic Worker carries no StopReason
        // there, and a constraint stop must keep its EVENT_ERROR contract) —
        // unmarked, a same-id re-issue fired a transient false failure for
        // the row the replacement was about to drive. Registry install()
        // repeats the flag-and-interrupt as the worker-start backstop. The
        // mark lands only after BOTH guards pass: a refused re-issue must
        // not disturb a live generation (phlix-mobile-native-014 refusal
        // law).
        PhlixDownloadRegistry.supersedeRunning(taskId)
        WorkManager.getInstance(reactContext.applicationContext)
            .enqueueUniqueWork(
                taskId,
                ExistingWorkPolicy.REPLACE,
                PhlixDownloadWorker.buildRequest(
                    taskId = taskId,
                    url = url,
                    localPath = localPath,
                    resumeOffset = resumeOffset.toLong(),
                    totalBytesHint = totalBytesHint.toLong(),
                )
            )
    }

    @ReactMethod
    fun pauseDownload(taskId: String) {
        // S-native-13 fix1 (MINOR-1): honest queue-window pause — with no
        // live control (work enqueued, constraints unmet) the registry
        // arms a marker that binds at install; the worker then exits with
        // the real EVENT_PAUSED frame before writing bytes. The row stays
        // 'downloading' until the worker wakes; the intent is preserved,
        // never silently dropped.
        PhlixDownloadRegistry.pause(taskId)
    }

    @ReactMethod
    fun resumeDownload(taskId: String) {
        // Resume is driven by the JS layer re-issuing startDownload with the
        // resumeOffset; no-op here beyond clearing a lingering pause flag.
        PhlixDownloadRegistry.resume(taskId)
    }

    @ReactMethod
    fun cancelDownload(taskId: String) {
        // S-native-08 (phlix-mobile-native-015) law kept: cancel MARKS the
        // running control (flag + interrupt the blocked read through the
        // stored Call) instead of evicting it — the flagged entry stays
        // registered until the worker's own finally sweeps it, which is what
        // keeps the worker's cancel-induced read failure from firing a
        // spurious EVENT_ERROR for a task the user just cancelled. The
        // publish lane re-reads the cancelled flag on both sides of the
        // rename, so a cancel landing around the publish leaves neither an
        // orphaned file nor a COMPLETE lie (S-data-02 law).
        //
        // S-native-13 adds the scheduler arm: cancelUniqueWork removes a
        // generation that is still ENQUEUED (constraint-blocked or
        // not-yet-started) — a state the bare-thread era never had to name.
        // Unlike the old early-return-on-absent-control shape, the
        // scheduler call must fire even with no control: queued work with no
        // started worker would otherwise survive the cancel and download
        // later, exactly the ghost the JS row says is gone.
        val control = PhlixDownloadRegistry.cancel(taskId)
        WorkManager.getInstance(reactContext.applicationContext).cancelUniqueWork(taskId)
        control?.destFile?.let { PhlixDownloadRegistry.unlinkOwned(it) }
    }

    @ReactMethod
    fun deleteFile(localPath: String, promise: Promise) {
        // phlix-mobile-native-036: same containment law as startDownload — a
        // JS-supplied escape path resolves to NOTHING this bridge will touch.
        // JS deleteDownload already swallows this rejection and prunes the
        // store entry, which is the correct outcome for an escaping path: no
        // honest download lives outside the documents root.
        val file = PhlixDownloadRegistry.containedDestination(reactContext.filesDir, localPath)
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

    /**
     * S-mnative-005 (finding mobile-native-005): the terminal-frame ack.
     * JS (DownloadService) calls it once a COMPLETE/ERROR frame has settled
     * the store row; only then does the registry retire the frame from its
     * replay queue. Signature-parity law with the iOS
     * `acknowledgeTerminal:` export and src/native/types.ts.
     */
    @ReactMethod
    fun acknowledgeTerminal(taskId: String) {
        PhlixDownloadRegistry.acknowledgeTerminal(taskId)
    }

    /**
     * S-mnative-005: the boot-reconcile probe — does the destination file
     * exist? The cold-boot zombie sweep consults it before re-queuing, so a
     * finished-but-unacked download settles from disk instead of streaming
     * again from zero. Same containment law as deleteFile; an escaping path
     * resolves false (never an escape), an absent file resolves false.
     */
    @ReactMethod
    fun fileExists(localPath: String, promise: Promise) {
        val file = PhlixDownloadRegistry.containedDestination(reactContext.filesDir, localPath)
        if (file == null) {
            promise.resolve(false)
            return
        }
        promise.resolve(file.exists())
    }

    // Required for RN's NativeEventEmitter on Android. These are the
    // module-side hooks equivalent to iOS RCTEventEmitter's
    // startObserving/stopObserving overrides: the JS layer (DownloadService
    // -> NativeEventEmitter.addListener) drives them as subscriptions come
    // and go, and the registry's emit() gates on the resulting count
    // (hasListeners parity, phlix-mobile-native-031).
    @ReactMethod
    fun addListener(eventName: String) {
        PhlixDownloadRegistry.addListener()
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        PhlixDownloadRegistry.removeListeners(count)
    }
}
