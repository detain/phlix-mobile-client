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

        // Replace any prior control for this taskId.
        controls[taskId]?.cancelled = true
        val control = Control().apply { downloadedBytes = resumeOffset.toLong() }
        controls[taskId] = control

        thread(name = "phlix-dl-$taskId") {
            try {
                // `dest` is the validated canonical file from above — the
                // writer touches nothing that did not contain first.
                dest.parentFile?.mkdirs()
                val offset = if (resumeOffset.toLong() > 0 && dest.exists()) dest.length() else 0L

                val builder = Request.Builder().url(url)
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
                    val bodyLength = body.contentLength()
                    // Total = (bytes already on disk) + (bytes the server will send).
                    val totalBytes = when {
                        totalBytesHint.toLong() > 0 -> totalBytesHint.toLong()
                        bodyLength > 0 -> offset + bodyLength
                        else -> 0L
                    }

                    var written = offset
                    control.downloadedBytes = written
                    var lastEmitted = written

                    RandomAccessFile(dest, "rw").use { raf ->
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
            } catch (e: IOException) {
                if (controls[taskId]?.cancelled != true && controls[taskId]?.paused != true) {
                    finishError(taskId, e.message ?: "Download failed")
                }
            }
        }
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
        controls[taskId]?.cancelled = true
        controls.remove(taskId)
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
