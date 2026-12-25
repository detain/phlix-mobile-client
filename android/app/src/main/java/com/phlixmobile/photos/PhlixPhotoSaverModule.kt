// android/app/src/main/java/com/phlixmobile/photos/PhlixPhotoSaverModule.kt
//
// S-monce-026 (finding mobile-once-027): save-to-gallery and system share for
// the photo the viewer is showing. The iOS twin is
// ios/LocalPods/PhlixPlayer/PhlixPhotoSaver.swift (+ .m bridge); the JS seam
// is src/native/PhlixPhotoSaver.ts and the contract it must match byte-for-
// byte is PhlixPhotoSaverInterface in src/native/types.ts.
//
// Why native instead of RN core Share: on Android, react-native's Share
// passes ONLY title/message to the chooser (its JS layer drops `url` on this
// platform), so it cannot hand another app the photo file; and the legacy
// camera-roll gallery API needs a local file path, which this app has no
// filesystem dependency for. So the module owns the fetch itself (OkHttp,
// same client shape as PhlixDownloadWorker) and writes the bytes straight
// into MediaStore / a cache file the FileProvider can publish.
//
// Permission law (the AndroidManifest MW-013 comment pre-authorizes this
// change: declaration AND request AND consumer land together):
//  - API 29+ (scoped storage): MediaStore.Images insert needs NO runtime
//    permission — nothing is requested, nothing is declared above maxSdk 28.
//  - API 24-28: the legacy WRITE_EXTERNAL_STORAGE grant, declared in the
//    manifest with maxSdkVersion="28" and requested from JS
//    (ensureAndroidLegacyWritePermission in src/native/PhlixPhotoSaver.ts)
//    BEFORE this arm is ever reached. A SecurityException here still
//    rejects E_PHOTO_PERM.
//
// E3-native convention: compile is CI-gated (Build Android), untested on
// device in this venue.
package com.phlixmobile.photos

import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Intent
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request

class PhlixPhotoSaverModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "PhlixPhotoSaver"

    companion object {
        // A photo original is a few MB; 64 MiB is the honest ceiling past
        // which something is not a picture (mirrors the JS-side guard).
        private const val MAX_BYTES = 64L * 1024 * 1024

        // FileProvider authority — the manifest registers it under
        // ${applicationId}.phlixphotoshare, and applicationId carries the
        // .debug suffix on debug builds, so it is composed from the runtime
        // package name rather than hardcoded.
        const val SHARE_AUTHORITY_SUFFIX = ".phlixphotoshare"
        private const val SHARE_DIR = "phlix-share"
        private const val ALBUM_DIR = "Phlix"
    }

    private val mainHandler = Handler(Looper.getMainLooper())

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .followRedirects(true)
            .build()
    }

    /** Fetch the signed URL and return its bytes, or throw. Runs on the
     *  module thread (ReactMethod bodies are not the UI thread), so blocking
     *  IO here is the documented usage. */
    private fun fetchBytes(url: String): ByteArray {
        val request = Request.Builder().url(url).get().build()
        httpClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) {
                throw java.io.IOException("HTTP ${response.code}")
            }
            val body = response.body ?: throw java.io.IOException("empty body")
            val declared = body.contentLength()
            if (declared > MAX_BYTES) {
                throw java.io.IOException("photo too large ($declared bytes)")
            }
            val bytes = body.bytes()
            if (bytes.size.toLong() > MAX_BYTES) {
                throw java.io.IOException("photo too large (${bytes.size} bytes)")
            }
            return bytes
        }
    }

    /** Only a filesystem-safe display name reaches an insert or a cache
     *  path; JS sanitizes first (deriveSaveFileName), this is the belt. */
    private fun safeName(fileName: String): String {
        val cleaned = fileName.replace(Regex("[^A-Za-z0-9._ -]"), "_").trim('.')
        return if (cleaned.isEmpty()) "phlix-photo.jpg" else cleaned
    }

    private fun mimeTypeFor(name: String): String {
        val ext = name.substringAfterLast('.', "").lowercase()
        return when (ext) {
            "png" -> "image/png"
            "webp" -> "image/webp"
            "gif" -> "image/gif"
            "heic", "heif" -> "image/heic"
            "bmp" -> "image/bmp"
            else -> "image/jpeg"
        }
    }

    @ReactMethod
    fun savePhoto(url: String, fileName: String, promise: Promise) {
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            promise.reject("E_PHOTO_ARGS", "savePhoto requires an absolute http(s) URL")
            return
        }
        val name = safeName(fileName)
        try {
            val bytes = fetchBytes(url)
            val location = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                insertScoped(bytes, name)
            } else {
                writeLegacyFile(bytes, name)
            }
            promise.resolve(location)
        } catch (security: SecurityException) {
            promise.reject("E_PHOTO_PERM", "Storage permission denied: ${security.message}", security)
        } catch (e: Exception) {
            promise.reject("E_PHOTO_NATIVE", "Could not save the photo: ${e.message}", e)
        }
    }

    /** API 29+: a permission-free MediaStore.Images row under
     *  Pictures/Phlix. Returns the content-URI string as the location. */
    private fun insertScoped(bytes: ByteArray, name: String): String {
        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, name)
            put(MediaStore.Images.Media.MIME_TYPE, mimeTypeFor(name))
            put(
                MediaStore.Images.Media.RELATIVE_PATH,
                Environment.DIRECTORY_PICTURES + "/" + ALBUM_DIR
            )
            put(MediaStore.Images.Media.IS_PENDING, 1)
        }
        val collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        val resolver = reactApplicationContext.contentResolver
        val uri = resolver.insert(collection, values)
            ?: throw java.io.IOException("MediaStore refused the insert")
        try {
            resolver.openOutputStream(uri)?.use { out -> out.write(bytes) }
                ?: throw java.io.IOException("could not open the MediaStore row for writing")
            values.clear()
            values.put(MediaStore.Images.Media.IS_PENDING, 0)
            resolver.update(uri, values, null, null)
        } catch (e: Exception) {
            resolver.delete(uri, null, null) // never leave a half-written row
            throw e
        }
        return "$ALBUM_DIR/$name"
    }

    /** API 24-28 (legacy grant already held): write into the public Pictures
     *  folder and hand the file to the media scanner so a gallery shows it. */
    private fun writeLegacyFile(bytes: ByteArray, name: String): String {
        @Suppress("DEPRECATION")
        val pictures = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES)
        val dir = File(pictures, ALBUM_DIR)
        if (!dir.exists() && !dir.mkdirs()) {
            throw java.io.IOException("could not create ${dir.absolutePath}")
        }
        val target = File(dir, name)
        FileOutputStream(target).use { out -> out.write(bytes) }
        android.media.MediaScannerConnection.scanFile(
            reactApplicationContext,
            arrayOf(target.absolutePath),
            arrayOf(mimeTypeFor(name)),
            null
        )
        return target.absolutePath
    }

    @ReactMethod
    fun sharePhoto(url: String, fileName: String, promise: Promise) {
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            promise.reject("E_PHOTO_ARGS", "sharePhoto requires an absolute http(s) URL")
            return
        }
        val name = safeName(fileName)
        try {
            val bytes = fetchBytes(url)
            val shareDir = File(reactApplicationContext.cacheDir, SHARE_DIR)
            if (!shareDir.exists() && !shareDir.mkdirs()) {
                throw java.io.IOException("could not create the share cache directory")
            }
            val target = File(shareDir, name)
            FileOutputStream(target).use { out -> out.write(bytes) }

            val authority = reactApplicationContext.packageName + SHARE_AUTHORITY_SUFFIX
            val uri = FileProvider.getUriForFile(reactApplicationContext, authority, target)
            val send = Intent(Intent.ACTION_SEND).apply {
                type = mimeTypeFor(name)
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_SUBJECT, name)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(send, "Share photo")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            // The chooser is UI: post it to the main thread and resolve only
            // once it is actually up (a reject is honest when no app can
            // take the image).
            mainHandler.post {
                try {
                    val activity = reactApplicationContext.currentActivity
                    if (activity != null) {
                        activity.startActivity(chooser)
                    } else {
                        reactApplicationContext.startActivity(reactApplicationContext, chooser)
                    }
                    promise.resolve(name)
                } catch (notFound: ActivityNotFoundException) {
                    promise.reject(
                        "E_PHOTO_NATIVE",
                        "No app on this device can share a photo",
                        notFound
                    )
                } catch (e: Exception) {
                    promise.reject("E_PHOTO_NATIVE", "Could not open the share sheet: ${e.message}", e)
                }
            }
        } catch (e: Exception) {
            promise.reject("E_PHOTO_NATIVE", "Could not prepare the photo for sharing: ${e.message}", e)
        }
    }
}
