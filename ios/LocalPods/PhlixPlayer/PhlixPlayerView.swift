// ios/LocalPods/PhlixPlayer/PhlixPlayerView.swift
import AVKit
import AVFoundation
import MediaPlayer
import React

@objc(PhlixPlayerView)
class PhlixPlayerView: RCTViewManager {
    override func view() -> UIView! {
        return PhlixPlayerViewWrapper()
    }

    override static func requiresMainQueueSetup() -> Bool {
        return true
    }

    // S-native-01 (finding mobile-native-001): the command surface. UI manager
    // commands arrive on the manager (with the view's reactTag prepended by
    // the bridge/interop layer), NOT on the view — the old @objc methods on
    // the wrapper were unreachable dead code. Resolve the live wrapper via the
    // UI manager's tag registry on the UI queue (RN core manager idiom).
    private func withPlayerView(_ reactTag: NSNumber, _ apply: @escaping (PhlixPlayerViewWrapper) -> Void) {
        guard let uiManager = bridge?.uiManager else { return }
        uiManager.addUIBlock { _, _ in
            guard let view = uiManager.view(forReactTag: reactTag) as? PhlixPlayerViewWrapper else { return }
            apply(view)
        }
    }

    @objc func play(_ reactTag: NSNumber) {
        withPlayerView(reactTag) { $0.play() }
    }

    @objc func pause(_ reactTag: NSNumber) {
        withPlayerView(reactTag) { $0.pause() }
    }

    @objc func seekTo(_ reactTag: NSNumber, position: Double) {
        withPlayerView(reactTag) { $0.seekTo(position) }
    }

    @objc func setVolume(_ reactTag: NSNumber, volume: Float) {
        withPlayerView(reactTag) { $0.volume = volume }
    }

    @objc func setMuted(_ reactTag: NSNumber, muted: Bool) {
        withPlayerView(reactTag) { $0.muted = muted }
    }

    // S-mobile-once-12 (finding mobile-once-012): playback-rate arm. The
    // bridge routes dispatchViewManagerCommand args positionally, so the
    // extern's `rate:` label names the arg slot without changing the
    // selector the JS side addresses (setPlaybackRate:rate:).
    @objc func setPlaybackRate(_ reactTag: NSNumber, rate: Double) {
        withPlayerView(reactTag) { $0.setPlaybackRate(rate) }
    }

    // S-mobile-once-10b (finding mobile-once-010): audio-rendition switch arm.
    // The bridge passes the track's per-type ordinal index positionally (see
    // the .m extern); the wrapper resolves it against the audible selection
    // group and stores it view-side (player-recreation law, S-mobile-once-12
    // precedent).
    @objc func setAudioTrack(_ reactTag: NSNumber, index: Double) {
        withPlayerView(reactTag) { $0.setAudioTrack(Int(index)) }
    }

    // S-mobile-once-55b (finding phlix-mobile-once-056): arms for the pair
    // S-mobile-once-55 staged. setBrightness takes a 0..1 number applied at
    // SCREEN level by the wrapper; setVideoGravity takes the AspectMode wire
    // string ('fit' | 'fill' | 'stretch') and is resolved view-side — an
    // unknown value fails soft, mirroring the out-of-range audio-ordinal law.
    @objc func setBrightness(_ reactTag: NSNumber, brightness: Double) {
        withPlayerView(reactTag) { $0.setBrightness(brightness) }
    }

    @objc func setVideoGravity(_ reactTag: NSNumber, gravity: String) {
        withPlayerView(reactTag) { $0.setVideoGravity(gravity) }
    }

    // S-mnative-015 (finding mobile-native-015): the now-playing arm. ONE
    // dictionary payload {title, artworkUri, canSkipNext, canSkipPrevious} — the
    // exact shape Android's receiveCommand "setNowPlaying" branch reads with
    // args.getMap(0), so the JS dispatch is platform-blind (the CROSS_PLATFORM
    // roster in src/native/types.ts). Unpacked here defensively — bridge input
    // is untrusted: a missing key is "" and a missing flag is false — then
    // applied to the live wrapper, which STORES it and re-posts the card (the
    // S-native-02 prop-order law: the payload can land before the item loads,
    // and loadVideo()'s claim publishes whatever is stored).
    @objc func setNowPlaying(_ reactTag: NSNumber, options: NSDictionary) {
        let title = options["title"] as? String ?? ""
        let artworkUri = options["artworkUri"] as? String ?? ""
        let canSkipNext = options["canSkipNext"] as? Bool ?? false
        let canSkipPrevious = options["canSkipPrevious"] as? Bool ?? false
        withPlayerView(reactTag) {
            $0.setNowPlaying(
                title: title,
                artworkUri: artworkUri,
                canSkipNext: canSkipNext,
                canSkipPrevious: canSkipPrevious
            )
        }
    }

    @objc func startPiP(_ reactTag: NSNumber) {
        withPlayerView(reactTag) { $0.startPiP() }
    }

    @objc func stopPiP(_ reactTag: NSNumber) {
        withPlayerView(reactTag) { $0.stopPiP() }
    }

    // S-native-04 (findings mobile-native-027/028): a deliberate omission —
    // this manager exports NO dispose:/teardown: command. Android's drop hook
    // is native-lifecycle-driven (onDropViewInstance in
    // PhlixPlayerViewManager.kt:123), the JS-visible command surface is pinned
    // 1:1 against the src/native manifest, and a command JS never dispatches
    // would be dead code of the mobile-native-001 class. The release path
    // here is the wrapper-side drop hook: removeFromSuperview() / teardown()
    // below.
}

/**
 * S-mnative-015 (findings mobile-native-015/017): what a remote command means.
 * The four the acceptance names (play / pause / next / prev) plus the
 * single-button play-pause toggle the Control Center, earbuds and CarPlay all
 * expose. play/pause/toggle drive the LIVE player and announce themselves
 * through the existing timeControlStatus handler; next/prev are REQUESTS
 * forwarded to JS (see PhlixPlayerViewWrapper.handleRemoteIntent).
 */
enum PhlixRemoteIntent {
    case play
    case pause
    case toggle
    case next
    case previous
}

/**
 * S-mnative-015 (finding mobile-native-015): the iOS Now Playing /
 * remote-control surface — the counterpart of Android's
 * PhlixMediaSessionService.kt.
 *
 * MPNowPlayingInfoCenter and MPRemoteCommandCenter are PROCESS singletons, so
 * the surface is CLAIMED, never assumed: exactly one live wrapper owns it (the
 * most recent load wins), every write is checked against that owner, and every
 * remote command routes to the owner alone. Without the claim, two mounted
 * players (the queue dock's PiP path, a src swap mid-teardown) would both write
 * one lock-screen card and both answer one headset button — the multi-owner
 * class Android sidesteps by exposing exactly one session per live player.
 *
 * The command roster is EXACTLY the acceptance's play/pause/next/prev (plus the
 * toggle the same buttons send). MPChangePlaybackPositionCommand — Control
 * Center's scrubber — is deliberately NOT armed: this estate's seek law
 * (S-mnative-016) pins the file-wide count of completion-handler seeks at 3,
 * and a fourth seek arm is a re-anchor of that law, not a free addition. An
 * un-armed command simply never appears, which is honest; a dead control is the
 * M-MOBILE-33 class this repo deletes on sight.
 */
final class PhlixNowPlaying {
    static let shared = PhlixNowPlaying()

    /// The onPlaybackEvent names a skip REQUEST carries. Deliberately not one of
    /// the five state-edge names: a skip flips no isPlaying mirror and reports
    /// nothing to the server (the S-native-02 grammar law), it only asks JS to
    /// move. Mirrors Android's PHLIX_SKIP_NEXT / PHLIX_SKIP_PREVIOUS.
    static let skipNextName = "skipNext"
    static let skipPreviousName = "skipPrevious"

    private weak var owner: PhlixPlayerViewWrapper?
    private var commandsArmed = false

    func claim(_ wrapper: PhlixPlayerViewWrapper) {
        owner = wrapper
        armCommandsOnce()
        // Start from an EMPTY card, then let the new owner fill it. The reset is
        // what makes a src swap honest: without it the outgoing title's name and
        // art ride the incoming one's first frames — the same staleness law
        // S-mnative-014 implements for the duration cache.
        MPNowPlayingInfoCenter.default().nowPlayingInfo = [:]
        wrapper.publishNowPlaying()
    }

    /**
     * Give the surface back. A wrapper that is no longer the owner (a newer load
     * already took it) must NOT tear the newer one's card down — that is the
     * whole reason the release is identity-checked rather than unconditional.
     * Clearing the card (rather than leaving the last frame up) is the lock
     * screen's equivalent of Android's stopService: a dead player must not keep
     * a live control surface.
     */
    func relinquish(_ wrapper: PhlixPlayerViewWrapper) {
        guard owner === wrapper else { return }
        owner = nil
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        applySkip(next: false, previous: false)
    }

