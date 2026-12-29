/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/native/types.ts
import { NativeSyntheticEvent, type ViewStyle } from 'react-native';

// RN 0.88's strict type surface no longer exports `NativeModule`; the bridge
// module shape is an open object (methods are declared per-interface below).
type NativeModule = object;

/**
 * The onPlaybackEvent channel. The five STATE edges ('ready', 'play', 'pause',
 * 'ended', 'buffering') are the S-native-02 grammar: one emitter each on both
 * bridges, and JS mirrors them into isPlaying / the server progress reporter.
 *
 * S-mnative-015 (finding mobile-native-015) adds two names of a DIFFERENT kind:
 * 'skipNext' / 'skipPrevious' are REQUESTS, not state edges. A lock-screen /
 * headset skip flips nothing in this player and reports nothing to the server —
 * the queue lives in JS (useQueueStore), so the native side can only ask for the
 * move. They arrive from media3's seek-to-next/previous session commands
 * (Android) and MPRemoteCommandCenter's next/prevTrackCommand (iOS), each
 * minted by exactly one arm, so the one-emitter law keeps its teeth.
 */
export interface PlaybackEvent {
  event:
    | 'ready'
    | 'play'
    | 'pause'
    | 'ended'
    | 'buffering'
    | 'skipNext'
    | 'skipPrevious';
  currentTime?: number;
  duration?: number;
}

export interface DownloadEvent {
  taskId: string;
  status: 'progress' | 'completed' | 'failed' | 'paused';
  progress?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  error?: string;
}

// Native player view props
export interface PhlixPlayerViewProps {
  src?: string;
  autoPlay?: boolean;
  startPosition?: number;
  volume?: number;
  muted?: boolean;
  /**
   * Absolute signed URL of the selected subtitle track (WebVTT), or empty/undefined
   * for "off". The native players side-load this VTT alongside `src`.
   * NOTE(E3-native): the native rendering side (iOS AVMediaSelection sidecar +
   * Android ExoPlayer SubtitleConfiguration) is UNTESTED in CI — there is no
   * device/simulator build that runs in this environment. The JS seam (selection
   * + this prop) is fully wired; verify on-device before relying on it.
   */
  subtitleUrl?: string;
  /**
   * S-mnative-018 (finding mobile-native-019): the Home-button PiP parity
   * gate. iOS auto-enters picture-in-picture when the app goes to the
   * background (`canStartPictureInPictureAutomaticallyFromInline`), while
   * Android's `onHostPause` pauses playback — the Home button behaved
   * oppositely per platform and the divergence was undocumented. The owner
   * ruling (n22, 2026-12-27) keeps the shipped iOS posture as the default and
   * gates it behind this switch: `true` (default) floats the tile, `false`
   * pauses on background like Android.
   *
   * iOS-only PROP: Android exposes no auto-enter-PiP-on-background API, so
   * there is nothing to gate there — its pause IS the off posture. PlayerScreen
   * passes the value on both platforms (Android's manager declares no
   * `@ReactProp` for it, so React Native drops it inertly — the theater guard
   * is the UI: the Settings row renders behind `Platform.OS === 'ios'`, the
   * labeled-divergence shape of PHLIX_PLAYER_ANDROID_ONLY_COMMANDS, inverted).
   * NOTE(E3-native): like every other native rendering leg, the floating
   * behavior is device-verified only.
   */
  autoPictureInPicture?: boolean;
  /** M-MOBILE-90 (review mobile__crossfe Minor 17): the view is laid out
   *  with a style from JS (`styles.player`) — the shadow interface in
   *  PlayerScreen carried it; the canonical type must, or every consumer
   *  re-shadows. */
  style?: ViewStyle;
  onPlaybackEvent?: (event: NativeSyntheticEvent<PlaybackEvent>) => void;
  onProgress?: (event: NativeSyntheticEvent<{ currentTime: number; duration: number }>) => void;
  onError?: (event: NativeSyntheticEvent<{ error: string }>) => void;
}

