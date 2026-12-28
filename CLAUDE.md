# Phlix Mobile — Agent Context

Cross-platform React Native 0.88 app (`phlix-mobile`) connecting to a Phlix media server (speaks the `phlix-server` `/api/v1` API; remote access via Phlix Hub relay — not a Jellyfin/Emby client). TypeScript strict, Zustand state, React Navigation v7 (`@react-navigation/native ^7.3.4`, native-stack/bottom-tabs v7 peers), native code in `ios/LocalPods/PhlixPlayer/` (a CocoaPod holding FOUR Swift/Obj-C families: `PhlixPlayer*` AVPlayer view, `PhlixDownloader*`, `PhlixRandom*` CSPRNG, `PhlixWebAuthn*` passkeys) and `android/app/src/main/java/com/phlixmobile/` (Kotlin packages `player/` androidx.media3 ExoPlayer, `download/`, `random/`, `webauthn/`).

See `@./DEVELOPER.md` for full architecture/native module deep-dive and `@./README.md` for setup, deployment and the command canon.

## Commands

```bash
npm ci --allow-git=all                   # install JS deps (CI form)
bundle install                           # iOS pods (macOS only)
bundle exec pod install --project-directory=ios
npm start                                # Metro bundler
npm run ios                              # react-native run-ios
npm run android                          # react-native run-android
npm test                                 # jest; flags/filters: README Testing section
npm run lint                             # eslint . --ext .js,.jsx,.ts,.tsx
npm run typecheck                        # tsc --noEmit
npm run build:android:debug              # ./gradlew assembleDebug
npm run build:android:release            # ./gradlew assembleRelease
```

Metro cache reset: `npm start -- --reset-cache`. Android clean: `cd android && ./gradlew clean`.

## Layout

**Entry**: `index.js` → `src/App.tsx` (wraps `GestureHandlerRootView` + `SafeAreaProvider` + `RootNavigator`; also boots the hub-relay consumer via `startHubRelayConsumer`/`stopHubRelayConsumer`). `app.json` registers `PhlixMobile`.

See the source tree for the full `src/api/`, `src/stores/`, `src/screens/`, `src/components/`, `src/types/`, `src/services/`, and native module breakdown — the canonical per-file documentation lives inline in this file's original sections and in `@./DEVELOPER.md`.

**`src/components/`** player subdir: `player/{PlayerControls,SeekBar,SkipButton,QualityMenu,SleepTimer,SubtitleTrackList,AudioTrackList}.tsx` — `QualityMenu.tsx` [G3] is the bottom-sheet quality picker (logic in the pure sibling `player/quality.ts`); **`SleepTimer.tsx`** is the sleep-timer picker wired into `PlayerScreen.tsx` — the countdown is pure JS: the sibling `useSleepTimer` hook in that same file drives a 1 Hz decrement through the shared AppState-aware `useAppActiveInterval` tick (`src/utils/useAppActiveInterval.ts`) [S-ui-41], and expiry pauses playback via the name-dispatched command seam — `dispatchPlayerCommand(playerRef, 'pause')` in `PlayerScreen.tsx` [S-native-01] — never a native sleep surface: `ios/LocalPods/PhlixPlayer` and the Android package carry zero sleep symbols; **`SubtitleTrackList.tsx`/`AudioTrackList.tsx`** [P3B-S7] are the subtitle- and audio-track selection lists wired into `PlayerScreen.tsx` and re-exported from `src/components/player/index.ts` — both read the wire rails `usePlayerStore` is fed from `GET /api/v1/media/{id}/playback-info` (subtitles by `label` + `hearing_impaired`; audio by `title ?? language`). **`src/components/syncplay/{SyncPlayModal,SyncPlayOverlay}.tsx`** [P8-S4] (re-exported from `src/components/syncplay/index.ts`) are the SyncPlay group-watch UI wired into `PlayerScreen.tsx`, backed by `src/api/SyncPlayManager.ts` (re-exported from `src/api/index.ts`) and the fan-out coordinator `src/syncplay/SyncPlayService.ts`; SyncPlay `onError` frames are shown via `Alert.alert` using `describeSyncPlayError` from `src/syncplay/syncplayErrors.ts`. **`src/screens/WatchHistoryScreen.tsx`** is the watch-history screen backed by `src/stores/useWatchHistoryStore.ts`, reached from `src/screens/SettingsScreen.tsx`, registered in `src/navigation/RootNavigator.tsx` with params in `src/types/navigation.ts`.

