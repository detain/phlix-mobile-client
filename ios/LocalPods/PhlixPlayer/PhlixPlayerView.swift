// ios/LocalPods/PhlixPlayer/PhlixPlayerView.swift
import AVKit
import AVFoundation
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

    @objc func startPiP(_ reactTag: NSNumber) {
        withPlayerView(reactTag) { $0.startPiP() }
    }

    @objc func stopPiP(_ reactTag: NSNumber) {
        withPlayerView(reactTag) { $0.stopPiP() }
    }
}

class PhlixPlayerViewWrapper: UIView {
    private var player: AVPlayer?
    private var playerLayer: AVPlayerLayer?
    private var timeObserver: Any?
    private var playerItem: AVPlayerItem?
    private var pipController: AVPictureInPictureController?

    // Event emitter
    @objc var onPlaybackEvent: RCTDirectEventBlock?
    @objc var onProgress: RCTDirectEventBlock?
    @objc var onError: RCTDirectEventBlock?

    // Properties
    @objc var src: String = "" {
        didSet { loadVideo() }
    }

    // S-native-02 (finding mobile-native-010): RN does not specify prop
    // application order, so `src` can land BEFORE these two and loadVideo()
    // runs on the ivar defaults (autoPlay=true, position=0). As plain stored
    // props the later writes changed only ivars nobody re-read: the "don't
    // autoplay" preference lost to an autoplaying video and history-resume
    // started from zero. Each didSet re-applies the settled value to a LIVE
    // player, mirroring Android's setAutoPlay/setStartPosition. Event grammar
    // law (finding mobile-native-026, one cross-platform contract): 'pause'
    // is emitted only when playback actually stopped — so the autoPlay=false
    // arm stays silent on an already-paused player.
    @objc var autoPlay: Bool = true {
        didSet {
            guard oldValue != autoPlay, let player else { return }
            if autoPlay {
                play()
            } else if player.timeControlStatus != .paused {
                // Running or stalled-while-waiting: honoring autoPlay=false
                // means pausing. Already .paused (or waiting after an explicit
                // pause): no edge, no event — pause() must not fabricate one.
                pause()
            }
        }
    }

    @objc var startPosition: Double = 0 {
        didSet {
            guard oldValue != startPosition, let player, startPosition > 0 else { return }
            player.seek(to: CMTime(seconds: startPosition, preferredTimescale: CMTimeScale(NSEC_PER_SEC)))
        }
    }