/**
 * S-mobile-once-55 (finding phlix-mobile-once-056): how the video fills the
 * surface. These ARE the wire values for the `setVideoGravity` command —
 * the native arms (LIVE since S-mobile-once-55b) map them per platform:
 * iOS AVPlayerLayerVideoGravity resizeAspect / resizeAspectFill / resize;
 * Android Media3 AspectRatioFrameLayout RESIZE_MODE_FIT / RESIZE_MODE_ZOOM /
 * RESIZE_MODE_FILL. NOTE(devices): like every other native rendering leg in
 * this repo the visual result is UNTESTED in CI (no device/simulator build
 * runs here); the JS wiring, typing, and roster law are what this program
 * can prove.
 */
export type AspectMode = 'fit' | 'fill' | 'stretch';

/** Selector order: the default first, then the two "zoom in" stances. */
export const ASPECT_MODES: readonly AspectMode[] = ['fit', 'fill', 'stretch'];

export const ASPECT_MODE_LABELS: Record<AspectMode, string> = {
  fit: 'Fit screen',
  fill: 'Fill screen',
  stretch: 'Stretch',
};

/**
 * S-native-01 (findings mobile-native-001/029/030): the single honest
 * declaration of the player view's COMMAND surface. The retired
 * PhlixPlayerInterface declared NativeModule METHODS (play/pause/…/
 * getCurrentPosition/getDuration) that exist on NEITHER platform — the player
 * is a requireNativeComponent VIEW, driven by
 * UIManager.dispatchViewManagerCommand(nodeHandle, name, args) with exactly
 * these names.
 *
 * LIVE names MUST match the native managers byte-for-byte:
 *   - ios/LocalPods/PhlixPlayer/PhlixPlayerViewManager.m — RCT_EXTERN_METHOD,
 *     each taking `reactTag:` as its first argument (the bridge/interop layer
 *     prepends the view tag when routing a dispatched command).
 *   - android/app/src/main/java/com/phlixmobile/player/PhlixPlayerViewManager.kt
 *     — receiveCommand branches.
 * The declared surface is the union of the LIVE names (already on at least one
 * bridge) and the PENDING names enumerated in PHLIX_PLAYER_PENDING_COMMANDS
 * (interface provisioned ahead of the native arms, on NEITHER manager yet).
 * Cross-platform commands are the shared eleven (setBrightness + setVideoGravity
 * graduated at S-mobile-once-55b: both bridges carry the screen-brightness arm
 * and the resize-gravity arm; the startPiP/stopPiP pair graduated at
 * S-mobile-once-13 — finding mobile-once-031: Android's receiveCommand grew
 * the PiP arms (PhlixPlayerView.kt startPiP/stopPiP → MainActivity.
 * enterPhlixPictureInPicture + manifest supportsPictureInPicture), and
 * PlayerScreen renders the control on both platforms). setPlaybackRate joined the shared set at
 * S-mobile-once-12 (finding mobile-once-012): both bridges carry a
 * 0.5..3.0 rate arm (AVPlayer.rate / Media3 PlaybackParameters). setAudioTrack
 * graduated at S-mobile-once-10b (finding mobile-once-010): both bridges now
 * implement the audio-rendition switch (AVPlayer selectMediaOption on the
 * audible AVMediaSelectionGroup / Media3 setTrackSelectionOverride).
 *
 * NativeAudioSelectionBoundary.test.ts asserts declared === live-on-bridges ∪
 * pending against both managers — the typed interface cannot fabricate
 * commands, and a pending name that graduates onto the bridges without being
 * retired from PHLIX_PLAYER_PENDING_COMMANDS reddens the same tripwire.
 */
