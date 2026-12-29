# Phlix Mobile — Developer Guide

This document provides technical documentation for developers working on Phlix Mobile.

> Estate shorthand used below (wire law, lane, venue, mint, rails) is defined in the README's *Reading the docs* glossary — see [README.md](README.md#reading-the-docs).

## Architecture Overview

Phlix Mobile follows a **modular architecture** with clear separation of concerns:

```
src/
├── api/           # API communication layer (typed managers + axios client)
├── components/    # Reusable UI components (domain-grouped subfolders)
├── hub/           # Hub auth service + relay token provider (federation lane)
├── i18n/          # Keyed display copy: t() resolver + lang/ catalog + pinned-file list
├── native/        # Native module TypeScript interfaces + guarded wrappers
├── navigation/    # Navigation configuration (root navigator, deep links)
├── screens/       # Screen-level components (root + admin/ + feature subfolders)
├── services/      # Business logic services (storage, downloads, progress)
├── store/         # Zustand modules WITHOUT the use* convention (see trap below)
├── stores/        # Zustand hooks (use*Store.ts) — the main state layer
├── syncplay/      # SyncPlay wire client (service, transport, relay, endpoints, catalog)
├── theme/         # Design tokens + server-theme resolution and consumer hooks
├── types/         # TypeScript type definitions
├── utils/         # Utility functions
└── App.tsx        # Root component (boot registration lives in the root-level index.js)
```

> **The store-vs-stores trap.** There are TWO state directories with confusingly
> similar names: `src/stores/` holds the `use*Store.ts` Zustand hooks, while
> `src/store/` (singular) holds older non-hook modules (`downloadStore.ts`,
> `hubStore.ts`, `syncplayStore.ts`, `serverScope.ts`). AGENTS.md warns about
> it; grep both before assuming a store's location.

### Layer Responsibilities

| Layer | Responsibility |
|-------|----------------|
| `api/` | HTTP client, authentication, API endpoint managers |
| `components/` | Reusable UI components (media cards, player controls, cast) |
| `hub/` | Hub sign-in/session (`HubAuthService`) + WS relay bearer (`RelayTokenProvider`) |
| `i18n/` | Keyed display copy: `t()` over `lang/<locale>.json`, grow-only pinned-file ratchet |
| `navigation/` | React Navigation setup, root navigator, deep-link routing |
| `screens/` | Full-screen views, screen-specific logic |
| `services/` | Secure vault, downloads, notifications, playback progress |
| `store/` | Non-hook Zustand modules (hub session, syncplay, downloads, server scope) |
| `stores/` | Hook-style application state (`use*Store.ts`) |
| `syncplay/` | SyncPlay protocol client: direct WS + hub relay, error catalog |
| `theme/` | Design-token single source (`tokens.ts`), server-theme layering (`serverTheme.ts`), consumer hooks (`useTheme.ts`) |
| `types/` | TypeScript interfaces and types |
| `utils/` | Formatting, storage helpers, endpoint parsing |

### Push notifications posture (deliberate skip)

> **Ruling stamp (S-monce-024).** Owner ruled **GO** on the push-infra
> decision on 2026-12-27 (bulk go per launcher recommendation, recorded
> 2026-12-28 in RULINGS.tsv against `phlix-mobile-client__once::S-monce-024`).
> The ruling funds the direction, not the infrastructure: no FCM key, APNs
> cert, or server sender exists as of this stamp, so the skip below still
> stands in code.

The client carries **no push transport** — no FCM/APNs registration, no
device-token store, no server sender — and full push is intentionally out of
scope until the owner provisions the notification infrastructure (project
keys, APNs certs, a server-side sender with token custody). "Add push" is
therefore a separate infrastructure project, not a code change in this repo.
The interim substitute is local: `HomeScreen` polls the Recently Added rail
via `useAppActiveInterval` (gated by the Notifications setting, never ticking
a backgrounded app), and `NotificationService.notifyRecentlyAdded` announces
rows above its high-water id mark on the general channel with
`data.type = 'new_content'` — the same press-routing lane a future real push
would reuse (S-mobile-once-56). Do not build anything that assumes a
notification can arrive while the app is closed.

## Component Structure

### Screen Components

Screens live in `src/screens/`: **29** non-admin root `*Screen.tsx` plus **9** in
`admin/` — 38 on that split — plus the **3** root-level admin screens
(`AdminDashboardScreen`, `AdminUsersScreen`, `AdminLibrariesScreen`) that predate
the folder: **41** `*Screen.tsx` files in all. Every one of the 41 is registered
in `src/navigation/RootNavigator.tsx`, which is the authoritative list; re-count
with `find src/screens -name '*Screen.tsx'`.
Root screens: **HomeScreen** (dashboard), **LibraryScreen** (browse by
library), **MediaDetailScreen** (movie/series/music detail), **PlayerScreen**
(full-screen playback + SyncPlay surface), **SearchScreen** (global search),
**SettingsScreen** (app/server/hub preferences), **DownloadsScreen** (offline
content), **LoginScreen** (server sign-in + passkey), **ProfileSelectScreen**
(profile chooser/PIN), **FavoritesScreen**, **WatchHistoryScreen**,
**DeleteAccountScreen** (the account-deletion confirm surface + erasure
sweep, S-monce-004 — Settings-only, deliberately absent from the deep-link
table so no link can pre-arm a deletion),
**RecommendationsScreen**, **CollectionsScreen** + **CollectionDetailScreen**,
**MusicScreen** + **MusicAlbumScreen**, **PhotosScreen** + **PhotoAlbumScreen** +
**PhotoViewerScreen**, **LiveTvScreen** + **LiveTvRecordingsScreen**,
**ParentalControlsScreen**, **PasskeysScreen** (WebAuthn enrollment),
**CastScreen** (device picker/session), **AboutScreen** (version + doc links),
**AcceptInviteScreen** (the `phlix://accept-invite/{token}` landing),
**QuickConnectScreen** (the Quick-Connect approver leg), **RequestsScreen**
(the hub media-request queue) and **SharedWithMeScreen** (the incoming hub
shares roster), plus the root-level **AdminDashboardScreen** +
**AdminUsersScreen** + **AdminLibrariesScreen**.

