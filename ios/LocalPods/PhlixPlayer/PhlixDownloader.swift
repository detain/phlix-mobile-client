// ios/LocalPods/PhlixPlayer/PhlixDownloader.swift
//
// UNTESTED-in-CI: no device/simulator build runs in this environment. The JS
// layer (src/services/DownloadService.ts) falls back to a simulated downloader
// when this native module is absent, so the app stays functional without it.
//
// Method signatures, event names and payload keys are kept IDENTICAL to the
// Android module (android/.../download/PhlixDownloaderModule.kt) and the TS
// interface (src/native/types.ts: PhlixDownloaderInterface + DOWNLOAD_EVENTS).
import Foundation
import React

@objc(PhlixDownloader)
class PhlixDownloader: RCTEventEmitter, URLSessionDownloadDelegate {

    // Event names — MUST match DOWNLOAD_EVENTS in src/native/types.ts.
    private static let kProgress = "PhlixDownloadProgress"
    private static let kComplete = "PhlixDownloadComplete"
    private static let kError = "PhlixDownloadError"
    private static let kPaused = "PhlixDownloadPaused"

    // phlix-mobile-native-017: iOS PROGRESS throttle watermark, mirroring
    // Android's PROGRESS_THROTTLE_BYTES (PhlixDownloaderModule.kt:39).
    // didWriteData fires at byte-scale cadence; without this watermark every
    // callback crosses the bridge into handleNativeProgress → store update →
    // re-render, and the two platforms' JS event loads stay incomparable.
    private static let progressThrottleBytes: Int64 = 512 * 1024

    // r1 INFO-2 (disclosed, zero behavior change): the RN observation flag.
    // startObserving/stopObserving write it on the RN module queue while
    // emit() reads it on `sessionQueue`. The race is benign by React
    // Native's own contract — RCTEventEmitter's reference implementations
    // use exactly this shape; an aligned Bool on arm64 never tears, and the
    // worst transient is one dropped or one spurious event during an
    // observe-toggle (RN's listener bookkeeping absorbs the latter).
    // Hopping these two one-line overrides onto sessionQueue would serialize
    // event plumbing behind multi-second download operations for no
    // correctness gain. The five task dictionaries — the real crash surface
    // (phlix-mobile-native-005) — remain confined to sessionQueue above.
    // Revisit only when this class moves behind an actor wrapper.
    private var hasListeners = false

    // MARK: - Serialized task state (phlix-mobile-native-005)
    //
    // The dictionaries below are plain Swift CoW collections; mutating them
    // from the RN method queue while the URLSession delegate queue mutates
    // the same instances is a genuine data race (crash / lost entries under
    // Swift exclusivity — Android's side is safe by construction behind a
    // ConcurrentHashMap, PhlixDownloaderModule.kt:44). They are now owned
    // EXCLUSIVELY by `sessionQueue`:
    //   * the URLSession is built with `delegateQueue: sessionQueue`, so
    //     every delegate callback (didWriteData / didFinishDownloadingTo /
    //     didCompleteWithError) AND every cancel(byProducingResumeData:)
    //     completion handler is delivered there by Foundation contract; and
    //   * every exported RN method hops its entire body onto sessionQueue
    //     before touching a dictionary.
    // maxConcurrentOperationCount = 1 keeps that queue serial, so no two
    // writers ever overlap. Static proof of the invariant is the file itself:
    // every subscript site lives inside a delegate method or an addOperation
    // block — never on the RN module queue.
    private let sessionQueue: OperationQueue = {
        let queue = OperationQueue()
        queue.name = "com.phlix.mobile.downloader.session"
        queue.maxConcurrentOperationCount = 1
        return queue
    }()