export const PHLIX_PLAYER_COMMANDS = {
  play: 'play',
  pause: 'pause',
  seekTo: 'seekTo',
  setVolume: 'setVolume',
  setMuted: 'setMuted',
  // S-mobile-once-12 (finding mobile-once-012): the playback-rate arm —
  // a number in 0.5..3.0 on BOTH bridges (AVPlayer.rate / Media3
  // PlaybackParameters).
  setPlaybackRate: 'setPlaybackRate',
  // S-mobile-once-13 (finding mobile-once-031): the PiP pair joined the
  // shared set — Android grew receiveCommand arms + the
  // MainActivity.enterPhlixPictureInPicture entry + the manifest
  // supportsPictureInPicture declaration; args stay empty on both bridges.
  startPiP: 'startPiP',
  stopPiP: 'stopPiP',
  // S-mobile-once-10 (finding mobile-once-010) staged this name; S-mobile-once-
  // 10b landed the arms (AVPlayer selectMediaOption on the audible group /
  // Media3 setTrackSelectionOverride). The single argument is the track's
  // NUMBERIC per-type ordinal `index` — the server's media_a{index}.m3u8
  // numbering, which matches the audio rendition order inside the master
  // playlist. It is deliberately NOT the wire `id`: that is a media_streams DB
  // uuid which never appears in the manifest, so the ordinal is the only join
  // key the JS rails and both natives share. Out-of-range indices are ignored
  // view-side (a stale selection must never break a working player).
  setAudioTrack: 'setAudioTrack',
  // S-mobile-once-55 (finding phlix-mobile-once-056) STAGED these two names;
  // S-mobile-once-55b LANDED the arms (iOS UIScreen.main.brightness +
  // AVPlayerLayerVideoGravity; Android WindowManager screenBrightness +
  // AspectRatioFrameLayout.RESIZE_MODE_*) and graduated both. Both take ONE
  // argument: setBrightness a number 0..1 (screen-level override — app-window-
  // scoped on Android, system-wide on iOS: documented divergence),
  // setVideoGravity an AspectMode wire string ('fit' | 'fill' | 'stretch').
  // A future re-stage re-enters PHLIX_PLAYER_PENDING_COMMANDS.
  setBrightness: 'setBrightness',
  setVideoGravity: 'setVideoGravity',
  // S-mobile-once-14/14b (finding phlix-mobile-once-032): the subtitle
  // appearance arm — ONE dictionary argument {fontSizeFraction, fontColor,
  // backgroundMode, offsetFraction}. LIVE on the Android bridge (Media3
  // CaptionStyleCompat via SubtitleView.setStyle, rebuilt by S-monce-001);
  // labeled ANDROID_ONLY below because iOS renders
  // subtitles through AVPlayer's own WebVTT layer, which exposes no public
  // styling API. PlayerScreen never dispatches it on iOS (Platform guard),
  // so the silently-dropped dispatch the pending law fears cannot occur.
  setSubtitleStyle: 'setSubtitleStyle',
  // S-monce-049 (finding phlix-mobile-once-066): the subtitle render-DELAY
  // arm — ONE number argument, seconds, web's law (positive = captions
  // paint later, window ±10 s on a 0.1 s grid; the JS door normalizes, the
  // view re-clamps — bridge input is untrusted). LIVE on the Android bridge:
  // SubtitleDelayDataSource re-stamps every WebVTT cue by +delay at read
  // time (the cue-stamp twin of web's captionRenderTime window law — see
  // src/native/subtitleDelay.ts). Labeled ANDROID_ONLY below: iOS renders
  // subtitles inside AVPlayer's own WebVTT layer, which exposes no public
  // timing API for cue stamps, and the sidecar path there is still the
  // TODO(E3-native) seam — a fake iOS arm would be the M-MOBILE-33 theater
  // class, so PlayerScreen gates the dispatch behind Platform.OS (the same
  // once-14 divergence shape as setSubtitleStyle).
  setSubtitleDelay: 'setSubtitleDelay',
  // S-mnative-015 (finding mobile-native-015): the now-playing arm — ONE
  // dictionary {title, artworkUri, canSkipNext, canSkipPrevious} that feeds the
  // platform media-session surface: Android's media3 MediaSessionService
  // (lock-screen/notification title + art + the skip buttons' enabled commands)
  // and iOS's MPNowPlayingInfoCenter card + MPRemoteCommandCenter skip flags.
  // CROSS_PLATFORM: both bridges carry a real arm (Android
  // PhlixPlayerViewManager.kt receiveCommand, iOS
  // PhlixPlayerViewManager.m setNowPlaying:options:), so unlike the labeled
  // ANDROID_ONLY subtitle pair this name dispatches unconditionally. The
  // payload is deliberately NOT a prop and never re-prepares the stream: the
  // title resolves from metadata AFTER src loads (M-MOBILE-44) and a src write
  // would restart playback (the S-mnative-012 drop-out law).
  setNowPlaying: 'setNowPlaying',
} as const;