`screens/admin/` groups the remaining 9 admin surfaces (**AdminAuthProviders**,
**AdminBackup**, **AdminFsBrowse**, **AdminHealth**, **AdminLogs**,
**AdminPlugins**, **AdminServerSettings**, **AdminStreams**, **AdminTasks**) with
`adminScreenHelpers.ts`; feature subfolders
`collections/`, `favorites/`, `music/`, `photos/`, `search/`, `webauthn/` hold
each domain's shared helpers.

### UI Components

Located in `src/components/`, organized by domain:

**Layout Components**
- `SafeContainer`: Safe area wrapper with consistent styling
- `ErrorBoundary`: Root render-phase error boundary — `componentDidCatch` reports to the console (the sanctioned release log sink) and the fallback renders a readable card with a Retry that remounts the protected subtree. Deliberately does not claim to catch async/timer errors — outside React's error semantics.

**Media Components**
- `MediaCard`: Card view for media items
- `PosterCard`: Poster-style card for series/movies
- `MediaList`: Horizontal scrolling list of media
- `ContinueWatching`: Resume playback component
- `RecommendationCard`: Recommendation rail card
- `RatingBadge`: Aggregate score badge (0-10 scale, 5-star visual)
- `ServerSwitcher`: Active-server picker for multi-server setups

**Player Components**
- `PlayerControls`: Play/pause, seek controls
- `SeekBar`: Progress bar with scrubbing
- `SkipButton`: Skip-intro/outro control
- `AudioTrackList`: Audio track selection sheet
- `SubtitleTrackList`: Subtitle track selection sheet
- `SleepTimer`: Sleep-timer chooser
- `QualityMenu`: Bottom-sheet stream-quality picker (Auto / a specific resolution rung). Only shown once a transcode fallback resolves an ABR ladder (`variants[]`); hidden for direct-play titles. Pure selection/URL-resolution logic lives alongside it in `quality.ts`, not in the component itself.

**UI Components**
- `SearchBar`: Reusable search input
- `LoadingSpinner`: Loading indicator
- `EmptyState`: Empty list placeholder
- `ErrorView`: Error display component
- `ContentSkeleton`: Cold-load placeholders in the shape of the content on its way — `DetailSkeleton` mirrors MediaDetailScreen's real proportions (300pt hero band, 35%-width poster with title/meta stack, a rail of three poster cards) and `GridSkeleton` renders two-up poster rows (`rows` prop, default 3). Blocks pulse opacity via RN-core `Animated` only — no new pod — and each instance's loop is cancelled on unmount so fast navigation bursts leak no timers. The boxes hide from screen readers while the containers announce the load ("Loading details" / "Loading results"). Honesty rule: a skeleton is a shape, never fake data — no counts, titles or durations.
- `InsecureConnectionBanner`: Persistent cleartext indicator mounted at the root beside `CastSessionPill`; renders exactly while `useConnectionSecurityStore` reports a live cleartext lane and returns null the moment every lane is encrypted again. Amber and non-dismissible (no close affordance) — the copy states WHAT (traffic readable on this network) and WHAT TO DO (use on trusted networks only), deliberately avoiding scare-red because LAN-http is a ratified working mode.
- `LocalPlaceholder`: Offline-honest poster/photo fallback for the card and photo surfaces that once called a third-party placeholder web service per missing image — a brand-dark tile with a per-kind glyph (poster 🎬 / photo 🖼️), zero network calls, zero bitmap assets. The caller supplies the same width/height it would have given the replaced `<Image>`, so rows never reflow; the tile reads "No preview available" while the glyph itself stays decorative.

**Cast Components** (`components/cast/`)
- `CastButton`: Start-cast affordance
- `CastSessionPill`: Live cast session indicator
- `castPillHelpers`: Pill state/formatting helpers

**SyncPlay Components** (`components/syncplay/`)
- `SyncPlayModal`: Join/create dialog
- `SyncPlayOverlay`: Room status overlay on the player

## Native Module Design

### iOS — PhlixPlayer (Swift)

**Location**: `ios/LocalPods/PhlixPlayer/`

The iOS player is implemented as a local CocoaPod using AVPlayer:

```
ios/LocalPods/PhlixPlayer/
├── PhlixPlayer.podspec       # Pod specification (source glob covers all classes below)
├── PhlixPlayerView.swift     # Swift UIView implementation (AVPlayer)
├── PhlixPlayerViewManager.m  # React Native bridge (Obj-C)
├── PhlixDownloader.swift     # RCTEventEmitter + URLSessionDownloadDelegate
├── PhlixDownloader.m         # RCT_EXTERN_MODULE bridge
├── PhlixRandom.swift         # CSPRNG (SecRandomCopyBytes / kSecRandomDefault)
├── PhlixRandom.m             # RCT_EXTERN_MODULE bridge
├── PhlixWebAuthn.swift       # ASAuthorization passkeys (iOS 15+)
└── PhlixWebAuthn.m           # RCT_EXTERN_MODULE bridge
```

**Key Features**:
- Native AVPlayer for video playback, HLS included
- Picture-in-picture via `AVPictureInPictureController`
- Background audio (`.playback` audio session + `UIBackgroundModes=[audio]`)
- Now Playing / remote control — S-mnative-015 (finding mobile-native-015).
  `PhlixNowPlaying` in `PhlixPlayerView.swift` feeds `MPNowPlayingInfoCenter`
  on the player's own state/position edges (the `timeControlStatus` KVO handler,
  the `duration` cache, the seek-commit frame, the end latch) and arms
  `MPRemoteCommandCenter` play/pause/toggle/next/prev. Title, poster and the two
  skip flags arrive from JS through the same `setNowPlaying` command Android
  takes; next/prev are forwarded to JS as `skipNext`/`skipPrevious`
  `onPlaybackEvent` REQUESTS (the queue is JS state, so neither platform can
  move by itself). Both system classes are PROCESS singletons, so the surface is
  identity-CLAIMED per load (`claim` at the head of `loadVideo`, `relinquish` in
  `teardown`) and every write is checked against the owner — two mounted players
  cannot share one lock-screen card or both answer one headset button. The
  Control Center scrubber (`MPChangePlaybackPositionCommand`) is deliberately
  NOT armed: it would be a fourth completion-handler seek, and
  S-mnative-016's law pins that count at 3.