    // taskId -> in-flight download task. (sessionQueue-owned)
    private var tasks: [String: URLSessionDownloadTask] = [:]
    // taskId -> final on-disk destination path. (sessionQueue-owned)
    private var destinations: [String: String] = [:]
    // taskId -> resume data captured on pause/cancel-with-resume. (sessionQueue-owned)
    private var resumeData: [String: Data] = [:]
    // Reverse lookup: URLSessionTask.taskIdentifier -> our taskId. (sessionQueue-owned)
    private var identifierToTaskId: [Int: String] = [:]
    // taskId -> totalBytesWritten carried by the last emitted PROGRESS event;
    // fresh/absent entry means "next emit may fire from 0". (sessionQueue-owned)
    private var lastProgressBytes: [String: Int64] = [:]

    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.background(
            withIdentifier: "com.phlix.mobile.downloader"
        )
        config.isDiscretionary = false
        config.sessionSendsLaunchEvents = true
        // phlix-mobile-native-005: a serial delegate queue we own, so delegate
        // callbacks and method-queue hops are mutually serialized.
        return URLSession(configuration: config, delegate: self, delegateQueue: sessionQueue)
    }()

    override static func requiresMainQueueSetup() -> Bool {
        return false
    }

    override func supportedEvents() -> [String]! {
        return [
            PhlixDownloader.kProgress,
            PhlixDownloader.kComplete,
            PhlixDownloader.kError,
            PhlixDownloader.kPaused,
        ]
    }

    override func startObserving() { hasListeners = true }
    override func stopObserving() { hasListeners = false }

    /// Raw search-path Documents root — the exact value `constantsToExport`
    /// publishes to JS as `documentsPath`. Shared by the constant and the
    /// containment guard below so the two can never drift apart.
    private func documentsRootRaw() -> String {
        return NSSearchPathForDirectoriesInDomains(.documentDirectory, .userDomainMask, true).first ?? ""
    }

    override func constantsToExport() -> [AnyHashable: Any]! {
        return ["documentsPath": documentsRootRaw()]
    }

    /// phlix-mobile-native-036 — bridge-level path containment. Canonicalizes
    /// the JS-supplied bridge path and returns it only when it
    /// resolves under documents root
    /// (the `documentsPath` constant `constantsToExport` publishes); nil
    /// fail-closes, including the root itself and an absent/empty root. Root
    /// and candidate run through the SAME normalization —
    /// `standardizedFileURL` (lexical `..`/`.`) then
    /// `resolvingSymlinksInPath` — so traversal and symlink redirection
    /// cannot fall between the two sides of the prefix test. JS already
    /// sanitizes its honest write paths (DownloadService.getLocalPath + the
    /// downloadStore restore gate); this is the SECOND layer at the bridge:
    /// without it, exploited or supply-chained in-app JS gains arbitrary
    /// write/delete anywhere in the app sandbox through the filesystem entry
    /// points below.
    private func containedDestination(_ localPath: String) -> String? {
        let rootRaw = documentsRootRaw()
        guard !rootRaw.isEmpty, !localPath.isEmpty else { return nil }
        let root = URL(fileURLWithPath: rootRaw).standardizedFileURL.resolvingSymlinksInPath().path
        let candidate = URL(fileURLWithPath: localPath).standardizedFileURL.resolvingSymlinksInPath().path
        // URL.path carries no trailing slash, so `root + "/"` is the strict
        // "under, not equal" prefix.
        return candidate.hasPrefix(root + "/") ? candidate : nil
    }

    private func emit(_ name: String, _ body: [String: Any]) {
        guard hasListeners else { return }
        sendEvent(withName: name, body: body)
    }

    // MARK: - Exported methods (5-arg startDownload, mirrors TS interface)
    //
    // phlix-mobile-native-005: each exported method body runs entirely on
    // `sessionQueue` (see the serialized-state header). RN delivers method
    // calls on the module queue even with requiresMainQueueSetup=false, so
    // the hop is what keeps the dictionary accesses race-free.

    @objc(startDownload:url:localPath:resumeOffset:totalBytesHint:)
    func startDownload(
        _ taskId: String,
        url: String,
        localPath: String,
        resumeOffset: NSNumber,
        totalBytesHint: NSNumber
    ) {
        sessionQueue.addOperation { [weak self] in
            self?.startDownloadOnQueue(
                taskId,
                url: url,
                localPath: localPath,
                resumeOffset: resumeOffset,
                totalBytesHint: totalBytesHint
            )
        }
    }

    private func startDownloadOnQueue(
        _ taskId: String,
        url: String,
        localPath: String,
        resumeOffset: NSNumber,
        totalBytesHint: NSNumber
    ) {
        // phlix-mobile-native-036: contain the destination BEFORE any
        // registration — a refusal rides the existing kError contract (JS
        // handleNativeError marks the task failed) and leaves no task or
        // destination bookkeeping behind. The raw `localPath` stays stored
        // for the kComplete echo (JS restore-gate equality law); the move
        // leg re-checks containment at write time below.
        guard containedDestination(localPath) != nil else {
            emit(PhlixDownloader.kError, [
                "taskId": taskId,
                "error": "Download rejected: path does not resolve under documents root",
            ])
            return
        }
        destinations[taskId] = localPath

        let task: URLSessionDownloadTask
        if let data = resumeData[taskId] {
            // Resume from previously captured resume data (preferred).
            // TODO(E4-native, UNTESTED-in-CI): resumeData embeds the ORIGINAL signed
            // URL, which may have expired after a long pause (-> 403). Android avoids
            // this by re-fetching the fresh signed URL + a Range header from the
            // offset. iOS should do the same (discard resumeData, start a ranged
            // request with `url`) when the embedded URL is stale.
            task = session.downloadTask(withResumeData: data)
            resumeData[taskId] = nil
        } else {
            guard let parsed = URL(string: url) else {
                emit(PhlixDownloader.kError, ["taskId": taskId, "error": "Invalid URL"])
                return
            }
            task = session.downloadTask(with: parsed)
        }

        tasks[taskId] = task
        identifierToTaskId[task.taskIdentifier] = taskId
        // phlix-mobile-native-017: seed the watermark to "no emit yet" on
        // every new native task, so the first ≥512KiB callback after a
        // (re)start always re-observes progress. The alternative reading of
        // the 4th argument `resumeOffset` as a cumulative counter seed is
        // deliberately not taken: Foundation does not document whether a
        // resumed task's totalBytesWritten continues from the previous
        // segment, and a stale-high seed could freeze PROGRESS emission when
        // the counter restarts per-task (the current every-callback behavior
        // already treats the value as per-task absolute — see the kPaused
        // echo below). `totalBytesHint`/`resumeOffset` stay ignored (E4-native
        // TODO above is their owner).
        lastProgressBytes[taskId] = nil
        task.resume()
    }

    @objc(pauseDownload:)
    func pauseDownload(_ taskId: String) {
        sessionQueue.addOperation { [weak self] in
            guard let self = self, let task = self.tasks[taskId] else { return }
            // Foundation delivers this completion handler on the session's
            // delegate queue — `self`'s sessionQueue — before the matching
            // didCompleteWithError callback below.
            task.cancel(byProducingResumeData: { [weak self] data in
                guard let self = self else { return }
                if let data = data {
                    self.resumeData[taskId] = data
                }
                let downloaded = task.countOfBytesReceived
                self.tasks[taskId] = nil
                // phlix-mobile-native-005: the pause completion arm used to
                // leave `identifierToTaskId` populated — didCompleteWithError
                // early-returns whenever resume data was captured, so the
                // reverse-map entry leaked on every pause (and, when resume
                // data capture failed, a plain NSURLErrorCancelled reached the
                // error arm instead). Dropping the entry here makes the
                // delegate lookup the single suppression point for the whole
                // pause path.
                self.identifierToTaskId[task.taskIdentifier] = nil
                self.lastProgressBytes[taskId] = nil
                self.emit(PhlixDownloader.kPaused, [
                    "taskId": taskId,
                    "downloadedBytes": downloaded,
                ])
            })
        }
    }

    @objc(resumeDownload:)
    func resumeDownload(_ taskId: String) {
        sessionQueue.addOperation { [weak self] in
            guard let self = self else { return }
            // Resume reuses the captured resume data; the JS layer re-issues
            // startDownload, but support a direct resume too.
            guard let data = self.resumeData[taskId] else { return }
            let task = self.session.downloadTask(withResumeData: data)
            self.resumeData[taskId] = nil
            self.tasks[taskId] = task
            self.identifierToTaskId[task.taskIdentifier] = taskId
            // phlix-mobile-native-017: same fresh-task watermark seed law as
            // startDownloadOnQueue above.
            self.lastProgressBytes[taskId] = nil
            task.resume()
        }
    }

    @objc(cancelDownload:)
    func cancelDownload(_ taskId: String) {
        sessionQueue.addOperation { [weak self] in
            guard let self = self else { return }
            if let task = self.tasks[taskId] {
                task.cancel()
                self.identifierToTaskId[task.taskIdentifier] = nil
            }
            self.tasks[taskId] = nil
            self.resumeData[taskId] = nil
            self.destinations[taskId] = nil
            self.lastProgressBytes[taskId] = nil
        }
    }

    @objc(deleteFile:resolver:rejecter:)
    func deleteFile(
        _ localPath: String,
        resolver resolve: RCTPromiseResolveBlock,
        rejecter reject: RCTPromiseRejectBlock
    ) {
        // phlix-mobile-native-036: contain before touching the filesystem;
        // JS deleteDownload swallows this rejection and prunes the store
        // entry — correct, since no honest download lives outside the
        // documents root. The removal runs on the canonical path.
        // This method touches none of the serialized dictionaries, so it
        // keeps running on the module queue.
        guard let contained = containedDestination(localPath) else {
            reject("path_not_allowed", "Delete rejected: path does not resolve under documents root", nil)
            return
        }
        let fm = FileManager.default
        if fm.fileExists(atPath: contained) {
            do {
                try fm.removeItem(atPath: contained)
            } catch {
                reject("delete_failed", error.localizedDescription, error)
                return
            }
        }
        resolve(true)
    }

    // MARK: - URLSessionDownloadDelegate
    //
    // Every callback below runs on `sessionQueue` (delegateQueue passed at
    // session construction), which is why they may touch the dictionaries
    // directly.

    func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didWriteData bytesWritten: Int64,
        totalBytesWritten: Int64,
        totalBytesExpectedToWrite: Int64
    ) {
        guard let taskId = identifierToTaskId[downloadTask.taskIdentifier] else { return }
        // phlix-mobile-native-017: Android-parity watermark — emit only when
        // at least 512KiB have arrived since the last PROGRESS. The final
        // absolute count always reaches JS through the completion emit in
        // didFinishDownloadingTo below, so a throttled tail never strands the
        // store short of the true byte count (same law as Android's
        // post-loop final EVENT_PROGRESS).
        let watermark = lastProgressBytes[taskId] ?? 0
        guard totalBytesWritten - watermark >= PhlixDownloader.progressThrottleBytes else { return }
        lastProgressBytes[taskId] = totalBytesWritten
        emit(PhlixDownloader.kProgress, [
            "taskId": taskId,
            "downloadedBytes": totalBytesWritten,
            "totalBytes": max(0, totalBytesExpectedToWrite),
        ])
    }

    func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didFinishDownloadingTo location: URL
    ) {
        guard let taskId = identifierToTaskId[downloadTask.taskIdentifier] else { return }
        // phlix-mobile-native-036: the stored destination is re-contained at
        // the moment of the move (never trusted across the register→write
        // gap); the old `?? location.path` fallback would have written onto
        // the temp location itself — outside documents root — so a missing
        // entry is now a clean refusal with bookkeeping torn down. kComplete
        // still echoes JS's original string, preserving the restore-gate
        // equality law (downloadStore.isContainedLocalPath).
        guard let dest = destinations[taskId],
              let contained = containedDestination(dest) else {
            cleanup(taskId: taskId, identifier: downloadTask.taskIdentifier)
            emit(PhlixDownloader.kError, [
                "taskId": taskId,
                "error": "Download rejected: path does not resolve under documents root",
            ])
            return
        }
        let fm = FileManager.default
        do {
            try? fm.removeItem(atPath: contained)
            try fm.moveItem(at: location, to: URL(fileURLWithPath: contained))
        } catch {
            // r1 INFO-1: tear the bookkeeping down BEFORE the kError return.
            // The dest-guard arm above already cleans first; without this the
            // failed-move path leaked tasks/destinations/identifierToTaskId/
            // lastProgressBytes entries per failure (resumeData is irrelevant
            // here — consumed at registration). No kProgress/kComplete on this
            // path: nothing landed at the destination.
            cleanup(taskId: taskId, identifier: downloadTask.taskIdentifier)
            emit(PhlixDownloader.kError, ["taskId": taskId, "error": error.localizedDescription])
            return
        }
        // phlix-mobile-native-017: final PROGRESS emit carrying the absolute
        // byte count before kComplete, mirroring Android's unconditional
        // post-loop emit — guarantees JS sees the true total even when the
        // last ≤512KiB stretch was throttled. Read before cleanup tears down
        // the maps; cleanup only drops bookkeeping afterwards.
        let finalBytes = downloadTask.countOfBytesReceived
        let expectedBytes = max(0, downloadTask.countOfBytesExpectedToReceive)
        emit(PhlixDownloader.kProgress, [
            "taskId": taskId,
            "downloadedBytes": finalBytes,
            "totalBytes": expectedBytes,
        ])
        cleanup(taskId: taskId, identifier: downloadTask.taskIdentifier)
        emit(PhlixDownloader.kComplete, ["taskId": taskId, "localPath": dest])
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        didCompleteWithError error: Error?
    ) {
        guard let taskId = identifierToTaskId[task.taskIdentifier] else { return }
        if let error = error {
            // A user-initiated cancel(byProducingResumeData:) surfaces here
            // too; the pause arm above already dropped the identifier mapping,
            // so a pause never reaches this lookup. The resumeData check
            // remains as a belt for any other cancel-with-resume producer.
            let nsError = error as NSError
            if nsError.code == NSURLErrorCancelled && resumeData[taskId] != nil {
                return
            }
            cleanup(taskId: taskId, identifier: task.taskIdentifier)
            emit(PhlixDownloader.kError, ["taskId": taskId, "error": error.localizedDescription])
        }
    }

    private func cleanup(taskId: String, identifier: Int) {
        tasks[taskId] = nil
        destinations[taskId] = nil
        identifierToTaskId[identifier] = nil
        lastProgressBytes[taskId] = nil
    }
}