/** Every command name any supported bridge can receive. */
export type PhlixPlayerCommandName =
  (typeof PHLIX_PLAYER_COMMANDS)[keyof typeof PHLIX_PLAYER_COMMANDS];

/**
 * Commands declared on the interface but implemented on NEITHER bridge yet —
 * the native legs are deferred work with a named owning step. Never dispatch a
 * pending name: dispatchPlayerCommand fails fast on it, and
 * NativeAudioSelectionBoundary.test.ts pins both the pending list's contents
 * and its absence from both managers. A pending name graduates by MOVING out
 * of this list into the live expectations (and, once on both platforms, into
 * PHLIX_PLAYER_CROSS_PLATFORM_COMMANDS) in the same step that lands its arms.
 *
 * Current roster: EMPTY. S-mobile-once-55b landed the arms for the duo
 * S-mobile-once-55 had staged (finding phlix-mobile-once-056), retiring the
 * names exactly as the graduation law demands. The MECHANISM stays: the next
 * staged name enters this list and graduates by moving into the live
 * expectations in the step that lands its arms.
 */
export const PHLIX_PLAYER_PENDING_COMMANDS: readonly PhlixPlayerCommandName[] = [];

/**
 * Commands implemented on BOTH bridges (safe to dispatch unconditionally).
 * setAudioTrack graduated in S-mobile-once-10b, setBrightness +
 * setVideoGravity in S-mobile-once-55b, and the startPiP/stopPiP pair in
 * S-mobile-once-13 (finding mobile-once-031), making the shared set eleven.
 * S-mnative-015 (finding mobile-native-015) added setNowPlaying — the media-
 * session arm — on BOTH bridges, so the shared set is twelve.
 */
export const PHLIX_PLAYER_CROSS_PLATFORM_COMMANDS: readonly PhlixPlayerCommandName[] = [
  'play',
  'pause',
  'seekTo',
  'setVolume',
  'setMuted',
  'setPlaybackRate',
  'startPiP',
  'stopPiP',
  'setAudioTrack',
  'setBrightness',
  'setVideoGravity',
  'setNowPlaying',
];

/** Commands iOS exports but Android's receiveCommand has no branch for. */
export const PHLIX_PLAYER_IOS_ONLY_COMMANDS: readonly PhlixPlayerCommandName[] = [
  // Honestly EMPTY since S-mobile-once-13 (finding mobile-once-031): the last
  // pair (startPiP/stopPiP) landed its Android arms. The mechanism stays so a
  // future iOS-only command is labeled, never silently shipped —
  // NativeAudioSelectionBoundary.test.ts derives this set from the real
  // managers, so any drift reddens the suite.
];

/**
 * S-mobile-once-14/14b (finding phlix-mobile-once-032): the mirror roster —
 * commands Android's receiveCommand branches on but the iOS manager does NOT
 * export. The honest label for setSubtitleStyle: iOS renders subtitles inside
 * AVPlayer's own WebVTT layer, and Apple exposes NO public styling API for it
 * (AVTextStyleSettings is private — shipping against it is an App-Review
 * rejection class; the user-global Media Accessibility captions are outside an
 * app's control by design). A fake iOS arm would be exactly the M-MOBILE-33
 * theater this estate deletes on sight, so the name stays real on the platform
 * that can honor it and PlayerScreen gates the dispatch behind
 * Platform.OS === 'android' (the pre-once-13 PiP-control precedent, inverted).
 * NativeAudioSelectionBoundary.test.ts DERIVES this set from the real managers
 * (android ∖ ios), so a graduation onto iOS without retiring the name here —
 * or a hand-edited roster that drifts from the bridges — reddens the suite.
 */