- Bridge surface — the player is a `requireNativeComponent` view driven by
  `UIManager.dispatchViewManagerCommand` with NAME-dispatched commands
  (S-native-01). The live externs in `PhlixPlayerViewManager.m` are the
  shared twelve: `play`/`pause`/`seekTo`/`setVolume`/`setMuted`/
  `setPlaybackRate`/`setAudioTrack`/`setBrightness`/`setVideoGravity`/
  `startPiP`/`stopPiP`/`setNowPlaying` (each takes `reactTag:` first;
  `updateVolume`/`updateMuted` are retired spellings that exist nowhere on
  disk). View props: `src`/`autoPlay`/`startPosition`/`volume`/`muted`/
  `subtitleUrl` + the three event callbacks.
- Subtitles: the `subtitleUrl` prop is accepted, but native rendering is an
  open `TODO(E3-native)` sidecar seam in `PhlixPlayerView.swift` — no
  AVPlayerLayer subtitle track is wired up yet
- Subtitle APPEARANCE (size/color/background/position via the
  `setSubtitleStyle` command, S-mobile-once-14/14b) is a DOCUMENTED PLATFORM
  DIVERGENCE, not a silent gap: Android lands a real `SubtitleView` styling
  arm (`PhlixPlayerView.kt` `applySubtitleStyle`, re-adopted across view
  recreation); AVPlayer exposes no public WebVTT styling API
  (`AVTextStyleSettings` is private), so there is no iOS renderer arm — not
  even a theater one — `PlayerScreen` gates the dispatch to Android, and
  `PHLIX_PLAYER_ANDROID_ONLY_COMMANDS` (`src/native/types.ts`) labels the
  command. Settings persist device-locally and render styled on Android only;
  iOS-Swift/Android-Kt native-player parity for this surface is the repo's
  disclosed-and-accepted divergence class (estate review rows
  S-mobile-once-14/14b, plate-wave P5 ruling 2026-12-11), not a bug to paper
  over with a no-op
- Playback rate is LIVE on this bridge: the `setPlaybackRate` command takes a
  number clamped to **0.5..3.0** (`PhlixPlayerView.swift` `max(0.5, min(3.0, …))`
  onto `AVPlayer.rate`; the Android view mirrors the same clamp onto Media3
  `PlaybackParameters`). `PlayerScreen`'s speed sheet dispatches it and
  re-applies the chosen rate on every `ready` event (the S-mobile-once-12 law)

**Integration** — the real `PhlixPlayerViewProps` export (MW-004: this section
formerly showed invented props; the surface below is `src/native/types.ts`
verbatim, modulo comment):
```typescript
// src/native/types.ts
interface PhlixPlayerViewProps {
  src?: string;                // URL to load (direct play / signed stream URL)
  autoPlay?: boolean;
  startPosition?: number;      // SECONDS — the app-internal unit
  volume?: number;
  muted?: boolean;
  subtitleUrl?: string;        // signed WebVTT sidecar URL (see TODO(E3-native) above)
  style?: ViewStyle;
  onPlaybackEvent?: (event: NativeSyntheticEvent<PlaybackEvent>) => void;
  onProgress?: (event: NativeSyntheticEvent<{ currentTime: number; duration: number }>) => void;
  onError?: (event: NativeSyntheticEvent<{ error: string }>) => void;
}

interface PlaybackEvent {
  event: 'ready' | 'play' | 'pause' | 'ended' | 'buffering';
  currentTime?: number;
  duration?: number;
}
```

### Android — PhlixPlayer (Kotlin)

**Location**: `android/app/src/main/java/com/phlixmobile/player/`

The Android player is implemented as a React Native native module:

```
android/.../player/
├── PhlixPlayerView.kt         # Native view component
├── PhlixPlayerViewManager.kt  # ViewManager: bridge props + play/pause/seekTo commands
├── PhlixMediaSessionService.kt # media3 session service (lock screen / notification / remote control)
└── PhlixPlayerPackage.kt     # React Native package
```

**Key Features**:
- media3 1.4.1 ExoPlayer for video playback (HLS via its extractors; DASH is
  NOT wired — `dash_url` exists only in API types with zero consumers)
- WebVTT sidecar subtitles via `MediaItem.SubtitleConfiguration` (setting
  `subtitleUrl` re-prepares the item; embedded-track handling is deferred —
  E3-native)
- Bridge surface — `play`/`pause`/`seekTo`/`setVolume`/`setMuted`/
  `setPlaybackRate`/`setAudioTrack`/`setBrightness`/`setVideoGravity`/
  `startPiP`/`stopPiP`/`setNowPlaying` — the shared twelve (identical to the iOS
  externs and `PHLIX_PLAYER_CROSS_PLATFORM_COMMANDS` in `src/native/types.ts`) —
  plus the Android-only `setSubtitleStyle` branch, with `src`/`autoPlay`/
  `startPosition`/`volume`/`muted`/`subtitleUrl` props (as implemented — the
  surface is `PhlixPlayerViewManager.kt`). PiP, audio-track selection and
  speed control are ALL shipped here (startPiP/stopPiP →
  `MainActivity.enterPhlixPictureInPicture`, S-mobile-once-13;
  `setAudioTrack` → `setTrackSelectionOverride`, S-mobile-once-10b;
  `setPlaybackRate` 0.5..3.0, S-mobile-once-12).
- Media session / lock screen / remote control — S-mnative-015 (findings
  mobile-native-015/017). `PhlixMediaSessionService.kt` is registered in
  `AndroidManifest.xml` with the `androidx.media3.session.MediaSessionService`
  action and `foregroundServiceType="mediaPlayback"` (plus the
  `FOREGROUND_SERVICE_MEDIA_PLAYBACK` permission that type needs on Android
  14+). The player lives in the VIEW, so the service exposes whatever player is
  live through a process-wide rendezvous (`PhlixMediaSessionHost`):
  `initializePlayer` publishes, `releasePlayer` withdraws, and a src swap
  re-points the session with `MediaSession.setPlayer` instead of stacking a
  session over a released player. Title/artwork/skip-flags arrive from JS via
  `setNowPlaying` — never baked into the `MediaItem`, which would re-prepare the
  stream (the S-mnative-012 law) — and are layered over the container's own
  metadata by `PhlixSessionPlayer`, a `ForwardingPlayer` that advertises the
  skip commands only while the queue has somewhere to go and answers a skip
  with a `skipNext`/`skipPrevious` `onPlaybackEvent` REQUEST (JS owns the
  navigation). Unplugging wired headphones or dropping the Bluetooth sink now
  pauses: the builder sets `setHandleAudioBecomingNoisy(true)` (the flag
  defaults to FALSE, which is why it used to keep talking to the speaker) and
  media3's own receiver answers it by dropping `playWhenReady` — so the stop
  rides the existing honest `'pause'` edge, no grammar exception.
