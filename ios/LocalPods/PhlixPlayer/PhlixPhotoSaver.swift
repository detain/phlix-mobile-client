// ios/LocalPods/PhlixPlayer/PhlixPhotoSaver.swift
//
// S-monce-026 (finding mobile-once-027): save-to-gallery and system share —
// the iOS twin of android/.../photos/PhlixPhotoSaverModule.kt.
//
// Method name + arg order MUST match PhlixPhotoSaver.m, the Android module
// and src/native/types.ts (PhlixPhotoSaverInterface).
//
// Save: URLSession downloads the server's SIGNED full_url (token embedded —
// no auth header) and PHPhotoLibrary.performChanges writes it into the
// photo library under the add-only authorization (iOS 14+), so the app
// never asks for read access to the user's library. A denial rejects with
// E_PHOTO_PERM and the JS layer surfaces it as the settings hint.
//
// Share: the fetched bytes land in a temp file and UIActivityViewController
// presents it from the foreground scene's key window root view controller —
// the same scene-anchor idiom as PhlixWebAuthn (never the deprecated
// UIApplication.shared.windows).
//
// CI venue: the Build iOS job compiles this (xcodebuild simulator); no
// device run in this environment.
import Foundation
import Photos
import React
import UIKit

@objc(PhlixPhotoSaver)
class PhlixPhotoSaver: NSObject {

    // Plain RCT_EXTERN_MODULE export (not a view manager) — same idiom as
    // PhlixRandom / PhlixWebAuthn in this pod.
    @objc static func requiresMainQueueSetup() -> Bool {
        return false
    }

    private static let maxBytes: Int64 = 64 * 1024 * 1024

    // MARK: - URL + name guards (mirror the Android arms)

    private static func validatedURL(_ raw: String) -> URL? {
        guard raw.hasPrefix("http://") || raw.hasPrefix("https://") else {
            return nil
        }
        return URL(string: raw)
    }

    private static func safeName(_ raw: String) -> String {
        let allowed = CharacterSet(charactersIn:
            "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._ -")
        var cleaned = String(raw.unicodeScalars.map {
            allowed.contains($0) ? Character($0) : "_"
        }).trimmingCharacters(in: CharacterSet(charactersIn: " ."))
        if cleaned.isEmpty {
            cleaned = "phlix-photo.jpg"
        }
        return cleaned
    }

    private static func mimeType(for name: String) -> String {
        let ext = (name as NSString).pathExtension.lowercased()
        switch ext {
        case "png": return "image/png"
        case "webp": return "image/webp"
        case "gif": return "image/gif"
        case "heic", "heif": return "image/heic"
        case "bmp": return "image/bmp"
        default: return "image/jpeg"
        }
    }

    // MARK: - Fetch