export const PHLIX_PLAYER_ANDROID_ONLY_COMMANDS: readonly PhlixPlayerCommandName[] = [
  'setSubtitleStyle',
  // S-monce-049: the delay arm joins for the same reason the styling arm is
  // here — AVPlayer's WebVTT layer has no public cue-timing API.
  'setSubtitleDelay',
];

/**
 * Subtitle appearance vocabulary — S-mobile-once-14 (finding
 * phlix-mobile-once-032). SINGLE SOURCE for the Settings pickers, the store's
 * sanitize door, and the PlayerScreen bridge payload; the Android arm maps
 * these onto a Media3 CaptionStyleCompat handed to SubtitleView.setStyle
 * (S-mobile-once-14b; rebuilt on the real 1.4.1 surface by S-monce-001).
 *
 * textHeightFraction is the Media3 fractional size (text height as a fraction
 * of the video view's height); 0.0533 mirrors SubtitleView's own default so
 * 'normal' is a no-op against the stock rendering.
 */
export const SUBTITLE_FONT_SIZE_OPTIONS = [
  { value: 'small', label: 'Small', textHeightFraction: 0.04 },
  { value: 'normal', label: 'Normal', textHeightFraction: 0.0533 },
  { value: 'large', label: 'Large', textHeightFraction: 0.07 },
  { value: 'xlarge', label: 'Extra large', textHeightFraction: 0.09 },
] as const;

export type SubtitleFontSize =
  (typeof SUBTITLE_FONT_SIZE_OPTIONS)[number]['value'];

export const SUBTITLE_FONT_SIZE_VALUES: readonly string[] =
  SUBTITLE_FONT_SIZE_OPTIONS.map((option) => option.value);

/** Cue backdrop: none = transparent, shadow = edge stroke, box = the window
 * behind the cue block (Media3 windowColor). */
export const SUBTITLE_BACKGROUND_MODES = ['none', 'shadow', 'box'] as const;

export type SubtitleBackgroundMode =
  (typeof SUBTITLE_BACKGROUND_MODES)[number];

/** Picker palette (device-local text colors, hex — android.graphics.Color
 * parses these directly; the store whitelists the SHAPE, not the roster, so a
 * cross-device-synced odd-but-valid hex survives while garbage drops). */
export const SUBTITLE_COLOR_OPTIONS = [
  { value: '#FFFFFF', label: 'White' },
  { value: '#FFE100', label: 'Yellow' },
  { value: '#7FE7FF', label: 'Sky blue' },
  { value: '#FF9BD2', label: 'Pink' },
] as const;

export const SUBTITLE_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** Vertical offset as a fraction of the video-view height (0 = flush). */
export const SUBTITLE_OFFSET_OPTIONS = [
  { value: 0, label: 'None' },
  { value: 0.06, label: 'A little' },
  { value: 0.12, label: 'Medium' },
  { value: 0.2, label: 'High' },
] as const;

export const SUBTITLE_OFFSET_MAX = 0.25;

/** Neutral defaults — persisted state starts here; sanitize rejects drop back
 * to these exact values (reused by the store and the settings rows). */
export const DEFAULT_SUBTITLE_APPEARANCE = {
  subtitleFontSize: 'normal' as SubtitleFontSize,
  subtitleFontColor: '#FFFFFF',
  subtitleBackgroundMode: 'none' as SubtitleBackgroundMode,
  subtitleOffset: 0,
};

/** The four persisted appearance slots (store keys). */
export type SubtitleAppearanceFields =
  | keyof typeof DEFAULT_SUBTITLE_APPEARANCE;