**`src/syncplay/` + `src/hub/` + `src/store/`** [S298]: `syncplay/hubRelay.ts` (`openHubRelayConnection`/`closeHubRelayConnection`/`parsePendingCommandFrame`/`buildHubRelayUrl`, `HUB_SYNC_PLAY_PORT = 8804`) and `syncplay/HubRelayConsumer.ts` (`startHubRelayConsumer`/`stopHubRelayConsumer`) are the hub-relay `pending_command` socket; relay tokens come from `src/hub/RelayTokenProvider.ts` (`createHubRelayTokenProvider`), delivered frames park on `src/store/syncplayStore.ts` (`pendingPlayMedia`, `applyPendingPlayMedia`/`consumePendingPlayMedia`), and the consumer navigates through the `navigationRef` created in `src/navigation/RootNavigator.tsx` and re-exported from `src/navigation/index.ts`. Note `src/store/` (singular) is a separate directory from the Zustand `src/stores/`.

> NOTE: This is a condensed regeneration. The full per-file API/store/screen/type documentation is maintained in the repository's committed CLAUDE.md history and `@./DEVELOPER.md`; do not treat this condensed layout as authoritative over those.

## Conventions

- **TS strict**: `tsconfig.json` has `strict: true`, alias `@/* → src/*`. Never use `any` for public API surface; screens may use `NativeStackNavigationProp<any>` for cross-stack nav.
- **Imports**: relative within `src/` (no `@/` alias usage in current code) — match existing files.
- **Components**: `React.FC<Props>` arrow functions, `StyleSheet.create({...})` at file bottom, **dark theme palette**: bg `#0f0f1a`, surface `#1a1a2e`, card `#2d2d44`, accent `#0066cc`, text `#fff`/`#888`. Match `android/app/src/main/res/values/colors.xml`.
- **Screens**: wrap in `<SafeContainer edges={['top']}>`, handle `isLoading`/`error` with `<LoadingSpinner fullScreen />` / `<ErrorView onRetry={...}>` / `<EmptyState>`.
- **Stores**: `create<State>((set, get) => ({...}))`, expose `setX` mutators, async actions wrap in try/catch and set `error`/`isLoading`.
- **API managers**: classes with async methods returning typed promises, exported as `export const xManager = new XManager(); export default xManager;`.
- **Wire types come from `@phlix/contracts`** (pinned `github:detain/phlix-contracts#v0.5.9`, alongside `@phlix/syncplay#v0.1.11` and `@phlix/tokens#v0.2.4` — theme token values flow from `@phlix/tokens`, not local literals): `src/types/playback.ts` re-exports `AudioTrack`/`SubtitleTrack` verbatim rather than declaring a local mirror, and `TranscodeJob`/`TranscodeStatus` carry `dash_url: string | null` — the key is ALWAYS present (server S59 restored what S11 removed; contracts v0.4.4+ requires it; null = no `manifest.mpd` published). Do not remove or optionalise it.
- **Request bodies are snake_case too**: `src/types/parental.ts` uses `start_time`/`end_time`/`days_of_week`/`is_active`/`tag_type`, and `profileId` is a CHAR(36) UUID string (the wire's `profile_id` is mapped on read in `src/api/ParentalControlsManager.ts`).
- **SyncPlay wire positions are milliseconds** — convert at the send boundary only (`toSyncPlayPositionMs` in `src/screens/PlayerScreen.tsx`); store state and the native player stay in seconds. The HTTP surface is `/syncplay/groups`, never `/syncplay/rooms`.
- **SyncPlay errors are code-first**: render the viewer-facing sentence through `describeSyncPlayError(code, message)` in `src/syncplay/syncplayErrors.ts` (a `Record<SyncPlayErrorCode, string>` English catalog keyed by the exact wire code); the server's `message` is only a fallback. `SyncPlayService` reads `error_code` then `code`.
- **Server-relative signed paths** (the playback-info subtitle `url`) go through `absolutizeApiPath` from `src/api/client.ts` before reaching a native player — never hand-join a base URL.
- **AsyncStorage keys**: prefixed `phlix_` — the exceptions are `user` (non-secret server profile) and the legacy `access_token`/`refresh_token` (pre-vault migration sources, swept once the vault holds the pair). The dotted `phlix.*` supply-chain pin keys (`phlix.access_issued_host`, `phlix.access_issued_origin`, `phlix.hub_issued_host`) are a distinct family — see the DEVELOPER.md key table. **Auth JWTs never live in AsyncStorage**: the server and hub pairs go to the keychain vault (`src/services/SecureStorage.ts`).
- **Time units**: ticks are 100ns (divide by `10000000` for seconds, by `600000000` for minutes).
- **Navigation params**: declared in `src/types/navigation.ts`.

## Testing

Jest preset `react-native` (`jest.config.js`). Setup in `jest.setup.js`. Test layout: `src/<dir>/__tests__/<file>.test.ts`. `moduleNameMapper`: `^@/(.*)$` → `<rootDir>/src/$1`.

Route gate: `src/api/test/routeManifest.gate.test.ts` (a `test/` dir, not `__tests__/`) pins every URL this client can put on the wire tuple-exact against `src/api/test/server-route-manifest.json` — a byte-for-byte copy of the `dist/server-route-manifest.json` shipped by the EXACT contracts pin `github:detain/phlix-contracts#v0.5.9`, so a fresh `npm ci` reproduces the vendored file (mobile-once-007 / S-monce-005). Re-vendor that file from the INSTALLED package at the pinned tag and move its `serverSha` pin; never regenerate it from this client, and never vendor bytes from contracts master beyond the pinned tag — the contracts release train carries the regen, then mobile re-pins and re-vendors in step.

```bash
npm test                                       # run full jest suite
npm test -- --watch                            # interactive watch mode
npm test -- --testPathPatterns="api"            # only api manager tests
npm test -- --coverage --collectCoverageFrom="src/**/*.{ts,tsx}"  # coverage report
```

## Before Committing

Before every git commit, ensure Caliber syncs agent configs. Check the hook:
```bash
grep -q "caliber" .git/hooks/pre-commit 2>/dev/null && echo "hook-active" || echo "no-hook"
```
- **hook-active**: commit normally.
- **no-hook**: run `caliber refresh && git add CALIBER_LEARNINGS.md CLAUDE.md .claude/ .opencode/ 2>/dev/null` before committing.

## Session Learnings

Read `CALIBER_LEARNINGS.md` for patterns and anti-patterns learned from previous sessions.

## Model Configuration

Recommended default: `claude-sonnet-4-6` with high effort (stronger reasoning; higher cost and latency than smaller models).
Smaller/faster models trade quality for speed and cost — pick what fits the task.
Pin your choice (`/model` in Claude Code, or `CALIBER_MODEL` when using Caliber with an API provider) so upstream default changes do not silently change behavior.

## Context Sync

This project uses [Caliber](https://github.com/caliber-ai-org/ai-setup) to keep AI agent configs in sync across Claude Code, Cursor, Copilot, and Codex.
Configs update automatically before each commit via `caliber refresh`.
If the pre-commit hook is not set up, run `/setup-caliber` to configure everything automatically.
