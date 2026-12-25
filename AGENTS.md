# Phlix Mobile — Agent Context

Cross-platform React Native 0.88 app (`phlix-mobile`) connecting to a Phlix media server (speaks the `phlix-server` `/api/v1` API; remote access via Phlix Hub relay — not a Jellyfin/Emby client). TypeScript strict, Zustand state, React Navigation v7 (`@react-navigation/native ^7.3.4`, native-stack/bottom-tabs v7 peers), native code in `ios/LocalPods/PhlixPlayer/` (a CocoaPod holding FOUR Swift/Obj-C families: `PhlixPlayer*` AVPlayer view, `PhlixDownloader*`, `PhlixRandom*` CSPRNG, `PhlixWebAuthn*` passkeys) and `android/app/src/main/java/com/phlixmobile/` (Kotlin packages `player/` androidx.media3 ExoPlayer, `download/`, `random/`, `webauthn/`). Detailed architecture: `DEVELOPER.md`. Setup: `README.md`.

## Commands

```bash
npm ci --allow-git=all                   # CI install form (lock verbatim)
bundle install                           # iOS pods (macOS only)
bundle exec pod install --project-directory=ios
npm start                                # Metro
npm run ios                              # react-native run-ios
npm run android                          # react-native run-android
npm test                                 # jest; flags/filters: README Testing section
npm run lint                             # eslint . --ext .js,.jsx,.ts,.tsx
npm run typecheck                        # tsc --noEmit
npm run build:android:debug              # ./gradlew assembleDebug
npm run build:android:release            # ./gradlew assembleRelease
```

Metro reset: `npm start -- --reset-cache`. Android clean: `cd android && ./gradlew clean`.

## Layout

**Entry**: `index.js` → `src/App.tsx` (`GestureHandlerRootView` + `SafeAreaProvider` + `RootNavigator`; also boots the hub-relay consumer with `startHubRelayConsumer`/`stopHubRelayConsumer`). `app.json` registers `PhlixMobile`.

**`src/api/`**: `client.ts` (axios; base URL resolves in three tiers — runtime server URL from `useSettingsStore` outranks the build-time `PHLIX_BASE_URL` from react-native-config, which outranks the hardcoded `https://api.phlix.app` default — implemented by `getServerRoot()`/`getBaseUrl()` (no `BASE_URL` constant anymore); 30s timeout, auth + 401-refresh interceptors; `apiErrorMessage` is the code-first REST error choke point: contract-code catalog copy → `quarantineServerProse`-sanitized server text → fallback; also exports `absolutizeApiPath` for server-relative signed wire paths handed to a native player) · `AuthManager.ts` · `LibraryManager.ts` · `PlaybackManager.ts` · `TranscodeManager.ts` (`startTranscode`/`prepare()`; `prepare()`'s result carries `variants: Rendition[]`, the ABR quality ladder consumed by `PlayerScreen`'s `QualityMenu`) · `SyncPlayManager.ts` (SyncPlay group-watch backend over the `/syncplay/groups` rails; re-exported from `index.ts`) · `hubAwareClient.ts` (scoped hub-relay client) · `deviceIdentity.ts` · `index.ts`. The named managers are a representative slice, NOT the inventory: `src/api/` holds **18** `*Manager.ts` modules in total (`ls src/api/*Manager.ts` re-counts them; `ThemeManager.ts` is the newest) — the complete table is DEVELOPER.md's "API Managers" section. `src/api/test/routeManifest.gate.test.ts` pins every client URL tuple-exact against the vendored `src/api/test/server-route-manifest.json`.