/**
 * Native download module surface. Method signatures + event names + payload keys
 * MUST stay byte-for-byte aligned across this TS interface, the iOS module
 * (`ios/LocalPods/PhlixPlayer/PhlixDownloader.swift` + `.m`) and the Android
 * module (`android/.../download/PhlixDownloaderModule.kt`).
 *
 * NOTE(E4-native): the native iOS/Android implementations are UNTESTED in CI —
 * there is no device/simulator build that runs in this environment. When this
 * module is ABSENT (Jest + a build whose native registration failed),
 * DownloadService now fails the task loudly with the named missing-module
 * error (MW-027) — the old simulated downloader that faked completion is gone.
 */
export interface PhlixDownloaderInterface extends NativeModule {
  /**
   * Begin (or resume) a background download of `url` to `localPath`.
   * @param taskId          Caller-owned id echoed back on every event.
   * @param url             Signed direct-play stream URL (E2 getStreamUrl).
   * @param localPath       Absolute destination path in the app's files dir.
   * @param resumeOffset    Bytes already on disk to resume from (0 = fresh).
   * @param totalBytesHint  Expected total size, or 0 if unknown (native reports
   *                        the real size from Content-Length as it streams).
   */
  startDownload(
    taskId: string,
    url: string,
    localPath: string,
    resumeOffset: number,
    totalBytesHint: number,
  ): void;
  pauseDownload(taskId: string): void;
  resumeDownload(taskId: string): void;
  cancelDownload(taskId: string): void;
  /** Delete a downloaded file from disk. Resolves even if the file is absent. */
  deleteFile(localPath: string): Promise<boolean>;
  /**
   * S-mnative-005 (finding mobile-native-005): acknowledge that JS has
   * PROCESSED the terminal (complete/error) frame for `taskId`. Both native
   * modules queue every terminal frame until this ack — a frame produced
   * while no JS listener was attached replays on the next attach instead of
   * stranding the row 'downloading'. On iOS the ack is also what prunes the
   * destinations ledger for a completed task (the ledger anchor survives
   * kComplete until then). Fire-and-forget on both bridges.
   */
  acknowledgeTerminal(taskId: string): void;
  /**
   * S-mnative-005: boot-reconcile probe — does the destination file exist?
   * The cold-boot zombie consults it before re-queuing, so a finished-but-
   * unacked download settles from disk instead of streaming again from zero.
   * Containment-validated on both bridges; an escaping or absent path
   * resolves false, never rejects.
   */
  fileExists(localPath: string): Promise<boolean>;
  /**
   * Absolute path to the app's documents/files dir, exposed as a constant.
   */
  documentsPath?: string;
}

/**
 * Native download event names. Shared CONCEPTUALLY with the iOS/Android modules —
 * keep these strings identical to the event names emitted natively.
 */
export const DOWNLOAD_EVENTS = {
  progress: 'PhlixDownloadProgress',
  complete: 'PhlixDownloadComplete',
  error: 'PhlixDownloadError',
  paused: 'PhlixDownloadPaused',
  // S-mnative-005 (finding mobile-native-005, RN-003 facet): the explicit
  // constraint channel. Android emits it when the foreground promotion
  // fails (the run may hit background-execution limits); iOS DECLARED the
  // name in supportedEvents but never emits — a background URLSession has
  // no promotion step. Advisory: never queued for terminal replay.
  constraint: 'PhlixDownloadConstraint',
} as const;

/** Payload of a `PhlixDownloadProgress` event. */
export interface DownloadProgressPayload {
  taskId: string;
  downloadedBytes: number;
  totalBytes: number;
}

/** Payload of a `PhlixDownloadComplete` event. */
export interface DownloadCompletePayload {
  taskId: string;
  localPath: string;
}

/** Payload of a `PhlixDownloadError` event. */
export interface DownloadErrorPayload {
  taskId: string;
  error: string;
}

/** Payload of a `PhlixDownloadPaused` event. */
export interface DownloadPausedPayload {
  taskId: string;
  downloadedBytes: number;
}

/**
 * Payload of a `PhlixDownloadConstraint` event (S-mnative-005). `constraint`
 * is the machine name ('foreground_promotion_failed'); `detail` is the raw
 * platform reason for field diagnosis (never user-facing copy — the JS lane
 * maps it to store prose).
 */
export interface DownloadConstraintPayload {
  taskId: string;
  constraint: string;
  detail: string;
}

