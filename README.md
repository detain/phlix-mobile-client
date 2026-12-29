# Phlix Mobile

[![CI](https://github.com/detain/phlix-mobile-client/actions/workflows/test.yml/badge.svg)](https://github.com/detain/phlix-mobile-client/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![React Native](https://img.shields.io/badge/React%20Native-0.88-61dafb?logo=react&logoColor=white)](https://reactnative.dev/)
[![Node](https://img.shields.io/badge/node-%3E%3D24-339933?logo=node.js&logoColor=white)](https://nodejs.org/)

A cross-platform mobile application for media playback, built with React Native. Phlix connects to your Phlix server to provide a seamless experience for watching movies and TV shows, listening to music, and browsing photos.

## Project Overview

Phlix Mobile is a React Native application built for the **Phlix media server** — it speaks the `phlix-server` `/api/v1` API directly, with remote access routed through the **Phlix Hub** relay. It is not a generic client for other media-server APIs and does not speak the Jellyfin or Emby APIs. It provides a native mobile experience with:

- **Movies & TV Series**: Browse, search, and play media content
- **Music Playback**: Listen to your music library with full playback controls
- **Photo Albums**: View your photo collections
- **Offline Downloads**: Download content for offline viewing
- **Cross-Platform**: Available on both iOS and Android

## Features

### User Features

- **User Authentication**: Secure login with token-based authentication and automatic
  token refresh. The Server URL field is optional — leave it blank for the built-in
  `api.phlix.app` default, and a scheme-less address dials HTTPS. Tap **New to
  Phlix? Create an account** to sign up instead of signing in: the form gains a
  required Email, and a note spells out who decides — *"Whether accounts can be
  created here is decided by your server — some require a server administrator to
  approve new accounts first."* A server that admits you right away returns a
  session and you're in; a server that gates new accounts answers `pending` and the
  app shows the server's approval notice (falling back to "Account created —
  awaiting approval.") with no session. Disabled or failed signups surface the
  server's contract error as a readable sentence.<!-- S-mobile-once-32 -->
- **Media Library**: Browse movies, series, music, and photos organized by library
- **Media Playback**: Full-screen video player with a draggable seek bar plus
  ±15-second jump buttons, subtitle track selection (immediate on Android;
  on iOS the pick is remembered for the session while the external sidecar
  renderer stays an open seam — see Subtitle & Audio Tracks below), an audio
  track picker (your pick is applied to the playing video immediately and
  remembered for the loaded title — the in-player menus are per-session; the
  account-persisting language defaults live in Settings; see User Preferences
  below), quality pinning (see Quality Selection below), an **aspect ratio**
  picker (**Fit**, **Fill**, **Stretch**, applied live for the session), a
  sleep timer, and offline playback of downloaded items. A vertical-drag
  **gesture HUD** rides the player surface: the **left half adjusts
  brightness, the right half adjusts volume** (drag up to raise, down to
  lower; both arms are native), and a playback-speed sheet sets the rate from
  **0.5×** to **3×**. Subtitle **appearance** (size, color, background,
  position) is configured on its own Settings card and persisted on the
  device, rendering styled on Android.<!-- S-mobile-once-10 --><!-- S-monce-012 -->

<!-- review mobile__casualgamer M-MOBILE-02 -->
> **Background audio playback is iOS-only today; the lock-screen card is not —
> it is live on both platforms — and neither is picture-in-picture (PiP), which
> is genuinely live on both.** The iOS player activates a `.playback`
> `AVAudioSession` and declares `UIBackgroundModes = [audio, fetch]` (the honest
> declaration for the download/resume work this app does; the rationale ships as
> a comment beside the key in `ios/PhlixMobile/Info.plist`), and Android's 📺
> control implements startPiP/stopPiP (S-mobile-once-13 / finding
> mobile-once-031), so PiP works from the foreground there too and both exit
> edges (user-dismiss and stopPiP) pause playback explicitly.
>
> S-mnative-015 (finding mobile-native-015) closed the media-session half of
> that old gap on both platforms: Android now registers a media3
> **MediaSessionService** (lock screen + notification title/artwork, headset and
> Bluetooth play/pause/next/previous, and the headphone-unplug stop that was
> finding mobile-native-017), and iOS feeds **MPNowPlayingInfoCenter** on the
> player's state/position edges with **MPRemoteCommandCenter** play/pause/next/
> prev handlers wired. What still differs is what backgrounding *does*: iOS
> keeps playing (its `.playback` session is the background bed), while Android
> **pauses when you leave the app** — the M14 posture in
> `PhlixPlayerView.kt onHostPause`. That pause is now a decision rather than the
> absence of a session, and lifting it (a foreground service that keeps audio
> alive) is an owner posture call, not a configuration oversight.
- **Subtitle & Audio Tracks**: The player's menus list the server's subtitle
  and audio tracks per title, and the picks are **live** on the playing
  video. Audio selection applies immediately via the native `setAudioTrack`
  command on both platforms (iOS selects the option on the asset's audible
  `AVMediaSelectionGroup`; Android installs a Media3
  `TrackSelectionOverride`). Subtitle selection is **platform-split**: on
  Android a pick (or Off) re-prepares the item with the signed WebVTT
  sidecar and renders immediately in the Media3 subtitle view; on iOS the
  pick is stored on the view and applied to the live asset wherever a
  legible track group exists (muxed direct-play files), while the server's
  usual external signed sidecars have no AVPlayer renderer yet — that
  rendering half is the disclosed open `TODO(E3-native)` seam. The switch is
  keyed by each track's per-type ordinal `index` — the same ordering the
  server's master playlist uses for its audio renditions — never the
  internal database id, so the selection resolves against what the player
  actually loaded. An in-player pick is remembered for the loaded title only
  (a new title resets it); the account-persisting knobs are the separate
  **Audio language** and **Subtitle language** rows in Settings, saved via
  `GET/PUT /users/me/settings`.
  <!-- S-mobile-once-10 / S-mobile-once-10b --><!-- S-monce-012 -->
- **Quality Selection**: When a title falls back to on-demand transcoding (the direct file isn't natively playable), a quality menu in the player lets you pick **Auto** — native adaptive bitrate — or pin a specific resolution rung; the menu is hidden entirely for titles that play back directly. Your choice is remembered as your default for next time, and switching mid-playback resumes from where you left off instead of restarting.
- **Search**: Global text search across all media types, plus an **advanced
  filter sheet**: filter by genre, content rating, and year range, and choose
  the sort field — name, year, rating, date added, or runtime — with an
  ascending/descending toggle. When browsing (no text query) with name
  sorting, an **A–Z jump rail** appears down the right edge so you can leap
  straight to titles starting with any letter (letters with no matches are
  greyed out). Results page in as you scroll.
- **User Preferences**: Settings is a scroll of section cards — Account, Profiles,
  Library, Security, Parental controls, Hub, Playback, Appearance, Downloads,
  Notifications, Server and About (an Admin card appears only for server
  administrators) — with real switches inside them. **Playback**: **Start
  playing automatically** and
  **Auto-play next episode**, plus **Auto picture-in-picture** (iOS only —
  leaving the app floats the video in a system PiP window while ON, the shipped
  posture, and pauses playback like Android does when OFF; see
  [docs/pip.md](docs/pip.md)), plus a **Default video quality** row that opens a
  picker — **Auto**, 2160p (4K), 1080p (Full HD), 720p (HD), 480p (SD) — whose
  choice seeds every player session, plus **Audio language** and **Subtitle
  language** rows that open curated pickers whose pick is saved to your
  account (`GET/PUT /users/me/settings`, keys `preferred_audio_language` /
  `preferred_subtitle_language`) and pulled back on sign-in. **Appearance**:
  signed-in users get a **Theme** row fed by the server's own theme gallery (built-ins plus
  installed-and-enabled UI-theme plugins); the pick is saved to your account,
  and which themes actually render on mobile — how plugin themes layer over
  their parent chain, and what a saved id the server no longer knows becomes —
  is spelled out in [docs/themes.md](docs/themes.md). **Downloads**: **Download
  over Wi-Fi only** genuinely holds queued downloads while you're on cellular.
  **Notifications**:
  the **Notifications** switch gates the app's *local* notifications only (a
  finished download, and titles newly added to your library while the app is
  open — there are no push notifications, by deliberate skip: see "Push
  posture" below), asking the OS for
  permission and sticking only if the OS grants it; the **Biometric
  authentication** switch arms the real OS vault gate first and mirrors the
  device's answer, flipping back on a refusal.<!-- S-mobile-once-32 --><!-- S-mobile-once-56 -->
- **App Language**: the interface is **English-only today** — every UI string
  ships in English and there is no in-app language switcher. Media *track*
  languages are a separate thing: subtitle and audio tracks come from your
  server's content per title and both appear in the player's track menus —
  a pick there is scoped to the loaded title (see Subtitle & Audio Tracks
  above), while the account-persisting preference is the **Audio language**
  and **Subtitle language** rows in Settings (User Preferences above), saved
  to your account via `GET/PUT /users/me/settings`.
  String extraction into translatable catalogs is a **partial extraction
  underway** (the console client's `Lang` catalogs are the estate precedent):
  an `en` catalog, a key/placeholder parity guard (`npm run check:i18n`) and
  a grow-only list of converted files — no switcher yet, and none available
  as a setting in this app today.<!-- S-mobile-once-39 -->
- **Continue Watching**: Resume playback from where you left off
- **Watch History & Recommendations**: **Settings → Library → Watch History** shows
  your recently watched titles in a poster grid, backed by your server account —
  it refreshes on focus, so what you watched on the TV or another device shows
  up here too. Tap a poster for its detail page; **hold an item** to remove just
  that entry (with confirm), or use **Clear All**. The **For You** screen (from
  Home) pulls personalized recommendations from your server as a horizontal
  rail; tapping a card opens its detail page (series keep their episode
  chooser), and the rail re-pulls as the server recomputes from what you've
  watched.<!-- S-mobile-once-32 -->
- **SyncPlay watch groups**: The player carries a SyncPlay control for
  synchronized co-watching: create a watch group (optionally **public**, with
  an optional password), or join one by watch group code from the modal's
  browse/join surface. The host's play/pause/seek commands drive the group —
  members' timelines follow the host and manual member seeks defer to the
  group clock. Failures arrive as stable server error codes and are shown as
  readable sentences from a client-side catalog instead of raw protocol
  text. The feature runs over BOTH connection shapes — the direct server
  WebSocket (`:8097`) and the hub-relay route (`:8804/syncplay/{server_id}`)
  when the session came through a hub — and BOTH carry the credential in the
  `Sec-WebSocket-Protocol: bearer, <jwt>` subprotocol, never in the URL.
- **Quick Connect**: Pair a TV with your account from your phone. The TV shows
  a **6-letter pairing code**; tap **Quick Connect** on the login screen — it
  waits for you to sign in, then opens the pairing screen. Type the code and
  **Check pairing**; codes use only the confusable-free letters your TV names
  (A, C, D, E, F, G, H, J, K, M, N, P, Q, R, T, V, W, X, Y — no I, L, O, S, U,
  B or Z), and a wrongly-shaped code is caught on the spot instead of sent.
  While the pairing is **pending**, paste the pairing secret your TV's QR
  carries and **Approve** — your session, not any typed field, is the approval
  authority, so the TV signs in as you. A spent pairing never offers Approve
  again: **approved**, **denied** and **expired** each answer with their own
  honest notice (an expired code says start again on your TV). There is no
  camera scanner in the app — both halves the TV displays are typed or
  pasted.<!-- S-monce-016 -->
- **Downloads**: Download movies and shows from their detail screen and watch them
  offline later. Every task lives through a visible lifecycle — **Queued**,
  then a percentage with a progress bar and a pause button, **Paused —
  (downloaded / total)** with a resume control, **Failed: (reason)** with a
  retry, and on success **"— Ready offline"**, whose whole row (or its ▶️)
  plays straight from local storage; cancel (✕, with confirm) is available
  until completion. The Downloads tab lists active tasks first under a
  **Storage Used** capacity bar, and deleting a finished download names the
  bytes it frees. Tasks persist across app restarts, and the *Download over
  Wi-Fi only* setting holds queued work until you're back on Wi-Fi. A creation-time options sheet shows a quality and subtitle pick for each download; until the server ships a quality-parameterized download lane, every pick the native bridge cannot honor is visibly gated with a "server support needed" note (only **Original** quality and **None** subtitles are selectable) and each quality rung shows an estimated size, so the download always fetches the original file — your picks ride the task and are applied for real the day the server lane lands.<!-- S-mobile-once-32 -->
- **Multi-user Profiles**: Manage per-user profiles (name, max content rating, optional PIN gate) and switch the active profile from Settings → Profiles
- **Parental Controls**: **Settings → Parental controls → Schedules, Tags & Limits**
  opens a screen scoped to the **active profile** (with none selected it tells
  you so). **Schedules**: named access windows — start/end times (HH:MM:SS) plus
  day-of-week chips, pausable with an Active switch; rows show the 12-hour
  range, the days ("Every day" when all seven are set, "No days set" when none),
  and an Inactive badge when paused. **Blocked Tags**: type a tag to block it —
  tagged content stops appearing in search and recommendations for that
  profile. **Stream Limits**: cap the profile's Max Concurrent Streams (at
  least 1 — the form coerces 0 to 1 and a profile with no saved limit defaults
  to 1 stream) and Max Total Bandwidth (kbps; 0 or blank on this screen reads
  as Unlimited).<!-- S-mobile-once-32 -->
- **Cast**: A Cast button on the media detail screen opens a discovery picker that finds **Chromecast, Roku, AirPlay, and DLNA** devices on your network, sends the item to the chosen device, and shows a live transport view (status badge polled every 2.5s, Play/Pause, Stop, and a seek bar). Capability-gated controls reflect what each backend supports (DLNA has no resume; Roku has no stop/seek; AirPlay has no seek). Leaving the screen keeps the device playing — only **Stop** halts it.
- **Music**: Tapping a music library opens a dedicated Music screen with a segmented **Artists | Albums | Tracks** view. Artists list their albums in-screen; albums open an ordered track list (sorted by disc then track number); the Tracks tab pages through every track. Tapping any track plays it through the standard player (a track id is a media-item id — there is no separate audio player). Music aggregates across all music libraries server-side, so the per-library entry is informational.
- **Photos**: Tapping a photo library opens a dedicated Photos screen that groups your pictures into **date-based albums** (a **responsive** grid with cover thumbnails and per-album counts — 2 columns on phones, 3 on small tablets, up to 4 on large screens; `searchGridColumns` in `src/screens/search/searchScreenHelpers.ts` picks the count from the live window width; a library picker appears when you have more than one photo library). Opening an album shows the same responsive thumbnail grid, and tapping a photo launches a full-screen, swipeable viewer. In the viewer, a tap toggles an **EXIF info overlay** (camera, lens, dimensions, date, GPS) and a **Slideshow** button auto-advances the album at the server's configured interval. All images load over signed URLs, so no extra authentication is needed.
- **Collections**: **Settings → Library → Collections** lists your collections — named groupings of media within a library. Create a new collection (name + library picker), tap one to open its items in a poster grid (tap a poster to jump to its detail screen), remove items from a manual collection, and delete a collection with confirm. Collections come in two kinds: **manual** ones you curate by hand, and **smart** ones (marked ⚡) that the server builds from a saved smart-playlist — smart collections are **refresh-only** (a Refresh button re-evaluates the playlist; you can't add or remove their items by hand).
- **Favorites & Ratings**: When you're signed in, the media detail screen shows a **heart toggle** to favorite/un-favorite an item and a **1–10 star rating** (five stars, each worth two points — tap to set, re-tap the current rating to clear). **Settings → Library → Favorites** lists everything you've favorited in a poster grid (pull to refresh, pages in as you scroll); tap a poster to open its detail. Favorites and ratings are stored per account on the server.
- **Passkeys (WebAuthn)**: Sign in without a password. On the login screen, **Sign in with a passkey** runs your device's native passkey ceremony (Face ID / Touch ID / fingerprint / device PIN) and logs you straight in. **Settings → Security → Passkeys** lists your registered passkeys (with created/last-used dates), lets you **add a passkey** (a one-tap registration ceremony, optional label) and remove one. The passkey button and the Passkeys screen only appear on devices that support platform passkeys (iOS 15+ / Android with Credential Manager and a configured screen lock). On iOS the answer is entitlement-gated too: this build carries a `webcredentials:phlix.app` Associated Domains entitlement (covering that domain and every subdomain of it), so when you are connected to a self-hosted server the platform option stays hidden and you sign in with a security key or a browser passkey instead (S-monce-003).
- **Delete account (S-monce-004, finding mobile-once-003)**: **Settings → Account → Delete account** opens the deletion surface the store policies require (Apple 5.1.1(v), Google Play's account-deletion policy): the full consequence list renders first, the button arms only after you type your own username, and confirming runs the member-scope erasure sweep — watch history, avatar, favorites and their ratings, passkeys, profiles, collections, and every other signed-in session (this device's session survives the sweep and ends at your final tap). **Honest limit, stated on the screen itself:** the account RECORD is not deleted, because the server exposes no member-scope account DELETE yet (the only user-delete is admin-gated) — the copy names the admin path that finishes the job, and store submission stays blocked until the estate endpoint ships and this screen gains that final leg.

> **Passkeys are DEVICE-ONLY at runtime.** The passkey ceremony is driven by native modules — iOS `ASAuthorization` platform passkeys (iOS 15+) and Android's AndroidX Credential Manager — and shows the system biometric/PIN sheet, which **only runs on a real device** (no simulator/emulator, and CI compiles the native code but cannot run a ceremony). The JavaScript layer is fully tested. For cross-device passkey portability the **server** must publish the relying-party association files for the `rpId` it returns — iOS `apple-app-site-association` (`webcredentials`) and Android Digital Asset Links (`assetlinks.json`). **The AASA file is only the server-side half** (S-monce-003): an iOS app's *platform* (iCloud Keychain) passkey ceremony additionally requires the APP BUILD to carry a matching `webcredentials:<rpId>` Associated Domains entitlement — without it every store-signed ceremony fails. This build carries `webcredentials:phlix.app` (`ios/PhlixMobile/PhlixMobile.entitlements`, wired via `CODE_SIGN_ENTITLEMENTS` in Debug and Release), and the app hides the platform option for any server outside that coverage rather than offering a dead ceremony.

> **Cast is SERVER-MEDIATED.** All four backends are driven entirely through the server's HTTP routes (`/cast`, `/roku`, `/airplay`, `/dlna` — discover → send → transport); the mobile app sends the item's *signed stream URL* and the server relays commands to the device. There is **no native local Cast SDK** in the client today — this is a deliberate choice (build-safe under the New-Architecture CI gate, testable, and covering all four backends instead of Chromecast-only). A native local Cast SDK (e.g. `react-native-google-cast` for Chromecast) is a **future enhancement** folded into the TurboModule/Fabric rewrite epic + on-device smoke test.

> **Quality selection pins by playlist URL, not by a native resolution cap.** Picking a rung swaps the player to that rung's own signed HLS media playlist (server-side, zero native code); `Auto` plays the full multi-variant master and lets the native player (AVPlayer/Media3 ExoPlayer) run its own adaptive bitrate. A native `maxResolution` prop — capping the resolution native ABR is allowed to pick on the `Auto`/master path — was evaluated and intentionally left out: it needs real iOS/Android track-selection code and is redundant with the pin (which already hard-caps resolution). It's a possible **future native-side enhancement**, not a limitation of the quality picker itself.

> **Profiles are SELF-SERVICE.** The server exposes the caller's own profile CRUD on `GET/POST /api/v1/profiles` and `GET/PUT/DELETE /api/v1/profiles/{profileId}` (plus `.../pin` set/unset/verify) behind plain auth — every signed-in account manages its own family profiles, no admin hat needed. Mobile's `ProfileManager` uses exactly these routes<!-- review M-MOBILE-07 -->; the admin-gated `/api/v1/admin/users/{userId}/profiles` route exists for administrative management of OTHER users and mobile does not call it. Activation is a separate `POST /api/v1/profiles/{id}/switch` that issues fresh session tokens — mobile's selection stays local (persisted profile id) until that flow is deliberately adopted.

### Admin Features

The features below are available only to server administrator accounts (admin-gated; non-admins see no Admin section).

- **Admin Dashboard**: Server administrators get a Settings → Admin → Dashboard showing now-playing sessions, top users, top media, per-library storage, and recent activity.
- **Admin Users**: Settings → Admin → Users lets administrators list accounts (filter by all/pending/active/disabled), approve/reject pending sign-ups, disable accounts, grant/revoke admin, reset a password (the freshly generated password is shown once), create and edit users, and delete accounts (the server's self / last-admin guard message is surfaced).
- **Admin Libraries**: Settings → Admin → Libraries lets administrators add/edit/delete libraries (name, type, paths — with a **Browse…** server-side folder picker, `series_per_directory` for series), trigger Scan / Rescan / Match-metadata jobs with live progress (polled status, current path, percent), and review per-library scan history.
- **Admin Plugins**: Settings → Admin → Plugins lets administrators manage server plugins from an **Installed | Catalog** view. Install a plugin from a URL (`https://` or `file://`), enable/disable installed plugins, edit a plugin's settings via a schema-driven form (secret fields are masked), and uninstall with confirmation. The Catalog tab browses configured catalog sources, lets you add or remove a source, and lists each catalog's available plugins.
- **Admin Auth Providers**: Settings → Admin → Auth Providers lets administrators see the server's authentication providers and enable/disable each one. A provider's configuration schema can be viewed read-only (provider config itself is set on the server — there is no mobile write route).
- **Admin Server Settings**: Settings → Admin → Server Settings lets administrators view and edit server configuration values, typed by the server (toggles for booleans, inputs for strings/numbers). Settings overridden by the environment are badged, and Save sends only the keys you changed.
- **Admin Backup**: Settings → Admin → Backup lets administrators list existing backups (label, size, created date), create a new backup (with an optional label), restore a backup (with a clear destructive confirmation — it overwrites the current database/config and may restart the server), delete a backup, and upload a backup to S3. An auto-backup **schedule** card lets you set the backup interval (days) and how many backups to retain.
- **Admin Logs**: Settings → Admin → Logs is a server log viewer — pick a log file (or **All logs (merged)**) to tail it, choose how many lines to show (200/500/1000), see a "truncated" badge when the file is longer, and pull to refresh. Long lines scroll horizontally in a monospace view so nothing is clipped.
- **Admin File Browser**: Settings → Admin → File Browser is a server-side directory browser (breadcrumb navigation, up-one-level, tap a folder to descend). It also serves as the **path picker** for libraries — when adding or editing a library, tap **Browse…** on the paths field to pick a folder on the server and have it filled in for you.
- **Admin Health & Metrics**: Settings → Admin → Dashboard → **Health & Metrics** shows hub **relay health** and **network health** (latency, throughput, error rates), a **read-mostly metrics** panel (current snapshot, history, top connections, per-route latency), and relay controls (**enable / disable / ping**) whose refusals surface verbatim. Everything is live-read; no server config changes here. (S-mobile-once-37)
- **Admin Active Streams**: Settings → Admin → Dashboard → **Active Streams** lists every stream playing right now, grouped per profile — who is watching what, at what quality. (S-mobile-once-37)
- **Admin Tasks**: Settings → Admin → Dashboard → **Tasks** shows the server's **maintenance task catalogue** with one-tap **quick actions** (confirmations on destructive actions; a run already in flight is reported instead of double-fired) plus a **recent jobs** list with queued/running/done/failed badges. (S-mobile-once-37)
- **Live TV / EPG / DVR (admin-gated)**: Server administrators get
  **Settings → Admin → Live TV** — a channel list (number/name/type) with a
  "now playing" current-program label drawn from the EPG, an expandable
  per-channel guide (programs with time ranges), a one-tap **Refresh guide**
  action, and tap-a-channel-to-watch (the stream URL is resolved, then the
  player plays it). A separate **Recordings** screen lists upcoming and all
  DVR recordings, schedules a recording from any upcoming program (picker
  modal), deletes a recording (with confirm), and lists series rules
  (read-only). Most servers have no tuner: when Live TV is not configured,
  the screens show an Empty State titled "Live TV is not set up" with a
  setup hint ("This server has no tuner or Live TV configuration. Set up a
  tuner and EPG source on the server to use Live TV." on the guide screen;
  "This server has no tuner or DVR configuration." on Recordings) instead of
  a raw error.

> **Live TV is ADMIN-gated and a REACH feature.** Every route lives under `/api/v1/admin/livetv/*` (AdminMiddleware), and the server's Live TV route group is wrapped in try/catch ("not configured — silent ignore") and needs a configured tuner + EPG source. Mobile Live TV is therefore gated on `is_admin` (non-admins see "Admin access required") and treats 404/500 from these routes as "not configured". **There is NO user-facing Live TV route on the server** — add one upstream for true multi-user Live TV.
>
> **Stream-auth caveat (flag upstream):** `GET /admin/livetv/channels/{id}/stream` is admin-Bearer-gated and **302-redirects** to the tuner's HLS URL (not JSON). The native player can't carry a Bearer and axios silently follows redirects, so the client issues a raw `fetch(absoluteUrl, { redirect: 'manual' })` and reads the `location` header, falling back to the stream-endpoint URL itself when the header is unavailable (React Native opaque redirect). This only works if the resolved tuner URL is directly playable; if it still requires auth, the server should expose a `GET .../stream-url` JSON route or a signed-livetv-url — flagged upstream.

> **Remaining admin surfaces are intentionally NOT ON MOBILE (parity slice, S-mobile-once-37).** Mobile carries the phone-shaped admin set: the dashboard, users, libraries, plugins, auth providers, server settings, backup, logs, file browser, Live TV, plus health/relay + read-mostly metrics, active streams, and maintenance tasks/quick actions. The web portal keeps the rest **by design** — use it in a browser for: **Webhooks and Webhook Logs**, full **Remote Access** configuration, **DLNA server** control, **Transcoding settings**, **Services / OAuth client** management, server **updates**, server **restart**, **Duplicates**/merge tooling, administrative **History** browsing, the **Requests** queue, **Cast device** administration, **SyncPlay group** administration, and **Collections** curation administration.

### Hub Mode

Phlix Mobile supports **Hub Mode** for remote access to your Phlix servers:

- **Sign in to Hub**: Authenticate with a Phlix Hub to access your claimed servers
- **Multi-Server Support**: View and manage multiple claimed servers from a single app
- **Server Switching**: Quickly switch between servers with the Server Switcher
- **Direct Mode**: Connect directly to your server over LAN when on the same network
- **Relay Mode**: Connect to your server remotely via the hub relay when away from home

#### Hub Connection Modes

| Mode | Description | Use Case |
|------|-------------|----------|
| **Direct** | Connects directly to server hostname (e.g., `http://192.168.1.100:8096`) | Same network as server |
| **Relay** | Routes traffic through the hub relay endpoint | Remote access when not on same network |

Hub sessions survive app restarts. The hub JWT pair is persisted in the OS keychain vault via `react-native-keychain` (the plugin provides access to the Keychain on iOS and the Keystore on Android); `AsyncStorage` holds only non-secret session metadata — hub URL, user id, expiry, active server, connection mode. Pre-vault installs that stored the whole session in plaintext `AsyncStorage` are migrated on first read, and signing out of the hub wipes both the vault slots and the metadata blob.

### Technical Features

- **React Native** with TypeScript for type safety
- **Zustand** for lightweight state management
- **React Navigation** for navigation flows
- **Native Modules** for optimal video playback performance
- **Secure token vault** — server and hub JWTs live in the OS keychain via `react-native-keychain`; `AsyncStorage` keeps only non-secret preferences and session metadata
- **CI/CD Pipeline** with GitHub Actions

## Documentation

| Document | What it covers |
|----------|----------------|
| [README.md](README.md) | This file — overview, setup, configuration, build/run, deployment |
| [DEVELOPER.md](DEVELOPER.md) | Architecture deep-dive: source layout, navigation, API layer, state, native modules |
| [docs/signing.md](docs/signing.md) | Release signing for Android (keystore) and iOS (certificates, profiles, exportOptions) |
| [docs/themes.md](docs/themes.md) | Which themes actually render on this client and what Settings → Appearance → Theme writes (built-ins, plugin layering, unknown-id disclosure) |
| [docs/pip.md](docs/pip.md) | Home-button picture-in-picture: the iOS-auto-floats / Android-pauses divergence (mobile-native-019), what Settings → Playback → Auto picture-in-picture chooses, and why the row is iOS-only |
| [docs/data-safety.md](docs/data-safety.md) | Google Play Data-Safety / App Store privacy-label working worksheet — every collection site traced to a code cite |
| [docs/PRIVACY.md](docs/PRIVACY.md) | Privacy policy — STATUS: PUBLISHED (owner-ratified 2026-12-29, Q1–Q6 answered); canonical URL `https://detain.github.io/phlix-mobile-client/privacy/` |
| [docs/device-verification.md](docs/device-verification.md) | Device-verification register — claims about real-device behavior CI cannot certify (each row OWED hardware arms); opens with DV-001: does RN fetch honor `redirect: 'manual'` on the Live TV stream probe, both platforms × http/https tuner hosts (mobile-data-016) |
| [CHANGELOG.md](CHANGELOG.md) | Landed-change history (repo-local format, see its header preamble) |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Human contribution entry point: ground rules live in AGENTS.md; commit-subject and CHANGELOG duties; version-bump duties summarized |
| [AGENTS.md](AGENTS.md) | Contributor/agent ground rules for this repo (store-vs-stores trap, wire law, venue — terms defined in *Reading the docs* below) |
| [CLAUDE.md](CLAUDE.md) | The condensed agent-context regeneration Claude Code loads (same ground rules as AGENTS.md; full per-file docs live in DEVELOPER.md) |

### Reading the docs

Estate shorthand you may meet in these docs, contributor notes, and commit
messages, in plain terms. **wire law** — the API shapes exchanged between
server, hub, and clients are a contract: a request/response format change
must be made in every consumer at once. **lane** — one distinct connection
path the app uses to reach a server or hub (e.g. the direct server
WebSocket vs. the hub-relay route). **venue** — the environment where code
actually runs or is tested (a real device, an emulator, CI, a given OS).
**mint / re-mint** — to issue fresh credentials or tokens server-side (e.g.
a profile switch issues new session tokens). **rails** — the server API
endpoints a feature is built on (e.g. the "continue-watching rails" are the
watch-history routes). **watch group** — the user-facing name for a SyncPlay
party (S-mui-040, finding mobile-ui-053; owner ruling 2026-12-28): every
string a viewer reads across the estate says *watch group*, never *room*.
The vocabulary below the copy stays as it is — the HTTP surface is the
`/syncplay/groups` rails, store state is `currentGroup`, and legacy
identifiers (`roomName`, `connectWithRoom`, the `SyncPlayRoom` view model)
are code furniture, not user-facing terms.

Maintenance scripts: `npm run copyright` (`scripts/add-copyright.mjs`) idempotently
inserts the `@copyright` header into non-test TS/JS sources — re-running it
produces a zero diff once every file is stamped. `npm run check:podfile-lock`
(`scripts/check-podfile-lock.mjs`, also a CI leg of `test.yml`) enforces the
lock law<!-- M-MOBILE-09 -->: the committed `ios/Podfile.lock` must carry a top-level
PODS entry for every native pod the current dependency set auto-links (source
of truth: `react-native config` — the same command the Podfile's
`use_native_modules!` shells out to). Since S-monce-006 (reviews
mobile-once-004/039) it ALSO asserts version equality: the installed
`react-native` version must equal every `React-Core` version the lock pins —
the caret drift that left the pod lock at 0.88.1 while npm resolved 0.88.2 is
now caught on Linux, not only by a macOS `pod install`. For that comparison to
be decidable the RN family (`react-native`, `@react-native-community/cli` +
its platform/server-api siblings, the five `@react-native/*` presets) is
exact-pinned in `package.json` (RN template law): a patch bump is an explicit
reviewed action carrying a regenerated `ios/Podfile.lock` in the same commit.
The check is host-agnostic (node only — no CocoaPods/Xcode/macOS needed) and
fails loud with the regeneration command when an entry is missing or a version
skews — with one temporary carve-out: the known 0.88.1-vs-0.88.2 React-Core
skew awaiting the macOS regen is warning-only (`PENDING_REGEN_SKEW` in
`scripts/check-podfile-lock.mjs`) so the ubuntu `test` leg stays green on
master until that commit lands. The carve-out is narrow by construction: it
matches only a lock uniformly pinned at 0.88.1, so a bump without a regen, a
mixed lock, and a partial regen (some React-Core entries moved to 0.88.2 with
a stale 0.88.1 left behind) all still fail loud. Run `bundle install` once, then
`bundle exec pod install --project-directory=ios` from the repo root (the
canonical bundler-pinned form — see Prerequisites) and commit the refreshed
`Podfile.lock` after adding or removing a native dependency.
`npm run check:i18n` (`scripts/check-i18n-catalogs.mjs`, also a CI leg of
`test.yml`) enforces the i18n catalog law: `src/i18n/lang/en.json` is the
source of truth, every other locale must carry its exact key set with
matching placeholder lists, the `keys.json` and `pinned-files.json` pins
must match their sources exactly (re-grown only by a deliberate
`--write-keys` / `--write-pinned` act), and files on the grow-only pinned
list may never re-acquire raw display prose.<!-- S-monce-014 -->

## Prerequisites

### Supported Devices (OS floors)

Phlix Mobile runs on **iOS 15.1 or later** and **Android 7.0 (API level 24)
or later**. The floors are set by the build itself:
`IPHONEOS_DEPLOYMENT_TARGET = 15.1` in
`ios/PhlixMobile.xcodeproj/project.pbxproj` (the same floor React Native
0.88's `min_ios_version_supported` pins), and `minSdkVersion = 24` in
`android/build.gradle`.

- **Excluded devices:** iPhones older than the iPhone 6s (the 5s / 6 / 6 Plus
  generation and earlier) and iPads older than the iPad Air 2 / iPad mini 4 /
  5th-generation line — anything that cannot update to iOS 15.1 — and any
  phone or tablet capped below Android 7.0, i.e. devices that shipped with
  Android 6.0 (Marshmallow) or older. Passkeys additionally require iOS 15+
  or Android with Credential Manager and a configured screen lock (see
  Features above), so excluded devices lose that sign-in path too.
- **Fallback route:** users on an excluded device can still watch their
  library — open the **Phlix web portal in the device's browser** (the
  server's web UI runs in any current mobile Chrome or Safari) and, where
  the browser offers it, **Add to Home Screen / Install** to keep it one tap
  away like an app (the PWA route).

<!-- S-monce-050: these same sentences are the canonical source for the
     App Store / Google Play listing description (support-text requirement);
     publishing decisions stay owner-gated per docs/PRIVACY.md M34. -->

Before you begin, ensure you have the following installed:

### Common Requirements

- **Node.js** (v24 or later — matches `"engines": { "node": ">=24" }` and CI)
- **npm** (11.5+ — the version bundled with Node 24.x; the `--allow-git=all` install flag below is an npm 11 feature, so older npm rejects the documented install command). The repo ships `package-lock.json` and CI installs
  with npm; **yarn** (v1.22.x or later) also works but installs floating —
  there is no committed yarn lock to honor. Yarn also ignores npm's
  **`overrides`** field: the transitive mitigations declared there
  (`glob`, `rimraf`, `compression`, `shell-quote`) silently do NOT apply on
  a plain yarn install, so a yarn install of this tree carries the
  un-mitigated versions unless you add equivalent **`resolutions`** entries
  yourself.
- **Git** (v2.x or later)

### iOS Development

- **Xcode** (v16.1 or later — not v15: React Native 0.88's `pod install`
  hard-fails below 16.1 by its own floor,
  `min_xcode_version_supported` → `'16.1'` in the react-native package's
  `scripts/cocoapods/helpers.rb:87-88`)
- **CocoaPods — via the repo's Bundler pin (canonical form).** The repo
  ships `Gemfile` + `Gemfile.lock` pinning `cocoapods` 1.17.0, and CI
  installs pods with `bundle install` + `bundle exec pod install
  --project-directory=ios` (`ruby/setup-ruby@v1.346.0` pinning Ruby 3.3 with
  `bundler-cache`, `.github/workflows/build-ios.yml`); run exactly that form locally from
  the repo root. A global CocoaPods (Homebrew or `sudo gem install
  cocoapods`) is not what the repo is built with, and using one is not
  harmless: `ios/Podfile.lock` was generated by CocoaPods 1.17.0 (its
  `COCOAPODS: 1.17.0` footer), and a different CocoaPods version rewrites
  that footer on every `pod install` — spurious diffs in the very file
  `npm run check:podfile-lock` exists to protect.
- **macOS** (required for iOS development)
- **Apple Developer Account** (for device deployment)

### Android Development

- **Android Studio** (latest stable version)
- **Android SDK** (build platform API 37 (`compileSdk`; `targetSdk` stays 36) — in `android/build.gradle`; `minSdk` 24 is the device floor)
- **Java Development Kit** (JDK 17 or higher)
- **Gradle** (no install needed — the wrapper in `android/gradle/wrapper/` downloads Gradle 9.4.1)

## Installation

### 1. Clone the Repository

```bash
git clone https://github.com/detain/phlix-mobile-client.git
cd phlix-mobile-client
```

### 2. Install Dependencies

```bash
# Using npm — the CI install form (all three workflows use exactly this).
# `npm ci` installs the tracked package-lock.json verbatim and fails loud
# on drift; `--allow-git=all` admits the @phlix/* github: tag pins
# (npm 11 install hardening; same form as phlix-tizen).
npm ci --allow-git=all

# Or using yarn (v1.22.x) — installs floating; there is no committed yarn
# lock to honor, and yarn v1 does NOT apply the package.json `overrides`
# field (add equivalent `resolutions` entries if you need them — see
# Prerequisites).
yarn install
```

### 3. Install iOS Dependencies (macOS only)

```bash
# Canonical bundler-pinned form (same as CI): the repo Gemfile pins
# CocoaPods 1.17.0, and `--project-directory=ios` is resolved from the
# repo root, where the Gemfile lives.
bundle install
bundle exec pod install --project-directory=ios
```

### 4. Configure Environment

No configuration is required to start: the app defaults to
`https://api.phlix.app`. To build against your own server, copy the provided
`.env.example` to `.env` in the project root and set:

```env
PHLIX_BASE_URL=http://192.168.1.10:8096
PHLIX_SYNCPLAY_WS_PORT=8097
PHLIX_HUB_RELAY_PORT=8804
```

Three facts about this file, from how the code consumes it
(`src/api/client.ts`, `src/syncplay/wsEndpoint.ts`, `src/syncplay/hubRelay.ts`):

- All three keys are read at **native build time** by react-native-config,
  so after changing them you must rebuild the app (`npm run android` / a fresh
  Xcode build) — reloading Metro is not enough. The module is already wired
  on both platforms (`dotenv.gradle` in `android/app/build.gradle`, the
  autolinked pod on iOS), so `npm ci --allow-git=all` +
  `bundle install && bundle exec pod install --project-directory=ios` is
  all it takes.
  These are the only keys the app reads; `.env` is git-ignored, but
  anything in it ships inside the app bundle unencrypted — put no secrets
  there.
- `PHLIX_SYNCPLAY_WS_PORT` overrides the port the **direct-mode** SyncPlay
  WebSocket dials (default `8097`; a malformed value falls back to the
  default), and `PHLIX_HUB_RELAY_PORT` overrides the **hub relay** port the
  same way (default `8804`, the `HUB_SYNC_PLAY_PORT` constant in
  `src/syncplay/hubRelay.ts`; resolved by `hubRelayPort()`, which accepts a
  value only if it parses as a valid TCP port `1..65535` and otherwise falls
  back to the default).
- The `PHLIX_BASE_URL` value is the server **root**: the client appends
  `/api/v1` to every request, so leave that suffix off.

For a quick trial against your server without any rebuild, skip `.env`
entirely and enter the server URL on the login screen instead — that runtime
override is stored in the settings store (visible under Settings) and
outranks the build-time value.

## Configuration

### API Configuration

The server the app talks to resolves in this priority order (implemented by
`getServerRoot()` in `src/api/client.ts`):

1. **Runtime override** — the server URL entered on the login screen
   (persisted as `serverUrl` in `src/stores/useSettingsStore.ts`).
2. **Build-time default** — `PHLIX_BASE_URL` from the root `.env`, baked in
   by react-native-config (see step 4 above).
3. **Hardcoded fallback** — `https://api.phlix.app`, the designated
   hosted demo/reviewer server (S-monce-035) — see §Reviewer access
   below for its honest operational state.

### Native Module Configuration

#### iOS (PhlixPlayer)

The iOS player is implemented as a local CocoaPod in `ios/LocalPods/PhlixPlayer/`. It provides native video playback using AVPlayer.

#### Android (PhlixPlayer)

The Android player is implemented as a native module in `android/app/src/main/java/com/phlixmobile/player/`. It uses androidx.media3 (Media3 ExoPlayer) for video playback.

#### Passkeys / WebAuthn (PhlixWebAuthn)

The passkey authenticator is a native module on both platforms:

- **iOS**: `ios/LocalPods/PhlixPlayer/PhlixWebAuthn.swift` + `PhlixWebAuthn.m`, built via the existing `PhlixPlayer` podspec (the podspec's source glob already picks up the new files; it only adds the `AuthenticationServices` framework). Uses `ASAuthorizationPlatformPublicKeyCredentialProvider` (iOS 15+).
- **Android**: `android/app/src/main/java/com/phlixmobile/webauthn/PhlixWebAuthnModule.kt` + `PhlixWebAuthnPackage.kt` (registered in `MainApplication.kt`). Uses AndroidX Credential Manager, which requires the `androidx.credentials:credentials` and `:credentials-play-services-auth` dependencies (already added to `android/app/build.gradle`) and `compileSdk` 34+.

The TypeScript surface is `src/native/types.ts` (`PhlixWebAuthnInterface`) wrapped by `src/native/PhlixWebAuthn.ts`. The bridge passes the server's WebAuthn options in as a JSON string and returns the authenticator's response as a JSON string; on iOS the base64url encoding/decoding happens natively in Swift, while on Android Credential Manager works directly with the WebAuthn JSON and the bridge performs no base64url conversion. The wrapper is guarded so JavaScript and Jest run fine without the native module present (passkey UI is simply hidden).

### Reviewer access (S-monce-035)

This app is login-gated, and store review (Apple Review guideline 2.1, and
Google Play's equivalent pre-launch review) needs a server a reviewer can
actually sign in to. The designated answer is the **hosted demo server** at
the tier-3 default, `https://api.phlix.app`: an install that never touches
the Server field dials it, so a reviewer with no other instructions can log
in with the demo credentials. The default lives in exactly one place
(`DEFAULT_SERVER_HOST` in `src/utils/serverLabel.ts`, consumed by
`getServerRoot()` in `src/api/client.ts`) and the policy text discloses it
(`docs/PRIVACY.md`).

Honest operational state at the time this section landed (2026-12-28): the
demo host is **owner infrastructure, external to this repository, and not
yet live** — the domain does not resolve today. Standing it up with a seeded
demo library, minting reviewer accounts, and recording their credentials is
a host-operations action; the credentials themselves are never committed
here (this repo is public). They belong in the App Store Connect
review-notes / Play Console testing tracks, and the
[docs/signing.md](docs/signing.md) Release Checklist carries the row that
proves the story before any store submission: demo host live, credentials
current, clean-install login proven. Until that row ticks, treat the
default-host lane as design-only and give reviewers a server URL directly.

## Building & Running

### Building for iOS

#### Prerequisites

1. Ensure CocoaPods dependencies are installed
2. Open `ios/PhlixMobile.xcworkspace` (created by `bundle exec pod install
   --project-directory=ios` — only the `.xcodeproj` is committed) in Xcode
3. Select your target device or simulator
4. Configure signing (if deploying to a real device)

#### Build Commands

```bash
# Using xcodebuild (requires macOS). "iPhone 16" is an ILLUSTRATIVE device
# name — the Xcode 16.1 floor ships iPhone 16/17-family runtimes, and which
# simulators exist is per-machine: run `xcrun simctl list devices available`
# and substitute one of the names it prints.
xcodebuild -workspace ios/PhlixMobile.xcworkspace \
  -scheme PhlixMobile \
  -configuration Debug \
  -destination 'platform=iOS Simulator,name=iPhone 16' \
  build

# Or build for release
xcodebuild -workspace ios/PhlixMobile.xcworkspace \
  -scheme PhlixMobile \
  -configuration Release \
  -destination 'platform=iOS Simulator,name=iPhone 16' \
  build
```

#### Running the App

```bash
# Start Metro bundler
npm start

# In another terminal, run on the default iOS simulator
npx react-native run-ios

# Or pick a simulator by name. --simulator selects a SIMULATOR; --device
# names a PHYSICAL device, so it is not the flag for a simulator name.
# "iPhone 16" is illustrative — `xcrun simctl list devices available` shows
# the real names on your machine.
npx react-native run-ios --simulator "iPhone 16"
```

### Building for Android

#### Prerequisites

1. Ensure Android SDK is properly configured
2. Set `ANDROID_HOME` environment variable
3. Add platform tools to PATH

#### Build Commands

```bash
# Debug build
cd android && ./gradlew assembleDebug

# Release build
cd android && ./gradlew assembleRelease
```

The APK will be generated at:
- Debug: `android/app/build/outputs/apk/debug/app-debug.apk`
- Release: `android/app/build/outputs/apk/release/app-release.apk`

#### Running the App

```bash
# Start Metro bundler
npm start

# In another terminal, run on Android
npx react-native run-android
```

## Versioning

The root `package.json` `"version"` is **the single source of truth**<!-- reviews M-MOBILE-15 / M-MOBILE-25 -->:

- Bump it with `npm version <patch|minor|major>` — that edits `package.json`
  and npm rewrites the `package-lock.json` version mirrors automatically; no
  native build file is touched. Android then follows automatically (next item),
  while iOS needs four literal pbxproj settings updated in the same commit
  (third item).
- **Android**: `android/app/build.gradle` reads `package.json` at configure
  time; `versionName` is the version string and `versionCode` is derived
  semver-int-style (`major*1000000 + minor*1000 + patch`), so every bump
  produces a strictly higher installable code — the rolling `latest`
  sideload artifact can no longer republish an indistinguishable version.
- **iOS**: Xcode cannot read `package.json`, so `MARKETING_VERSION` /
  `CURRENT_PROJECT_VERSION` in `ios/PhlixMobile.xcodeproj/project.pbxproj`
  are literal — and `src/__tests__/versionSync.test.ts` fails the test suite
  the moment they drift from the derived pair. Update those four pbxproj
  settings (both targets) in the same commit as the version bump.
- **Release tag**: every version bump is closed by an annotated semver tag
  `v<version>` cut on the bump commit and pushed once, never moved — that
  tag is the ref the release checklist diffs against (the rolling `latest`
  tag is a CI build pointer, not a release ref). Bump with
  `npm version <patch|minor|major> --no-git-tag-version` so the tag lands on
  the complete commit; the full ritual is
  [docs/signing.md](docs/signing.md) §Release Tag Procedure.<!-- S-monce-038 -->

## Testing

### Running Tests

```bash
# Run all tests
npm test

# Run tests with coverage
npm test -- --coverage

# Run tests in watch mode
npm test -- --watch

# Run specific test file
npm test -- --testPathPatterns="src/stores"
```

### Test Structure

Tests are located alongside source files with the naming convention:

```
src/
├── stores/
│   ├── __tests__/
│   │   └── usePlayerStore.test.ts
│   └── usePlayerStore.ts
├── api/
│   ├── __tests__/
│   │   └── client.test.ts
│   └── client.ts
```

### Linting

```bash
# Run ESLint
npm run lint

# Fix auto-fixable issues
npm run lint -- --fix
```

### Type Checking

```bash
# Run TypeScript type checking
npm run typecheck
```

## Deployment

The shipped, automated deployment path today is **Android sideload via CI**; the
store paths below are manual procedures the repo documents but does not
automate (there is no fastlane or store-upload machinery in this repository).

### Android

1. **Direct APK (shipped)**: every push to `master` whose `Tests` workflow
   went green at that same commit republishes a rolling `latest` GitHub
   prerelease carrying `app-release.apk` (a red Tests run aborts the publish
   and leaves the previous `latest` standing — see §CI/CD). The release
   build currently uses the debug signing config, so the APK is
   **debug-signed** — fine for sideload and testing, not for a store.
2. **Google Play / F-Droid (manual)**: requires a real release keystore and a
   store-style (shrunk) build. The signing recipe lives in
   [docs/signing.md](docs/signing.md); code shrinking is already property-
   gated (`-PenableMinify` in `android/app/build.gradle`) and exercised on
   every push by the `android-r8-probe` CI leg, so a store build re-runs a
   command R8 has already seen instead of meeting it for the first time. No
   CI workflow performs an upload.

### iOS

1. **CI (shipped)**: builds the app unsigned (`CODE_SIGNING_ALLOWED=NO`) as a
   compile gate — Debug for the **iOS Simulator**, and on `main`/`master`
   Release for both the simulator and the arm64 device slice. It produces no
   installable device artifact.
2. **TestFlight / App Store (manual)**: archive with Xcode and upload to App
   Store Connect. Certificates, profiles, and exportOptions setup are covered
   in [docs/signing.md](docs/signing.md); the Xcode project itself is not yet
   configured for automated device distribution.
3. **Your own iPhone (personal device, manual)**: there is no published
   device build to download — CI ships no `.ipa`, so the only way to run
   this app on a physical iPhone today is building it yourself in Xcode
   with a free Apple ID: open `ios/PhlixMobile.xcworkspace` (created by
   `bundle exec pod install --project-directory=ios`), set your team
   under *Signing & Capabilities*, and run the app on the attached device.
   Be aware of the free-provisioning trap: builds signed with a **personal
   (non-paid) Apple ID expire after 7 days** and the app silently stops
   launching until you reconnect to the Mac and rebuild — impractical for
   a phone you actually use. A paid developer account lifts that to the
   normal one-year profile lifetime. An officially supported personal-
   device install path may arrive with TestFlight (item 2); until then
   this manual Xcode route is the whole story, and it is not exercised by
   CI beyond the unsigned compile gates described in §CI/CD.

### CI/CD
<!-- M-MOBILE-20 (review mobile__devops): this section is now the verified
     workflow truth (triggers, jobs, and artifacts read from
     .github/workflows/*.yml). Claims it previously made and dropped:
     "iOS Build … manual trigger" — wrong because it implied dispatch-
     EXCLUSIVE, not because dispatch is absent. Manual dispatch is
     ADDITIVE and real: all three files carry workflow_dispatch (test.yml
     since b8dad21; build-android.yml and build-ios.yml since 1b1b167).
     An earlier draft of this comment asserted "no workflow_dispatch
     exists on any of the three files" — false at the commit that shipped
     it; retracted here by the W-min58 rework. Also dropped: "Android
     debug APK on every push" (it also runs on PRs, and master pushes
     additionally build a release APK + republish the rolling `latest`
     prerelease). -->

Three GitHub Actions workflows — `test.yml`, `build-android.yml`,
`build-ios.yml` — run on every push **and** pull request targeting
`main`/`master`/`develop`; each can additionally be started manually
(`workflow_dispatch`), which never replaces the automatic triggers:

- **Tests**: `tsc` type check, ESLint, a copyright-header check
  (`npm run copyright -- --check`), the Podfile.lock sync check
  (`npm run check:podfile-lock`), the **security audit gate**
  (`npm run audit:gate` — every reported advisory must appear in the reviewed
  allowlist in `scripts/audit-gate.mjs`, otherwise the job fails), and the
  Jest suite — serial by construction: the `package.json` `test` script is
  `jest --runInBand`, with coverage uploaded.
- **Build Android**: builds the debug APK and uploads it as a workflow
  artifact on every push/PR. Pushes to `main`/`master` additionally build
  a release APK — debug-signed until real signing is wired (see
  [docs/signing.md](docs/signing.md)) — and republish a rolling `latest`
  GitHub **prerelease** carrying the raw, directly installable APK
  (Actions artifacts are always served zipped; a Release is the only way
  to offer a bare installable `.apk`). That republish is gated on **Tests
  success at the same head SHA** (S-monce-033): `release-latest` polls the
  `Tests` workflow run for this commit and aborts before touching the tag or
  the asset unless it finished `success` — a master push that builds green
  under Gradle but is red under Jest/typecheck/lint/audit no longer moves
  `latest`. The check is an API poll rather than a `needs:` because the test
  suite lives in a different workflow file and `needs:` cannot cross files;
  it fails closed, so a missing or unfinished Tests run leaves the previous
  `latest` standing rather than publishing over it.
  <!-- M-MOBILE-56 (review mobile__writer): the semver-tag version badge up
       top was retired. The repo publishes no versioned git tags — the only
       tag is the release machinery's rolling `latest` (build-android.yml
       re-points it at the current tip on a master push whose Tests run went
       green at that commit — see the S-monce-033 gate above — publish-first:
       upload the asset, then force-move the tag and edit the release — it is
       never deleted first), which `sort=semver` can never resolve. The app's
       real version lives in package.json; the rolling `latest` GitHub
       prerelease is described above and in §Deployment. -->
- **Build iOS (Debug)**: runs on a macOS runner and builds the app for the
  iOS **simulator** unsigned (`xcodebuild … CODE_SIGNING_ALLOWED=NO`) as a
  compile gate, plus a standalone JS bundle uploaded for inspection —
  the bundle is NOT the device payload.
- **Build iOS (Release)**: a separate job that runs on pushes to
  `main`/`master` only. It builds the **Release** configuration twice,
  unsigned: once for the iOS Simulator and once for the arm64 **device**
  slice (`generic/platform=iOS`), so a device-only break (signing-adjacent
  build settings, an arm64-only pod) is caught in CI rather than first at
  the manual archive step. It uploads the JS bundle, both dSYMs (simulator
  and device slices) **and** both Release JS source maps (S-mobile-once-59 /
  S-monce-042): each Release `xcodebuild` leg sets `SOURCEMAP_FILE`, so the
  embedded Hermes bundle gets a composed bytecode→original-JS map that
  de-minifies a release JS crash stack offline — the offset-triage route is
  no longer the only answer for a minified release stack. There is
  still no device-signing or TestFlight/App Store automation and no `.ipa`;
  that remains the manual archive described in §Deployment.

### Release posture (OTA)

The app ships **no over-the-air (OTA) update channel**: no CodePush,
Expo Updates, or similar is wired in. The JS bundle is embedded in the
installed app at build time (Xcode's "Bundle React Native code and images"
phase on iOS, Gradle's bundling on Android) and nothing at runtime loads a
bundle from disk or the network. Every JavaScript change therefore reaches
users only through a new build; the iOS bundle uploaded by CI is an
inspection artifact, not an update payload. Whether to adopt an OTA channel
is an open owner decision and is not decided here.

### Push posture (deliberate skip)

> **Ruling stamp (S-monce-024).** The owner ruled on the push-infra decision
> on 2026-12-27: **GO** — "bulk go per launcher recommendation (build-out
> preference)", recorded 2026-12-28 in the review queue's RULINGS.tsv against
> `phlix-mobile-client__once::S-monce-024`. The ruling funds the *direction*;
> it does not provision the *infrastructure*. As of this stamp no FCM project
> key, APNs signing certificate, or server-side sender exists, so the skip
> described below still stands in code. The client-side landing pad a real
> push needs is already landed: notifee press-routing (S-mnative-024) and the
> `new_content` channel wiring described below (S-mobile-once-56).

**There are no push notifications in this app, on purpose.** No Firebase
Cloud Messaging (FCM) or Apple Push Notification service (APNs) registration
exists in the client or the server today, and adding one is NOT in scope for
any code change here: real push needs infrastructure only the owner can
provision — an FCM project key, APNs signing certificates, and a server-side
sender with device-token custody. That is a separate infrastructure project,
not a pull request.

What ships instead (S-mobile-once-56) is an interim **local** substitute:
while the home screen is open and the app is active, the client polls the
Recently Added rail and, when titles newer than anything it has ever seen
appear, posts a local "New on Phlix" notification through the same general
channel and the same `new_content` press-routing lane a real push would use.
It requires the **Notifications** switch (which is also the OS-permission
gate) and stops when the app is backgrounded — arrivals made while the app is
closed are never announced. When the push-infra decision is made, this local
path is replaced by server-sent notifications; nothing else in the app
depends on it.

## Troubleshooting

### Can't connect? Check these first

- **Wrong scheme (most common).** A server address typed with **no prefix connects over
  HTTPS** — but a Phlix server on your home network usually speaks plain
  **HTTP** on its API port. If `192.168.1.50:8096` fails, type the full
  `http://192.168.1.50:8096`. TLS on a LAN port only works if you configured a real
  certificate on the server itself.
- **iOS Local Network permission.** On first connection to a LAN address, iOS asks
  Phlix to find devices on the local network. If that prompt was denied, LAN servers
  fail **silently** (no error text — the connection just never completes). Re-enable:
  **Settings → Privacy & Security → Local Network → Phlix**, then restart the app.
- **Server address changed.** Home DHCP leases move. If a saved server suddenly
  dials into nothing, confirm the machine's current IP (or connect by hostname /
  via hub relay mode when off-network).
- **Self-signed HTTPS is refused by design.** The app does not offer a "proceed
  anyway" TLS bypass. Either serve plain HTTP on the LAN or install a certificate
  the device trusts.
- **Server offline / different network.** Verify the server is running and the
  phone is on the same Wi-Fi; when away from home, sign in to your hub and use
  relay mode instead of a direct LAN address.
- **Notifications denied (Android 13+).** Downloads still work without the
  notification permission — you just lose the progress and completion
  notifications. Grant it under **Settings → Apps → Phlix → Notifications**.

### Common Issues (build & development)

#### iOS Build Failures

- Ensure Xcode and Command Line Tools are up to date
- Run `bundle install` then `bundle exec pod install --project-directory=ios`
  (from the repo root) to refresh dependencies
- Clean build folder in Xcode: `Cmd + Shift + K`

#### Android Build Failures

- Verify Android SDK path: `echo $ANDROID_HOME`
- Clean Gradle cache: `cd android && ./gradlew clean`
- Ensure JDK 17 is being used

#### Metro Bundler Issues

- Reset cache: `npm start -- --reset-cache`
- Delete node_modules and reinstall

## Support

Phlix Mobile supports **iOS 15.1+** and **Android 7.0 (API 24)+**; see
**Prerequisites → Supported Devices (OS floors)** above for the excluded
device classes and the browser / Add-to-Home-Screen (PWA) fallback route for
users on an older phone or tablet.

For issues and feature requests, please open an issue on the GitHub repository.

## License

This project is licensed under the MIT License.
