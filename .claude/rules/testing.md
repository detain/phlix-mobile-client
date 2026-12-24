---
paths:
  - src/**/__tests__/**
  - src/api/test/**
  - jest.config.js
  - jest.setup.js
---

# Jest Test Conventions

- Preset is `@react-native/jest-preset`; `coverageProvider` MUST stay `'v8'` (see the comment in `jest.config.js` — the default `babel` provider loads `babel-plugin-istanbul`/`test-exclude`, which breaks every suite under the pinned `glob` override).
- Tests live at `src/<dir>/__tests__/<file>.test.ts` (`.tsx` when rendering JSX). `testPathIgnorePatterns` skips `/node_modules/`, `/android/`, `/ios/`.
- LAYOUT AMENDMENT (2026-12-24, phlix-mobile-client__ui::S-mui-037, finding mobile-ui-047): the surviving `src/__tests__/<area>/` mirror dirs (`screens/`, `components/`, `stores/`, `syncplay/`, `hub/`, `utils/`) and the root-level gate suites under `src/__tests__/` are a recognized legacy convention, not drift — they hold cross-module law/pin suites that predate co-location and are cited by path from other modules' comments. The co-location rule above stays authoritative for NEW tests. Two mirrors were retired by this amendment so the doc no longer lies about them: `src/__tests__/navigation/` moved to `src/navigation/__tests__/` (the rules-doc-vs-layout drift the finding named), and the three `AdminLibrariesScreen.*` suites moved out of `src/screens/admin/__tests__/` to `src/screens/__tests__/`, beside the screen they test at `src/screens/AdminLibrariesScreen.tsx`. Jest discovery is unchanged by the moves — same suite count, `testMatch` collects any `__tests__` dir at any depth.
- One deliberate exception to the `__tests__` layout: the client route gate is `src/api/test/routeManifest.gate.test.ts`, sitting next to the vendored `src/api/test/server-route-manifest.json` it pins against. That manifest is a byte-for-byte copy of `@phlix/contracts` `dist/server-route-manifest.json` — re-vendor it from contracts and move the `serverSha` pin; NEVER regenerate it from this client (a client-derived manifest self-adjusts and passes every defect the gate exists to catch). The gate also asserts its own per-module coverage counts, so a new manager must be added to the scanned set.
- Import through the `@/` alias — `moduleNameMapper` maps `^@/(.*)$` → `<rootDir>/src/$1`.
- Global mocks live in `jest.setup.js`: `react-native-reanimated`, `@notifee/react-native`, `react-native-safe-area-context`, `@react-navigation/native`, `@react-native-async-storage/async-storage`, `react-native-config`, `axios`. Do **not** re-mock these in a test file.
- The `@notifee/react-native` mock exposes the same surface twice — on `default` and as named exports — plus `AndroidImportance` / `EventType` constants. Extend **both** shapes when a new notifee call is added (`src/services/__tests__/NotificationService.test.ts`).
- Zustand stores are process singletons: reset with `useStore.setState(initialState)` in `beforeEach` (`src/stores/__tests__/useAuthStore.test.ts`).
- Type-level shape facts (presence AND absence) are pinned by tests but enforced by `npm run typecheck` — jest transpiles without type-checking, so a removed or optionalised `dash_url` on the transcode shapes stays green under jest and only `tsc --noEmit` kills it (`src/types/__tests__/playback.test.ts`).
- Prefix unused `catch` bindings with `_` so `npm run lint` passes (`src/stores/__tests__/useWatchHistoryStore.test.ts`).
- `collectCoverageFrom` excludes `src/**/*.d.ts` and `src/**/index.ts` barrels — test the underlying module, not the barrel.
- `src/api/__tests__/deviceIdentity.test.ts` keeps one case skipped (Jest module-caching issue) — leave it skipped rather than "fixing" it.
- CI (`.github/workflows/test.yml`) runs `npm test -- --coverage` and uploads `coverage/lcov.info` — NO `--passWithNoTests` (dropped 2026-10-02 in d938608): the suite is real, so a config/testMatch regression that matches zero tests must exit 1, never green the step vacuously. `.eslintignore` keeps `coverage/`, `node_modules/`, `android/`, `ios/` out of `npm run lint`. Third-party actions in `.github/workflows/` are pinned by commit sha, not by tag.