/**
 * Native WebAuthn / passkey authenticator surface (slice E10e).
 *
 * Method signatures MUST stay byte-for-byte aligned across this TS interface,
 * the iOS module (`ios/LocalPods/PhlixPlayer/PhlixWebAuthn.swift` + `.m`,
 * `ASAuthorizationPlatformPublicKeyCredentialProvider`, iOS 15+) and the Android
 * module (`android/.../webauthn/PhlixWebAuthnModule.kt`, AndroidX Credential
 * Manager).
 *
 * The bridge is intentionally THIN: it takes the server's WebAuthn options as a
 * JSON STRING and returns the authenticator's attestation/assertion as a JSON
 * STRING the server's verify endpoint expects. All base64url <-> binary encoding
 * happens natively, so JS never decodes anything.
 *
 * NOTE(E10e-native): the native iOS/Android implementations are UNTESTED in CI —
 * there is no device/simulator build that runs in this environment, and the
 * passkey ceremony itself can ONLY run on a real device (the platform shows the
 * system biometric/PIN sheet). The JS wrapper (`src/native/PhlixWebAuthn.ts`)
 * throws a clear "passkeys unavailable" error when this module is absent, so
 * Jest + non-native runs stay functional.
 */
export interface PhlixWebAuthnInterface extends NativeModule {
  /**
   * Whether platform passkeys are available (iOS 15+ / Android with Credential
   * Manager + a configured screen lock). Resolves false rather than rejecting on
   * unsupported platforms.
   */
  isSupported(): Promise<boolean>;
  /**
   * Run the registration (attestation) ceremony.
   * @param optionsJson The raw `PublicKeyCredentialCreationOptions` JSON string
   *                    from `POST /auth/webauthn/register/options`.
   * @param expectedRpId Hostname of the CONNECTED server (hostOf of the API
   *                    base). S-native-15: the bridge re-verifies the options'
   *                    rp.id against it (equal, or the host is the rpId plus
   *                    exactly one leading label — a bounded suffix, not a
   *                    public-suffix-aware domain test; S-mnative-026)
   *                    and rejects the ceremony fail-closed on mismatch or a
   *                    missing rp.id — the JS pin is not the only gate.
   * @returns A JSON string of the attestation credential:
   *          `{ id, rawId, type:'public-key', response:{ clientDataJSON,
   *          attestationObject } }` with base64url-encoded binary fields.
   *          Rejects on user cancel / error / rp-id refusal.
   */
  register(optionsJson: string, expectedRpId: string): Promise<string>;
  /**
   * Run the authentication (assertion) ceremony.
   * @param optionsJson The raw `PublicKeyCredentialRequestOptions` JSON string
   *                    from `POST /auth/webauthn/login/options`.
   * @param expectedRpId Hostname of the CONNECTED server — see register(): the
   *                    bridge refuses a ceremony whose rpId is not bound to it.
   * @returns A JSON string of the assertion:
   *          `{ id, rawId, type, response:{ clientDataJSON, authenticatorData,
   *          signature, userHandle } }` with base64url-encoded binary fields.
   *          Rejects on user cancel / error / rp-id refusal.
   */
  authenticate(optionsJson: string, expectedRpId: string): Promise<string>;
}

/**
 * M7 (deferred lane): CSPRNG byte source for stable device identity.
 *
 * Android: java.security.SecureRandom (PhlixRandomModule.kt).
 * iOS: SecRandomCopyBytes / kSecRandomDefault (PhlixRandom.swift + .m bridge).
 *
 * The wrapper (src/native/PhlixRandom.ts) treats module-absent and native
 * reject identically (null) so deviceIdentity.ts can fall back to its
 * documented Math.random path (Jest, bridge-down) without crashing.
 */
export interface PhlixRandomInterface extends NativeModule {
  /** Resolves `byteCount` CSPRNG bytes as a lowercase hex string. */
  randomHex(byteCount: number): Promise<string>;
}