    /// Merge fields into the live card (the dict is created on first write).
    /// Silently ignored when `wrapper` no longer owns the surface.
    func merge(_ wrapper: PhlixPlayerViewWrapper, _ fields: [String: Any]) {
        guard owner === wrapper else { return }
        var info = MPNowPlayingInfoCenter.default().nowPlayingInfo ?? [:]
        for (key, value) in fields {
            info[key] = value
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    /**
     * The card's artwork, or its removal when `artwork` is nil. MPMediaItemArtwork
     * needs a decoded UIImage (unlike media3's setArtworkUri, which fetches for
     * us), so art arrives asynchronously from loadNowPlayingArtwork and lands
     * here — ownership-checked, so a download that finishes after its wrapper
     * lost the surface can never paint the next title's card.
     */
    func setArtwork(_ wrapper: PhlixPlayerViewWrapper, _ artwork: MPMediaItemArtwork?) {
        guard owner === wrapper else { return }
        var info = MPNowPlayingInfoCenter.default().nowPlayingInfo ?? [:]
        if let artwork {
            info[MPMediaItemPropertyArtwork] = artwork
        } else {
            info.removeValue(forKey: MPMediaItemPropertyArtwork)
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    /**
     * The skip buttons' enabled state. media3 derives this on Android from the
     * session player's available commands (PhlixSessionPlayer); iOS has no such
     * derivation, so JS pushes the queue's verdict through setNowPlaying and it
     * lands here. Off by default at arm time: a button whose target does not
     * exist is worse than no button.
     */
    func setSkipAvailability(_ wrapper: PhlixPlayerViewWrapper, next: Bool, previous: Bool) {
        guard owner === wrapper else { return }
        applySkip(next: next, previous: previous)
    }

    private func applySkip(next: Bool, previous: Bool) {
        let center = MPRemoteCommandCenter.shared()
        center.nextTrackCommand.isEnabled = next
        center.previousTrackCommand.isEnabled = previous
    }

    /// Arm the roster. The handlers address `PhlixNowPlaying.shared` rather
    /// than a captured `self`: both the target list and this coordinator are
    /// process-lifetime singletons, so a weak capture protects nothing — and
    /// the `{ [weak self] _ in` shape is exactly what S-mnative-016's whole-file
    /// roster counts (five `{ [weak self]` closures would move that pin for a
    /// reason that has nothing to do with seeks).
    private func armCommandsOnce() {
        guard !commandsArmed else { return }
        commandsArmed = true
        let center = MPRemoteCommandCenter.shared()
        center.playCommand.addTarget { _ in PhlixNowPlaying.shared.route(.play) }
        center.pauseCommand.addTarget { _ in PhlixNowPlaying.shared.route(.pause) }
        center.playPauseCommand.addTarget { _ in PhlixNowPlaying.shared.route(.toggle) }
        center.nextTrackCommand.addTarget { _ in PhlixNowPlaying.shared.route(.next) }
        center.previousTrackCommand.addTarget { _ in PhlixNowPlaying.shared.route(.previous) }
        center.nextTrackCommand.isEnabled = false
        center.previousTrackCommand.isEnabled = false
    }

    fileprivate func route(_ intent: PhlixRemoteIntent) -> MPRemoteCommandHandlerStatus {
        guard let owner else { return .commandFailed }
        return owner.handleRemoteIntent(intent)
    }
}

class PhlixPlayerViewWrapper: UIView {
    private var player: AVPlayer?
    private var playerLayer: AVPlayerLayer?
    private var timeObserver: Any?
    private var playerItem: AVPlayerItem?
    private var pipController: AVPictureInPictureController?

    // S-mnative-001 r2 (r1 major): end-of-playback latch. When an item plays to
    // its end AVPlayer drops rate to 0, so timeControlStatus settles .paused
    // right beside the AVPlayerItemDidPlayToEndTime notification. JS reads a
    // 'pause' frame as a DELIBERATE stop — it force-reports paused:true at the
    // end position and can land that POST behind the completion, for an item the
    // screen has already moved on from — so the terminal .paused must mint
    // nothing: the terminal edge stays 'ended'. This is the exclusion Android's
    // playWhenReady guard implements (PhlixPlayerView.kt:251-269, S-native-02
    // grammar law: "stall edges stay 'buffering'/'ready' and the terminal edge
    // stays 'ended'"). Set by playerDidFinishPlaying(), cleared by loadVideo()
    // so every fresh item starts un-latched, and cleared again if the item ever
    // starts playing once more.
    private var didFinishPlaying = false

    // S-mnative-014 (findings mobile-native-014/020): the KVO-cached
    // presentation duration in seconds. The 1 Hz periodic tick and the seek
    // commit frames used to read `playerItem?.duration.seconds` SYNCHRONOUSLY
    // on the main queue: until the presentation loads, AVPlayerItem.duration
    // answers kCMTimeIndefinite and `.seconds` is NaN — a non-finite value
    // crossing the bridge poisons the JS progress mirror and every clamp
    // built on it. The value now rides the "duration" KVO observer armed in
    // loadVideo(), sanitized at the source by sanitizedDurationSeconds():
    // only a finite positive duration is cached, anything else lands as the
    // honest 0 the JS lane already understands (wireUnits unknown-duration
    // law). cleanup() strips the observer and re-zeroes the cache on every
    // src switch and on teardown, so the outgoing title's runtime can never
    // ride the incoming one's first frames.
    private var cachedDurationSeconds: Double = 0

    // S-mnative-015 (finding mobile-native-015): the now-playing fields JS owns
    // and pushes through the setNowPlaying command — {title, artworkUri,
    // canSkipNext, canSkipPrevious}. Stored on the VIEW, exactly like the
    // S-native-02 autoPlay/startPosition family, because RN does not guarantee
    // bridge order: the command can land before the item is loaded (PlayerScreen
    // resolves its title from metadata that arrives AFTER src), so the arm
    // stores the value and loadVideo()'s claim re-publishes it. Nothing is baked
    // into the AVPlayerItem, which is also why a now-playing update can never
    // re-prepare the stream (the S-mnative-012 drop-out law).
    private var nowPlayingTitle: String = ""
    private var nowPlayingArtworkUri: String = ""
    private var nowPlayingCanSkipNext = false
    private var nowPlayingCanSkipPrevious = false
    /// The in-flight artwork download, so a superseded URI cannot finish into
    /// the new title's card.
    private var nowPlayingArtworkTask: URLSessionDataTask?

    // S-mnative-031 (finding mobile-native-033): the audio-session dirty
    // flag. ensureAudioSession() used to run setCategory/setActive — two
    // system round-trips into the app-global AVAudioSession — on EVERY play
    // command (the autoplay settle, the load arm, the explicit play()). The
    // session is process-wide and its config is stable, so it is now armed
    // once and re-checked only when something can have invalidated the claim:
    // an interruption, a background transition, or our own teardown
    // deactivation. True at init so the first play arms; cleared only on a
    // successful configure; a failed configure leaves it set so the next
    // play retries.
    private var audioSessionDirty = true

    // Event emitter
    @objc var onPlaybackEvent: RCTDirectEventBlock?
    @objc var onProgress: RCTDirectEventBlock?
    @objc var onError: RCTDirectEventBlock?

    // Properties
    @objc var src: String = "" {
        didSet {
            // S-mobile-once-10b: the audio selection is scoped to the LOADED
            // title (PlayerScreen resets its rails on every media load — the
            // r1 persistence-scoping law). Drop the stored ordinal on a
            // genuine src change; keep it across a same-src reload. Since
            // S-native-03 subtitle swaps NO LONGER reload the video, so this
            // arm fires only on a real title change; a subtitle change flows
            // through applySubtitleSelection() on the live item instead.
            if oldValue != src {
                audioTrackIndex = nil
            }
            loadVideo()
        }
    }

    // S-native-02 (finding mobile-native-010): these two props were a one-shot
    // read inside loadVideo() — RN does NOT guarantee bridge prop order, so an
    // autoPlay/startPosition that settled AFTER the src didSet had already
    // built (and possibly started) the player was silently dropped until the
    // next src change. They now re-apply to the LIVE player, mirroring the
    // established volume/muted didSet family below and Android's
    // setAutoPlay/setStartPosition parity.
    @objc var autoPlay: Bool = true {
        didSet {
            guard oldValue != autoPlay else { return }
            applyAutoPlayState()
        }
    }

    @objc var startPosition: Double = 0 {
        didSet {
            // Android parity (setStartPosition): seek a live player on the
            // settled value only. 0 means "start at the beginning" and
            // loadVideo() never seeks back, so only positive settles act.
            // S-mnative-016 (finding mobile-native-016): the settle now
            // posts exactly one progress frame when the seek COMMITS — a
            // fire-and-forget seek left JS showing the pre-seek position
            // until the next 1 Hz tick, and indefinitely while paused.
            guard oldValue != startPosition, startPosition > 0 else { return }
            let time = CMTime(seconds: startPosition, preferredTimescale: CMTimeScale(NSEC_PER_SEC))
            player?.seek(to: time) { [weak self] _ in
                self?.postProgressFrame()
            }
        }
    }

    // S-native-03 (finding phlix-mobile-native-019, supersedes the E3-native
    // seam): the selected subtitle VTT URL, "" = off. A swap now applies to
    // the LIVE item via applySubtitleSelection() — never a reload. The old
    // arm re-entered loadVideo() for the SAME src: AVFoundation rebuilt the
    // player against the same asset, rendered nothing new (the external
    // sidecar was never muxed by a reload either — S507/AD-8 delivery:
    // 'external'), and threw away the playhead. Removing the rebuild means
    // currentTime needs no capture/restore because there IS no reload; any
    // future reload arm must re-adopt the live position per the playjump
    // law (PlayerScreen.tsx setPlayerStartPosition before the direct→HLS
    // swap is the JS-side exemplar). Remote sidecar WebVTT into a plain
    // AVURLAsset still needs an AVMutableComposition /
    // AVAssetResourceLoaderDelegate pipeline — that rendering half stays
    // deferred (TODO below) and must keep this no-reload contract.
    @objc var subtitleUrl: String = "" {
        didSet {
            // TODO(E3-native): render selected subtitleUrl via AVMutableComposition
            // (merge external WebVTT as a text track) or AVAssetResourceLoaderDelegate.
            // Apply to the live asset on change; device-verified only (no
            // Xcode target on this venue).
            // S-mobile-once-14b: the APPEARANCE command (setSubtitleStyle) is
            // deliberately NOT exported here. AVPlayer's own WebVTT renderer
            // has no public styling API (AVTextStyleSettings is private), and
            // this sidecar path has no app-owned renderer yet either — an iOS
            // arm would be theater, so the name rides the labeled
            // PHLIX_PLAYER_ANDROID_ONLY_COMMANDS roster and PlayerScreen
            // never dispatches it on this platform.
            // S-monce-049 (finding phlix-mobile-once-066): the same honest
            // divergence covers setSubtitleDelay — AVPlayer's WebVTT layer
            // exposes no public cue-timing API either (no re-stamp, no render
            // window), so the delay arm lives on Android only (the
            // SubtitleDelayDataSource cue-shift twin of web's
            // captionRenderTime law) and rides the SAME labeled roster; on
            // iOS the persisted delay is inert until the sidecar renderer's
            // TODO above lands.
            if oldValue != subtitleUrl {
                applySubtitleSelection()
            }
        }
    }

    // S-mnative-018 (finding mobile-native-019): the Home-button parity gate.
    // The auto-PiP claim used to be unconditional (the old `= true` in
    // loadVideo()): press Home on iOS and the title floats on screen, while
    // Android's mirror — PhlixPlayerView.kt onHostPause, which pauses unless a
    // PiP window is already up — silences it. The owner ruling on that
    // divergence (n22, 2026-12-27: build it out) keeps the shipped iOS posture
    // as the DEFAULT and hands viewers the switch: Settings → Playback →
    // "Auto picture-in-picture" OFF gives the Android behavior (leaving the app
    // stops playback). The row renders on iOS only — Android has no
    // auto-enter-PiP-on-background API to gate, and its pause IS the parity
    // posture, so an Android row would be a knob that changes nothing
    // (M-MOBILE-33 theater doctrine).
    //
    // Stored on the VIEW, not the controller, per the S-native-02 prop-order
    // law: RN does not guarantee bridge prop order, so the value can settle
    // BEFORE the controller exists — loadVideo() reads it on every load — or
    // AFTER it, which is what the didSet below is for: a mid-session flip
    // re-arms the live controller instead of waiting for the next src change.
    @objc var autoPictureInPicture: Bool = true {
        didSet {
            guard oldValue != autoPictureInPicture else { return }
            if #available(iOS 14.0, *) {
                pipController?.canStartPictureInPictureAutomaticallyFromInline = autoPictureInPicture
            }
        }
    }

    // S-native-01 (finding mobile-native-029): REAL @objc stored properties —
    // RCT_EXPORT_VIEW_PROPERTY(volume/muted) set them via KVC on the view (the
    // old private ivars had no setter, so the props were a fiction), and the
    // manager's setVolume:/setMuted: commands write them too. Their didSet
    // applies to the LIVE AVPlayer immediately instead of only at the next
    // loadVideo (Android parity: setVolume/setMuted in PhlixPlayerView.kt).
    @objc var volume: Float = 1.0 {
        didSet { applyVolumeState() }
    }

    @objc var muted: Bool = false {
        didSet { applyVolumeState() }
    }

    // S-mobile-once-12 (finding mobile-once-012): the selected playback rate,
    // stored on the VIEW (not the player) so the arm survives player
    // recreation — loadVideo() re-applies it, matching the volume/muted law
    // above and Android's currentVolume precedent. AVPlayer's `rate` is
    // play-state (0 while paused); we only write it when something is
    // actually playing, and the play()/ready paths re-apply the selection.
    private(set) var playbackRate: Float = 1.0

    /// Clamp to the 0.5..3.0 sheet range, remember, and push onto a LIVE
    /// (playing) player. Paused players adopt it at the next play()/ready.
    func setPlaybackRate(_ rate: Double) {
        playbackRate = max(0.5, min(3.0, Float(rate)))
        if let player, player.rate != 0 {
            player.rate = playbackRate
        }
    }

    // S-mobile-once-10b (finding mobile-once-010): the selected audio
    // rendition, by PER-TYPE ordinal index. The index space is the server's
    // media_a{index}.m3u8 numbering (== wire AudioTrack.index == the order of
    // the EXT-X-MEDIA TYPE=AUDIO lines in the master playlist) — the wire `id`
    // is a media_streams DB uuid that never crosses into the manifest, so the
    // ordinal is the only join key shared with AVFoundation's group.options.
    // Stored on the VIEW (player-recreation law, playbackRate precedent): a
    // src reload rebuilds the asset, and the item-ready arm re-applies.
    private(set) var audioTrackIndex: Int?

    func setAudioTrack(_ index: Int) {
        audioTrackIndex = index
        applyAudioTrackSelection()
    }

    /// Best-effort select of the stored ordinal within the asset's audible
    /// media-selection group. Fail-soft by design: a missing group (not yet
    /// loaded, or a source with no advertised alternates) or an out-of-range
    /// ordinal must never break a working player — the JS side owns the
    /// rails, and the item-ready arm retries once options are loadable.
    /// Device-verified only (this venue builds no Xcode target); mirrors
    /// Android's applyAudioTrackOverride in PhlixPlayerView.kt.
    private func applyAudioTrackSelection() {
        guard let index = audioTrackIndex, let asset = playerItem?.asset else { return }
        guard let group = asset.mediaSelectionGroup(forMediaCharacteristic: .audible) else { return }
        guard index >= 0, index < group.options.count else { return }
        asset.select(group.options[index], in: group)
    }

    /// S-native-03 (finding phlix-mobile-native-019): apply the stored
    /// `subtitleUrl` selection to the LIVE item — the subtitle mirror of
    /// applyAudioTrackSelection(), same fail-soft contract. The server
    /// delivers subtitles as external signed sidecars (S507/AD-8), so HLS
    /// masters carry no legible AVMediaSelectionGroup: there the pick is
    /// stored and the arm no-ops (rendering stays deferred to the E3 TODO
    /// below the property). Where a legible group DOES exist — muxed
    /// direct-play files with embedded text tracks — "" selects off and a
    /// URL selects by the POSITIONAL ordinal the server embeds in the
    /// sidecar path (`/subtitles/{index}` on the playback-info rail,
    /// `sub-{index}.vtt` in the transcode job dir), matching group.options
    /// order exactly like the audio arm matches group.options[index].
    /// Called from didSet AND the item-ready arm (options only reliably
    /// answer once the item is loaded, 10b precedent). Device-verified only.
    private func applySubtitleSelection() {
        guard let asset = playerItem?.asset else { return }
        guard let group = asset.mediaSelectionGroup(forMediaCharacteristic: .legible) else { return }
        if subtitleUrl.isEmpty {
            asset.select(nil, in: group)
            return
        }
        guard let ordinal = Self.subtitleOrdinal(in: subtitleUrl) else { return }
        guard ordinal >= 0, ordinal < group.options.count else { return }
        asset.select(group.options[ordinal], in: group)
    }

    /// Parse the positional sidecar ordinal out of a signed subtitle URL
    /// (query stripped): `/subtitles/{index}` (SubtitleController route) or
    /// `/sub-{index}.vtt` (TranscodeManager job-dir naming). Nil when the
    /// URL carries neither shape — the caller fails soft.
    private static func subtitleOrdinal(in url: String) -> Int? {
        let path = url.components(separatedBy: "?").first ?? url
        for marker in ["/subtitles/", "/sub-"] {
            guard let range = path.range(of: marker, options: .backwards) else { continue }
            let digits = path[range.upperBound...].prefix { $0.isNumber }
            guard let value = Int(digits) else { continue }
            return value
        }
        return nil
    }

    // S-mobile-once-55b (finding phlix-mobile-once-056): the selected aspect
    // stance, stored on the VIEW (player-recreation law, playbackRate
    // precedent). 'fit' == .resizeAspect == the implicit behavior both players
    // had before this arm existed, so the default can never disagree with the
    // bridge. The AVPlayerLayer survives loadVideo's cleanup (only player/
    // item are nilled), but setupPlayer adopts the stored value too so any
    // future layer recreation keeps the user's choice.
    private(set) var videoGravityMode: String = "fit"

    private static func avVideoGravity(for mode: String) -> AVLayerVideoGravity {
        switch mode {
        case "fill": return .resizeAspectFill
        case "stretch": return .resize
        default: return .resizeAspect
        }
    }

    /// Map the AspectMode wire string onto AVPlayerLayerVideoGravity and apply
    /// it immediately. Unknown modes are IGNORED (fail-soft): a stale or
    /// foreign gravity string must never break a working player — mirrors
    /// Android's setVideoGravity in PhlixPlayerView.kt. Device-verified only
    /// (this venue builds no Xcode target).
    func setVideoGravity(_ mode: String) {
        switch mode {
        case "fit", "fill", "stretch": break
        default: return
        }
        videoGravityMode = mode
        playerLayer?.videoGravity = Self.avVideoGravity(for: mode)
    }

    // S-mnative-010 (finding mobile-native-010): the pre-override system
    // brightness. Captured by the FIRST setBrightness this view makes and
    // consumed (nilled) by restoreBrightness() on teardown — the nil-after-
    // restore law is what makes the drop-hook-then-deinit double call
    // (teardown is idempotent by construction, see below) restore exactly
    // once, and lets a later override on a recycled view snapshot afresh.
    private var brightnessSnapshot: CGFloat?

    /// S-mobile-once-55b: the brightness arm — a SCREEN-level override, which
    /// is what the edge-swipe gesture means to a viewer (not an audio-volume
    /// re-channel). UIScreen.main.brightness changes device brightness
    /// SYSTEM-WIDE; Android's arm is app-window-scoped (WindowManager
    /// LayoutParams.screenBrightness) — that scope divergence is platform-
    /// inherent (Android has no unprivileged system-wide lever) and is
    /// disclosed, not papered over. Clamped 0..1 view-side before applying.
    /// S-mnative-010: the first override snapshots the CURRENT value before
    /// writing, so teardown() can put it back — a swipe must never leave the
    /// device stuck at the player's level after the player is gone.
    func setBrightness(_ value: Double) {
        #if os(iOS)
        if brightnessSnapshot == nil {
            brightnessSnapshot = UIScreen.main.brightness
        }
        UIScreen.main.brightness = CGFloat(max(0, min(1, value)))
        #endif
    }

    /// S-mnative-010: put back the brightness the first override displaced,
    /// exactly once. No snapshot means this view never overrode anything —
    /// the user's own level is left untouched. iOS restores a captured value
    /// because UIScreen.main.brightness is system-wide and has no "inherit"
    /// sentinel; Android's window-scoped arm clears to
    /// BRIGHTNESS_OVERRIDE_NONE instead (disclosed divergence, same cure).
    private func restoreBrightness() {
        #if os(iOS)
        guard let snapshot = brightnessSnapshot else { return }
        brightnessSnapshot = nil
        UIScreen.main.brightness = snapshot
        #endif
    }

    /// Single source of truth mapping (volume, muted) onto the live player.
    private func applyVolumeState() {
        let clamped = max(0, min(1, volume))
        player?.volume = muted ? 0 : clamped
    }

    // S-native-02 (finding mobile-native-010): the live re-application arm of
    // the autoPlay prop. S-mnative-001 (finding mobile-native-001): this arm
    // changes PLAYER STATE only — the 'play'/'pause' announcements now ride
    // the timeControlStatus KVO handler in observeValue, the mirror of
    // Android's onIsPlayingChanged gate. A settle that starts or stops the
    // player therefore announces itself honestly, the moment playback really
    // rolls or actually stops. The timeControlStatus guards keep the arm
    // idempotent: a true-settle while already playing/waiting does nothing, a
    // false-settle while paused flips no state and so cannot fire a duplicate
    // 'pause'.
    private func applyAutoPlayState() {
        guard let player else { return }
        if autoPlay {
            if player.timeControlStatus == .paused {
                ensureAudioSession()
                player.play()
                // S-mobile-once-12 law: every start arm re-adopts the rate.
                if playbackRate != 1.0 {
                    player.rate = playbackRate
                }
            }
        } else if player.timeControlStatus != .paused {
            player.pause()
        }
    }

    // S-native-20 (finding mobile-native-037): AVFoundation's
    // localizedDescription can embed the failing media URL — and Phlix stream
    // URLs are signed, so the `?exp=…&sig=…` query is a delegation credential.
    // The JS lane echoes error text to the device console, so every URL's
    // query (and fragment) is scrubbed before the string crosses the bridge;
    // scheme+host+path stay for field diagnosis. Mirror copies of this pattern
    // live in DownloadService.ts and PhlixPlayerView.kt — all three move
    // together.
    private static let signedUrlQueryPattern: NSRegularExpression? = try? NSRegularExpression(
        pattern: "([a-zA-Z][a-z0-9+.-]*://[^\\s\"'<>\\\\^`|{}()\\[\\]?#]+)[?#][^\\s\"'<>\\\\^`|{}()\\[\\]]*",
        options: []
    )

    private static func scrubbedForLog(_ raw: String) -> String {
        guard let regex = signedUrlQueryPattern else { return raw }
        return regex.stringByReplacingMatches(
            in: raw,
            options: [],
            range: NSRange(location: 0, length: (raw as NSString).length),
            withTemplate: "$1"
        )
    }

    override init(frame: CGRect) {
        super.init(frame: frame)
        setupPlayer()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        setupPlayer()
    }

    private func setupPlayer() {
        playerLayer = AVPlayerLayer()
        // S-mobile-once-55b: adopt the STORED mode ('fit' default == the old
        // hardcoded .resizeAspect) so layer recreation cannot reset the pick.
        playerLayer?.videoGravity = Self.avVideoGravity(for: videoGravityMode)
        playerLayer?.frame = bounds
        if let playerLayer = playerLayer {
            self.layer.addSublayer(playerLayer)
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        playerLayer?.frame = bounds
    }

    private func loadVideo() {
        // S-mnative-017 (finding mobile-native-018): an empty src is a
        // RELEASE, not a no-op. The old `guard !src.isEmpty else { return }`
        // early-returned over the live pipeline: a logout/reset that clears
        // the src prop left the previous title's player running (background
        // audio on the .playback session), its time/KVO/NotificationCenter
        // observers armed, and the PiP controller live. Android's mirror
        // never had this hole — setSrc() runs releasePlayer() BEFORE its
        // src.isEmpty() return (PhlixPlayerView.kt). The empty arm now runs
        // the same full release through teardown(): cleanup() pauses,
        // strips every observer and drops player/item, and the terminal legs
        // stop PiP, detach the layer's retain edge, restore brightness and
        // deactivate the audio session — so neither audio nor an observer
        // outlives the media. Guarded on actually holding media: a fresh
        // view whose src merely settled "" never claimed the app-global
        // session and must not touch it (S-mnative-031 discipline);
        // teardown() is idempotent by construction, so repeat settles are
        // safe. No 'pause' frame is minted — release paths stay silent per
        // the S-native-04 law, and the logout/reset lane owns JS state.
        if src.isEmpty {
            if player != nil || playerItem != nil {
                teardown()
            }
            return
        }

        // Clean up previous player
        cleanup()

        // S-mnative-001 r2 (r1 major): every fresh item starts un-latched —
        // the end-of-playback suppression below is scoped to THIS load.
        didFinishPlaying = false

        // Create asset and player item
        guard let url = URL(string: src) else {
            onError?(["error": "Invalid URL"])
            return
        }

        let asset = AVURLAsset(url: url)
        playerItem = AVPlayerItem(asset: asset)
        player = AVPlayer(playerItem: playerItem)

        playerLayer?.player = player

        // P3-S4: Set up Picture-in-Picture when player is ready.
        // S-mnative-011 (finding mobile-native-011): the controller is minted
        // ONCE and KEPT across src swaps — autoplay-next writes the `src` prop
        // in place on a mounted view (PlayerScreen.tsx `<PhlixPlayer src=…>`),
        // so loadVideo() runs while the floating window is live, and the old
        // unconditional re-mint overwrote `pipController` with a brand-new
        // controller. The outgoing one lost its last strong reference mid-
        // session: the floating window stayed on screen with nobody left to
        // stop it or feed it — an orphaned PiP session whose controls drove a
        // deallocated player.
        //
        // Rebinding is free here, which is why this branch keeps the live
        // controller instead of stopping it: setupPlayer() mints the
        // AVPlayerLayer once and cleanup() leaves it parented (only player/
        // item are nilled), and `playerLayer?.player = player` above has
        // already handed that same layer the next item — so a controller bound
        // to THIS layer is already bound to the new player, and the floating
        // window carries straight on with live controls on the next title.
        //
        // The comparison is layer IDENTITY, not "is a controller there": if a
        // future change ever recreates the layer (the S-mobile-once-55b
        // comment at `videoGravityMode` anticipates exactly that), a retained
        // controller would be pinned to a detached layer and the window would
        // go blind. So a controller bound to any OTHER layer is stopped
        // CLEANLY before it is replaced — the acceptance's second door — and
        // never dropped while it still owns a live session. teardown()'s
        // stop-then-nil is what makes a fresh mint legitimate again.
        if #available(iOS 14.0, *) {
            if let layer = playerLayer {
                if pipController?.playerLayer !== layer {
                    // Stale-bound (or absent): dismiss whatever session it owns
                    // before letting go of it, so no orphan survives the swap.
                    pipController?.stopPictureInPicture()
                    pipController = AVPictureInPictureController(playerLayer: layer)
                }
                // Applied on BOTH doors: a retained controller must keep the
                // auto-start claim on every load, not just the one that minted
                // it (player-recreation law, playbackRate precedent).
                // S-mnative-018 (finding mobile-native-019): the claim now
                // rides the `autoPictureInPicture` prop instead of a literal
                // `true` — the default (true) is the shipped iOS posture, so
                // the S-mnative-011 arm's shape (claim at the `if let layer`
                // level, outside the mint branch, on both doors) is unchanged.
                pipController?.canStartPictureInPictureAutomaticallyFromInline = autoPictureInPicture
            }
        }

        // Apply current volume/muted state to the freshly created player.
        applyVolumeState()

        // Observe player status
        playerItem?.addObserver(self, forKeyPath: "status", options: [.new], context: nil)
        // MOB-10: buffering feedback (Android parity: 'buffering' → 'ready').
        playerItem?.addObserver(self, forKeyPath: "isPlaybackBufferEmpty", options: [.new], context: nil)
        playerItem?.addObserver(self, forKeyPath: "isPlaybackLikelyToKeepUp", options: [.new], context: nil)
        // S-mnative-014 (findings mobile-native-014/020): the presentation
        // duration arrives asynchronously — arm the KVO cache per item, like
        // the status/buffering observers above; cleanup() strips it on every
        // src switch and on teardown.
        playerItem?.addObserver(self, forKeyPath: "duration", options: [.new], context: nil)
        // S-mnative-001 (finding mobile-native-001): the play/pause edge
        // source. AVPlayer.timeControlStatus is KVO-observable, so 'play'/
        // 'pause' frames ride its .playing/.paused transitions and are minted
        // nowhere else. Armed per player, like the item observers above —
        // cleanup() strips it on every src switch and on teardown.
        player?.addObserver(self, forKeyPath: "timeControlStatus", options: [.new], context: nil)

        // S-mnative-015 (finding mobile-native-015): take the process-wide Now
        // Playing surface for THIS load — the iOS counterpart of Android's
        // PhlixMediaSessionHost.publishSessionPlayer(). Claiming per load (not
        // per view) is what keeps one lock-screen card and one headset-button
        // target when a src swap reuses this wrapper for the next title; the
        // card starts empty and is refilled from the stored fields above.
        PhlixNowPlaying.shared.claim(self)

        // Add time observer
        let interval = CMTime(seconds: 1.0, preferredTimescale: CMTimeScale(NSEC_PER_SEC))
        timeObserver = player?.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] time in
            // S-mnative-014: the tick serves the KVO-cached duration — no
            // synchronous playerItem?.duration read on the main queue, and a
            // non-finite duration can never enter the frame (cache is 0
            // until a finite positive value is observed).
            self?.onProgress?([
                "currentTime": time.seconds,
                "duration": self?.cachedDurationSeconds ?? 0
            ])
        }

        // Seek to start position — S-mnative-016: the resume leg announces
        // itself with one frame at seek commit, the same law as seekTo().
        if startPosition > 0 {
            let seekTime = CMTime(seconds: startPosition, preferredTimescale: CMTimeScale(NSEC_PER_SEC))
            player?.seek(to: seekTime) { [weak self] _ in
                self?.postProgressFrame()
            }
        }

        if autoPlay {
            ensureAudioSession()
            player?.play()
            // S-mobile-once-12: the freshly created player runs at rate 1.0 —
            // adopt the stored selection so a speed change survives a src
            // swap without waiting for the next play()/ready re-arm.
            if playbackRate != 1.0 {
                player?.rate = playbackRate
            }
            // S-mnative-001 (finding mobile-native-001) supersedes the
            // S-native-02 docblock that lived at the foot of this arm. Its
            // premise — that AVPlayer exposes no observable play edge — was
            // false: timeControlStatus IS KVO-observable, and the optimistic
            // emission lied on every failed load. JS latched isPlaying=true
            // from a start that never happened and the progress reporter kept
            // posting paused:false against a dead player. The autoplay start
            // now announces itself from the timeControlStatus handler when
            // playback actually rolls — the same moment Android's
            // onIsPlayingChanged fires it, so the one-grammar law holds even
            // more tightly than the superseded docblock claimed. JS
            // isPlaying/store/notification/server-report all key off that
            // honest edge.
        }

        // Observe playback end
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(playerDidFinishPlaying),
            name: .AVPlayerItemDidPlayToEndTime,
            object: playerItem
        )

        // S-native-04 (finding mobile-native-028): audio-focus and route-change
        // signals for THIS load. The system's interruption (call/Siri/another
        // app taking focus) and route-change (headphones or a Bluetooth sink
        // pulled) notifications are the only OS-level cues that playback died
        // outside our own pause(); without observers the JS side kept a stale
        // "playing" flag while nothing could be heard. Registered per load —
        // cleanup() at the head of loadVideo strips every NotificationCenter
        // observer, so a mid-session src change must re-arm them.
        #if os(iOS)
        // ObjC names: AVAudioSessionInterruptionNotification /
        // AVAudioSessionRouteChangeNotification.
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAudioSessionInterruption(_:)),
            name: AVAudioSession.interruptionNotification,
            object: AVAudioSession.sharedInstance()
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAudioSessionRouteChange(_:)),
            name: AVAudioSession.routeChangeNotification,
            object: AVAudioSession.sharedInstance()
        )
        // S-mnative-031 (finding mobile-native-033): the third event that can
        // invalidate the session claim. Backgrounding hands the shared session
        // to whatever plays next; on the return the claim must be re-armed at
        // the next play() instead of every play() re-running it. Registered
        // per load like the pair above — cleanup() strips it on src switch
        // and teardown.
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAppDidEnterBackground(_:)),
            name: UIApplication.didEnterBackgroundNotification,
            object: nil
        )
        #endif
    }

    override func observeValue(forKeyPath keyPath: String?, of object: Any?, change: [NSKeyValueChangeKey : Any]?, context: UnsafeMutableRawPointer?) {
        if keyPath == "status" {
            if playerItem?.status == .readyToPlay {
                // S-mobile-once-10b: the audible selection group only
                // reliably answers after the item is ready — re-apply the
                // stored ordinal here so a selection made before (or across)
                // a reload lands (Android re-applies via onTracksChanged).
                applyAudioTrackSelection()
                // S-native-03: same load-order contract for the legible
                // group — re-apply the stored subtitle selection on the
                // freshly loaded item (no reload is triggered by a
                // subtitle swap itself).
                applySubtitleSelection()
                onPlaybackEvent?(["event": "ready"])
            } else if playerItem?.status == .failed {
                // S-native-20: scrub signed-URL credentials before the error
                // string crosses the bridge to the JS console lane.
                let raw = playerItem?.error?.localizedDescription ?? "Unknown error"
                onError?(["error": Self.scrubbedForLog(raw)])
                // S-mnative-001 (finding mobile-native-001): the corrective
                // paused:true edge. Whatever JS believes about this player,
                // a dead one is stopped: the 'pause' frame resets the JS
                // isPlaying mirror and force-reports paused:true to the
                // server, so the progress reporter stops posting paused:false
                // against a load that can never play. Emitted unconditionally
                // — whether timeControlStatus also transitions around a
                // failure is not contractual, and a missing stop edge is the
                // defect this step convicts. JS handles a repeat 'pause'
                // idempotently (setIsPlaying(false) twice is the same stop).
                onPlaybackEvent?(["event": "pause"])
            }
        } else if keyPath == "timeControlStatus" {
            // S-mnative-001 (finding mobile-native-001): the SOLE emitter of
            // the deliberate start/stop edges — the iOS mirror of Android's
            // onIsPlayingChanged gate. .playing is the honest 'play', .paused
            // the honest 'pause'; .waiting is a stall, not a stop, and stays
            // silent — stall feedback rides isPlaybackBufferEmpty below
            // ('buffering'), the same pass-through Android's playWhenReady
            // guard implements (S-native-02 grammar law).
            // S-mnative-001 r2 (r1 info): read the OBSERVED player, not the
            // live `player?` property — a callback racing cleanup()'s strip
            // would otherwise be answered with the *new* player's state.
            guard let observed = object as? AVPlayer else { return }
            switch observed.timeControlStatus {
            case .playing:
                // S-mnative-001 r2 (r1 major): playback rolled again (e.g. a
                // seek-back and re-play after an end), so any earlier
                // end-of-playback latch no longer describes this life — clear
                // it and announce the honest start.
                didFinishPlaying = false
                onPlaybackEvent?(["event": "play"])
                // S-mnative-015: the state edge settles the card's clock too.
                syncNowPlayingPlaybackState(observed)
            case .paused:
                // S-mnative-001 r2 (r1 major): the terminal .paused of a
                // finished item is NOT a deliberate stop. When an item plays
                // to its end AVPlayer drops rate to 0 and timeControlStatus
                // settles .paused beside the did-finish notification; that
                // settle must not mint a 'pause' frame next to the 'ended'
                // edge — JS reads 'pause' as a user stop and force-reports
                // paused:true, which can land behind the completion for an
                // item the screen has already moved on from. This is exactly
                // the exclusion Android's playWhenReady guard implements
                // (PhlixPlayerView.kt:251-269): "stall edges stay
                // 'buffering'/'ready' and the terminal edge stays 'ended'".
                // The latch covers the did-finish-first order; the at-item-end
                // test covers the reverse order, where the KVO settle beats
                // the notification (ordering is not contractual).
                if !didFinishPlaying && !Self.itemEndSettled(observed) {
                    onPlaybackEvent?(["event": "pause"])
                }
                // S-mnative-015: the state edge also settles the card's clock —
                // playbackRate 0 stops the system-side position advance, so a
                // paused lock screen cannot drift ahead of the video.
                syncNowPlayingPlaybackState(observed)
            default:
                break
            }
        } else if keyPath == "isPlaybackBufferEmpty" {
            if playerItem?.isPlaybackBufferEmpty == true {
                onPlaybackEvent?(["event": "buffering"])
            }
        } else if keyPath == "isPlaybackLikelyToKeepUp" {
            if playerItem?.isPlaybackLikelyToKeepUp == true {
                onPlaybackEvent?(["event": "ready"])
            }
        } else if keyPath == "duration" {
            // S-mnative-014 (findings mobile-native-014/020): refresh the
            // progress-frame duration cache. Read the OBSERVED item, not the
            // live `playerItem?` property (S-mnative-001 r1-info law: a
            // callback racing cleanup()'s strip must never be answered with
            // the NEW item's value), and sanitize at the source so only a
            // finite positive duration is ever cached.
            guard let observed = object as? AVPlayerItem else { return }
            cachedDurationSeconds = Self.sanitizedDurationSeconds(observed.duration)
            // S-mnative-015: the duration is a card field too (the lock screen's
            // total). Riding the same KVO edge as the progress cache means the
            // card can never show a runtime the progress lane does not have.
            syncNowPlayingPlaybackState(nil)
        }
    }

    // S-mnative-014 (findings mobile-native-014/020): the duration sanitizer
    // — single source turning an AVPlayerItem.duration CMTime into the
    // seconds value this view caches and emits. Until the presentation
    // loads, duration is kCMTimeIndefinite, and open-ended streams answer
    // kCMTimePositiveInfinity — both `.seconds` to NaN (the NSNotFound
    // shape), which used to cross the bridge straight into the JS progress
    // mirror. Every non-finite or non-positive answer collapses to the
    // honest 0 the JS lane already treats as "duration unknown"
    // (wireUnits.ts stepSeekSeconds law); NaN never enters a frame.
    private static func sanitizedDurationSeconds(_ d: CMTime) -> Double {
        let seconds = CMTimeGetSeconds(d)
        return seconds.isFinite && seconds > 0 ? seconds : 0
    }

    // S-mnative-001 r2 (r1 major): "not at item end" test backing the
    // handler's terminal-pause exclusion for the order in which the terminal
    // .paused KVO settle beats the did-finish notification. The natural end
    // sits AT the item duration, so a deliberately tight tolerance cannot
    // swallow a real user pause — a stop anywhere short of the end still
    // announces 'pause'. An unknown/indefinite duration (live) is never "at
    // end", so live streams keep emitting honest stops.
    private static func itemEndSettled(_ player: AVPlayer) -> Bool {
        guard let item = player.currentItem, item.status == .readyToPlay else { return false }
        let duration = CMTimeGetSeconds(item.duration)
        let position = CMTimeGetSeconds(player.currentTime())
        guard duration.isFinite, duration > 0, position.isFinite else { return false }
        return position >= duration - 0.01
    }

    @objc private func playerDidFinishPlaying() {
        // S-mnative-001 r2 (r1 major): latch the end BEFORE emitting 'ended' —
        // the terminal .paused settle that follows must mint nothing beside
        // it (see the handler's guard); the terminal edge stays 'ended'.
        didFinishPlaying = true
        onPlaybackEvent?(["event": "ended"])
        // S-mnative-001 r2: the latched terminal .paused mints no 'pause' edge,
        // so this is the end's own card update (rate 0, position at the end).
        syncNowPlayingPlaybackState(nil)
    }

    #if os(iOS)
    // S-native-04 (finding mobile-native-028). Interruption .began (call, Siri,
    // another app taking focus): AVPlayer stops consuming the route, but its
    // timeControlStatus can linger non-paused while the interruption settles,
    // so the began edge is treated as a stop — pause() then drives the honest
    // 'pause' exactly once through the timeControlStatus handler (S-mnative-
    // 001), and only when something was actually running (same event grammar
    // law as the autoPlay arm: no fabricated pauses).
    // .ended: stay paused. Auto-resuming would fire a 'play' the JS side never
    // asked for and would race the user's intent; the host screen decides.
    @objc private func handleAudioSessionInterruption(_ notification: Notification) {
        guard let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        switch type {
        case .began:
            // S-mnative-031: the interruption can revoke our claim on the
            // shared session, so the next play() must re-arm it — this is
            // one of the events that flags the dirty latch.
            audioSessionDirty = true
            if let player, player.timeControlStatus != .paused {
                pause()
            }
        case .ended:
            // Deliberate no-op — see docblock.
            break
        @unknown default:
            break
        }
    }

    // S-native-04 (finding mobile-native-028). Route change: only the
    // old-device-unavailable reason stops playback here — headphones or a
    // Bluetooth sink pulled away. A new device CONNECTING is progress
    // (speaker → headphones), not an interruption, and must not pause.
    // This arm is iOS-only by mandate: findings mobile-native-027/028 are
    // AVAudioSession-specific, and the Android player carries no
    // AudioManager/noisy receiver (checked against the Android sources at
    // this commit); its release story is the onDropViewInstance/detach pair
    // cited on teardown() below.
    @objc private func handleAudioSessionRouteChange(_ notification: Notification) {
        guard let raw = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
              let reason = AVAudioSession.RouteChangeReason(rawValue: raw) else { return }
        if reason == .oldDeviceUnavailable, let player, player.timeControlStatus != .paused {
            pause()
        }
    }

    // S-mnative-031 (finding mobile-native-033): backgrounding flags the
    // session claim dirty — the system may hand the shared session to another
    // app while we are suspended, so the next play()'s ensureAudioSession()
    // re-runs setCategory/setActive. This is the only cost of moving those
    // calls off the play hot path: correctness after a background round-trip
    // rides the flag, not a per-command re-arm. No pause is minted here —
    // background playback is the whole point of the .playback category
    // (M-MOBILE-02); the interruption/route arms above own the stop edges.
    @objc private func handleAppDidEnterBackground(_ notification: Notification) {
        audioSessionDirty = true
    }
    #endif

    // M-MOBILE-02 (review mobile__casualgamer): a .playback-category audio
    // session is what actually buys background/lockscreen playback (paired
    // with UIBackgroundModes=[audio] in Info.plist). Without it AVPlayer
    // silences the moment the app backgrounds — the "music in pocket" path
    // died here. Fail-soft: a session that refuses to configure must never
    // block the video itself; only the background promise degrades.
    // S-mnative-031 (finding mobile-native-033): guarded by the once-per-
    // session dirty flag. setCategory/setActive are two synchronous calls
    // into the app-global audio stack; the play hot path used to pay them on
    // every play command. The config is stable once claimed, so a clean
    // session short-circuits here, and the flag is re-set by the three
    // events that can invalidate the claim — an interruption, a background
    // transition, or our own teardown deactivation. A failed configure
    // leaves the flag set, so the next play retries (fail-soft preserved).
    private func ensureAudioSession() {
        #if os(iOS)
        guard audioSessionDirty else { return }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback)
            try session.setActive(true)
            audioSessionDirty = false
        } catch {
            // Foreground playback continues; nothing else to do. The flag
            // stays dirty and the next play() re-arms.
        }
        #endif
    }

    // S-native-04 (finding mobile-native-028): the symmetric counterpart of
    // ensureAudioSession on the release path. Without a deactivation the
    // .playback session stays ACTIVE after the player view is gone — audio
    // hardware focus held by a dead view: other apps' audio (and our own
    // next-session bookkeeping) stay suppressed for the rest of the process.
    // .notifyOthersOnDeactivation lets whatever ducked for us resume. The
    // session is app-global while this class is per-view; the app runs one
    // mounted player at a time (PlayerScreen owns the single PhlixPlayer), so
    // releasing it on drop is correct here and the assumption is stated rather
    // than silently true. Fail-soft: deactivating while another holder is
    // mid-claim can transiently refuse — the next ensureAudioSession re-claims
    // at the next play(), so nothing actionable is lost.
    // S-mnative-031: every release path re-flags the dirty latch (whatever the
    // deactivation's outcome — a refusal leaves the claim in doubt too), so a
    // recycled view's next play() re-arms the session instead of trusting a
    // stale clean flag.
    private func deactivateAudioSession() {
        #if os(iOS)
        audioSessionDirty = true
        do {
            try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        } catch {
            // Best effort; the session is shared and may legitimately refuse.
        }
        #endif
    }

    // S-mnative-015 (finding mobile-native-015): the iOS now-playing surface,
    // fed by the setNowPlaying command and by the player's own state/position
    // edges. Everything below is a WRITE to the process-wide card; none of it
    // mints an onPlaybackEvent state edge, so the S-native-02 grammar law (five
    // names, one emitter each) is untouched — the only events these arms send
    // are the two new skip REQUESTS in handleRemoteIntent.
    //
    // Declared UNGUARDED, like the PhlixNowPlaying coordinator above and the
    // brightness/audio-session arms below it: this pod's platform is iOS
    // (PhlixPlayer.podspec), MediaPlayer is an iOS-family framework, and the
    // claim/relinquish call sites in loadVideo()/teardown() are unguarded too —
    // a guard here would leave those calls unresolved on any other target. The
    // file's own discipline is to guard the iOS-only SYSTEM calls inside a body
    // (UIScreen.main, AVAudioSession), never a whole declaration.

    /**
     * The bridge arm. Mirrors Android's PhlixPlayerView.setNowPlaying (same
     * dictionary payload, same store-then-apply posture): store, then re-post
     * the live card when this wrapper owns it. A command that lands before any
     * load is stored only — loadVideo()'s claim publishes it.
     */
    func setNowPlaying(
        title: String,
        artworkUri: String,
        canSkipNext: Bool,
        canSkipPrevious: Bool
    ) {
        nowPlayingTitle = title
        nowPlayingArtworkUri = artworkUri
        nowPlayingCanSkipNext = canSkipNext
        nowPlayingCanSkipPrevious = canSkipPrevious
        publishNowPlaying()
    }

    /// Re-post the whole card (title, duration, position, rate, skip flags) plus
    /// a fresh artwork fetch. Called at claim time and on every setNowPlaying;
    /// ownership-guarded inside PhlixNowPlaying, so a wrapper that already lost
    /// the surface writes nothing.
    func publishNowPlaying() {
        var fields: [String: Any] = [:]
        if !nowPlayingTitle.isEmpty {
            fields[MPMediaItemPropertyTitle] = nowPlayingTitle
        }
        if cachedDurationSeconds > 0 {
            fields[MPMediaItemPropertyPlaybackDuration] = cachedDurationSeconds
        }
        if let player {
            fields[MPNowPlayingInfoPropertyElapsedPlaybackTime] = Self.positionSeconds(player)
            fields[MPNowPlayingInfoPropertyPlaybackRate] = Double(player.rate)
        }
        PhlixNowPlaying.shared.merge(self, fields)
        PhlixNowPlaying.shared.setSkipAvailability(
            self,
            next: nowPlayingCanSkipNext,
            previous: nowPlayingCanSkipPrevious
        )
        loadNowPlayingArtwork()
    }

    /**
     * The position/rate half of the card, written on the player's own edges (the
     * acceptance's "state/position edges"). `observed` is the KVO-carried player
     * when this comes from observeValue — read the OBSERVED player, not the live
     * property (the S-mnative-001 r1-info law: a callback racing cleanup()'s
     * strip must never be answered with the NEW player's state) — and nil
     * everywhere else, where the live property is the right source.
     */
    private func syncNowPlayingPlaybackState(_ observed: AVPlayer?) {
        guard let player = observed ?? self.player else { return }
        var fields: [String: Any] = [
            MPNowPlayingInfoPropertyElapsedPlaybackTime: Self.positionSeconds(player),
            // AVPlayer.rate is 0 while paused and the selected speed while
            // playing (S-mobile-once-12), which is exactly what the system-side
            // clock needs: a 1.5x title must not advance its lock-screen
            // position at 1x.
            MPNowPlayingInfoPropertyPlaybackRate: Double(player.rate),
        ]
        if cachedDurationSeconds > 0 {
            fields[MPNowPlayingInfoPropertyPlaybackDuration] = cachedDurationSeconds
        }
        PhlixNowPlaying.shared.merge(self, fields)
    }

    /// currentTime() is kCMTimeIndefinite (NaN seconds) before the presentation
    /// loads — the same non-finite class S-mnative-014 keeps off the bridge for
    /// duration. A NaN elapsed time would freeze the lock-screen counter, so it
    /// collapses to the honest 0.
    private static func positionSeconds(_ player: AVPlayer) -> Double {
        let seconds = CMTimeGetSeconds(player.currentTime())
        return seconds.isFinite && seconds >= 0 ? seconds : 0
    }

    /**
     * Fetch the card artwork. media3 loads a setArtworkUri for us; iOS wants a
     * decoded UIImage in the info dict, so the poster is pulled here —
     * fail-soft, off the main thread, and superseded on every re-post: a
     * download that finishes after its URI was replaced, or after this wrapper
     * lost the surface, is dropped (the ownership check in setArtwork is the
     * second door).
     */
    private func loadNowPlayingArtwork() {
        nowPlayingArtworkTask?.cancel()
        nowPlayingArtworkTask = nil
        guard !nowPlayingArtworkUri.isEmpty, let url = URL(string: nowPlayingArtworkUri) else {
            PhlixNowPlaying.shared.setArtwork(self, nil)
            return
        }
        let task = URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            guard let self, let data, let image = UIImage(data: data) else { return }
            let artwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
            DispatchQueue.main.async {
                PhlixNowPlaying.shared.setArtwork(self, artwork)
            }
        }
        nowPlayingArtworkTask = task
        task.resume()
    }

    /**
     * The single remote-command entry point (PhlixNowPlaying routes every
     * MPRemoteCommandCenter target here, and only ever for the current owner).
     *
     * play/pause/toggle drive the LIVE player and announce themselves through
     * the timeControlStatus handler like every other start/stop — this arm mints
     * no event of its own, which is what keeps that handler the sole
     * 'play'/'pause' emitter (S-mnative-001).
     *
     * next/prev are NOT state edges and NOT a seek: they are requests, forwarded
     * to JS as the new skipNext/skipPrevious onPlaybackEvent names, because the
     * queue lives in JS (useQueueStore) and neither platform can move to the next
     * title by itself. Android's PhlixSessionPlayer mints the same two names from
     * the media session's skip commands; the flags that gate them come from the
     * same setNowPlaying payload on both platforms.
     */
    func handleRemoteIntent(_ intent: PhlixRemoteIntent) -> MPRemoteCommandHandlerStatus {
        switch intent {
        case .play:
            guard player != nil else { return .commandFailed }
            play()
            return .success
        case .pause:
            guard player != nil else { return .commandFailed }
            pause()
            return .success
        case .toggle:
            guard let player else { return .commandFailed }
            if player.timeControlStatus == .playing {
                pause()
            } else {
                play()
            }
            return .success
        case .next:
            guard nowPlayingCanSkipNext else { return .invalidPlaybackState }
            onPlaybackEvent?(["event": PhlixNowPlaying.skipNextName])
            return .success
        case .previous:
            guard nowPlayingCanSkipPrevious else { return .invalidPlaybackState }
            onPlaybackEvent?(["event": PhlixNowPlaying.skipPreviousName])
            return .success
        }
    }

    // React Native methods
    // S-mnative-001 (finding mobile-native-001): neither command announces
    // itself any more. play()/pause() flip timeControlStatus, and the KVO
    // handler in observeValue is the sole 'play'/'pause' emitter — a play()
    // against a dead or stalling player used to mint a 'play' frame JS
    // believed, which is exactly how the reporter ended up posting
    // paused:false against a failed load.
    @objc func play() {
        ensureAudioSession()
        player?.play()
        // S-mobile-once-12: AVPlayer.play() resumes/starts at rate 1.0 —
        // adopt the selected speed on every explicit play.
        if playbackRate != 1.0 {
            player?.rate = playbackRate
        }
    }

    @objc func pause() {
        player?.pause()
    }

    // S-mnative-016 (finding mobile-native-016): one honest progress frame
    // minted from the player's COMMITTED state. Every programmatic seek —
    // seekTo() and both startPosition arms — calls this from its seek
    // completion handler, so the new position reaches JS at commit time
    // instead of waiting up to a second for the next periodic tick (which
    // never comes while paused: the observer only fires on time advance).
    // Payload keys mirror the periodic emitter exactly; Android's
    // per-seek emitProgress in seekTo() (S-native-05) is the parity source.
    private func postProgressFrame() {
        guard let player else { return }
        // S-mnative-014: duration rides the KVO cache here too — the seek
        // commit frame must carry the same sanitized value as the tick.
        onProgress?([
            "currentTime": player.currentTime().seconds,
            "duration": cachedDurationSeconds
        ])
        // S-mnative-015 (finding mobile-native-015): the position edge the
        // acceptance names — a seek commit moves the lock-screen scrubber with
        // it instead of leaving it on the pre-seek time. The 1 Hz periodic tick
        // deliberately does NOT write here: with elapsedPlaybackTime +
        // playbackRate in the card, the system advances the displayed position
        // itself, and a per-tick write to a system service would be 1 Hz of
        // churn for a value that is already correct.
        syncNowPlayingPlaybackState(nil)
    }

    @objc func seekTo(_ position: Double) {
        let time = CMTime(seconds: position, preferredTimescale: CMTimeScale(NSEC_PER_SEC))
        // S-mnative-016: post exactly one frame when the seek commits —
        // the old fire-and-forget seek left the JS position stale.
        player?.seek(to: time) { [weak self] _ in
            self?.postProgressFrame()
        }
    }

    // S-native-01: the old `updateVolume`/`updateMuted` methods lived on the
    // VIEW, where the bridge could never reach them (commands land on the
    // manager). The manager's setVolume:/setMuted: now write the live `volume`
    // /`muted` properties above, which apply to the running player via didSet.

    // P3-S4: Picture-in-Picture
    @objc func startPiP() {
        guard AVPictureInPictureController.isPictureInPictureSupported() else { return }
        if #available(iOS 14.0, *) {
            pipController?.startPictureInPicture()
        }
    }

    @objc func stopPiP() {
        if #available(iOS 14.0, *) {
            pipController?.stopPictureInPicture()
        }
    }

    // S-native-04 (findings mobile-native-027/028): the single full-release
    // entry point, iOS mirror of Android's onDropViewInstance()/releasePlayer()
    // (PhlixPlayerView.kt:542/:529). It unwinds EVERYTHING this view holds on
    // the app-global audio stack: player pipeline and observers (cleanup()),
    // Picture-in-Picture, the playerLayer→player retain edge, and the active
    // .playback audio session. cleanup() alone is the per-load partial release
    // (src switch re-activates right after); teardown() is the terminal one.
    // Idempotent by construction — every leg is nil-guarded and the session
    // deactivation is fail-soft — so the drop-hook-then-deinit double call
    // (both fire on real unmount) is safe.
    func teardown() {
        cleanup()
        // Stop PiP BEFORE releasing: an active floating layer keeps the player
        // on life support after the surface is gone — that is the zombie-
        // playback half of finding 028 (Android's releasePlayer detaches the
        // player from its surface the same way). Then drop our reference so
        // the controller's own player retention dies with the view.
        if #available(iOS 14.0, *) {
            pipController?.stopPictureInPicture()
        }
        pipController = nil
        // AVPlayerLayer retains its player; a recycled-but-still-parented
        // wrapper (finding 027's registry-pinned case) must not keep the whole
        // pipeline alive through the layer alone.
        playerLayer?.player = nil
        // S-mnative-010: unwind the brightness override the same way every
        // other app-global leg is unwound here — snapshot restored exactly
        // once (the nil-out makes the drop-then-deinit double call safe).
        restoreBrightness()
        // S-mnative-015: hand the Now Playing surface back the same way every
        // other app-global leg is unwound here — the card is cleared and the
        // skip buttons go inert, so a released player cannot keep a live
        // lock-screen control (identity-checked: a newer load that already took
        // the claim keeps its card). Android's mirror is the withdraw leg in
        // releasePlayer().
        PhlixNowPlaying.shared.relinquish(self)
        deactivateAudioSession()
    }

    // S-native-04 (finding mobile-native-027): the RN drop hook on this
    // architecture. RN 0.88 mounts this legacy view manager through the
    // Fabric interop layer, and the interop layer gives the manager NO
    // per-view drop callback — the adapter that owns the paper view releases
    // it with removeFromSuperview on unmount/recycle. That call is therefore
    // the honest drop signal, and deinit is NOT sufficient: the UI manager tag
    // registry that S-native-01 reads for command routing can keep a recycled
    // wrapper alive indefinitely, so the audio session and observers would
    // stay pinned with no deinit ever running (exactly finding 027). Re-attach
    // without a new src stays released — same posture as Android, which has no
    // re-initialization on re-attach either.
    override func removeFromSuperview() {
        teardown()
        super.removeFromSuperview()
    }

    private func cleanup() {
        if let observer = timeObserver {
            player?.removeTimeObserver(observer)
            timeObserver = nil
        }
        if playerItem != nil {
            playerItem?.removeObserver(self, forKeyPath: "status")
            playerItem?.removeObserver(self, forKeyPath: "isPlaybackBufferEmpty")
            playerItem?.removeObserver(self, forKeyPath: "isPlaybackLikelyToKeepUp")
            // S-mnative-014: strip the duration observer loadVideo armed, and
            // re-zero the cache BEFORE the outgoing item is released — a src
            // switch must never ride the previous title's runtime on the
            // incoming one's first frames (0 = honest "unknown" until the
            // new item's KVO lands).
            playerItem?.removeObserver(self, forKeyPath: "duration")
            cachedDurationSeconds = 0
        }
        // S-mnative-001: strip the edge observer loadVideo armed. cleanup()
        // runs BOTH at the head of loadVideo (src switch) and inside
        // teardown() (terminal release), so the outgoing player is never
        // deallocated with a registered observer, and the release-pause below
        // fires no 'pause' edge for a player this view is deliberately
        // walking away from — the next load announces its own honest edges.
        if player != nil {
            player?.removeObserver(self, forKeyPath: "timeControlStatus")
        }
        NotificationCenter.default.removeObserver(self)
        player?.pause()
        player = nil
        playerItem = nil
    }

    deinit {
        // S-native-04: full terminal release, not just the pipeline unwind —
        // the audio session must not outlive the view even when the view is
        // deallocated without ever hitting the drop hook.
        teardown()
    }
}