    // E3-native (UNTESTED in CI): selected subtitle VTT URL, "" = off.
    // AVPlayer cannot trivially side-load a remote sidecar WebVTT into a plain
    // AVURLAsset; full support needs an AVMutableComposition / AVAssetResourceLoader
    // sidecar pipeline. We store the selection and re-load so the seam is in place;
    // deep rendering is deferred and must be verified on-device.
    @objc var subtitleUrl: String = "" {
        didSet {
            // TODO(E3-native): render selected subtitleUrl via AVMutableComposition
            // (merge external WebVTT as a text track) or AVAssetResourceLoaderDelegate.
            // Re-load only when the source is already set and the value changed.
            if !src.isEmpty && oldValue != subtitleUrl {
                loadVideo()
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

    /// Single source of truth mapping (volume, muted) onto the live player.
    private func applyVolumeState() {
        let clamped = max(0, min(1, volume))
        player?.volume = muted ? 0 : clamped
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
        playerLayer?.videoGravity = .resizeAspect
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
        guard !src.isEmpty else { return }

        // Clean up previous player
        cleanup()

        // Create asset and player item
        guard let url = URL(string: src) else {
            onError?(["error": "Invalid URL"])
            return
        }

        let asset = AVURLAsset(url: url)
        playerItem = AVPlayerItem(asset: asset)
        player = AVPlayer(playerItem: playerItem)

        playerLayer?.player = player

        // P3-S4: Set up Picture-in-Picture when player is ready
        if #available(iOS 14.0, *) {
            if let layer = playerLayer {
                pipController = AVPictureInPictureController(playerLayer: layer)
                pipController?.canStartPictureInPictureAutomaticallyFromInline = true
            }
        }

        // Apply current volume/muted state to the freshly created player.
        applyVolumeState()

        // Observe player status
        playerItem?.addObserver(self, forKeyPath: "status", options: [.new], context: nil)
        // MOB-10: buffering feedback (Android parity: 'buffering' → 'ready').
        playerItem?.addObserver(self, forKeyPath: "isPlaybackBufferEmpty", options: [.new], context: nil)
        playerItem?.addObserver(self, forKeyPath: "isPlaybackLikelyToKeepUp", options: [.new], context: nil)

        // Add time observer
        let interval = CMTime(seconds: 1.0, preferredTimescale: CMTimeScale(NSEC_PER_SEC))
        timeObserver = player?.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] time in
            self?.onProgress?([
                "currentTime": time.seconds,
                "duration": self?.playerItem?.duration.seconds ?? 0
            ])
        }

        // Seek to start position
        if startPosition > 0 {
            let seekTime = CMTime(seconds: startPosition, preferredTimescale: CMTimeScale(NSEC_PER_SEC))
            player?.seek(to: seekTime)
        }

        if autoPlay {
            // S-native-02 (finding mobile-native-026): autoplay routes through
            // play() so it emits the 'play' event. The old bare player?.play()
            // left the JS playing-flag false on an actually-playing video
            // until the first onProgress tick, while Android's listener already
            // spoke 'play' on autoplay. play() keeps the S-mobile-once-12 rate
            // adoption and the M-MOBILE-02 audio-session arm as one source.
            play()
        }

        // Observe playback end
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(playerDidFinishPlaying),
            name: .AVPlayerItemDidPlayToEndTime,
            object: playerItem
        )
    }

    override func observeValue(forKeyPath keyPath: String?, of object: Any?, change: [NSKeyValueChangeKey : Any]?, context: UnsafeMutableRawPointer?) {
        if keyPath == "status" {
            if playerItem?.status == .readyToPlay {
                onPlaybackEvent?(["event": "ready"])
            } else if playerItem?.status == .failed {
                // S-native-20: scrub signed-URL credentials before the error
                // string crosses the bridge to the JS console lane.
                let raw = playerItem?.error?.localizedDescription ?? "Unknown error"
                onError?(["error": Self.scrubbedForLog(raw)])
            }
        } else if keyPath == "isPlaybackBufferEmpty" {
            if playerItem?.isPlaybackBufferEmpty == true {
                onPlaybackEvent?(["event": "buffering"])
            }
        } else if keyPath == "isPlaybackLikelyToKeepUp" {
            if playerItem?.isPlaybackLikelyToKeepUp == true {
                onPlaybackEvent?(["event": "ready"])
            }
        }
    }

    @objc private func playerDidFinishPlaying() {
        onPlaybackEvent?(["event": "ended"])
    }

    // M-MOBILE-02 (review mobile__casualgamer): a .playback-category audio
    // session is what actually buys background/lockscreen playback (paired
    // with UIBackgroundModes=[audio] in Info.plist). Without it AVPlayer
    // silences the moment the app backgrounds — the "music in pocket" path
    // died here. Fail-soft: a session that refuses to configure must never
    // block the video itself; only the background promise degrades.
    private func ensureAudioSession() {
        #if os(iOS)
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback)
            try session.setActive(true)
        } catch {
            // Foreground playback continues; nothing else to do.
        }
        #endif
    }

    // React Native methods
    @objc func play() {
        ensureAudioSession()
        player?.play()
        // S-mobile-once-12: AVPlayer.play() resumes/starts at rate 1.0 —
        // adopt the selected speed on every explicit play.
        if playbackRate != 1.0 {
            player?.rate = playbackRate
        }
        onPlaybackEvent?(["event": "play"])
    }

    @objc func pause() {
        player?.pause()
        onPlaybackEvent?(["event": "pause"])
    }

    @objc func seekTo(_ position: Double) {
        let time = CMTime(seconds: position, preferredTimescale: CMTimeScale(NSEC_PER_SEC))
        player?.seek(to: time)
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

    private func cleanup() {
        if let observer = timeObserver {
            player?.removeTimeObserver(observer)
            timeObserver = nil
        }
        if playerItem != nil {
            playerItem?.removeObserver(self, forKeyPath: "status")
            playerItem?.removeObserver(self, forKeyPath: "isPlaybackBufferEmpty")
            playerItem?.removeObserver(self, forKeyPath: "isPlaybackLikelyToKeepUp")
        }
        NotificationCenter.default.removeObserver(self)
        player?.pause()
        player = nil
        playerItem = nil
    }

    deinit {
        cleanup()
    }
}