/**
 * S-monce-026 (finding mobile-once-027): photo save-to-gallery + system share.
 *
 * Method signatures MUST stay byte-for-byte aligned across this TS interface,
 * the iOS module (`ios/LocalPods/PhlixPlayer/PhlixPhotoSaver.swift` + `.m`,
 * PHPhotoLibrary addOnly / UIActivityViewController) and the Android module
 * (`android/.../photos/PhlixPhotoSaverModule.kt`, MediaStore.Images /
 * ACTION_SEND chooser).
 *
 * `url` is the server's SIGNED `full_url` (token embedded — no auth header);
 * `fileName` is the sanitized display name from the JS wrapper
 * (`deriveSaveFileName` in src/native/PhlixPhotoSaver.ts).
 *
 * Reject codes shared by both platforms: `E_PHOTO_ARGS` (not an http(s) URL),
 * `E_PHOTO_PERM` (the OS refused the gallery write — iOS addOnly denial; on
 * Android the legacy grant is requested JS-side, so this is a MediaStore
 * SecurityException), anything else is an operational failure.
 *
 * NOTE(E3-native convention): the native arms are CI-compile-gated only —
 * no device/simulator run happens in this venue.
 */
export interface PhlixPhotoSaverInterface extends NativeModule {
  /**
   * Download `url` and insert it into the system photo library
   * (Android MediaStore Pictures / iOS PHPhotoLibrary addOnly).
   * Resolves a human-readable location string.
   */
  savePhoto(url: string, fileName: string): Promise<string>;
  /**
   * Present the SYSTEM share sheet with the photo (Android ACTION_SEND
   * chooser / iOS UIActivityViewController). Resolves once the sheet is up.
   */
  sharePhoto(url: string, fileName: string): Promise<string>;
}

/**
 * S-monce-027 (finding mobile-once-028): the LAN multicast pump behind
 * "Nearby servers" discovery.
 *
 * Method signatures MUST stay byte-for-byte aligned across this TS interface,
 * the iOS module (`ios/LocalPods/PhlixPlayer/PhlixDiscovery.swift` + `.m`) and
 * the Android module (`android/.../discovery/PhlixDiscoveryModule.kt`).
 *
 * The SPLIT IS DELIBERATE: every protocol byte is produced and consumed in JS
 * (`src/services/discovery/**` — the M-SEARCH text and the mDNS PTR query are
 * built there and asserted in unit tests), and the native arm is a dumb,
 * bounded UDP multicast pump. It binds an ephemeral socket, joins the group
 * each request names, sends the outbound payload, collects every inbound
 * datagram for `timeoutMs`, then closes. It parses NOTHING — a socket library
 * is the one thing this seat must not add to package.json, and keeping the
 * native side format-agnostic is what lets the whole protocol surface stay
 * testable on node.
 *
 * `requestsJson` is a JSON array of
 *   `{ protocol: 'ssdp' | 'mdns', group: string, port: number, payloadBase64: string }`
 * The result is a JSON array of `{ protocol, data }` (`data` is base64 of the
 * raw received datagram), one per inbound datagram, `protocol` echoed from the
 * request that could have produced it.
 *
 * Reject codes shared by both platforms: `E_DISCOVERY_ARGS` (malformed
 * requestsJson), `E_DISCOVERY_PERM` (the OS refused local-network access —
 * on iOS the user denied the local-network prompt; the NSLocalNetworkUsage-
 * Description in Info.plist is the declaration half), anything else is an
 * operational socket failure.
 *
 * NOTE(E3-native convention / DV-004): the native arms are CI-compile-gated
 * only — no device/simulator run happens in this venue, and real multicast
 * reception cannot be exercised from a node process. The device-verification
 * register row DV-004 records the owed hardware legs.
 */
export interface PhlixDiscoveryInterface extends NativeModule {
  /**
   * Run one bounded multicast capture window. Resolves the JSON array of
   * captured datagrams (possibly empty — "found nothing" is a success, not an
   * error). Rejects only on an argument/permission/transport failure.
   */
  runProbe(requestsJson: string, timeoutMs: number): Promise<string>;
}
