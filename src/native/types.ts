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

export interface PlaybackEvent {
  event: 'ready' | 'play' | 'pause' | 'ended' | 'buffering';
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
  /** Absolute path to the app's documents/files dir, exposed as a constant. */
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
   *                    rp.id against it (equal or a registrable-domain suffix)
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