- Pauses automatically when the host view pauses (lifecycle safety). That M14
  hard pause is UNCHANGED by the session above: it is now a posture choice
  rather than the absence of a lock-screen surface, and lifting it (a foreground
  service that keeps audio alive behind a closed app) is a separate owner call,
  the same lane as the iOS auto-PiP ruling (S-mnative-018). iOS keeps playing
  via its `.playback` `AVAudioSession` + `UIBackgroundModes=[audio]` and now
  carries the matching lock-screen card (see the iOS section above).

### Passkeys / WebAuthn — PhlixWebAuthn

A second native module implements platform passkeys (WebAuthn) on both platforms. The bridge is intentionally thin: the server's WebAuthn options go in as a JSON string and the authenticator's response comes back as a JSON string; on iOS the base64url encoding/decoding happens natively in Swift, while on Android Credential Manager works directly with the WebAuthn JSON and the bridge performs no base64url conversion.

**iOS** — `ios/LocalPods/PhlixPlayer/PhlixWebAuthn.swift` + `PhlixWebAuthn.m`:

```
ios/LocalPods/PhlixPlayer/
├── PhlixWebAuthn.swift   # @objc(PhlixWebAuthn) : NSObject — ASAuthorization passkeys (iOS 15+)
└── PhlixWebAuthn.m       # RCT_EXTERN_MODULE bridge (isSupported/register/authenticate)
```

Built via the existing `PhlixPlayer` podspec (its `*.{h,m,swift}` source glob already picks up the files; the only podspec change is adding the `AuthenticationServices` framework). Uses `ASAuthorizationPlatformPublicKeyCredentialProvider`, fully `if #available(iOS 15.0, *)` guarded.

**Android** — `android/app/src/main/java/com/phlixmobile/webauthn/`:

```
android/.../webauthn/
├── PhlixWebAuthnModule.kt   # ReactContextBaseJavaModule — AndroidX Credential Manager
└── PhlixWebAuthnPackage.kt  # ReactPackage (registered in MainApplication.kt)
```

Requires the `androidx.credentials:credentials` and `:credentials-play-services-auth` dependencies (added to `android/app/build.gradle`) and `compileSdk` 34+.

**JS surface** — `src/native/types.ts` (`PhlixWebAuthnInterface`: `isSupported`/`register`/`authenticate`) wrapped by `src/native/PhlixWebAuthn.ts`, which guards every native access so Jest and non-native runs work without the module (`isSupported()` resolves `false`, ceremony calls reject with a clear "passkeys unavailable" error). Orchestration lives in `src/services/WebAuthnService.ts` (options → native ceremony → verify; passwordless login feeds the returned token envelope into `AuthManager.savePasskeyLogin` and sets `useAuthStore`).

> **Device-only at runtime.** The passkey ceremony shows the system biometric/PIN sheet, which only runs on a real device — CI compiles the native code but cannot run a ceremony, and the JS layer is fully covered by Jest with the native module mocked. Cross-device portability additionally requires the **server** to publish relying-party association files (`apple-app-site-association` `webcredentials` for iOS, `assetlinks.json` for Android) for the `rpId` it returns.

### Downloads — PhlixDownloader (iOS)

**iOS** — `ios/LocalPods/PhlixPlayer/PhlixDownloader.swift` + `PhlixDownloader.m`:

```
ios/LocalPods/PhlixPlayer/
├── PhlixDownloader.swift   # @objc(PhlixDownloader) : RCTEventEmitter, URLSessionDownloadDelegate
└── PhlixDownloader.m       # RCT_EXTERN_MODULE bridge (startDownload/pause/resume/cancel/deleteFile)
```