**`src/stores/`** (Zustand): 16 `use*Store.ts` hook modules total (full table in DEVELOPER.md's "Store Architecture"); the ones below are a representative slice, NOT the inventory: `useAuthStore.ts` · `usePlayerStore.ts` (carries the `audioTracks`/`subtitleTracks` rails and `currentAudioTrackId`/`currentSubtitleTrackId`) · `useLibraryStore.ts` · `useSettingsStore.ts` · `useConnectionSecurityStore.ts` (cleartext-lane ledger behind the M-MOBILE-51 banner) · `index.ts`. Pattern: `create<State>((set, get) => ({ ...initial, ...actions }))`.

**`src/screens/`**: 29 non-admin root `*.tsx` screens plus 9 in `admin/` (38 on that split; counting the 3 root-level `Admin*Screen.tsx` that predate the folder, 41 in all — `src/navigation/RootNavigator.tsx` registers every one), and the feature subfolders (`collections|favorites|music|photos|search|webauthn/`); the day-1 slice below is representative, NOT the inventory: `HomeScreen.tsx` · `LibraryScreen.tsx` · `MediaDetailScreen.tsx` · `PlayerScreen.tsx` · `SearchScreen.tsx` · `SettingsScreen.tsx` · `DownloadsScreen.tsx` · `LoginScreen.tsx`. Default-export `React.FC`, wrapped in `<SafeContainer>`.

**`src/components/`** syncplay subdir: `syncplay/{SyncPlayModal,SyncPlayOverlay}.tsx` (re-exported from `src/components/syncplay/index.ts`) are the SyncPlay group-watch UI wired into `PlayerScreen.tsx`, backed by `src/api/SyncPlayManager.ts` and the fan-out coordinator `src/syncplay/SyncPlayService.ts`.
SyncPlay `onError` frames render through `describeSyncPlayError` (`src/syncplay/syncplayErrors.ts`): code catalog first, server `message` second, generic fallback last.

**`src/syncplay/` + `src/hub/` + `src/store/`**: `syncplay/hubRelay.ts` (`openHubRelayConnection`/`closeHubRelayConnection`/`parsePendingCommandFrame`/`buildHubRelayUrl`, `HUB_SYNC_PLAY_PORT = 8804`) and `syncplay/HubRelayConsumer.ts` (`startHubRelayConsumer`/`stopHubRelayConsumer`) are the hub-relay `pending_command` socket; tokens come from `src/hub/RelayTokenProvider.ts` (`createHubRelayTokenProvider`), delivered frames park on `src/store/syncplayStore.ts` (`pendingPlayMedia`, `applyPendingPlayMedia`/`consumePendingPlayMedia`) and navigate through the `navigationRef` re-exported from `src/navigation/index.ts`. `src/store/` (singular) is a separate directory from the Zustand `src/stores/`. The `src/syncplay/` directory also carries `SyncPlayService.ts`, `SyncPlayTransport.ts`, `frameLimits.ts`, `wireUnits.ts`, `wsEndpoint.ts`, `sha256.ts` and `syncplayErrors.ts` — see the directory for the full module list.

**Wire contracts**: `@phlix/contracts` (`github:detain/phlix-contracts#v0.5.9`), `@phlix/syncplay` (`github:detain/phlix-syncplay#v0.1.11`) and `@phlix/tokens` (`github:detain/phlix-tokens#v0.2.4`, the theme-token provenance — token values flow from it, not local literals) are the pinned wire source — `src/types/playback.ts` re-exports `AudioTrack`/`SubtitleTrack` verbatim instead of declaring a local mirror, `TranscodeJob`/`TranscodeStatus` carry `dash_url: string | null` (server S59 restored what S11 removed; contracts v0.4.4+ requires the key ALWAYS present — null means the job published no `manifest.mpd`), and SyncPlay positions go on the wire in milliseconds (`toSyncPlayPositionMs` in `src/screens/PlayerScreen.tsx`) while state and the native player stay in seconds.

**Dependency rules — the RN family is exact-pinned (template law, S-monce-006 / reviews mobile-once-004+039)**: `react-native`, `@react-native-community/cli` (plus its `cli-platform-android`/`cli-platform-ios`/`cli-server-api` siblings) and the five `@react-native/*` presets (`babel-preset`, `eslint-config`, `jest-preset`, `metro-config`, `typescript-config`) carry EXACT versions in `package.json` — never carets — because the family must move as one unit with the committed `ios/Podfile.lock`. The caret on `react-native` is what let npm resolve 0.88.2 while the pod lock stayed at 0.88.1 and turned the iOS pipeline red. A `react-native` bump is an explicit reviewed action that carries a regenerated `ios/Podfile.lock` (`bundle install && bundle exec pod install --project-directory=ios`, macOS box with Xcode) in the SAME commit; `npm run check:podfile-lock` enforces both pod-entry presence AND React-Core version equality against the installed `react-native`. Until the macOS regen for the current 0.88.2 tree lands, that one known 0.88.1-vs-0.88.2 skew is a loud warning-only carve-out in the script (`PENDING_REGEN_SKEW`) so the ubuntu CI leg stays green; the carve-out matches ONLY a lock that is uniformly pinned at 0.88.1, so a fresh bump without a regen, a mixed lock, and a PARTIAL regen (most entries at 0.88.2 with a stale 0.88.1 left behind) all still fail loud, and the carve-out must be deleted in the regen commit.

<!-- caliber:managed:pre-commit -->
## Before Committing

**IMPORTANT:** Before every git commit, you MUST ensure Caliber syncs agent configs with the latest code changes.

First, check if the pre-commit hook is already installed:
```bash
grep -q "caliber" .git/hooks/pre-commit 2>/dev/null && echo "hook-active" || echo "no-hook"
```

- If **hook-active**: the hook handles sync automatically — just commit normally. Tell the user: "Caliber will sync your agent configs automatically via the pre-commit hook."
- If **no-hook**: run Caliber manually before committing:
  1. Tell the user: "Caliber: Syncing agent configs with your latest changes..."
  2. Run: `caliber refresh && git add CALIBER_LEARNINGS.md AGENTS.md .agents/ 2>/dev/null`
  3. After it completes, briefly tell the user what Caliber updated. Then proceed with the commit.

**Valid `caliber refresh` options:** `--quiet` (suppress output) and `--dry-run` (preview without writing). Do not pass any other flags — options like `--auto-approve`, `--debug`, or `--force` do not exist and will cause errors.

**`caliber config`** takes no flags — it runs an interactive provider setup. Do not pass `--provider`, `--api-key`, or `--endpoint`.

If `caliber` is not found, read `.agents/skills/setup-caliber/SKILL.md` and follow its instructions to install Caliber.
<!-- /caliber:managed:pre-commit -->

<!-- caliber:managed:learnings -->
## Session Learnings

Read `CALIBER_LEARNINGS.md` for patterns and anti-patterns learned from previous sessions.
These are auto-extracted from real tool usage — treat them as project-specific rules.
<!-- /caliber:managed:learnings -->

<!-- caliber:managed:model-config -->
## Model Configuration

Recommended default: `claude-sonnet-4-6` with high effort (stronger reasoning; higher cost and latency than smaller models).
Smaller/faster models trade quality for speed and cost — pick what fits the task.
Pin your choice (`/model` in Claude Code, or `CALIBER_MODEL` when using Caliber with an API provider) so upstream default changes do not silently change behavior.

<!-- /caliber:managed:model-config -->

<!-- caliber:managed:sync -->
## Context Sync

This project uses [Caliber](https://github.com/caliber-ai-org/ai-setup) to keep AI agent configs in sync across Claude Code, Cursor, Copilot, and Codex.
Configs update automatically before each commit via `caliber refresh`.
If the pre-commit hook is not set up, read `.agents/skills/setup-caliber/SKILL.md` and follow the setup instructions.
<!-- /caliber:managed:sync -->
