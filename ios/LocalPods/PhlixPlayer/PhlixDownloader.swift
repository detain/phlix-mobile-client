// ios/LocalPods/PhlixPlayer/PhlixDownloader.swift
//
// UNTESTED-in-CI: no device/simulator build runs in this environment. When
// this native module is absent, the JS layer (src/services/DownloadService.ts)
// fails the download LOUDLY with the named missing-module reason — MW-027
// removed the old simulated-downloader fallback, so no build fakes a
// completed offline file.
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

    // phlix-mobile-native-006: The background-session identifier must be one
    // stable string — iOS names it in the
    // application(_:handleEventsForBackgroundURLSession:completionHandler:)
    // relaunch call, and re-adopting finished tasks after a relaunch means
    // rebuilding a session with EXACTLY this identifier. Both the lazy
    // `session` below and the AppDelegate trampoline are bound to this const.
    static let sessionIdentifier = "com.phlix.mobile.downloader"

    // phlix-mobile-native-017: iOS PROGRESS throttle watermark, mirroring
    // Android's PROGRESS_THROTTLE_BYTES (PhlixDownloaderModule.kt:39).
    // didWriteData fires at byte-scale cadence; without this watermark every
    // callback crosses the bridge into handleNativeProgress → store update →
    // re-render, and the two platforms' JS event loads stay incomparable.
    private static let progressThrottleBytes: Int64 = 512 * 1024

    // S-mnative-013: the TIME leg of the dual watermark, Android twin of
    // PROGRESS_THROTTLE_MS (PhlixDownloadWorker.kt). A PROGRESS frame needs
    // >=512KiB (above) AND >=250ms since the last emit — measured on
    // ProcessInfo.processInfo.systemUptime, monotonic since boot, so a
    // wall-clock jump can never freeze or flood the bridge. A 20MB/s stream
    // crosses the bridge near 4 events/s per task instead of ~38.
    private static let progressThrottleMs: Int64 = 250

    // r1 INFO-2 (disclosed, zero behavior change): the RN observation flag.
    // startObserving/stopObserving write it on the RN module queue while
    // emit() reads it on `sessionQueue`. The race is benign by React
    // Native's own contract — RCTEventEmitter's reference implementations
    // use exactly this shape; an aligned Bool on arm64 never tears, and the
    // worst transient is one dropped or one spurious event during an
    // observe-toggle (RN's listener bookkeeping absorbs the latter).
    // Hopping these two one-line overrides onto sessionQueue would serialize
    // event plumbing behind multi-second download operations for no
    // correctness gain. The six task dictionaries — the real crash surface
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
    // phlix-mobile-native-007: a resume token must carry WHICH request minted
    // it and how many bytes were actually in hand when Foundation produced the
    // data. The URL path (the signed query legitimately rotates per mint) plus
    // the captured byte count are what startDownloadOnQueue audits against
    // what JS supplies fresh — the check that closes the "replay the embedded,
    // possibly expired signed URL → 403" vector. (sessionQueue-owned)
    private struct ResumeToken {
        let data: Data
        let urlPath: String
        let capturedBytes: Int64
        // S-mnative-003 (finding mobile-native-003): whether the minting
        // request was an http(s) one (the scheme lowercasing lives in
        // isHTTPURL). resumeData embeds the ORIGINAL request, so honoring a
        // token means honoring that request — a token not minted by http(s)
        // is refused by BOTH consumers: the startDownloadOnQueue audit and
        // the direct resumeDownload arm.
        let isHTTP: Bool
    }
    private var resumeTokens: [String: ResumeToken] = [:]
    // Reverse lookup: URLSessionTask.taskIdentifier -> our taskId. (sessionQueue-owned)
    private var identifierToTaskId: [Int: String] = [:]
    // taskId -> totalBytesWritten carried by the last emitted PROGRESS event;
    // fresh/absent entry means "next emit may fire from 0". (sessionQueue-owned)
    private var lastProgressBytes: [String: Int64] = [:]
    // taskId -> systemUptime-ms stamp of the last emitted PROGRESS event;
    // fresh/absent entry means the time leg is OPEN (seed 0 — the first
    // emit after a (re)start rides the byte leg alone, the same open-leg
    // law as lastProgressBytes). (sessionQueue-owned, S-mnative-013)
    private var lastProgressAtMs: [String: Int64] = [:]

    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.background(
            withIdentifier: PhlixDownloader.sessionIdentifier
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

    // MARK: - Background-session relaunch (phlix-mobile-native-006)
    //
    // A background URLSession finishes tasks while the app is suspended or
    // terminated. iOS then RELAUNCHES the app and calls
    // application(_:handleEventsForBackgroundURLSession:completionHandler:)
    // on the app delegate; the completion handler must be stored and fired
    // only after the delegate has drained the queued events — and the
    // delegate only sees those events once something rebuilds the session
    // under the same identifier. None of that was wired here: the handler
    // was never called, the state maps died with the process, and
    // didFinishDownloadingTo bailed on unknown task ids, silently dropping
    // completed files on every relaunch.
    //
    // AppDelegate cannot `import PhlixPlayer`: ios/Podfile opts into
    // `use_frameworks!` only when USE_FRAMEWORKS is set, so the default
    // release build links this pod as static libraries and no Swift module
    // exists to import. The link is therefore the ObjC runtime — AppDelegate
    // looks up this class and the selector below by STRING and invokes
    // through a C function pointer. That string pair is a cross-file
    // contract, pinned to byte-equality by
    // src/__tests__/sNative10BackgroundLaws.gate.test.ts.
    //
    // Locking note: this is relaunch HANDOFF state (the retained handler,
    // the published instance, the deferred adoption). It is written from
    // AppDelegate's queue and read from the bridge module queue, so it keeps
    // its own lock; the DOWNLOAD state maps stay sessionQueue-serial under
    // the phlix-mobile-native-005 law and are untouched by this lock.
    private static let handlerLock = NSLock()
    private static var backgroundCompletionHandlers: [String: () -> Void] = [:]
    private static var instance: PhlixDownloader?
    private static var pendingAdoption: (() -> Void)?

    @objc(handleBackgroundSessionEventsForIdentifier:completionHandler:)
    static func handleBackgroundSessionEvents(
        identifier: String,
        completionHandler: @escaping () -> Void
    ) {
        guard identifier == sessionIdentifier else {
            // A session we never built can never deliver here — flush now.
            // Leaving iOS waiting on a handler that will never fire only
            // degrades future relaunches.
            completionHandler()
            return
        }
        // Retain the relaunch completion handler — the stored-handler leg of
        // the finding. It fires from urlSessionDidFinishEvents below once
        // Foundation has drained this session's queued delegate callbacks.
        handlerLock.lock()
        backgroundCompletionHandlers[identifier] = completionHandler
        handlerLock.unlock()
        DispatchQueue.main.async {
            PhlixDownloader.adoptOrDefer()
        }
    }

    /// Adopt the background session now when the module exists; when the RN
    /// bridge has not created it yet (a relaunch runs AppDelegate before JS
    /// finishes booting, and bridge modules instantiate lazily), defer the
    /// request so `init` replays it. The retained handler waits either way —
    /// it flushes only when Foundation actually delivers the queued events.
    private static func adoptOrDefer() {
        handlerLock.lock()
        let module = instance
        if module == nil {
            pendingAdoption = PhlixDownloader.adoptOrDefer
        }
        handlerLock.unlock()
        module?.ensureBackgroundSessionAdopted()
    }

    /// Publish this module as the process delegate and run any adoption the
    /// AppDelegate trampoline deferred. RN instantiates legacy bridge modules
    /// (and their bridgeless interop wrappers) through alloc/init, so this
    /// override is what runs the moment JS first touches
    /// NativeModules.PhlixDownloader.
    override init() {
        super.init()
        PhlixDownloader.handlerLock.lock()
        PhlixDownloader.instance = self
        let adoption = PhlixDownloader.pendingAdoption
        PhlixDownloader.pendingAdoption = nil
        PhlixDownloader.handlerLock.unlock()
        adoption?()
    }

    /// Force the lazy session to materialize on the serial queue. Rebuilding
    /// a URLSession with the same background identifier makes Foundation
    /// re-adopt every task that completed while the process was dead; their
    /// delegate callbacks fire on sessionQueue — queued BEHIND this block, so
    /// the destinations ledger is merged before any of them can run.
    /// `_ = self.session` is the adoption: touching the lazy var is the
    /// rebuild.
    func ensureBackgroundSessionAdopted() {
        sessionQueue.addOperation { [weak self] in
            guard let self = self else { return }
            self.mergePersistedDestinations()
            _ = self.session
            self.rebuildTaskMaps()
        }
    }

    /// phlix-mobile-native-006 (S-native-10b): re-adopt IN-FLIGHT tasks, not
    /// just completed ones. The completion-handler re-adoption above makes
    /// FINISHED downloads deliver their files to a relaunched process, but a
    /// task still mid-transfer is invisible to the new process: `tasks` is
    /// empty, so pauseDownload/cancelDownload no-op at their `tasks[taskId]`
    /// guards and JS believes it controls a download it cannot touch.
    /// `getAllTasks` is Foundation's authoritative enumeration of a background
    /// session's live task set — it survives process death via the persisted
    /// session identifier — so every running/suspended task whose stamped
    /// taskDescription still anchors in the destinations ledger is republished
    /// into the maps. The completion handler runs OFF the delegate queue, so
    /// every map touch hops back onto the serial `sessionQueue`
    /// (phlix-mobile-005 law). The ledger anchor is load-bearing: a task
    /// cancelled before the death had its ledger entry pruned by cancel, so it
    /// can never be resurrected into `tasks`.
    private func rebuildTaskMaps() {
        session.getAllTasks { [weak self] foundationTasks in
            guard let self = self else { return }
            self.sessionQueue.addOperation {
                for task in foundationTasks {
                    guard task.state == .running || task.state == .suspended else { continue }
                    guard let taskId = task.taskDescription, !taskId.isEmpty else { continue }
                    guard self.destinations[taskId] != nil else { continue }
                    guard let downloadTask = task as? URLSessionDownloadTask else { continue }
                    // S-mnative-003: adopted tasks are re-audited, not
                    // trusted. A ledger row persisted by a pre-gate build
                    // can anchor a file:// (or any non-http(s)) request, and
                    // re-publishing such a task hands Foundation's relaunch
                    // stream a write into documents root. The ORIGINAL
                    // request's scheme and the stored destination's
                    // containment must both pass before the maps move.
                    guard self.isHTTPURL(downloadTask.originalRequest?.url) else { continue }
                    guard let dest = self.destinations[taskId],
                          self.containedDestination(dest) != nil else { continue }
                    self.tasks[taskId] = downloadTask
                    self.identifierToTaskId[task.taskIdentifier] = taskId
                    // Fresh-task watermark law (phlix-mobile-native-017): the
                    // counter restarts per adoption segment; the next PROGRESS
                    // fires once totalBytesWritten (per-task cumulative) clears
                    // 512KiB — the same anchor startDownloadOnQueue mints.
                    self.lastProgressBytes[taskId] = nil
                    self.lastProgressAtMs[taskId] = nil
                }
            }
        }
    }

    /// phlix-mobile-native-006 (S-native-10b): the single lookup shared by the
    /// progress and terminal-failure delegate callbacks. The reverse map is
    /// authoritative for in-process tasks; on a miss the task's own stamped
    /// taskDescription resolves the JS taskId — but ONLY while the destinations
    /// ledger still anchors it. Settled tasks (success cleanup, explicit
    /// cancel, failed pause) had their ledger entry pruned, so a late or
    /// relaunched callback for them returns nil here and stays silent exactly
    /// like the pre-relaunch map-only lookup did. This is the half of the
    /// relaunch fix that keeps a FAILED after-relaunch task from stranding its
    /// JS row in 'downloading' forever (the native-006 harm).
    private func resolveTaskId(for task: URLSessionTask) -> String? {
        if let taskId = identifierToTaskId[task.taskIdentifier] {
            return taskId
        }
        guard let described = task.taskDescription, !described.isEmpty else { return nil }
        if destinations[described] == nil {
            mergePersistedDestinations()
        }
        guard destinations[described] != nil else { return nil }
        identifierToTaskId[task.taskIdentifier] = described
        return described
    }

    /// URLSessionDelegate's "background session fully drained" marker: fire
    /// the handler AppDelegate retained so iOS knows it may re-suspend the
    /// process. The @objc exposure is required — Foundation dispatches this
    /// lifecycle callback through the ObjC runtime, and a bare Swift method
    /// would silently never run.
    // CI-sweep-1208 build cure (Build iOS Debug+Release, red since 3adaf5d
    // S-native-10): the selector must be the ObjC requirement name
    // URLSessionDidFinishEventsForBackgroundURLSession: (capital U). The
    // lowercase @objc(urlSessionDidFinish...) never matched
    // URLSessionDelegate's optional method, so Foundation logged
    // "does not implement" and the background completion handler could
    // never fire — iOS kept re-suspending the process mid-drain.
    @objc(URLSessionDidFinishEventsForBackgroundURLSession:)
    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        let identifier = session.configuration.identifier ?? ""
        PhlixDownloader.handlerLock.lock()
        let handler = PhlixDownloader.backgroundCompletionHandlers.removeValue(forKey: identifier)
        PhlixDownloader.handlerLock.unlock()
        DispatchQueue.main.async {
            handler?()
        }
    }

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

    /// S-mnative-003 (finding mobile-native-003): the http(s) scheme gate,
    /// mirroring Android's `toHttpUrlOrNull` double-gate (PhlixDownloaderModule.kt:
    /// an unparsable URL or a non-http(s) scheme is refused BEFORE any work is
    /// scheduled). Foundation would happily fetch file:// and other custom
    /// schemes, and the body would then be moved onto a contained documents
    /// path — so every URL that reaches a task-creation or token-honoring
    /// site must pass through here first.
    private func isHTTPURL(_ url: URL?) -> Bool {
        guard let scheme = url?.scheme?.lowercased() else { return false }
        return scheme == "http" || scheme == "https"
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
        persistDestinations()

        guard let parsed = URL(string: url), isHTTPURL(parsed) else {
            // S-mnative-003 (finding mobile-native-003): the http(s) scheme
            // gate joins the parse guard, mirroring Android's
            // toHttpUrlOrNull double-gate — a file:// (or any non-http(s))
            // URL is refused BEFORE any task is created. The fresh URL is
            // now load-bearing (token audit below), so an unparseable one is
            // a hard error EVEN when a token exists — replaying an embedded
            // stale request is exactly what phlix-mobile-native-007
            // condemns. Roll the just-made registration back so no orphan
            // destination lingers in map or ledger.
            destinations[taskId] = nil
            persistDestinations()
            emit(PhlixDownloader.kError, [
                "taskId": taskId,
                "error": "Download rejected: not a valid http(s) URL",
            ])
            return
        }

        let task: URLSessionDownloadTask
        // phlix-mobile-native-007: a resume token is a hint, not a right.
        // Foundation embeds the ORIGINAL request in it — the signed URL from
        // when the task started, which after a long pause is exactly the
        // expired URL that earns a 403 (Android dodges this by re-issuing a
        // fresh signed URL with a Range header, PhlixDownloaderModule.kt:119).
        // The token is honored ONLY for a continuation of the same request:
        // same URL path (the signed query legitimately rotates per mint) and
        // an offset claim that does not exceed the bytes actually captured at
        // pause. Any mismatch discards the token and re-streams the FRESH
        // supplied URL from zero — progress then honestly re-accumulates
        // instead of pretending earlier bytes carried over.
        if let token = resumeTokens[taskId] {
            resumeTokens[taskId] = nil
            // S-mnative-003: token.isHTTP is the third audit leg — a token
            // that was not minted by an http(s) request is discarded with
            // the rest, and the fresh (already scheme-gated) URL streams
            // from zero.
            if token.urlPath == parsed.path, resumeOffset.int64Value <= token.capturedBytes, token.isHTTP {
                task = session.downloadTask(withResumeData: token.data)
            } else {
                task = session.downloadTask(with: parsed)
            }
        } else {
            task = session.downloadTask(with: parsed)
        }
        // phlix-mobile-native-006: Foundation persists taskDescription for
        // background-session tasks, so after a relaunch — when the in-memory
        // reverse map is empty — didFinishDownloadingTo can still resolve the
        // JS taskId from the task itself instead of dropping the file.
        task.taskDescription = taskId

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
        // echo below). `totalBytesHint` stays a JS-side advisory;
        // `resumeOffset` now has its native consumer — the token-consistency
        // audit above (closing the E4-native TODO phlix-mobile-native-007).
        lastProgressBytes[taskId] = nil
        lastProgressAtMs[taskId] = nil
        task.resume()
    }

    @objc(pauseDownload:)
    func pauseDownload(_ taskId: String) {
        sessionQueue.addOperation { [weak self] in
            guard let self = self, let task = self.tasks[taskId] else { return }
            // phlix-mobile-native-007: read the token provenance BEFORE
            // cancelling — which URL minted it (path only; the signed query
            // rotates per mint) and how many bytes were truly in hand.
            // startDownloadOnQueue audits a later resume against exactly
            // these two facts.
            let urlPath = task.originalRequest?.url?.path ?? ""
            // S-mnative-003: WHICH scheme minted the request is part of the
            // token's provenance — the two token consumers (start audit and
            // direct resume) refuse a token that was never an http(s) leg.
            let tokenIsHTTP = isHTTPURL(task.originalRequest?.url)
            let capturedBytes = task.countOfBytesReceived
            // Foundation delivers this completion handler on the session's
            // delegate queue — `self`'s sessionQueue — before the matching
            // didCompleteWithError callback below.
            task.cancel(byProducingResumeData: { [weak self] data in
                guard let self = self else { return }
                let teardown = {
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
                    self.lastProgressAtMs[taskId] = nil
                }
                guard let data = data else {
                    // phlix-mobile-native-007: no token — the server does not
                    // accept byte ranges, the task had already finished, or
                    // Foundation refused to produce one. The old code emitted
                    // kPaused REGARDLESS, and JS faithfully persisted the lie:
                    // the store parked the task 'paused' with a resumeOffset
                    // nothing could consume. There is no resume path without a
                    // token, so this is not a pause: kPaused is SUPPRESSED and
                    // the honest arm rides kError, which lands in
                    // handleNativeError — the task fails visibly and returns to
                    // processQueue for a fresh start instead of haunting the
                    // store as permanently resumable.
                    teardown()
                    // S-native-10b: settle the destination too. The row is
                    // failing here, so its ledger anchor must die with it —
                    // otherwise Foundation's follow-up NSURLErrorCancelled
                    // callback would resolve through the (post-10b)
                    // ledger-anchored fallback and emit a SECOND kError,
                    // overwriting this honest message with a bare
                    // 'cancelled' string in the JS store.
                    self.destinations[taskId] = nil
                    self.persistDestinations()
                    self.emit(PhlixDownloader.kError, [
                        "taskId": taskId,
                        "error": "Pause produced no resume data — the download cannot be resumed and has failed; restart it",
                    ])
                    return
                }
                self.resumeTokens[taskId] = ResumeToken(
                    data: data,
                    urlPath: urlPath,
                    capturedBytes: capturedBytes,
                    isHTTP: tokenIsHTTP
                )
                teardown()
                self.emit(PhlixDownloader.kPaused, [
                    "taskId": taskId,
                    "downloadedBytes": capturedBytes,
                ])
            })
        }
    }

    @objc(resumeDownload:)
    func resumeDownload(_ taskId: String) {
        sessionQueue.addOperation { [weak self] in
            guard let self = self else { return }
            // Resume reuses the captured resume token; the JS layer re-issues
            // startDownload, but support a direct resume too. This arm has no
            // fresh URL to audit (unlike the startDownloadOnQueue
            // token-consistency path — phlix-mobile-native-007), but the
            // token's own provenance is still auditable: S-mnative-003
            // refuses a token that was not minted by an http(s) request
            // before honoring it.
            guard let token = self.resumeTokens[taskId] else { return }
            self.resumeTokens[taskId] = nil
            guard token.isHTTP else {
                // Not a resumable continuation. Settle the row honestly, the
                // same law as the pause no-token arm (S-native-10b): drop the
                // destination from map AND ledger BEFORE the kError, so
                // Foundation's follow-up callback can never double-emit over
                // it and a relaunch can never re-adopt the refused anchor.
                self.destinations[taskId] = nil
                self.persistDestinations()
                self.emit(PhlixDownloader.kError, [
                    "taskId": taskId,
                    "error": "Resume rejected: the stored request is not an http(s) download",
                ])
                return
            }
            let task = self.session.downloadTask(withResumeData: token.data)
            // phlix-mobile-native-006: same taskDescription stamp law as
            // startDownloadOnQueue — relaunch resolution must work for
            // resumed tasks too.
            task.taskDescription = taskId
            self.tasks[taskId] = task
            self.identifierToTaskId[task.taskIdentifier] = taskId
            // phlix-mobile-native-017: same fresh-task watermark seed law as
            // startDownloadOnQueue above.
            self.lastProgressBytes[taskId] = nil
            self.lastProgressAtMs[taskId] = nil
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
            self.resumeTokens[taskId] = nil
            self.destinations[taskId] = nil
            self.lastProgressBytes[taskId] = nil
            self.lastProgressAtMs[taskId] = nil
            // phlix-mobile-native-006: rewrite the persisted destinations
            // ledger without this entry — a cancelled task must never
            // resurrect from the ledger on a later relaunch and have its
            // (never-arriving) completion write onto a path JS believes is
            // free.
            self.persistDestinations()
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
        // S-native-10b: resolve through the ledger-anchored fallback so a
        // relaunched (or backfilled) task keeps reporting progress instead of
        // silently dropping every didWriteData on a reverse-map miss. The
        // fresh-adoption nil watermark below then re-anchors the 512KiB
        // throttle on the per-task cumulative byte count.
        guard let taskId = resolveTaskId(for: downloadTask) else { return }
        // phlix-mobile-native-017: Android-parity watermark — emit only when
        // at least 512KiB have arrived since the last PROGRESS. The final
        // absolute count always reaches JS through the completion emit in
        // didFinishDownloadingTo below, so a throttled tail never strands the
        // store short of the true byte count (same law as Android's
        // post-loop final EVENT_PROGRESS).
        let watermark = lastProgressBytes[taskId] ?? 0
        guard totalBytesWritten - watermark >= PhlixDownloader.progressThrottleBytes else { return }
        // S-mnative-013: the TIME leg of the dual watermark. A byte delta
        // that clears 512KiB but lands <250ms after the previous emit
        // WAITS: neither watermark moves, so the next callback re-offers
        // the (larger) delta against both legs and no progress is lost —
        // only its bridge crossing deferred. systemUptime is monotonic
        // since boot, so a wall-clock jump can never freeze or flood the
        // lane. Fresh/absent stamp seeds 0: the first emit after a
        // (re)start rides the byte leg alone — same open-leg law as the
        // byte watermark above (phlix-mobile-native-017).
        let nowMs = Int64(ProcessInfo.processInfo.systemUptime * 1000)
        guard nowMs - (lastProgressAtMs[taskId] ?? 0) >= PhlixDownloader.progressThrottleMs else { return }
        lastProgressBytes[taskId] = totalBytesWritten
        lastProgressAtMs[taskId] = nowMs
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
        // phlix-mobile-native-006: after a background relaunch the in-memory
        // reverse map is empty while Foundation re-delivers the completed task
        // — the old bare guard dropped the finished file on the floor. Resolve
        // through the stamped taskDescription (Foundation persists it across
        // relaunches) and backfill the mapping so cleanup below behaves
        // exactly like a pre-relaunch completion.
        let resolvedTaskId = identifierToTaskId[downloadTask.taskIdentifier] ?? downloadTask.taskDescription
        guard let taskId = resolvedTaskId, !taskId.isEmpty else { return }
        identifierToTaskId[downloadTask.taskIdentifier] = taskId
        // phlix-mobile-native-006: the destinations map is process-memory too;
        // pull the persisted ledger in when this taskId is unknown so a
        // relaunched process still knows where the file belongs.
        if destinations[taskId] == nil {
            mergePersistedDestinations()
        }
        guard let dest = destinations[taskId] else {
            cleanup(taskId: taskId, identifier: downloadTask.taskIdentifier)
            emit(PhlixDownloader.kError, [
                "taskId": taskId,
                "error": "Download completed but its destination is unknown — nothing was written",
            ])
            return
        }
        // phlix-mobile-native-036: the stored destination is re-contained at
        // the moment of the move (never trusted across the register→write
        // gap); the old `?? location.path` fallback would have written onto
        // the temp location itself — outside documents root — so a missing
        // entry is now a clean refusal with bookkeeping torn down. kComplete
        // still echoes JS's original string, preserving the restore-gate
        // equality law (downloadStore.isContainedLocalPath).
        guard let contained = containedDestination(dest) else {
            cleanup(taskId: taskId, identifier: downloadTask.taskIdentifier)
            emit(PhlixDownloader.kError, [
                "taskId": taskId,
                "error": "Download rejected: path does not resolve under documents root",
            ])
            return
        }
        // phlix-mobile-native-008: a 403/404 error page "finishes" a download
        // too — Foundation hands the body to this callback with no error and
        // the old code moved it onto the final path and reported kComplete
        // (the player then failed on a HTML page masquerading as media). Only
        // a 2xx response may pass: 206 is legitimately included because a
        // resumed task stitches into the same temp file (that is what
        // resumeData does), which is exactly why the size check below carries
        // the completeness proof. Any other status — or a response that is not
        // an HTTPURLResponse at all — is rejected; the temp location is left
        // for Foundation to discard and only bookkeeping is torn down.
        let status = (downloadTask.response as? HTTPURLResponse)?.statusCode
        guard let status = status, (200...299).contains(status) else {
            cleanup(taskId: taskId, identifier: downloadTask.taskIdentifier)
            emit(PhlixDownloader.kError, [
                "taskId": taskId,
                "error": "Download rejected: HTTP \(status ?? -1) — the response body was not written",
            ])
            return
        }
        // phlix-mobile-native-008 (size sanity): the body must be non-empty
        // and, when the server announced an expected length, exactly that
        // length — a truncated temp file must not masquerade as a complete
        // download. expected == 0 (no Content-Length) only relaxes equality,
        // not the non-empty law.
        let expected = max(0, downloadTask.countOfBytesExpectedToReceive)
        let attributes = try? FileManager.default.attributesOfItem(atPath: location.path)
        let size = (attributes?[.size] as? NSNumber)?.int64Value ?? -1
        guard size > 0, expected == 0 || size == expected else {
            cleanup(taskId: taskId, identifier: downloadTask.taskIdentifier)
            emit(PhlixDownloader.kError, [
                "taskId": taskId,
                "error": "Download rejected: completed file was \(max(0, size)) bytes, expected \(expected)",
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
        // phlix-mobile-native-034: re-downloadable media must not ride into
        // the user's iCloud backup (Documents ships by default, and these are
        // gigabyte-scale videos). Set AFTER the move — the resource value
        // lives on the file, so stamping the pre-move temp URL would be lost.
        // Best-effort by design: the file is complete and valid; a backup
        // attribute failure must never turn a success into kError.
        var resourceValues = URLResourceValues()
        resourceValues.isExcludedFromBackupKey = true
        try? URL(fileURLWithPath: contained).setResourceValues(resourceValues)
        // phlix-mobile-native-017: final PROGRESS emit carrying the absolute
        // byte count before kComplete, mirroring Android's unconditional
        // post-loop emit — guarantees JS sees the true total even when the
        // last ≤512KiB stretch was throttled. Read before cleanup tears down
        // the maps; cleanup only drops bookkeeping afterwards.
        let finalBytes = downloadTask.countOfBytesReceived
        emit(PhlixDownloader.kProgress, [
            "taskId": taskId,
            "downloadedBytes": finalBytes,
            "totalBytes": expected,
        ])
        cleanup(taskId: taskId, identifier: downloadTask.taskIdentifier)
        emit(PhlixDownloader.kComplete, ["taskId": taskId, "localPath": dest])
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        didCompleteWithError error: Error?
    ) {
        // S-native-10b: success delivery is didFinishDownloadingTo's job — a
        // nil error here means nothing and must return BEFORE any resolution,
        // so the post-success path never re-backfills the reverse map that
        // completion cleanup just pruned. The failure half is the one that
        // used to strand JS 'downloading' rows after a relaunch (native-006):
        // the old map-only lookup missed every re-adopted task, so the killed
        // process's failed download never emitted kError.
        guard let error = error else { return }
        guard let taskId = resolveTaskId(for: task) else { return }
        // A user-initiated cancel(byProducingResumeData:) surfaces here too;
        // the pause arm above already dropped the identifier mapping AND (with
        // a token minted) left the ledger anchor, so S-native-10b resolution
        // now reaches this line where the old map guard used to bail — the
        // resumeTokens belt is what suppresses that pause-cancel echo. A
        // deliberate cancel prunes the ledger entry, so resolveTaskId returns
        // nil for it and stays silent exactly as before.
        let nsError = error as NSError
        if nsError.code == NSURLErrorCancelled && resumeTokens[taskId] != nil {
            return
        }
        cleanup(taskId: taskId, identifier: task.taskIdentifier)
        emit(PhlixDownloader.kError, ["taskId": taskId, "error": error.localizedDescription])
    }

    // MARK: - Persisted destinations ledger (phlix-mobile-native-006)
    //
    // The destinations map is process-memory only; when iOS relaunches the app
    // to finish a background download, an entry that never gets rebuilt turns
    // a successfully downloaded file into a dropped one. A tiny JSON ledger
    // beside the map lets the relaunched process resolve completions. The
    // ledger stores the SAME raw JS strings the map does — containment is
    // re-checked by containedDestination on every use, so a tampered ledger
    // file gains nothing the map did not already allow. All calls run on
    // `sessionQueue` (register arms, cleanup, cancel, adoption) — never again
    // from the delegate queue.

    private func ledgerURL() -> URL? {
        return FileManager.default
            .urls(for: .applicationSupportDirectory, in: .userDomainMask)
            .first?
            .appendingPathComponent("PhlixPlayer", isDirectory: true)
            .appendingPathComponent("downloader-destinations.json")
    }

    /// Mirror the in-memory destinations map to disk. Best-effort by design:
    /// a write failure only costs relaunch resolution for tasks registered
    /// after the last successful write — it must never fail a live download.
    private func persistDestinations() {
        guard let url = ledgerURL() else { return }
        do {
            try FileManager.default.createDirectory(
                at: url.deletingLastPathComponent(),
                withIntermediateDirectories: true
            )
            let data = try JSONEncoder().encode(destinations)
            try data.write(to: url, options: .atomic)
            // Same law as the downloads themselves (phlix-mobile-native-034):
            // derived bookkeeping stays out of the iCloud backup.
            var resourceValues = URLResourceValues()
            resourceValues.isExcludedFromBackupKey = true
            try? url.setResourceValues(resourceValues)
        } catch {
            return
        }
    }

    /// Merge ledger entries the in-memory map does not already know. Called on
    /// session adoption and as a resolve-miss belt in didFinishDownloadingTo;
    /// live map entries always win (they are fresher than the last write).
    private func mergePersistedDestinations() {
        guard let url = ledgerURL(),
              let data = try? Data(contentsOf: url),
              let persisted = try? JSONDecoder().decode([String: String].self, from: data) else {
            return
        }
        for (taskId, path) in persisted where destinations[taskId] == nil {
            destinations[taskId] = path
        }
    }

    private func cleanup(taskId: String, identifier: Int) {
        tasks[taskId] = nil
        destinations[taskId] = nil
        identifierToTaskId[identifier] = nil
        lastProgressBytes[taskId] = nil
        lastProgressAtMs[taskId] = nil
        // phlix-mobile-native-006: the ledger mirrors the map — a settled
        // (completed or rejected) task must leave BOTH, or a relaunch would
        // re-adopt a destination for a task that no longer exists.
        persistDestinations()
    }
}