Method signatures, event names and payload keys are kept **IDENTICAL** to the Android module (`android/.../download/PhlixDownloaderModule.kt`) and the TS interface (`src/native/types.ts`: `PhlixDownloaderInterface` + `DOWNLOAD_EVENTS`) — the Swift header records this law, and the event-name strings must stay byte-ident with `DOWNLOAD_EVENTS`. The JS layer is `src/services/DownloadService.ts`; when the native module is absent it **fails the task loudly with the named missing-module error** (MW-027, review mobile__crossfe #14 — the old simulated-downloader fallback is gone: it faked progress to 100% and marked tasks complete over files never written), so Jest and non-native runs surface the registration failure instead of hiding it (the file header carries an honest UNTESTED-in-CI note: no device/simulator build runs in this environment).

### Random — PhlixRandom (both platforms)

CSPRNG-backed random bytes for device identity — the device id used to be `Math.random()`-shaped (predictable under a known PRNG state) until this module replaced it.

- **iOS** — `ios/LocalPods/PhlixPlayer/PhlixRandom.swift` + `PhlixRandom.m`: `SecRandomCopyBytes` / `kSecRandomDefault`.
- **Android** — `android/.../random/PhlixRandomModule.kt` + `PhlixRandomPackage.kt` (registered in `MainApplication.kt`): `java.security.SecureRandom`.

**JS surface** — `src/native/types.ts` (`PhlixRandomInterface`: `randomHex(byteCount)`) wrapped by `src/native/PhlixRandom.ts` (`nativeRandomHex`), which treats module-absent and native failure as one honest fallback path; the sole consumer is `src/api/deviceIdentity.ts` (v4 UUID minting). Method name, arg order and the hex-string out shape MUST match across both platforms and the TS interface.

### TypeScript Interfaces

**Location**: `src/native/types.ts`

MW-004 truth pass: this section used to show `NativePlaybackSession`,
`SubtitleTrack` and `AudioTrack` "from this file" — none of the three is
declared here (or anywhere in the repo). The file's real exports:

```typescript
// src/native/types.ts — exported surface
interface PlaybackEvent { … }             // player event envelope (see iOS Integration above)
interface DownloadEvent { … }             // downloader event envelope
interface PhlixPlayerViewProps { … }      // the view's props (the bridge surface)
const PHLIX_PLAYER_COMMANDS = { … }       // the COMMAND surface — the player is a
                                          // requireNativeComponent view driven by
                                          // dispatchViewManagerCommand(name), NOT a
                                          // NativeModule (the old PhlixPlayerInterface
                                          // was retired by S-native-01: it declared
                                          // methods existing on neither platform)
type PhlixPlayerCommandName = …           // union of the command names
const PHLIX_PLAYER_PENDING_COMMANDS = []  // dispatch law: a pending name is a
                                          // programming error to dispatch —
                                          // dispatchPlayerCommand throws on it;
                                          // graduation moves the name into the live
                                          // expectations in the step landing its arms
interface PhlixDownloaderInterface { … }  // startDownload/pause/resume/cancel/deleteFile, documentsPath
interface PhlixWebAuthnInterface { … }    // isSupported/register/authenticate (JSON-string ceremony bridge)
interface PhlixRandomInterface { … }      // randomHex(byteCount) — CSPRNG for device identity
interface DownloadProgressPayload { … }   // per-event payload shapes for the four DOWNLOAD_EVENTS
interface DownloadCompletePayload { … }
interface DownloadErrorPayload { … }
interface DownloadPausedPayload { … }
const DOWNLOAD_EVENTS = {                 // native event NAME strings
  progress: 'PhlixDownloadProgress',      // (keep byte-ident with the iOS/Android emitters)
  complete: 'PhlixDownloadComplete',
  error: 'PhlixDownloadError',
  paused: 'PhlixDownloadPaused',
} as const;
```

Where the **track** types actually live: the `SubtitleTrack`/`AudioTrack`
that `usePlayerStore` carries are re-exported VERBATIM from
`@phlix/contracts` by `src/types/playback.ts:57` — the local mirror that once
existed here was deleted deliberately (the file's header records why), and
the pinned tag (`github:detain/phlix-contracts#v0.5.9`) is the wire source
of truth. Don't re-declare track shapes in this repo. Their `language`
fields describe the MEDIA track (server-advertised per title) and say
nothing about app UI language — the interface itself is **English-only
today** (partial extraction underway — `en` catalog + parity guard
(`npm run check:i18n`) + grow-only pinned list; no switcher yet; see
README §User Features).
<!-- S-mobile-once-39 -->

## State Management

Phlix Mobile uses **Zustand** for state management — a lightweight alternative to Redux.

### Store Architecture

`src/stores/` (Zustand hooks):

| Store | Purpose |
|-------|---------|
| `useAuthStore` | Authentication state, user session |
| `usePlayerStore` | Playback state, current media, tracks |
| `useLibraryStore` | Media libraries, cached content |
| `useSettingsStore` | User preferences, app settings |
| `useAdminStore` | Admin dashboards/lists |
| `useCastStore` | Cast devices/session state |
| `useCollectionStore` | Collections + smart playlists |
| `useConnectionSecurityStore` | Cleartext-connection ledger: dial seams `mark()` their resolved URL per lane (`rest`/`syncplayWs`/`hubRelay`/`hubApi`); one banner listens (M-MOBILE-51) |
| `useFavoritesStore` | Favorite items |
| `useLiveTvStore` | Live TV guide/recordings |
| `useMusicStore` | Music library/albums |
| `usePhotoStore` | Photo libraries/albums |
| `useProfileStore` | Profile selection/PIN |
| `useSearchStore` | Search queries/results |
| `useWatchHistoryStore` | Resume/continue-watching rails |
| `useWebAuthnStore` | Passkey enrollment state |

`src/store/` (singular — non-hook modules): `hubStore.ts` (hub session +
vault-persisted tokens), `syncplayStore.ts` (SyncPlay room UI state),
`downloadStore.ts` (download queue mirror), `serverScope.ts` (active-server
scoping helpers).

### useAuthStore

```typescript
interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (credentials: Credentials) => Promise<void>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
}
```

### usePlayerStore

```typescript
interface PlayerState {
  // Current playback
  currentItem: MediaItem | null;
  currentSession: PlaybackSession | null;
  streamInfo: StreamInfo | null;

  // Playback state
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  playbackRate: number;  // LEGACY MIRROR — the live speed control is
                         // PlayerScreen's local playbackRateRef + the
                         // setPlaybackRate command (0.5..3.0 on BOTH bridges,
                         // see the iOS/Android Key Features above); this
                         // store field is no longer the control path
                         // (the setter is exercised in store tests only)

  // Tracks
  subtitleTracks: SubtitleTrack[];
  currentSubtitleTrackId: string | null;
  audioTracks: AudioTrack[];
  currentAudioTrackId: string | null;

  // Actions
  setCurrentItem: (item: MediaItem | null) => void;
  play: () => void;
  pause: () => void;
  seek: (time: number) => void;
  // ... more actions
}
```

### useLibraryStore

```typescript
interface LibraryState {
  libraries: Library[];
  movies: MediaItem[];
  series: MediaItem[];
  music: MediaItem[];
  photos: MediaItem[];
  isLoading: boolean;
  fetchLibraries: () => Promise<void>;
  fetchLibraryContent: (libraryId: string) => Promise<void>;
}
```

### useSettingsStore

```typescript
interface SettingsState {
  // Playback
  defaultQuality: string; // 'auto' — PlayerScreen seeds its quality picker
                          //          from this and writes fresh picks back
  autoplay: boolean; // true
  autoPlayNextEpisode: boolean; // true
  defaultSubtitleLanguage: string; // 'en' — local mirror of the server's preferred_subtitle_language (see below)
  defaultAudioLanguage: string; // 'en' — local mirror of the server's preferred_audio_language (see below)
  // Downloads
  downloadQuality: string; // 'high'
  maxConcurrentDownloads: number; // 2
  downloadPath: string; // '' (OS default)
  downloadOverWifiOnly: boolean; // true — enforced in DownloadService.processQueue()
  // Appearance / app
  theme: 'dark' | 'light' | 'system'; // 'dark'
  enableNotifications: boolean; // true
  enableBiometricAuth: boolean; // false
  // Server
  serverUrl: string; // ''
  serverName: string; // ''
  // Actions — every setter writes state AND persists (saveSettings());
  // resetSettings() restores the defaults and REMOVES the persisted blob.
  setDefaultQuality: (quality: string) => void;
  setAutoplay: (autoplay: boolean) => void;
  setAutoPlayNextEpisode: (autoplay: boolean) => void;
  setDefaultSubtitleLanguage: (language: string) => void; // Settings' Subtitle language row (account-mirrored, see below)
  setDefaultAudioLanguage: (language: string) => void; // Settings' Audio language row (account-mirrored, see below)
  setDownloadQuality: (quality: string) => void;
  setMaxConcurrentDownloads: (max: number) => void;
  setDownloadPath: (path: string) => void;
  setDownloadOverWifiOnly: (enabled: boolean) => void;
  setTheme: (theme: 'dark' | 'light' | 'system') => void;
  setEnableNotifications: (enable: boolean) => void;
  setEnableBiometricAuth: (enable: boolean) => void;
  setServerUrl: (url: string) => void;
  setServerName: (name: string) => void;
  loadSettings: () => Promise<void>;
  saveSettings: () => Promise<void>;
  resetSettings: () => void;
}
```

**Media-language prefs are ACCOUNT-PERSISTED**<!-- S-mobile-once-36 -->:
`defaultSubtitleLanguage`/`defaultAudioLanguage` are the local mirrors of the
server's `preferred_subtitle_language`/`preferred_audio_language` keys at
`GET/PUT /users/me/settings` (whitelisted free-string keys). Settings' Playback
card exposes both as **Audio language** / **Subtitle language** picker rows:
a write mirrors optimistically into the store, PUTs the single whitelisted key,
and reverts plus alerts on rejection — the UI never lies about what the server
holds; on (re)login the server row is pulled back as the authority
(`SettingsScreen.tsx`). No playback code consumes the values as a default-track
selector yet — the wire preference ships ahead of the auto-select arm. The
subtitle **appearance** rows (size/color/background/position) are deliberately
NOT server-mirrored: the settings wire carries no appearance keys, so they
persist device-locally (`useSettingsStore.ts`). The app's own UI is likewise
**English-only today**: string
extraction is a **partial extraction underway** — an `en` catalog
(`src/i18n/lang/en.json`) behind one resolver, a key/placeholder parity
guard (`npm run check:i18n`, ported from the console client's `Lang` +
`resources/lang/*` precedent) and a grow-only pinned-file list of
converted call sites — **no switcher yet**. The user-facing "language"
surfaces are about MEDIA language, not UI locale: the account-persisted
Audio/Subtitle language rows in Settings and per-title subtitle/audio track
selection in the player. Do not
add a locale switcher while `en` is the only catalog — a picker over one
locale is the half-wired layer the finding warns against.

The persisted blob (`phlix_settings` in AsyncStorage) passes through
`sanitizeSettings` on load: unknown keys are dropped, wrong-typed scalars
fall back to their defaults, and `theme` must additionally hit the
`'dark' | 'light' | 'system'` whitelist — a stale or tampered blob can
never smuggle a value the typed state would choke on (M-MOBILE-31).

## API Layer

### Client Architecture

**Location**: `src/api/client.ts`

The API client uses Axios with:

- **Base URL**: Resolved by `getServerRoot()` — Settings/login `serverUrl` runtime override, else build-time `PHLIX_BASE_URL` (`.env` via react-native-config), else the hardcoded default; `/api/v1` is appended by the client
- **Request Interceptor**: Automatically adds auth token to requests
- **Response Interceptor**: Handles 401 errors and token refresh
- **Timeout**: 30 seconds default

### Authentication Flow

1. User submits credentials via `AuthManager.login()`
2. Server returns `access_token` and `refresh_token`
3. The JWT pair is written to the keychain vault (`SecureStorage.storeTokens`, iOS Keychain / Android Keystore via `react-native-keychain`) together with a non-secret pin of the minting host; only the user profile goes to `AsyncStorage`
4. All subsequent requests include `Authorization: Bearer <token>` (the request interceptor reads the access JWT from the vault)
5. On 401 response, the interceptor refreshes using the vault's refresh JWT; the rotated pair is re-written to the vault and re-pinned to the host that served the issuance
6. If refresh fails, the user is logged out — `SecureStorage.clearTokens()` wipes both vault slots, the minted-host pin, and the legacy plaintext keys

### Token & Data Storage Model

**Vault (keychain).** `src/services/SecureStorage.ts` is the only sanctioned
home for auth JWTs — four `react-native-keychain` generic-password slots
(the plugin's own surface: Keychain on iOS, Keystore on Android):

| Slots | Contents |
|-------|----------|
| `com.phlix.mobile.access` / `.refresh` | Server-session JWT pair (login, register, passkey, every refresh rotation) |
| `com.phlix.mobile.hub.access` / `.hub.refresh` | Hub-session JWT pair minted by `HubAuthService` sign-in — separate slots so hub and server sign-out never wipe each other |

**`AsyncStorage` holds non-secret data only:**

| Key | Contents |
|-----|----------|
| `phlix_hub_session` | Sanitized hub envelope `{ hubUrl, session: { expiresAt, userId }, activeServerId, connectionMode }` — written through the single `buildSanitizedHubBlob` builder, so a JWT field can never drift back into it |
| `phlix_auth_user` | Server user profile (from the auth response / `getMe`) — the authenticated-boot marker (S-data-11: vault leads, marker trails). S-mdata-015 moved it off the bare `user` name; the bare key gets a one-shot legacy read that migrates-then-deletes, and is inert to this client after that |
| `phlix.access_issued_host` | Which host minted the stored server pair — integrity metadata, not a credential: the direct SyncPlay dial is checked against it |
| `phlix.access_issued_origin` | The RAW minting base URL of the stored server pair (MW-108) — integrity metadata, not a credential: the logout revoke leg calls back at this origin even after the current-server setting moves; stored only when the writer handed an absolute http(s) URL, and consumers fall back to the current setting otherwise |
| `phlix.hub_issued_host` | Which hub host minted the stored hub pair (MOB-8) — integrity metadata, not a credential: welded to the hub slots' lifecycle (written by `storeHubTokens`, wiped by `clearHubTokens`); consumers FAIL CLOSED for a pre-pin pair |
| `phlix_settings` · `phlix_active_profile_id` · `phlix_device_id` · `phlix_downloads_v2` · `phlix_download_storage` | Preferences, profile id, device identity, download records |

**Legacy migration is never-orphan.** Pre-vault sessions kept JWTs as
plaintext `AsyncStorage` (`access_token` / `refresh_token`; the hub pair
inside the `phlix_hub_session` blob). Each lane migrates on first read:
read → secure-write → and only once the secure side settles, delete the
plaintext. A failing vault write leaves the plaintext copy in place for the
next read to retry — an existing session is never orphaned, which honestly
means that while the keychain is failing, those JWTs do remain in plaintext
storage. Crash residue (vault committed, blob rewrite died) is swept on the
next read: the vault wins and the redundant plaintext half is sanitized. If
the OS wipes the vault pair out from under a sanitized blob, no credential
exists on either side — the corpse blob is swept and the user signs in
again; there is never a credential-less fallback session.

**Sign-out wipes both halves.** `AuthManager.logout()` clears the server
slots, the minted-host pin, the legacy keys, and the `phlix_auth_user`
marker (its legacy bare `user` twin rides along in the same sweep, so a
logout can never strand a ghost marker for the one-shot read to migrate
back);
`signOutOfHub()` removes the `phlix_hub_session` blob and the hub slots.
A failing vault read is treated as signed-out (`getAccessToken()` returns
null), never as a plaintext fallback.

### API Managers

`src/api/` holds eighteen manager modules — `ls src/api/*Manager.ts` re-counts
them (MW-003: this table used to list four of them). Every one is a class of
async methods over `client.ts`, exported as a singleton instance
(`export const xManager = new XManager()`); the row's methods are the actual
exported surface:

| Manager | Purpose |
|---------|---------|
| `AdminManager` | Admin rails: users (list/create/approve/enable/disable/delete), libraries + catalog sources, plugins, backups, activity log, FS browse, auth-provider enable/disable |
| `AuthManager` | Login/register/refresh/logout, credential + passkey-login persistence, server discovery, `getCurrentUser`/`getMe` |
| `CastManager` | Cast device discovery (DLNA/Roku/Chromecast/AirPlay) + session control (castTo/status/pause/resume/seek/stop) |
| `CollectionManager` | Collections + smart playlists: CRUD, item add/remove/bulk, refresh, per-library listing |
| `FavoritesManager` | Favorites add/remove/list + personal ratings (`setRating`/`clearRating`/`getMediaRatings`) |
| `LibraryManager` | Library browsing: items/letter-index/seasons/episodes/recently-added, media-item fetch, search |
| `LiveTvManager` | Channels + EPG guide, programs, recordings (list/create/delete), series rules, upcoming, channel stream URL |
| `MarkerManager` | Playback markers + the playback-info payload (track rails + intro/credits markers) feeding `PlayerScreen` |
| `MusicManager` | Music library: artists/albums/tracks + now-playing rail |
| `ParentalControlsManager` | Content tags, access schedules, stream limits (profile-gating rails) |
| `PhotoManager` | Photo libraries/albums, photo detail, slideshow rail |
| `PlaybackManager` | Playback sessions: create/report-progress/complete/end + signed stream URL (`getStreamUrl`) |
| `ProfileManager` | User profiles: list/create/update/delete + per-profile PIN set/clear |
| `SyncPlayManager` | SyncPlay rooms over the `/syncplay/groups` REST rails (create/join/public list/WebSocket URL) + `mapPlaybackState` wire decode |
| `ThemeManager` | Server-theme door: `listThemes` (the `GET /themes` gallery), `getEffectiveThemeId`/`persistTheme` (the whitelisted `theme` key through `UserManager` settings) and `applyEffectiveTheme()` onto `useSettingsStore`; a hub 404 or a failed read degrades silently to the boot palette |
| `TranscodeManager` | Start/poll on-demand transcode jobs (`startTranscode`/`getStatus`/`prepare`); surfaces the ABR quality ladder (`variants[]`) the in-player `QualityMenu` picks from |
| `UserManager` | Account settings + watch history: continue-watching/recently-watched rails, history clear/delete |
| `WebAuthnManager` | Passkey ceremony payloads: register/login options, credential list/delete |

Supporting modules, not managers: `client.ts` (axios + interceptors),
`hubAwareClient.ts` (scoped client factory for the hub-relay lane),
`deviceIdentity.ts` (stable CSPRNG device id), `index.ts` (re-exports).

## Building and Testing Guide

### Development Workflow

1. **Start Metro Bundler**
   ```bash
   npm start
   ```

2. **Run on iOS**
   ```bash
   npx react-native run-ios
   ```

3. **Run on Android**
   ```bash
   npx react-native run-android
   ```

### Testing, type checking and linting

The command canon (jest invocations, coverage, `npm run typecheck`,
`npm run lint`) lives in the README: see
[Testing](README.md#testing), [Linting](README.md#linting) and
[Type Checking](README.md#type-checking). It is intentionally not duplicated
here.

Native/JS-only modules are mocked in `jest.setup.js` (reanimated via
`react-native-reanimated/mock`, notifee stubbed inline) — mocks are test
infrastructure, not an app layer.

### Native Module Development

#### iOS Native Module Updates

1. Modify files in `ios/LocalPods/PhlixPlayer/` (this pod holds all four iOS native families — `PhlixPlayer*`, `PhlixDownloader*`, `PhlixRandom*`, `PhlixWebAuthn*` — the source glob auto-includes new files)
2. Run `bundle exec pod install --project-directory=ios` from the repo root (after `bundle install`)
3. Clean and rebuild: `xcodebuild -workspace ios/PhlixMobile.xcworkspace -scheme PhlixMobile clean`
4. Verify in Xcode that changes compile
5. If the change added/removed a native pod (a new dependency with an iOS podspec, not just an edit to existing pod sources), commit the regenerated `ios/Podfile.lock` — CI's `npm run check:podfile-lock` leg (`scripts/check-podfile-lock.mjs`, M-MOBILE-09) fails loud when the committed lock no longer names every auto-linked pod; the gate needs no macOS, so run it locally before pushing. Since S-monce-006 (reviews mobile-once-004/039) the same leg ALSO fails loud when the installed `react-native` version differs from any `React-Core` version the lock pins — the RN family is exact-pinned in `package.json` (template law), so a `react-native` bump must carry a regenerated `ios/Podfile.lock` (macOS `bundle exec pod install --project-directory=ios`) in the same commit. Until that macOS regen lands, the single known 0.88.1-vs-0.88.2 skew is warning-only in the script (`PENDING_REGEN_SKEW`) — and only when the lock is UNIFORMLY pinned at 0.88.1: a fresh bump without a regen, a mixed lock, or a PARTIAL regen (most React-Core entries at 0.88.2 with a stale 0.88.1 left behind) still fails loud. The carve-out must be deleted together with the regenerated lock

#### Android Native Module Updates

1. Modify files in `android/app/src/main/java/com/phlixmobile/` (`player/` for the video player, `download/` for the downloader, `random/` for the CSPRNG, `webauthn/` for passkeys); register new packages in `MainApplication.kt`
2. Clean Gradle: `./gradlew clean`
3. Rebuild: `./gradlew assembleDebug`

> Passkey ceremonies cannot be exercised in a simulator/emulator or CI — they need a real device. Verify a passkey register/login flow on hardware after touching the WebAuthn modules.

> Device obligations of this kind are tracked in one place: the device-verification register at [docs/device-verification.md](docs/device-verification.md). When a change makes some behavior depend on a platform fact that no Jest run can exercise (native fetch semantics, OS media behavior, hardware-only surfaces), add a row there with one arm per platform-and-condition pair and leave it STATUS: OWED until hardware results are written in.

### Debugging

#### JavaScript/React

- Use React DevTools
- Use Chrome DevTools (debugging via Metro)
- Add console.log statements

#### Native Code

**iOS**: Use Xcode's debugger and LLDB

**Android**: Use Android Studio's debugger and Logcat

```bash
# View Android logs
adb logcat | grep PhlixMobile
```

## Project Structure Summary

```
phlix-mobile/
├── index.js                 # App registration entry (AppRegistry → src/App)
├── src/
│   ├── api/
│   │   ├── client.ts         # Axios client with interceptors
│   │   ├── hubAwareClient.ts # Scoped client factory (hub-relay lane)
│   │   ├── deviceIdentity.ts # Stable CSPRNG device id
│   │   ├── <Name>Manager.ts  # The 18 API managers (ls src/api/*Manager.ts; see "API Managers" table)
│   │   └── index.ts          # Re-exports
│   ├── components/
│   │   ├── cast/            # CastButton, CastSessionPill, castPillHelpers
│   │   ├── collections/     # AddToCollectionSheet (add-to-collection path)
│   │   ├── layout/          # Layout components (SafeContainer)
│   │   ├── media/           # Media display components
│   │   ├── player/          # Player controls
│   │   ├── syncplay/        # SyncPlayModal, SyncPlayOverlay (group-watch UI)
│   │   ├── ui/              # General UI components
│   │   ├── ErrorBoundary.tsx   # Root render-phase error boundary
│   │   ├── RatingBadge.tsx     # Aggregate score badge (0-10, stars)
│   │   └── ServerSwitcher.tsx  # Active-server picker (multi-server setups)
│   ├── navigation/
│   │   ├── RootNavigator.tsx# Main navigation setup
│   │   └── index.ts
│   ├── native/
│   │   └── types.ts         # Native module interfaces
│   ├── screens/
│   │   ├── HomeScreen.tsx … PlayerScreen.tsx (29 root screens + 3 root-level Admin*)
│   │   ├── admin/           # 9 Admin* screens + adminScreenHelpers.ts
│   │   └── collections|favorites|music|photos|search|webauthn/  # helpers
│   ├── services/
│   │   ├── SecureStorage.ts # Auth token vault (OS keychain)
│   │   ├── DownloadService.ts# Download management
│   │   ├── NotificationService.ts
│   │   └── index.ts
│   ├── store/               # Non-hook modules (hubStore, syncplayStore, …)
│   ├── stores/
│   │   ├── useAuthStore.ts  # Auth state
│   │   ├── usePlayerStore.ts# Playback state
│   │   ├── useLibraryStore.ts
│   │   ├── useSettingsStore.ts
│   │   └── … (16 use*Store.ts modules total)
│   ├── syncplay/            # Wire client: SyncPlayService, SyncPlayTransport,
│   │                        # HubRelayConsumer, hubRelay, wsEndpoint, sha256,
│   │                        # frameLimits, wireUnits, syncplayErrors catalog
│   ├── hub/                 # HubAuthService, RelayTokenProvider
│   ├── i18n/                # t() resolver, lang/en.json catalog, pinned-files list
│   ├── theme/               # tokens.ts, serverTheme.ts, useTheme.ts
│   ├── types/
│   │   ├── media.ts         # Media item types
│   │   ├── navigation.ts    # Navigation types
│   │   └── playback.ts      # Playback types
│   ├── utils/
│   │   ├── formatters.ts    # Time, date formatting
│   │   ├── storage.ts       # AsyncStorage helpers
│   │   └── index.ts
│   ├── App.tsx              # Root component
│   └── index.ts             # Re-export barrel (types/media, types/playback, types/navigation)
├── ios/
│   └── LocalPods/
│       └── PhlixPlayer/     # Native iOS player
├── android/
│   └── app/src/main/java/com/phlixmobile/
│       ├── player/          # PhlixPlayerView.kt + view manager
│       ├── download/        # PhlixDownloaderModule.kt + package
│       ├── random/          # PhlixRandomModule.kt + package (SecureRandom CSPRNG)
│       └── webauthn/        # Passkey ceremony module
└── .github/
    └── workflows/           # CI/CD pipelines (test, build-android, build-ios)
```