    /// Blocking download on the module thread (ReactMethod bodies are not
    /// the main thread, so this is the documented usage). Completes via the
    /// semaphore around URLSession's async task.
    private static func fetchBytes(_ url: URL) throws -> Data {
        var outData: Data?
        var outError: Error?
        let semaphore = DispatchSemaphore(value: 0)
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 60
        let task = URLSession(configuration: config).dataTask(with: url) { data, response, error in
            if let error = error {
                outError = error
            } else if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
                outError = NSError(domain: "PhlixPhotoSaver", code: http.statusCode,
                                   userInfo: [NSLocalizedDescriptionKey: "HTTP \(http.statusCode)"])
            } else if let data = data {
                if Int64(data.count) > maxBytes {
                    outError = NSError(domain: "PhlixPhotoSaver", code: -1,
                                       userInfo: [NSLocalizedDescriptionKey: "photo too large (\(data.count) bytes)"])
                } else {
                    outData = data
                }
            } else {
                outError = NSError(domain: "PhlixPhotoSaver", code: -2,
                                   userInfo: [NSLocalizedDescriptionKey: "empty body"])
            }
            semaphore.signal()
        }
        task.resume()
        semaphore.wait()
        if let outError = outError {
            throw outError
        }
        guard let outData = outData else {
            throw NSError(domain: "PhlixPhotoSaver", code: -3,
                          userInfo: [NSLocalizedDescriptionKey: "no data"])
        }
        return outData
    }

    // MARK: - savePhoto

    @objc(savePhoto:fileName:resolver:rejecter:)
    func savePhoto(_ url: NSString,
                   fileName: NSString,
                   resolver resolve: @escaping RCTPromiseResolveBlock,
                   rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let photoURL = Self.validatedURL(url as String) else {
            reject("E_PHOTO_ARGS", "savePhoto requires an absolute http(s) URL", nil)
            return
        }
        let name = Self.safeName(fileName as String)

        // Add-only authorization first: PHPhotoLibrary refuses a write
        // without it, and asking up front means the denial path is a clean
        // E_PHOTO_PERM instead of an opaque performChanges failure.
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            switch status {
            case .denied, .restricted:
                reject("E_PHOTO_PERM",
                       "Photo library access is denied — allow it in Settings > Phlix > Photos.", nil)
            case .notDetermined:
                // Cannot happen after requestAuthorization, but stay honest.
                reject("E_PHOTO_PERM", "Photo library access was not granted.", nil)
            default:
                // .authorized / .limited both permit an add-only write.
                DispatchQueue.global(qos: .userInitiated).async {
                    do {
                        let data = try Self.fetchBytes(photoURL)
                        Self.writeToLibrary(data: data, name: name, resolve: resolve, reject: reject)
                    } catch {
                        reject("E_PHOTO_NATIVE", "Could not save the photo: \(error.localizedDescription)", error)
                    }
                }
            }
        }
    }

    private static func writeToLibrary(
        data: Data,
        name: String,
        resolve: @escaping RCTPromiseResolveBlock,
        reject: @escaping RCTPromiseRejectBlock
    ) {
        let store = PHPhotoLibrary.shared()
        store.performChanges({
            let request = PHAssetCreationRequest.forAsset()
            request.addResource(with: .photo, data: data, options: nil)
        }, completionHandler: { success, error in
            if !success || error != nil {
                reject("E_PHOTO_NATIVE",
                       "Photo library refused the save: \(error?.localizedDescription ?? "unknown")", error)
                return
            }
            resolve(name)
        })
    }

    // MARK: - sharePhoto

    @objc(sharePhoto:fileName:resolver:rejecter:)
    func sharePhoto(_ url: NSString,
                    fileName: NSString,
                    resolver resolve: @escaping RCTPromiseResolveBlock,
                    rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let photoURL = Self.validatedURL(url as String) else {
            reject("E_PHOTO_ARGS", "sharePhoto requires an absolute http(s) URL", nil)
            return
        }
        let name = Self.safeName(fileName as String)

        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let data = try Self.fetchBytes(photoURL)
                let tempDir = FileManager.default.temporaryDirectory
                    .appendingPathComponent("phlix-share", isDirectory: true)
                try FileManager.default.createDirectory(at: tempDir,
                                                        withIntermediateDirectories: true)
                let fileURL = tempDir.appendingPathComponent(name)
                try data.write(to: fileURL)

                DispatchQueue.main.async {
                    guard let anchor = Self.currentKeyWindowRoot() else {
                        reject("E_PHOTO_NATIVE",
                               "No foreground window is available to present the share sheet", nil)
                        return
                    }
                    let activity = UIActivityViewController(activityItems: [fileURL],
                                                           applicationActivities: nil)
                    // The completion UI is modal on the current window; on
                    // iPad the popover needs an anchor source, and presenting
                    // without one is a crash class — pin it to the key window.
                    activity.popoverPresentationController?.sourceView = anchor.view
                    activity.popoverPresentationController?.sourceRect = anchor.view.bounds
                    anchor.present(activity, animated: true) {
                        resolve(name)
                    }
                }
            } catch {
                reject("E_PHOTO_NATIVE",
                       "Could not prepare the photo for sharing: \(error.localizedDescription)", error)
            }
        }
    }

    /// The foreground-active window scene's key window root controller,
    /// falling back to any window of that scene while the key window is
    /// mid-transition; nil when there is no foreground window scene at all
    /// (the caller must REFUSE rather than fabricate an off-screen anchor).
    /// Same law as PhlixWebAuthn.currentPresentationAnchor — `UIApplication
    /// .shared.windows` is deprecated since iOS 15.
    private static func currentKeyWindowRoot() -> UIViewController? {
        guard let scene = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive })
        else {
            return nil
        }
        let window = scene.windows.first { $0.isKeyWindow } ?? scene.windows.first
        return window?.rootViewController
    }
}
