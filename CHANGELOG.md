# Changelog

All notable changes to **phlix-mobile-client** are documented here.

Format: Keep a Changelog 1.1.0 in spirit (change-type sections, newest first)
but deliberately not strict: pre-1.0 every entry lives under the single
`## [Unreleased]` heading below — version sections arrive with the first
tagged release. Each entry is one `###` heading shaped
`### Type — subject — YYYY-MM-DD` (the date rides inside the heading; cured
finding IDs stay part of the subject). Entries are prepended by the lane that
lands the change; once written, history stays verbatim — newer truth arrives
as a fresh entry, never by editing old ones.

## Reading this changelog

Recurring estate shorthand, defined once here:

- **M-MOBILE-NN** — a review finding ID for this repo in the estate-wide
  minors queue (`MINORS_QUEUE.md`); entry subjects name the IDs they cure.
- **W-minNN** — a fix-batch label grouping several M-MOBILE findings into one
  dispatched review lane (e.g. `W-min54`).
- **S-number** (e.g. S280, S181) — an estate campaign ticket ID shared across
  repos; named here it means the change or gate that ticket required of this
  repo (S280 = the vendored contract-fixture provenance gate, S181 = the
  hub-side stale-client pin check).
- **csNN / cs#NN** — a currency-sync cascade lane from the estate pin/doc
  cascade program; **WNNN** — the estate wave number that dispatched it.
- **regen #N** — the Nth re-generation of the vendored `@phlix/contracts`
  fixtures (route manifest / error-code registry) under the S280 gate.
- **era-N** — the Nth wire-contract era: each `@phlix/contracts` tag-pin
  generation of the error-codes/route-manifest trio counts as a new era.

## [Unreleased]

### Docs — S-monce-008: the Now Playing seat lands its register half — DV-003 owes the media-session surface on hardware; the Android backgrounding lift stays owner-gated (mobile-once-005) (phlix-mobile-client__once::S-monce-008) — 2026-12-29

- The seat's acceptance ends "on-device verification recorded in the register (QA device-only per estate law)" — and its **code** half is already on disk: S-mnative-015 (c167fa6) shipped the iOS `MPNowPlayingInfoCenter`/`MPRemoteCommandCenter` surface (`PhlixNowPlaying`), the Android media3 `PhlixMediaSessionService` with its manifest registration + `FOREGROUND_SERVICE_MEDIA_PLAYBACK` permission, the cross-platform `setNowPlaying` bridge and the `skipNext`/`skipPrevious` request seam. This step lands the register half the seat's acceptance names, verified against disk rather than re-written.
- `docs/device-verification.md` — new row **DV-003**: six OWED arms, three per platform, over exactly the acceptance's checks — lock-screen card metadata (title + artwork + position), transport buttons driving the real player (iOS play/pause/toggle/next/prev; Android media3 session + queue-gated skips), background survival per platform, and notification **distinctness**: media3's session notification, the notifee `phlix-playback` banner and the WorkManager `phlix-downloads` lane are three posting owners on three channel identities.
- **The owner-blocked half, disclosed not ground against:** the seat's "Android playback survives backgrounding" bullet cannot land in this lane — lifting the M14 `onHostPause` hard pause is reserved to the owner verbatim in the S-mnative-015 commit body ("its revisit remains a separate owner call"), the `PhlixPlayerView.kt` init comment ("a foreground-service + battery posture the owner has not ruled on") and the README, and `sMnative015MediaSession.gate.test.ts` leg (10) pins the pause as UNCHANGED law. DV-003 records the shipped posture as the arm expectation (Android **pauses**, iOS **continues**) and names the lift as needing its own ruling.
- New gate `src/__tests__/sMonce008NowPlayingRegister.gate.test.ts` (STRUCTURAL INVARIANT): (A) the row exists OWED, names finding/step/provenance, carries exactly six `_OWED_` arms across both platforms covering every acceptance check, and discloses the owner-blocked half; (B/C) anti-vacuity — the surfaces the row certifies are still the shipped code shape (Swift card writes + remote targets + `.playback` session + `UIBackgroundModes=[audio]`; manifest session entry + type + permission; the `onHostPause` pause still runs — if the owner lifts it this leg reddens and DV-003-F moves in the same commit); (D) the three notification lanes are three posting owners with distinct channel ids and distinct foreground-service types.

### Feat — S-monce-004: the account-deletion surface — Settings → Account → "Delete account" runs the member-scope erasure the API serves today (mobile-once-003) — 2026-12-29

- Cures the client half of finding mobile-once-003 (Apple 5.1.1(v) / Play account-deletion blocker) under the owner's n22 bulk-go (2026-12-27). **Seat-drift disclosed verbatim:** the seat's estate half — a re-auth-gated **member-scope account DELETE** on server/hub plus the contracts manifest tuple — does NOT exist on disk (verified 2026-12-29: the vendored 436-tuple manifest @ server `7c78e57a` carries no self-delete route; the sole user-delete is admin-gated `/api/v1/admin/users/{id}`; the hub registers none), and the S280 route gate pins every client URL tuple-exact against that manifest — so the client CANNOT dial the future endpoint before contracts ships it. What lands is the honest maximum the CURRENT manifest serves; **store submission stays blocked** until the estate endpoint ships and this screen gains its final leg.
- `src/utils/accountErasure.ts` (new) — the pure, injected-legs erasure sweep over every per-account data list the API exposes to this app: watch history, avatar, favorites **and the ratings riding on them** (collect-the-full-roster-then-delete — offset paging over a list that shrinks under its own cursor would skip rows), passkeys, profiles, collections, and every OTHER auth session (the row the server flags `current` is skipped — the token issuing the sweep survives it and goes only at the user's final sign-out tap). Best-effort by law: a failing leg never aborts the others, and each leg reports `done` / `partial` / `failed` so a half-erased account is disclosed, never hidden.
- `src/screens/DeleteAccountScreen.tsx` (new) — the confirm surface: consequences render above any control; the destructive button arms ONLY on an exact, case-sensitive typed match of the user's own username (a password field is deliberately NOT the gate — passkey-only accounts have none, and `POST /auth/me/password` changes rather than proves a password); the final tap is an explicit destructive Alert; per-leg results render after the sweep; a closing sign-out ends this device. Born converted: every display sentence rides the i18n catalog and the file joins the checker's pinned list.
- `src/api/UserManager.ts` — the served `deleteAvatar()` leg (`DELETE /users/me/avatar`, the sweep's first caller); `src/api/test/routeManifest.gate.test.ts` census rotates 12 → 13 for UserManager (measured-red attribution, the new tuple verified against the vendored manifest).
- `src/screens/SettingsScreen.tsx` (Account section) + `src/navigation/RootNavigator.tsx` + `src/types/navigation.ts` — the `Delete account` row (session-gated, like the sessions row above it) and the `DeleteAccount` root-stack route. The route is deliberately ABSENT from the `phlix://` deep-link table — a link must never pre-arm a deletion (pinned).
- `docs/PRIVACY.md` — the deletion-surface truth under "Retention and deletion"; `docs/device-verification.md` — new row **DV-002** (the sweep against a real server: four OWED arms — populated/empty account, direct/relay, both engines; the account-record gap named as the owner-gated upstream API); `README.md` + `DEVELOPER.md` — the surface and the honest limit.
- Tests: `src/utils/__tests__/accountErasure.test.ts` (new, 14 legs — the sweep's runtime behavior over fake servers); `src/__tests__/sMonce004AccountDeletionSurface.gate.test.ts` (new, STRUCTURAL — route triangle, Settings row, confirm law, sweep wiring/no-URL-minting, the estate disclosure, and the **anti-theater tripwire**: no member-scope account DELETE is vendored and none is called, with a teeth-leg proving the seven legs the sweep DOES dial are all served — so the endpoint's arrival reddens this file instead of being silently inherited).

### Docs — S-mdata-036: Live TV stream resolve gets a device-verification register row — DV-001 owes the `fetch(redirect:'manual')` platform fact on both engines (mobile-data-016) (phlix-mobile-client__data::S-mdata-036) — 2026-12-29

- Cures finding mobile-data-016 under the owner's n22 bulk-go (2026-12-27). The client half only — the row's durable cure is a **phlix-server** JSON `…/stream-url` route, and creating an upstream API is an **owner decision**, so this step lands the register, the disclosure and the standing request, and changes no shipped behavior.
- `docs/device-verification.md` (new) — the estate's first **device-verification register**: claims about real-device behavior CI cannot certify, each with one arm per platform-and-condition pair, OWED until dated hardware results are written in. Row **DV-001** puts the Live TV stream probe's platform bet on the record: `probeStreamEndpoint()` in `src/api/LiveTvManager.ts` dials the admin-gated endpoint with `fetch(url, { redirect: 'manual' })` and reads the `Location` header — and RN's fetch is the whatwg polyfill over **OkHttp** (Android) / **NSURLSession** (iOS), which have historically not both honored a per-request manual redirect. Four arms, all OWED: each engine × `http://` and `https://` tuner hosts (Android's cleartext policy and iOS's ATS can each turn a redirect the other follows, so two arms would hide a scheme-specific failure). The row states the stakes exactly: where the engine auto-follows, the probe sees no Location, every attempt lands on the honest `no readable redirect` throw, and **the feature is dead on that platform, not degraded**.
- `src/api/__tests__/LiveTvManager.test.ts` — the mirror block's platform-certitude is annotated for what it is: a `COVERAGE DISCLOSURE` at the head of `describe('getChannelStreamUrl')` says the block's `reply()` double **fabricates** the 302 + Location, so the legs certify the manager's handling of a reply, never that the platform would ever deliver one. No leg changed.
- `src/api/LiveTvManager.ts` — the probe docblock names the owed evidence (DV-001) and the fail-safe posture; the CAVEAT docblock widens its upstream request: a JSON body needs no redirect plumbing at all, so the server-side `stream-url` route also retires the platform bet, and the probe's deletion is the follow-up half that ships with the route. The shipped code is byte-identical — the probe stays with its fail-safe (the raw admin-gated endpoint is never handed to the player).
- `README.md` — the Documentation table indexes the register; `DEVELOPER.md` — the device-obligation note now routes new obligations there instead of leaving them as one-off prose (the passkey-hardware and PiP `NOTE(E3-native)` obligations are listed with their current homes).
- New gate `src/__tests__/sMdata036DeviceVerificationRegister.gate.test.ts` (16 legs, STRUCTURAL INVARIANT): (A) the register — row id, finding, both engine names, exactly four OWED arms across both tuner schemes, the dead-not-degraded sentence, the owner-gated cure; (B) the disclosure sits inside the block it qualifies, with an anti-vacuity pair pinning that the double really does fabricate 302+Location (if the suite ever grows a real network leg the premise reddens); (C) the bet is still placed in CODE lines (a comment-only probe would satisfy nothing) and the fail-safe holds — `return …endpointUrl` is pinned absent, the player URL is only ever `toPlayableStreamUrl(reply.location)`; (D) the doc surfaces lead to the register and every path mention resolves.

### Feat — S-mnative-018: Home-button PiP divergence becomes a parity switch — autoPictureInPicture gates the iOS auto-start claim (phlix-mobile-client__native::S-mnative-018) — 2026-12-28

- Cures finding mobile-native-019 under owner ruling n22 (2026-12-27, build-out preference): the parity-gate side, not doc-only. Pressing Home mid-playback behaved oppositely per platform — iOS floated the tile (`canStartPictureInPictureAutomaticallyFromInline = true`, unconditional) while Android's `onHostPause` paused — and only the code knew.
- `ios/LocalPods/PhlixPlayer/PhlixPlayerView.swift` — new `@objc var autoPictureInPicture: Bool = true` stored on the VIEW (S-native-02 prop-order law: loadVideo() reads it on every load — the claim becomes `= autoPictureInPicture` at the same both-doors site the S-mnative-011 arm pins — and the didSet re-arms a live controller on a mid-session flip). Default true keeps the shipped iOS posture; false is the Android-parity opt-in.
- `ios/LocalPods/PhlixPlayer/PhlixPlayerViewManager.m` — `RCT_EXPORT_VIEW_PROPERTY(autoPictureInPicture, BOOL)`. iOS-only prop by honest label: Android declares no `@ReactProp` (its pause IS the off posture — an Android row would be the M-MOBILE-33 theater class), so the Settings switch renders behind `Platform.OS === 'ios'`.
- `src/native/types.ts` + `src/stores/useSettingsStore.ts` + `src/screens/PlayerScreen.tsx` + `src/screens/SettingsScreen.tsx` — the prop declaration, the device-local persisted field + setter + saveSettings key (the /users/me/settings wire carries no PiP key; inventing one breaches the contracts door), the live prop call site, and the Settings → Playback row.
- `docs/pip.md` (new, indexed in README's Documentation table and Playback prose) — the user-facing write-up of both postures and the switch.
- Tests: `src/__tests__/sMnative018HomeButtonPipParity.gate.test.ts` (new — Swift shape, bridge census both managers, JS wiring, real store round-trip incl. sanitize/tamper legs, docs presence); `sMnative011PipSurvivesSwap.gate.test.ts` (B3 + replica comment re-anchored to the prop-driven claim — the 011 law is the write's POSITION, unchanged); `NativeAudioSelectionBoundary.test.ts` (iOS RCT prop roster +1).

### Fix — S-mui-019 r1: the accent's TEXT role, not its FILL, paints the chrome ink — Daylight's active tint goes 2.01 → 6.28 (phlix-mobile-client__ui::S-mui-019) — 2026-12-28

- `src/theme/tokens.ts` + `src/theme/serverTheme.ts` — two package roles join the slot family: `accentText` (`--accent-text`: #f5a524 on the dark built-ins, #924d10 on Daylight — 6.28 on its sheet) and `accentSoft` (`--accent-soft`, the themed accent wash). The r1 verdict's major: r0 mapped `link` to `--accent` and then used the FILL as TEXT/tint — 8.36 on the boot sheet, but 2.01 on Daylight's `#fffdf8` (1.82 on its app bg, 1.68 on its card), LOWER than the convicted #0066cc (3.06) on the very light theme mobile-ui-022 is about. The package separates the roles precisely because a light ground cannot carry the fill as ink; the contract sweep passes both new slots aligned (no DELIBERATE exclusion needed). The rgba scope note in tokens.ts gains its exception-by-the-rule: `accentSoft` is not an invented alpha, it is a package role.
- `src/navigation/RootNavigator.tsx` — `navigatorChrome`'s `tabBarActiveTintColor` and the focused tab glyph read `palette.accentText` (fills keep `link` + `textOnAccent`, 8.36 on all three built-ins); the focused-tab pill's retired CON-23 `rgba(0,102,204,0.22)` wash (r1's minor — the MW-123 scope note made the rgba() LITERAL legal, not that retired value) is gone, replaced by `palette.accentSoft` hoisted beside the TabIcon style array (no new lint warning). The r1 docblock claims now measure: the retired tint lives on as the accent TEXT role.
- `src/screens/LoginScreen.tsx` + `src/screens/ProfileSelectScreen.tsx` — every accent-as-ink/outline site the verdict names moves to `accentText`: the passkey spinner, mode-toggle text, passkey button text + ring; the active-card border, 'Active' badge and action-button labels. Fills (login button, avatar placeholder, chip/CTA grounds) keep `link` with their `textOnAccent` pairing.
- `src/theme/navigatorChrome.contract.test.ts` — the AA leg now measures ALL THREE chrome inks × default/nocturne/daylight (r0 checked two of three, which is how the sub-AA arm shipped); new legs pin the Daylight fill-as-ink failure (2.01 < 4.5) against the cured text role (≥ 4.5) so a regression cannot pass by self-consistency, the accentText ink on every ground it paints for all three built-ins + boot, the themed pill wash (retired composite census-absent, Daylight's wash ≠ nocturne's), and a per-line census that `palette.link` appears ONLY as `backgroundColor:` in the migrated files. Gate-category header added per the S-mui-016 roster law. 14 → 17 legs.
- `docs/themes.md` — the "slots mobile consumes" list catches up with the mapping table (it was already stale for r0's four slots; `--accent-text`/`--accent-soft`/`--text-on-accent`/`--success`/`--warning` added).
- Gates: `npm test` green (259 suites / 4059 passed / 1 skipped — +3 navigatorChrome legs, +2 slot-sweep legs from the two new mapped slots), `npm run lint` 0 errors (the 19 pre-existing warnings only), `npm run typecheck` clean.

### Fix — Navigator chrome follows the live theme; AA token ink replaces #0066cc/#dc3545 (mobile-ui-021, mobile-ui-022, mobile-ui-025) (phlix-mobile-client__ui::S-mui-019) — 2026-12-28

- `src/navigation/RootNavigator.tsx` — the exported pure `navigatorChrome(palette)` is now the ONE derivation of the header/tabBar option shapes (header ground = palette `sheetBackground`, header ink = `textPrimary`, bar border = `cardSurface`, active tint = `link`, inactive tint = `textSecondary`); `HomeStackNavigator`, `LibraryStackNavigator`, `TabNavigator` and `RootNavigator` each read `useThemePalette()` and `useMemo` that derivation per theme, so the ~25 repeated `headerStyle: { backgroundColor: '#1a1a2e' }` blocks and the hardcoded bar are gone — zero `'#1a1a2e'` remains in the file (the M-MOBILE-36 inset-grows-the-bar geometry stays where it belongs, beside the colors). The tab glyph ink and the PhotoViewer letterbox read palette slots too; the offline pill / deep-link notice styles (module-level, no palette at StyleSheet.create time) consume the static tokens.
- `src/theme/tokens.ts` + `src/theme/serverTheme.ts` — five slots the migration surfaced: `textOnAccent` (mapped `--text-on-accent`, aligned to the package so the contract sweep passes it), `successText` (`--success`) and `warningInk` (`--warning`) mapped with the DELIBERATE_EXCLUSIONS reasons the app palette owns, and `noticeInk` unmapped like `black` (the package has no notice-ink key, so the refreshNotice value survives every theme). Without `textOnAccent` the cure would have shipped its own new failure: the accent is a light amber, and the white label the fills carried measures 2.1:1 on it.
- `src/screens/LoginScreen.tsx` — the stylesheet became `makeStyles(palette)`, memoized per live palette: the retired CON-23 `#0066cc` link/passkey/accent-fill sites ride `palette.link`, the sub-AA `#dc3545` error ink rides `palette.dangerText` (3.77 → 5.97 on the sheet), the app shell/input ground/text inks ride their slots, and the primary button's label + in-flight spinner switch to `textOnAccent` (8.36 on the amber fill). `placeholderTextColor={colors.placeholderText}` is untouched — wmin61UiPins pins that exact expression.
- `src/screens/ProfileSelectScreen.tsx` — same conversion: active border / badge / action buttons / chip and CTA fills to `link`, Delete to `dangerText`, avatar and chip-active labels to `textOnAccent`, sheet and card grounds to their slots, and the `placeholderTextColor="#888"` residue to the S-ui-17 token.
- `.eslintrc.js` — the three migrated files joined the MW-123 raw-hex ratchet roster (grow-only; the bulk 43-file migration stays report-tracked).
- Tests: `src/theme/navigatorChrome.contract.test.ts` (new, 14 legs) — header background == the palette sheet for BOTH built-in palettes driven through the pure derivation, chrome ink ≥ 4.5:1 on its ground for the default + nocturne + daylight palettes, the convicted `#0066cc`/`#dc3545` re-measured sub-AA so a regression cannot pass by self-consistency, on-accent ink ≥ 4.5 on the accent fill, the pill/notice inks on their card ground (the warning border on the 3:1 non-text floor), plus the source census: no quoted raw-hex literal in any migrated file, `#1a1a2e` absent from RootNavigator, the retired hexes absent as color sites, and the roster membership itself pinned. `src/theme/tokens.contract.test.ts` — the two new divergent literals carry their signed-off exclusions. `rootNavigatorSecurity` / `offlineConnectionPill` / `deepLinkReplayNotice` / `loginScreen.submit` / `loginScreen.authExpiry.gate` — the live-palette door needs `themePalette` in each suite's store mock (the real zustand hook is a `useSyncExternalStore` the repo's hook host cannot carry); authExpiry rides the same real-store passthrough shape its auth mock already uses.
- Gates: `npm test` green (259 suites / 4054 passed / 1 skipped), `npm run lint` 0 errors (the 19 pre-existing warnings only), `npm run typecheck` clean.

### Fix — AdminStreamsScreen: fresh mount never shows the retained slot's rows or error (mobile-ui-005 remount leg) (phlix-mobile-client__ui::S-mui-005) — 2026-12-28

- `src/screens/admin/AdminStreamsScreen.tsx` — the r1 review caught the scope gate still matching empty-on-empty: on a fresh mount `profileId` and `loadedId` both start as `''`, so after a native-stack pop the surviving Zustand slot's rows (or its error) rendered under "Pick a profile". The gate is now `loadedId !== '' && profileId.trim() === loadedId`, which also keeps the poll disarmed in that state; the seat's structural pins (`profileId.trim() === loadedId` substring, gate shape) still hold.
- `src/screens/__tests__/AdminStreamsScreen.profileScope.test.tsx` — one new behavior leg: mount with a retained slot (rows + error) shows neither, only the empty prompt.
- Gates: `npm test` green (258 suites / 4037 passed / 1 skipped), `npm run lint` 0 errors, `npm run typecheck` clean.

### Fix — AdminStreamsScreen rows scoped to their loaded profile; refresh rides the app-active seam (mobile-ui-005, mobile-ui-006) (phlix-mobile-client__ui::S-mui-005) — 2026-12-28

- `src/screens/admin/AdminStreamsScreen.tsx` — the active-streams rail is ONE shared store slot, so the screen now records `loadedId` (stamped when a load settles — success or error, since `loadActiveStreams` routes failures to the error rail rather than throwing) and shows rows only while `profileId.trim() === loadedId`: re-typing the input or clearing it can no longer leave the previous profile's rows — or its error — on screen under the new query. The FlatList data, the error view and the "No active streams" claim all gate on that equality, and the in-flight spinner covers the mismatch case. The 10 s refresh left its raw background-ticking timer behind: it is now `useAppActiveInterval(() => fetchStreams(loadedId), STREAMS_POLL_MS, isAdmin && rowsForInput && activeStreams.length > 0)` — backgrounded tears the tick down, foreground resumes, and it re-fetches the LOADED profile rather than whatever the field happens to hold. The cadence is an exported `STREAMS_POLL_MS` per the S-mui-018 law so a fake-timer test imports the seam's real value.
- `src/screens/__tests__/AdminStreamsScreen.profileScope.test.tsx` (new) — thirteen legs on the repo's controlled hook host (AdminLibrariesScreen.pollLatch.test.tsx idiom): behavior legs for the scope law (settled rows show; re-typed input hides the previous profile's rows and does not masquerade as its empty state; cleared input shows "Pick a profile", never stale rows; a superseded profile's error is not shown against the new input; a failed load still stamps its id so its error belongs to the input) and for the seam (ticks re-fetch the loaded profile, a mismatched input disarms the poll, an empty result keeps it disarmed, unmount tears it down) plus the structural pins extending the no-bare-setInterval roster to this file (`useAppActiveInterval` present, zero `setInterval(`/`clearInterval(` constructions, the exported cadence, the gate shape, no surviving `useEffect` import).
- Gates: `npm test` green, `npm run lint` and `npm run typecheck` clean.

### Feat — Subtitle render-delay control on par with web (mobile-once-066) (phlix-mobile-client__once::S-monce-049) — 2026-12-27

- `src/native/subtitleDelay.ts` — new pure law module, the single source for the whole feature: web's `captionRenderTime(mediaTime, delay) = mediaTime − delay` mirrored verbatim from `@phlix/ui` captions.ts (S-ui-once-16), the ±10 s window and 0.1 s grid as named constants, `normalizeSubtitleDelaySeconds` (clamp + quantize, non-finite refuses to 0 — the reader law), `shiftVttCueStamps` (the VTT cue-stamp twin: re-stamps every well-formed timing line by +delay, canonical `hh:mm:ss.mmm` output, clamp-at-0, settings column and everything non-cue byte-intact, CRLF-safe), and `formatSubtitleDelay` for the row copy ("Synced (0.0 s)" / "+2.0 s" / "−2.0 s").
- `android/app/src/main/java/com/phlixmobile/player/SubtitleDelayDataSource.kt` — the Android execution point. Media3 1.4.1 (the build.gradle pin) exposes no per-cue timing hook on the render side (`androidx.media3.textrenderer` is 1.5+ — that bump is an owner decision), so the delay applies at LOAD: a `DataSource` wrapper installed via `ExoPlayer.Builder.setMediaSourceFactory(DefaultMediaSourceFactory(context, SubtitleDelayDataSourceFactory …))` sees every load, and only loads whose first bytes (BOM tolerated) spell `WEBVTT` are re-stamped by the `VttCueShift` twin — line-for-line the same grammar, window and canonical output as the JS law, with the load-bearing `[\s\S]*` tail pinned shared between the twins (a bare `(.*)` silently drops the CRLF byte in both regex engines). Everything else — the video container, HLS playlists/segments, audio — streams through the delegate byte-for-byte. A cue stamped [s, e) that web paints at `s ≤ t−delay < e` paints from the shifted file at `s+delay ≤ t < e+delay`: the identical render window, computed at open instead of at tick. The finding's acceptance scenario ("a subtitle appearing 2 s late plays correctly with a −2 s setting") is driven as paint-window equality in the unit suite.
- `src/stores/useSettingsStore.ts` — `subtitleDelaySeconds` slot (default 0) with `setSubtitleDelaySeconds` normalizing at the write door, and the restore door NORMALIZING instead of dropping (a stored 999 means "as late as the window allows", web's reader law). **Device-local, deliberately**: the seat's "syncs to the account default beside the language keys" clause needs a `/users/me/settings` key the server `UserRepository` whitelist does not carry, and inventing one breaches the contracts door — a PUT today would 200-and-silently-drop, the exact once-14 theater class this estate deletes. The account half waits on a server row; the deviation is documented in the interface docblock and pinned by gate leg (8).
- `src/native/types.ts` + `src/screens/PlayerScreen.tsx` — new `setSubtitleDelay` bridge command (one double arg) on `PHLIX_PLAYER_COMMANDS`, riding the labeled `PHLIX_PLAYER_ANDROID_ONLY_COMMANDS` roster: AVPlayer's WebVTT layer exposes no public cue-timing API, so the Platform-guarded forward (same once-14 divergence shape as `setSubtitleStyle`) dispatches the normalized value on Android only, and the Swift sidecar seam carries a comment-only disclosure. No fake iOS arm exists (gate leg (6) convicts one if it ever appears).
- `android/.../PhlixPlayerView.kt` + `PhlixPlayerViewManager.kt` — the view stores the delay (re-clamping: bridge input is untrusted), the factory provider reads it lazily so the next sidecar open arms it, and `setSubtitleDelay` re-arms a LIVE subtitle through the disclosed bounded prepare cycle — a delay change is a CONTENT change (the parsed cue table must be rebuilt), the deliberate, documented exception to S-mnative-012's selection-only no-re-prepare law; that gate's mirror-count pin rotated 2→3 with the reason inline.
- `src/screens/SettingsScreen.tsx` — "Subtitle delay" −/+ stepper in the Subtitle appearance card (44pt touch floor, signed value label), writing through the store door by the shared grid.
- Tests: `src/native/__tests__/subtitleDelay.test.ts` (normalization/window/formatter legs, the acceptance scenario as paint-window equality, CRLF round-trip, non-cue byte-intactness), `src/stores/__tests__/useSettingsStore.subtitleDelay.test.ts` (persist/normalize/reset legs), `src/__tests__/sMonce049SubtitleDelay.gate.test.ts` (8 legs: grammar parity incl. the shared CRLF tail, window parity, VTT-only rewrite, wiring + view re-clamp, manager arm, iOS absence, single-source law, wire honesty — no invented delay key on the `UserSettings` envelope), `NativeAudioSelectionBoundary.test.ts` rotated to the new command roster + loader pins.
- Gates: `npm test` green (257 suites — baseline 254 plus these three, 4023 passed, 1 skipped), `npm run lint` (0 errors, the 19 pre-existing warnings only) and `npm run typecheck` clean; `npm run copyright -- --check` 213/213. Kotlin arms are compile-gated in CI only (E3-native venue law: no device run here).

### Fix — Transcode master re-mint seam for mid-playlist expiry (mobile-data-034) (phlix-mobile-client__data::S-mdata-038) — 2026-12-27

- `src/api/TranscodeManager.ts` — `PrepareHandle` gains `rePrepare()`: the signed master/variant URLs inside a resolved `PrepareResult` were one-shot artifacts with no renewal affordance, so a master whose signature expired mid-watch stuck the error until remount. The seam is a stateless re-prepare of the SAME item with the SAME options returning a NEW handle (the server reuses the finished job, so it normally short-circuits on the start response — one POST, no re-encode); the old handle is untouched and the docblock records that sequence-guarding is the CALLER's rail law, not the primitive's.
- `src/screens/PlayerScreen.tsx` — the ladder-application path is extracted from `startTranscodeFallback` into `applyTranscodeLadder` (one body, two thin callers — no more two-call-site drift), and the settled fallback handle is retained in `masterHandleRef`. `handlePlayerError` gains the master-expiry leg BEFORE the direct-play gate: an error while the live source is the server HLS ladder (`protocol === 'hls'`, settled handle present) re-stamps fresh bytes through `rePrepare()` AT MOST once per expiry episode (`hlsRemintAttempted`, reset per load with its siblings — a second expiry surfaces to the viewer, no storm). Keyed on the SOURCE, not on parsing the native error text (S-native-20 scrubs signed query bytes off the message, so no reliable status field crosses; same law as S-mnative-034). The re-mint obeys the G3 finding-1 resume law (live position re-pointed before the swap) and re-seeds the quality pick, so a pinned rung's expiry is cured too. Direct-play fallback precedence is unchanged: `transcodeAttempted` still governs the flip. Honest conditionality recorded: this recovery only bites when the server's playlist TTL is shorter than the watch time — the finding's own reviewer-noted uncertainty; the seam is inert otherwise.
- `src/api/__tests__/TranscodeManager.test.ts` — new `rePrepare` suite, four legs: same-item re-post resolving a fresh handle with fresh bytes while the old result stays a one-shot artifact; a stale/cancelled handle still answers `rePrepare()` with an independent ladder; cancelling the settled OLD handle does not disturb the in-flight re-mint; and the original opts (profile, cadence, progress sink) flow into the re-mint.
- `src/screens/__tests__/PlayerScreen.test.tsx` — new S-mdata-038 rail suite, four legs: master expiry on the settled ladder re-mints through the seam exactly once and re-points the player at fresh bytes resuming from the LIVE position (prepare never re-entered — precedence pin); a second expiry in the same episode surfaces the error instead of storming; an unsettled in-flight ladder has no seam to spend (no-op, guards unchanged); and the episode guard is per load generation — the ErrorView retry re-arms the single re-mint.
- Gates: `npm test` green (3991 tests), `npm run lint` and `npm run typecheck` clean.

### Fix — Vault-migration retry budget: no indefinite plaintext custody (mobile-data-010) (phlix-mobile-client__data::S-mdata-004) — 2026-12-27

- `src/store/hubStore.ts` — the two deferred arms in `loadPersistedState` (M-MOBILE-12 (4)'s vault-write failure and M-MOBILE-20's crash-residue rewrite failure) both ended in the same unbounded posture: the plaintext blob stays resident and "the next read finishes the move" — which a permanently broken keychain never does, silently killing CLAUDE.md's "Auth JWTs never live in AsyncStorage" from failure #1 on. Deferrals are now COUNTED: `countMigrationDeferral()` bumps the persisted `phlix_hub_migration_failures` counter (non-secret bookkeeping, so AsyncStorage is its correct home — the vault is often the thing failing) so the budget spans boots, with an in-process leg as the backstop for a dead storage layer where the counter write itself fails (an uncountable retry cannot be bounded — that is indefinite custody by definition); a foreign value under the key restarts the episode rather than trusting tamperable arithmetic. At the Nth failure (`MIGRATION_FAILURE_BUDGET = 2` — the second boot still seeing deferred is the last one) `discardPlaintextCustody` ends it: `abandonVaultMigration` rewrites the blob through `buildSanitizedHubBlob` (metadata survives — a custody cut, not a data purge), falls back to `removeItem` when the write path is what keeps dying, then sweeps the vault pair (blob FIRST, vault SECOND — the destruction order is the inverse of the S-data-11 commit order so a crash can never strand a plaintext corpse attesting a wiped vault for the next boot to re-migrate), and the store discharges memory the `signOutOfHub` way (relay identity evicted, the M-MOBILE-18 switch law for the move to none, session/hubUrl/servers cleared — the boot that spends the budget can be the Settings-belt read of a process whose first read hydrated the pair, and that session must not keep serving credentials whose vault copy was just destroyed). The forced re-auth is visible, not silent: the disclosure rides the S-mdata-039 `lastHydrationError` slot. A completed migration (either leg) retires the count, so the next episode gets a fresh budget; `__resetHubHydrationForTests` re-arms the in-process leg with the memo. The server-slot leg stays with the native lane (SecureStorage.ts `migrateSlot`).
- `src/__tests__/hub/hubStore.test.ts` — new `vault-migration retry budget (S-mdata-004 / data-010)` suite, six legs: the first deferral stays honest degradation but persists the count at 1; the acceptance case — boot 1 defers, reboot, boot 2 still sees deferred → blob rewritten token-free with metadata intact, vault swept, count retired, memory signed-out, disclosure in the slot, no roster wire spent on the dead pair; a completed migration removes the count and the next episode restarts at 1; the residue-sweep twin (write-dying disk): second boot REMOVES the blob, sweeps the vault and discharges an already-hydrated in-memory session; a fully-dead storage layer spends the in-process budget on the second read and removes the blob; a foreign counter value restarts the episode; plus a structural source pin — both deferred arms run the same counted law (two `await countMigrationDeferral()` / two `await discardPlaintextCustody(`), the budget is a named constant, and the disclosure lands in the hydration slot, never the transient `error` slot. Two existing fail-soft pins (`M-MOBILE-12 (4)` and the M-MOBILE-20 throwing-sweep case) scope their write censuses to the blob key — the deferral counter's own write is bookkeeping, not a rewrite of the row.
- Gates: `npm test` green, `npm run lint` and `npm run typecheck` clean.

### Fix — hubStore commit discipline: one awaited persist-commit for every persisted flip (mobile-data-003, mobile-data-049) (phlix-mobile-client__data::S-mdata-003) — 2026-12-27

- `src/store/hubStore.ts` — a private `persistCommit(persist, commit, failureCopy)` helper inside the store closure is now the ONE seam every persisted hub flip runs through, and the durable write LEADS the memory patch (the S-data-11 marker law generalized to the action layer): await the vault+blob write, fill the `error` slot from its own catch and return the verdict, and only on success run the commit thunk (S-data-04 doctrine — on reject memory never moved, so memory and disk agree with no restoring code and no half-commit window; a successful write retires a stale persist-failure notice). `setActiveServer` was the convicted shape: it committed the flip, then FLUNG `persistSession()` un-awaited, so a vault rejection was an unhandled rejection sitting on memory-on-new-server/disk-on-old; it now writes first, with a session-identity freshness arm in its commit (a marker written for a lineage the store no longer holds drops the late flip, the `loadPersistedState` roster-leg law). `setConnectionMode` never persisted at all (mobile-data-049): a direct↔relay choice died with the process and the next boot silently re-dialed the other lane; it now rides the same helper, and `persistSession` takes the `connectionMode` as a PARAMETER (the write trails nothing, so the old live `useHubStore.getState()` read inside it would have stamped the blob with the lane being left — the fiction `loadPersistedState`'s revive arm already avoided). `signInToHub` awaits persist BEFORE committing the store patch (the `useAuthStore.login` order exemplar): a rejected write throws with memory untouched — the hub answer never became the app's session — and the M-MOBILE-18 cascade + relay-identity bind moved inside the commit thunk so a failed sign-in no longer drops every cached row for a session that does not exist. Both actions' signatures are honestly `Promise<void>` now (S-data-09: the interface lying about `void` is what made the floating call site invisible). `refreshHubSession` stays OUTSIDE the helper on purpose — its persist failure is a credential-taxonomy event whose existing catch classifies through `hubRefreshProvesDeath` and disposes via `signOutOfHub`.
- `src/components/ServerSwitcher.tsx`, `src/screens/SettingsScreen.tsx` — the five tap doors discharge the now-async actions with the sanctioned `void` idiom (they own no recovery path; the verdict rides the store error slot the sheets already render).
- `src/__tests__/hub/hubStore.test.ts` — new `hubStore persist-commit discipline (S-mdata-003)` suite, nine legs: vault-reject on an active-server switch reverts memory (still server-1, no cascade, no generation bump, error slot filled, disk still names server-1 — memory and disk agree); a successful switch rewrites the marker; `connectionMode` survives a simulated process kill (toggle → read the committed marker back through `loadPersistedState` → relay lane restored, relay URL rebuilt); vault-reject on a mode toggle leaves both copies on the previous lane; the sign-in write-before-commit ORDER is observed at the mocked `setItem` (memory still `session:null` at the moment the marker fires); vault-reject at sign-in leaves memory signed out with no marker written and no cascade fired; re-selecting the active server or the current mode writes nothing (no persist churn); plus two source pins — three `await persistCommit(` legs and exactly one direct `await persistSession(` (the documented refresh-taxonomy leg), no flung `persistSession(` statement, honest `Promise<void>` signatures, no live mode read left inside the writer — and the UI doors carry `void setActiveServer(`/`void setConnectionMode(` with no bare call surviving. Existing `setActiveServer`/`setConnectionMode` cases await the actions (the flip is observable only once the write settles).
- Gates: `npm test` green, `npm run lint` and `npm run typecheck` clean.

### Test — Source-string pin budget + honest-gate naming: every regex-on-source suite header states its category (mobile-ui-018) (phlix-mobile-client__ui::S-mui-016) — 2026-12-27

- 92 test files under `src/**/__tests__/` that read production sources with `readFileSync` now carry a `Gate category [S-mui-016 / finding mobile-ui-018]` header line stating whether the suite is a LEGITIMATE STRUCTURAL INVARIANT (a wiring/attribute/manifest law no renderer can express — route-registration set equalities, a11y attribute censuses, native bridge-surface scans, manifest/version equivalences), a BEHAVIOR PROXY naming its behavioral twin (SleepTimer.test.tsx, SettingsScreen.test.tsx, MediaDetailScreen.test.tsx, longPressLaws, the submit suites) or the step that owes one (S-mui-015 boot tests, S-mui-001 admin behavior), or MIXED with the legs split per describe. profileGateHonesty is annotated as the parser-assertion shape the finding itself prescribes.
- `src/__tests__/screens/w04L4StructuralPins.test.ts` — the SleepTimer block trimmed per its own header cure-path: the 'cancel paths clear WITHOUT firing' leg is DELETED (a pure behavior proxy already proven behaviorally in `src/components/player/__tests__/SleepTimer.test.tsx` — 'startTimer(0) … disarms and fires nothing', 'clearTimer … stops the countdown silently'); the structural legs (where the tick decision lives, who owns the countdown state) stay. Suite 3903→3902 by exactly this intentional pin deletion.
- `src/navigation/__tests__/rootNavigatorBootGate.test.ts` — the three whitespace-sensitive its annotated individually: the positive render-shape leg is the behavior proxy (twin owed S-mui-015), the two absence legs are legitimate structural anti-rot censuses (a retired string or dead style key is invisible to a render tree by definition).
- No production source touched; 91 of the 92 files are comment-only. Gates: `npm test` green (252 suites, 3901 passed, 1 skipped), `npm run lint` and `npm run typecheck` clean.

### Fix — iOS play/pause edges ride a timeControlStatus KVO handler; the terminal edge stays 'ended' (mobile-native-001) (phlix-mobile-client__native::S-mnative-001) — 2026-12-24

- `ios/LocalPods/PhlixPlayer/PhlixPlayerView.swift` — the optimistic 'play'/'pause' mints are gone: `loadVideo` arms a KVO observer on `AVPlayer.timeControlStatus` (stripped in `cleanup()` **before** the release `player?.pause()`, so a src switch or teardown can never fire a stray edge) and the `observeValue` handler is the SOLE emitter — `.playing`→'play', `.paused`→'pause', `.waiting` silent since stalls ride 'buffering'. The autoPlay arm, `@objc play()`/`pause()` and `applyAutoPlayState()` flip player state only; the false "AVPlayer has no KVO edge" docblock is rewritten. The failed-status arm emits a corrective 'pause' alongside the scrubbed `onError` so JS resets `isPlaying` and the reporter stops posting `paused:false` against a dead player. Round-2 cure (r1 major): the handler mirrors Android's `playWhenReady` exclusion (PhlixPlayerView.kt:251-269) — the terminal `.paused` of a finished item mints no 'pause' beside the 'ended' edge (a `didFinishPlaying` latch armed by `playerDidFinishPlaying()` before the emission, cleared per load and on every honest re-start, backed by an at-item-end test for the order where the KVO settle beats the notification), and the handler switches on the OBSERVED `AVPlayer`, not the live `player?` property (r1 info).
- `src/__tests__/sMnative001PlayEdgeGrammar.gate.test.ts` (new) — ten-leg source-shape pin battery (`codeLines()` strips comments so prose cannot satisfy a pin): sole-emitter count, the `.playing`/`.paused`/silent-`.waiting` mapping, the corrective edge after the scrubbed `onError`, emission-free command arms, the arm-once/strip-before-release observer lifecycle, the docblock rewrite, the whole-file 'pause' count, the S-native-04 stop guards, the end-of-playback exclusion and the observed-object hardening. Swift is un-runnable in this venue (E3-native law).
- `src/__tests__/sNative02Grammar.gate.test.ts` — leg (4) re-anchored: the src arm's optimistic emission it used to pin is the convicted shape; the whole `loadVideo` body is now 'play'-emission-free and the edge lives in the handler.
- `src/screens/__tests__/PlayerScreen.test.tsx` — behavioral pin: play edge → failed load (`onError` + corrective 'pause') lands the `paused:true` force-report, `setIsPlaying(false)`, and no later `paused:false` tick.

### Fix — Hub sign-in sheet owns its three fields; SettingsScreen keeps only the door (mobile-ui-031) (phlix-mobile-client__ui::S-mui-024) — 2026-12-24

- `src/components/settings/HubSignInModal.tsx` (new) — the hub sign-in form is its own component: the three field states (`url`/`username`/`password`), the MOB-42 focus refs, the ui-028 keyboard gate, the empty-field refusal, the verbatim `signInToHub(url, username, password)` hand-off, the M-MOBILE-34 quarantined `apiErrorMessage` failure lane, and the ui-058 shared close path all live here, over its own `useHubStore` shallow slice (`isLoading`/`error`/`signInToHub`/`clearError`). The sheet renders `visible` unconditionally — the PARENT mounts it only while open — so closing is `onClose()`: the unmount structurally wipes the fields (the three explicit `setHub*('')` resets this replaces could not outlive the component), while the store error still clears through `clearError()` on every close door. The sheet's card styles moved verbatim with the JSX; the centered-dialog vocabulary the in-screen pickers share stayed in the screen.
- `src/screens/SettingsScreen.tsx` — `hubSignInUrl`/`hubUsername`/`hubPassword` and their setters, the two field refs, `closeHubModal` and `handleHubSignIn` are gone; the hub-store slice dropped the sign-in fields; the 105-line inline Modal became `{showHubSignIn && <HubSignInModal onClose={...} />}` (the guarded-children sibling-picker law). A keystroke in the hub form now repaints the sheet and never the settings tree — the re-render the finding named is structurally impossible.
- `src/components/settings/__tests__/HubSignInModal.test.tsx` (new) — the behavioral suite moved with the code (HookHost idiom): mount-is-open, empty-field refusal before any store call, verbatim hand-off + close door on success, fields survive with the sheet open on failure, the non-Error quarantine arm, the live-region error line, the ui-028 'Go' gate, and every close door clearing the store error and firing `onClose` — plus ownership pins: the screen source names no hub field state and no Password placeholder.
- `src/screens/__tests__/SettingsScreen.test.tsx` — the hub block rotated to the mount door: the sheet is absent while closed, the signed-out card mounts it with an `onClose` prop, the tree carries no hub field, and closing unmounts it. `src/__tests__/screens/a11yAnnounceAndHeaderPins.test.ts` — the `hubErrorText` live-region pin follows the code to the component (assertions unchanged).

### Fix — Sleep-timer 1 Hz countdown leaves PlayerScreen scope; the badge self-subscribes (phlix-mobile-ui-007) (phlix-mobile-client__ui::S-mui-006) — 2026-12-24

- `src/components/player/SleepTimer.tsx` — `useSleepTimer` no longer keeps the countdown as React state. The per-second value now rides a `PlaybackTick` observable (the S-ui-07 island primitive from `PlaybackTicker.tsx`) that the hook owns, and the hook returns `{ tick, running, startTimer, clearTimer }`: the observable carries the number, the `running` boolean is the only thing the caller's scope sees (it flips on arm and on disarm, never per second). `SleepTimerDisplay` gained a `tick` prop and self-subscribes (`useState(tick.get())` + a `tick.subscribe` effect), so an armed countdown repaints the badge island and nothing else. The terminal arm moved inside the interval callback as a ZERO TRANSITION guard (`next === 0 && prev > 0`): it fires the pause exactly once, and the cancel paths (`startTimer(0)`/`clearTimer`) zero the observable from outside the callback, where the transition can never see them — S-ui-09's cancel-clears-without-firing law survives intact, and MW-015's StrictMode law survives stronger (there is no countdown state updater left to double-invoke).
- `src/screens/PlayerScreen.tsx` — destructures `tick`/`running` instead of `remainingSeconds` and gates the badge on the armed flag; `startTimer`/`clearTimer` wiring unchanged. The 2874-line tree no longer re-renders once per second while a sleep timer is armed.
- `src/components/player/__tests__/SleepTimer.test.tsx` — the behavioral suites read `tick.get()` (same values, same fake-timer law), plus a render-count pin: two controlled hosts stand in for the screen and badge scopes, and 30 badge repaints cost ZERO screen commits — only the arm and the expiry flip the screen. RED AT PARENT: the pre-fix shape committed the screen host every second.
- `src/__tests__/screens/w04L4StructuralPins.test.ts` — the MW-015 region rotated to the observable shape (pure `tick.set` decrement, zero-transition terminal arm, cancel arms clear without an `onFire` call — comments stripped so prose cannot mask code) and gained the ownership pins: PlayerScreen never names `remainingSeconds`, and the display owns the only countdown state, fed by its own subscription.

### Feat — Photo viewer Save-to-gallery + system Share (mobile-once-027) (phlix-mobile-client__once::S-monce-026) — 2026-12-24

- `src/screens/PhotoViewerScreen.tsx` — the viewer gained Save and Share buttons in the top bar for the CURRENT photo. Both press handlers read the focused photo at PRESS time (a mid-flight swipe can never save the wrong frame), gate on a one-in-flight REF (the ui-024 law in this file — a state gate would let two quick taps both read the stale closure), and surface every failure through `Alert.alert` with the seam's honest typed copy (permission denials name the Settings path; a non-typed throw falls back to generic text). The buttons render only when the native arm is present (`photoSaverAvailable()`) — never a dead button. Camera-upload/backup stays out of scope per the register (server ingestion endpoint is the coordinating prereq).
- `src/native/PhlixPhotoSaver.ts` + `src/native/types.ts` — new typed JS seam over a new native `PhlixPhotoSaver` module (same "expose the platform directly" law as PhlixRandom/PhlixDownloader — RN core `Share` cannot carry a photo file on Android: its JS layer passes only title/message there — and a camera-roll package would need a filesystem dep this app does not carry; zero new npm dependencies). Exports `savePhotoToGallery`, `sharePhotoFile`, `deriveSaveFileName` (sanitizes server names: separators/control/reserved chars stripped, whitespace collapsed, stem capped at 96, `.jpg` default extension, photo-id fallback), `photoSaverAvailable`, and a `PhotoSaverError` carrying the platform code. The save lane requests the legacy `WRITE_EXTERNAL_STORAGE` grant on Android ≤9 ONLY (scoped storage 10+ needs nothing); a denial rejects `E_PHOTO_PERM` before native is touched, and a module-absent build asks the OS nothing.
- `android/.../photos/PhlixPhotoSaverModule.kt` + `PhlixPhotoSaverPackage.kt` + `MainApplication.kt` — Android arm: OkHttp fetch of the signed `full_url`, then API 29+ a permission-free `MediaStore.Images` insert under `Pictures/Phlix` (IS_PENDING flip, half-written rows deleted on failure) / API 24–28 a legacy public-Pictures write + MediaScanner (the grant already held from JS). Share writes the bytes to the app cache and fires an `ACTION_SEND` chooser with a FileProvider `content://` URI on the main thread. Reject codes E_PHOTO_ARGS / E_PHOTO_PERM / E_PHOTO_NATIVE match the TS contract.
- `ios/LocalPods/PhlixPlayer/PhlixPhotoSaver.swift` + `.m` + podspec — iOS twin: `PHPhotoLibrary.requestAuthorization(for: .addOnly)` (no read access requested) then `performChanges` asset creation; share presents `UIActivityViewController` from the foreground scene's key-window root (the PhlixWebAuthn scene-anchor idiom, never the deprecated `UIApplication.shared.windows`). Podspec gained the `Photos` + `UIKit` system frameworks.
- `android/app/src/main/AndroidManifest.xml` — `WRITE_EXTERNAL_STORAGE` re-declared LEGACY-ONLY (`maxSdkVersion="28"`) — this is the change the MW-013 paragraph pre-authorized ("declaration AND request AND consumer land in that one change"); the READ trio and READ_EXTERNAL_STORAGE stay retired (the app still never reads the gallery). Added the `androidx.core.content.FileProvider` (authority `${applicationId}.phlixphotoshare`, exported=false, path table `res/xml/phlix_photo_share_paths.xml` pinning the `phlix-share/` cache dir) for the share leg.
- `ios/PhlixMobile/Info.plist` — `NSPhotoLibraryAddUsageDescription` (add-only purpose string; the read key stays absent on purpose).
- `src/__tests__/androidPermissions.gate.test.ts` — the retirement table moved `WRITE_EXTERNAL_STORAGE` from the DEAD list to a positive pin of the maxSdkVersion-28 shape, exactly as the gate's own header law requires for the lane that wires a real gallery consumer.
- `src/native/__tests__/PhlixPhotoSaver.test.ts` (18 legs: availability, filename sanitization incl. traversal/runaway-name cases, typed error mapping, the ≤9-only permission law incl. module-absent-asks-nothing) + `src/screens/__tests__/photoViewer.saveShare.test.tsx` (8 legs through the real screen body on the shared hook host: affordance visibility, current-photo targeting incl. after a swipe, denial copy, generic fallback, the busy gate).
- Gates: `npm test` green (241 suites — baseline 239 plus these two, 3705 passed, 1 skipped), `npm run lint` and `npm run typecheck` clean. Native arms are compile-gated in CI only (E3-native venue law: no device/simulator run here).

### Fix — series Play resolves an episode before navigating the player (mobile-once-006) (phlix-mobile-client__once::S-monce-009) — 2026-12-24

- `src/utils/autoplayNextEpisode.ts` — new `resolveSeriesPlaybackTarget(seriesId, deps)`: the resolver behind the detail screen's series Play button. **Leg 1** reads the server Next-Up rail (`GET /users/me/next-up`, already declared on `userManager` — zero new endpoints, contracts law) and narrows it to THIS series: a row belongs when its `parent_id` is the series itself (the flat-show shape) or names a season whose own `parent_id` is the series; the row's `position_ticks` ride back as the resume point, so a rail hit short-circuits the walk with no browse at all. **Leg 2** (no rail row for this series) walks the ordered season/episode listing to the FIRST episode of the FIRST NUMBERED season — the S01E01 start — reusing the module's existing `numberedSeasons`/`orderEpisodesForSeason`/`listAllChildren` mirror of `NextUpSelector`, so Specials are never a start and a paginated season is never truncated. Null means nothing to play; the caller must not fall back to the container. New `SeriesPlaybackDeps`/`SeriesPlaybackTarget` types; the wire singletons default the deps so the screen never hand-wires them.
- `src/screens/MediaDetailScreen.tsx` — `handlePlay`/`handleResume` route `type === 'series'` through the resolver and navigate the RESOLVED episode id, ticks converted at the same navigate edge as before. The M-MOBILE-48 long-press start-over arm moves to a new `handleStartOver` so it zeroes the resolved episode (it previously pointed at `handlePlay`, which for a series would have re-entered the resolver). A null target says "Nothing to play" and a rejected read says "Playback Failed" through `apiErrorMessage` — **neither ever navigates the container id**, which is what dead-ended PlayerScreen on a streamless item. Movies are untouched: still a synchronous navigate of their own id.
- `src/utils/__tests__/autoplayNextEpisode.test.ts` — 13 legs on the resolver: both resolution legs the acceptance demands, the flat-show parent match, a foreign row skipped without poisoning the rail leg, `position_ticks: 0` still resolving, a non-episode row never claiming membership, specials/unnumbered seasons being no start, empty and season-only series nulling, rail failures propagating, and the binding law pinned as its own leg (no input shape hands back the series id).
- `src/screens/__tests__/MediaDetailScreen.test.tsx` — 6 render-driven legs through the real screen wiring and the real resolver (its two legs unit-pinned above): rail hit navigates the episode with the 25s resume, empty rail walks to S01E01, the container-lit Resume button follows the EPISODE's progress not the container's, the long-press arm survives and zeroes, an empty series alerts without navigating, and a movie control leg proves the gate silences nothing.
- Gates: `npm test` green (239 suites, 3679 passed, 1 skipped — baseline 239/3660 plus these 19 pins), `npm run lint` and `npm run typecheck` clean.

### Fix — Android subtitle styling rebuilt on media3 CaptionStyleCompat; the Kotlin compile is unbroken (mobile-once-001) (phlix-mobile-client__once::S-monce-001) — 2026-12-24

- `android/app/src/main/java/com/phlixmobile/player/PhlixPlayerView.kt` — `applySubtitleStyle()` was still shaped for the archived `com.google.android.exoplayer2` API after the M14 rename moved the imports to `androidx.media3`: it built a `SubtitleView.Style()` and called `setForegroundColor`/`setWindowColor`/`setEdgeType` on it, and read `SubtitleView.EDGE_TYPE_NONE`/`EDGE_TYPE_DROP_SHADOW`. **None of those members exist on `androidx.media3.ui.SubtitleView` in the pinned 1.4.1** — the class carries no nested `Style`, no `EDGE_TYPE_*` constants, and its only style entry point is `setStyle(CaptionStyleCompat)` — so `:app:compileDebugKotlin` and `:app:compileReleaseKotlin` have been red on master since 49a6234 (CI run 49890404268) and the rolling sideload APK silently aged while README promised a republish on every push. The colors and edge type now ride `CaptionStyleCompat(foregroundColor, backgroundColor, windowColor, edgeType, edgeColor, typeface)` handed to `SubtitleView.setStyle`, with the edge constants sourced from `CaptionStyleCompat`; the three fields the old object never set take the values media3's own legacy `SubtitlePainter` derives the v2 appearance from — `backgroundColor` TRANSPARENT (v2's "unspecified" 0 means no text-background box; the box mode rides `windowColor`), `edgeColor` BLACK (1.4.1 reads the shadow/outline colour from `edgeColor`, not `backgroundColor`) and `Typeface.DEFAULT`. Every 1.4.1 member cited here was confirmed with `javap` against the pinned `media3-ui-1.4.1` artifact in the gradle cache, not from the v2 javadoc.
- **Divergence from the finding's fix note, deliberate.** mobile-once-001 says "of the old setter list only `setApplyEmbeddedFontSizes` remains"; that was written from the v2 surface. `javap` on 1.4.1 shows `setApplyEmbeddedStyles(boolean)`, `setApplyEmbeddedFontSizes(boolean)` and `setFractionalTextSize(float)` are all real `androidx.media3.ui.SubtitleView` methods, so all three stay as direct calls. Dropping the first and third would have killed the `fontSizeFraction` picker outright and let embedded VTT CSS outrank the user's chosen appearance — the exact feature S-mobile-once-14/14b was built to deliver. Only the three that genuinely have no media3 twin (`setForegroundColor`/`setWindowColor`/`setEdgeType`) fold into the constructor.
- `src/__tests__/sMonce001CaptionStyleCompat.gate.test.ts` (new) — the CI teeth in the S-mnative-008/-009/-010/-012 source-shape-pin idiom (`codeLines()` strips comments so prose cannot satisfy a pin): six legs pinning the absence of every dead v2 shape, the `CaptionStyleCompat` import and edge-constant sourcing across all three `backgroundMode` arms, the constructor's six-slot positional order, the three real setters staying direct, the re-adopt law (`setupPlayerView()` re-applies after `addView`, the `subtitleStyleApplied` gate still leads, the offset still rides `translationY` in `post{}`), and the 1.4.1 pin untouched. Mutation self-proof recorded at landing: restoring the old `SubtitleView.Style()` block reddens exactly legs (1) and (3); the file was then restored md5-verified.
- **Second unresolved reference found by the real compile, cured in the same commit.** With the Style arm rebuilt, `:app:compileDebugKotlin` still reddened on `PhlixPlayerView.kt:796` — S-mnative-010 (b4f97bb) wrote `WindowManager.BRIGHTNESS_OVERRIDE_NONE`, but the constant lives on `WindowManager.LayoutParams` (javap on the platform android.jar: zero `BRIGHTNESS_OVERRIDE_*` members on the outer interface). Qualified to `WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE` — same value (-1 = inherit), correct owner class, no behavior change. This row's acceptance is "the Android compile legs succeed at head SHA", so closing it demanded fixing every unresolved reference the file carries, not only the one the finding enumerated.
- `src/screens/__tests__/NativeAudioSelectionBoundary.test.ts` — the S-mobile-once-14/14b graduation pin asserted the DEAD shape (`SubtitleView.Style()`, `setForegroundColor(`, `setWindowColor(`, `setEdgeType(`) as the live contract, so it reddened the moment the cure landed. Repointed to the 1.4.1 surface (`import androidx.media3.ui.CaptionStyleCompat`, `subtitleView.setStyle(`, `CaptionStyleCompat(`, `subtitleEdgeType = CaptionStyleCompat.EDGE_TYPE_`) while keeping every law the pin actually guards (arm exists, embedded styling off, fraction setter present, re-adopt, translationY). The strict absence law for the old shapes rides in the new gate file instead.
- `src/__tests__/sMnative010BrightnessRestore.gate.test.ts` — leg (5) pinned the uncompilable literal `params.screenBrightness = WindowManager.BRIGHTNESS_OVERRIDE_NONE`; the pinned string now carries the `.LayoutParams` qualification. That pin is the cautionary tale this whole row exposes: a source-shape gate that never compiles Kotlin can enshrine a compile break and stay green.
- `src/native/types.ts` — two stale comments that named "Media3 SubtitleView.Style" as the Android mapping target now name `CaptionStyleCompat` (prose only; the command roster and payload vocabulary are untouched).
- Gates: `npm test` green (239 suites, 3660 passed, 1 skipped — baseline 238/3654 plus this file's six pins), `npm run lint && npm run typecheck` clean, and `:app:compileDebugKotlin` + `:app:compileReleaseKotlin` run green against the real Android SDK locally — the first time this file has compiled since 49a6234. Per the repo's E3-native law the on-device subtitle rendering stays untested in this venue; CI Build Android is the authority at the head SHA.

### Fix — iOS registration without an attestation object fails loudly (mobile-native-031) (phlix-mobile-client__native::S-mnative-029) — 2026-12-24

- `ios/LocalPods/PhlixPlayer/PhlixWebAuthn.swift` — the registration delegate read Apple's optional `rawAttestationObject` as "omit the key and resolve anyway": a ceremony that completed with `nil` shipped a structurally-valid, **keyless** credential JSON to the server's verify endpoint, where the failure (if it landed at all) was a remote parse error with no local trace. The branch now opens with `guard let attestation = reg.rawAttestationObject else { … }` rejecting with its OWN `attestation_missing` code and returning before any resolve — a ceremony that produced no attestation produced no credential — and the response dictionary carries `attestationObject` unconditionally (the `var` + conditional-subscript shape that let the keyless payload through is gone). The refusal sits after the S-native-14 `settled` latch, so the once-settle + keyed-teardown law is untouched.
- `src/__tests__/sMnative029AttestationRequired.gate.test.ts` (new) — the CI teeth in the S-native-14 / S-mnative-009 source-shape-pin idiom (`codeLines()` strips comments so prose cannot satisfy a pin): four legs pinning the guard door (exists, rejects inside the arm, returns, precedes rawId/response/resolve, follows the latch), the death of the optional-include shape (one `attestationObject` file-wide, assertion payload distinct), the single refusal site kept apart from the `encode_failed`/`ceremony_failed`/`provider_unavailable`/`user_canceled` families, and the JS-visible half — the code + message literals are EXTRACTED from the Swift source and driven through the real `webauthnErrorMessage` helper, landing on the fixed generic sentence with controls proving the message is never misread as a cancel or a capability claim. Mutation self-proofs recorded in the file header; each reddens exactly the claimed legs, file restored md5-verified.
- Gates: `npm test` green, `npm run lint` and `npm run typecheck` clean.

### Fixed — S-mnative-012 round 2: the ordinal arm clears the text override too (mobile-native-012) (phlix-mobile-client__native::S-mnative-012) — 2026-12-24

- The r2 review of S-mnative-012 found one minor the r1 cure left standing; this round cures it, and the entry below stays verbatim per the changelog's history law, corrected by this one.
- **[minor] `PhlixPlayerView.kt` — the ordinal arm of `applySubtitleSelection` parked a second forced track on straddling picks.** `setOverrideForType` replaces only an existing override **for the same group**, and the group scan (`firstOrNull { type==TEXT && isSupported && ordinal < it.length }`) can land on a DIFFERENT text group when the period carries multiple groups of differing lengths (multi-AdaptationSet DASH): pick ordinal 0 (override on group A), then ordinal 5 with group A shorter than 5 — the scan skips A and sets override(B,5), and the parameters now force BOTH text tracks. The same one-line hygiene the r1 cure applied to the equality and off arms now guards the ordinal arm: `builder.clearOverridesOfType(C.TRACK_TYPE_TEXT)` between the group scan and the override write; the KDoc's "both arms clear" claim became "all three arms clear" with the same-group replacement semantics named.
- `src/__tests__/sMnative012SubtitleLiveSelection.gate.test.ts` — leg (5) extended: it now pins the clear sitting between the group scan and the `setOverrideForType` write (and the write before `setTrackSelectionParameters`), so the r2 class of stale-override can't return through this arm either.
- Gates: `npm test` green, `npm run lint` and `npm run typecheck` clean.

### Fix — Android subtitle switch selects the live text track instead of a full re-prepare (mobile-native-012) (phlix-mobile-client__native::S-mnative-012) — 2026-12-24

- `android/app/src/main/java/com/phlixmobile/player/PhlixPlayerView.kt` — `setSubtitleUrl` no longer rebuilds the MediaItem on every toggle: it writes TrackSelectionParameters on the live player. `""` disables TRACK_TYPE_TEXT while the prepared sidecar stays on the period (off/on is two churn-free edges instead of two drop-outs), a pick equal to the prepared sidecar re-enables it, and a pick carrying a positional ordinal (`/subtitles/{i}` or `sub-{i}.vtt` — the same digits iOS's `subtitleOrdinal` parses) sets a TrackSelectionOverride on the existing text group; the `setMediaItem+prepare+seekTo` cycle survives only as the last-resort arm for a sidecar genuinely absent from the live period (Media3 1.4.1 has no live injection — `replaceMediaItem` is 1.5+, an owner decision; the pin is untouched). A new `preparedSubtitleUrl` mirror at both prepare sites records what the current item was built with, and `onTracksChanged` re-arms the selection under the same track-rebuild law as the audio arm. The r1 cure adds `builder.clearOverridesOfType(C.TRACK_TYPE_TEXT)` to the equality and off arms — `buildUpon()` preserves an existing text override, so re-picking the prepared sidecar after an ordinal pick used to report success while rendition i stayed on screen. Disclosed behavior change: `""` now actively suppresses default-flagged embedded subs (it is an enforcement of the stored intent, not merely "no sidecar passed"); the KDoc also corrects the audio-arm parity claim (text folds `ordinal < it.length` into the group scan; audio takes the first group).
- `src/__tests__/sMnative012SubtitleLiveSelection.gate.test.ts` (new) — the CI teeth, in the S-mnative-008/-009/-010 source-shape-pin idiom (`codeLines()` strips comments so prose cannot satisfy a pin): nine legs pinning the live-arm preference with the prepare cycle as the sole last-resort leg, the equality/off override-clears (the r1 major — a guard here would have reddened the original landing), the `preparedSubtitleUrl` mirror at both prepare sites and its empty-src reset, the ordinal group-scan bound, the `subtitleOrdinal` parser, the non-looping `onTracksChanged` re-arm, the iOS marker/query-strip parity, and the Media3 1.4.1 pin staying put.
- Gates: `npm test` green, `npm run lint && npm run typecheck` green; per the repo's E3-native law the Kotlin compile is CI-gated (Build Android) and untested on device in this venue.

### Fix — iOS WebAuthn registration honors authenticatorSelection + excludeCredentials (mobile-native-009) (phlix-mobile-client__native::S-mnative-009) — 2026-12-24

- `ios/LocalPods/PhlixPlayer/PhlixWebAuthn.swift` — the registration ceremony's manual parse took only `rp.id` / `challenge` / `user.*` and silently dropped the server's `authenticatorSelection` and `excludeCredentials` (Android hands the options JSON verbatim to Credential Manager, which consumes both): duplicate passkeys could be minted and UV levels downgraded without the server knowing. `register` now maps `residentKey` → BOTH halves of the Apple request (`.required`/`.preferred`/`.discouraged` + the matching `requireResidentKey` boolean, with the legacy boolean-only shape carrying via the spec's true⇔required equivalence) and `userVerification` → the `ASAuthorizationPublicKeyCredentialUV*` constants — an unrecognized value in either field rejects with its own `authenticator_selection_invalid` code and returns before any sheet appears (refuse, never guess). `authenticatorAttachment` is deliberately not mapped: this bridge is platform-only, so the attachment is platform by construction.
- `ios/LocalPods/PhlixPlayer/PhlixWebAuthn.swift` — `excludeCredentials` becomes a descriptor list carrying the SAME fail-closed law S-native-14 minted for the assertion-side `allowCredentials` arm: a present, non-empty list whose ids ALL fail base64url decode rejects with `exclude_credentials_invalid` and returns BEFORE any assignment — the old fall-through shape would have minted a credential the server explicitly excluded; only a missing/empty array stays unconstrained.
- `src/__tests__/sMnative009RegistrationLaws.gate.test.ts` (new) — the CI teeth, in the S-native-14 source-shape-pin idiom (`codeLines()` strips comments so prose cannot satisfy a pin): four legs pinning the RK/crk mapping both-halves, the UV constant mapping + fail-closed refusals, the excludeCredentials fail-closed arm with the two refusal codes kept distinct, and ordering (every assignment lands on the request before `runCeremony`) plus the JS pass-through (`JSON.stringify(options)` verbatim) that makes the fields arrive on both platforms. Mutation self-proofs recorded in the file header; each reddens exactly the claimed legs, file restored md5-verified.
- Gates: `npm test` green (236 suites, 3641 passed, 1 skipped — baseline 235 suites / 3637 passed + the new file's four pins), `npm run lint` exit-0 (6 pre-existing warnings, all in files this change does not touch) and `npm run typecheck` clean.

### Fix — TranscodeManager poll hardening: closed status union + lifecycle-aware deadline (mobile-data-033, mobile-data-041) (phlix-mobile-client__data::S-mdata-037) — 2026-12-24

- `src/types/playback.ts` — `TranscodeStatusValue` drops its `| string` erasure arm (which collapsed the union to `string` and made a renamed server vocabulary type-visible as an ordinary value) and becomes the closed union of the wire's readable vocabulary (`encoding`/`ready` client aliases + the server's `running`/`completed`/`failed`/`cancelled` DB statuses; `queued`/`pending` stay out — the server's schema-truth test pins them never-written). Unknown server input stays VISIBLE without re-widening: both transcode shapes carry an optional client-filled `status_raw: string` (the verbatim wire string), plus the exported `KNOWN_TRANSCODE_STATUS_VALUES` list and `isTranscodeStatusValue` runtime guard.
- `src/api/TranscodeManager.ts` — the poll ladder gates every start/status reply through `gateStatus()`: the FIRST unrecognized status rejects immediately, naming it (`Unrecognized transcode status from server: '…'`), instead of polling an uninterpretable status silently to the 120s deadline. The deadline is now lifecycle-aware (mobile-data-041): a suspended iOS JS context froze the timer chain while the wall clock ran, so a job the server completed during background used to time out on resume; the ladder subscribes to AppState — 'background' tears the tick down and marks the suspension, 'active' rebases the deadline by the suspended span and takes ONE immediate status leg before any further deadline math ('inactive' is not a trigger, App.tsx's heartbeat law), and every settle path (resolve/reject/cancel) removes the subscription. `PrepareHandle.cancel()` docblock now states the rejects-by-contract law so callers own the catch.
- `src/api/__tests__/TranscodeManager.test.ts` — file-local fake AppState (the `useAppActiveInterval.test.ts` idiom) + three pins: renamed status → immediate fail-loud naming it with exactly one status leg; unrecognized START status → rejected before any poll; AppState resume → completed job accepted despite a clock advanced far past the budget, with no legs burned while suspended and no subscription leak.
- `src/types/__tests__/playback.test.ts` — compile-time pins: the union is closed (`string extends TranscodeStatusValue` is false), unknown statuses are non-assignable, `status_raw` exists on both shapes typed the wide `string | undefined` (the raw field, not a widened union), and the runtime guard cannot drift from the exported list.
- Gates: `npm test` green, `npm run lint` and `npm run typecheck` clean.

### Fix — Settings save side: one revision-chained write + strict setServerUrl door (mobile-data-028, mobile-data-038) (phlix-mobile-client__data::S-mdata-020) — 2026-12-24

- `src/stores/useSettingsStore.ts` — every autosave setter now funnels `saveSettings` through ONE module-level pending-write chain (downloadStore's latest-snapshot-wins law) carrying a synchronous call-time snapshot and a revision counter: only the link carrying the CURRENT revision may clear or set the persist-error slot, so an older write's success can no longer heal a newer write's failure and the slot's final verdict is always the last revision's. `resetSettings` bumps the revision (disarming queued saves) and chains its `removeItem` behind the pending writes. r1 cure: the revision comparison runs at VERDICT time (after the write awaits), not from a flag captured at link start, so a reset landing inside an in-flight save's await window disarms that link too — the law the reset's comment already stated.
- `src/stores/useSettingsStore.ts` — `setServerUrl` normalizes at the setter (`''` stays the default lane, a missing scheme defaults to `https://`, trailing slashes stripped) and throws on non-http(s) schemes or unparseable hosts BEFORE state or disk are touched, mirroring `sanitizeSettings`'s restore-door strictness on the write side: a malformed address now dies at the tap, not on every subsequent request inside `getServerRoot()` (mobile-data-038).
- `src/stores/__tests__/useSettingsStore.test.ts` — nine new pins: serialized write order, stale-success-cannot-heal, single last-revision verdict, reset disarms a queued save, reset disarms an in-flight save (r1 regression), scheme defaulting, slash stripping, explicit cleartext opt-in persistence, and set-time rejection with state untouched.
- Gates: `npm test` green (235 suites, 3630 passed, 1 skipped — baseline 3621 + the nine new pins), `npm run lint` and `npm run typecheck` clean.

### Fix — Rating/filter chips speak selected state and clear 44pt (mobile-ui-024) (phlix-mobile-client__ui::S-mui-021) — 2026-12-24

- `src/utils/touchTargets.ts` (new) — pure touch-target geometry behind the chip cures: `CHIP_TARGET_MIN_SIZE_PT = 44` + `CHIP_TOUCH_LAYOUT` (minHeight/minWidth 44, centred ink, no hitSlop by construction — chips wrap in 8pt-margined rows and shared slop would make neighbour rects overlap). Same shape as the A–Z rail's `RAIL_BUTTON_LAYOUT` precedent; the platform floor literal lives only in the test.
- `src/screens/ProfileSelectScreen.tsx` — the rating chips rode only the #0066cc fill: no role, no state, ~25pt pills. Every chip pressable now carries `accessibilityRole="button"`, `accessibilityState={{ selected: active }}` and a combined spoken label (`'PG-13, selected'` when picked, the bare rating otherwise), and `ratingChip` spreads the shared 44pt floor. Follows the profile-card precedent S-mui-044 set on this same screen.
- `src/screens/search/MediaFilterControls.tsx` — same cure on both chip maps (rating + sort: role, selected state, combined labels); the bare-text `Clear` (a TouchableOpacity with NO style — its target was the 15pt glyph) becomes a named 44pt button (`accessibilityLabel="Clear all filters"`); `orderToggle` takes the 44pt floor and speaks `'Sort order: Descending/Ascending'` in words instead of leaving the ↓/↑ arrow as the only signal.
- `src/screens/__tests__/chipsTouchTargets.test.ts` (new) — searchRailTouchTargets-style mirror over both files: the 44pt floor asserted as a test-side literal against the pure exported layout (raising the constant cannot self-satisfy), plus honest fs source-pins that every chip pressable carries role + `selected` state + combined label, and the Clear/orderToggle sites clear the floor.
- Existing venues rotated, not weakened: `SearchScreen.test.tsx` and `LibraryScreen.filters.test.tsx` located chips by `accessibilityRole === undefined`; they now key on the chip-specific `accessibilityState.selected` (rail letters carry `{disabled}`, never `{selected}` — a stricter discriminator than the old absence check).
- Gates: `npm test` green (235 suites, 3621 passed, 1 skipped — baseline 3610 + the eleven new pins), `npm run lint` and `npm run typecheck` clean.

### Fix — SeekBar speaks slider to assistive tech; responder band clears 44pt (mobile-ui-023) (phlix-mobile-client__ui::S-mui-020) — 2026-12-24

- `src/components/player/SeekBar.tsx` — the scrub surface carried only `accessibilityLabel: 'Seek'`, so VoiceOver/TalkBack read an unnamed group: no value, no slider role, no step actions, and a 30pt responder band under the repo's own 44pt floor. The surface now carries `accessibilityValue {min:0, max:floor(duration), now:floor(displayed)}` on EVERY render — including for a grouped member (`canSeek=false`), who cannot seek but can hear where the playhead sits, mid-drag included (the value follows the drag preview, not the ticker). While a local seek is authorized the surface additionally carries `accessibilityRole="adjustable"` plus named `increment`/`decrement` actions; each fires `onSeek` stepping ±`DOUBLE_TAP_SEEK_SECONDS` (the repo's own relative-seek law, `src/utils/doubleTapSeek.ts`) through the shared `stepSeekSeconds` clamp (back floors at 0, forward caps AT the duration — the same arithmetic as every other seek before the native boundary). The adjustable semantics deliberately skip the `trackWidth` gate touch capture needs: a step is pure time math, so VoiceOver can seek before the first `onLayout` lands. `sliderContainer` — the band the absolute `scrubSurface` stretches over — grows 30 → 44pt; the visual track stays the 4px line (thumb re-centred top 7 → 14).
- `src/__tests__/components/player/SeekBar.test.tsx` — ten pins on the existing slot-backed host: value announced when seekable, value carried (role/actions withheld) for a grouped member, value follows the drag preview, role + named actions present while seekable, actions work UNMEASURED (no onLayout), ±10s steps and both clamp saturations, an unknown action fires zero seeks, the `Seek` name holds in both modes, and the band law mirrored from `searchRailTouchTargets`: 44 asserted as a test-side LITERAL against the source-pinned `sliderContainer` height (raising the constant cannot self-satisfy) with the absolute `top:0/bottom:0` surface claim and the thin visual track pinned beside it.
- Gates: `npm test` green (234 suites, 3610 passed, 1 skipped — baseline 3600 + the ten new pins), `npm run lint` and `npm run typecheck` clean.

### Fixed — S-mnative-002 round 1: the backoff call speaks the real WorkManager API, and the retry drive actually resumes (mobile-native-002) (phlix-mobile-client__native::S-mnative-002) — 2026-12-24

- The r1 review of S-mnative-002 found one critical and two minors the landing commit shipped with. This round cures all three; the entry below stays verbatim per the changelog's history law, corrected by this one.
- **[critical] `androidx.work.BackoffCriteria` is not a real API — the landed Kotlin could not compile.** `PhlixDownloadWorker.kt` imported a class that does not exist in the pinned `androidx.work:work-runtime:2.12.0` (its jar carries only `BackoffPolicy` and the `WorkTypeConverters$BackoffPolicyIds` enum ids), and passed it to a single-argument `setBackoffCriteria` overload that does not exist either — the builder exposes `setBackoffCriteria(BackoffPolicy, long, TimeUnit)` and `setBackoffCriteria(BackoffPolicy, java.time.Duration)` and nothing else. `:app:compileDebugKotlin` — which both `assembleDebug` and `assembleRelease` run in CI — failed on it. Fixed by calling the real three-argument overload with the same `EXPONENTIAL` policy and the same 10s seed constant, and deleting the phantom import. Proven here with the project's own Kotlin 2.2.0 compiler against the extracted 2.12.0 api jar: the landed shape verbatim fails `unresolved reference 'BackoffCriteria'`; the corrected shape compiles clean.
- **[minor] The retry drive did not resume.** A `Result.retry()` re-drive reuses the SAME persisted input data, so `runDownload` was reading the enqueue-time `resumeOffset` — 0 for every fresh download — and gating the resume on it: each of the four retry drives restarted at byte 0 and `raf.setLength(0)` truncated the partial bytes, while the catch-arm comment advertised a Range resume. Fixed at the source: the write offset now seeds from `part.length()` whenever a `.part` exists, on every drive, with the existing 206/Content-Range check left as the sole authority that validates that length before a byte is trusted (a server that ignores the Range still falls back to a full 200 rewrite from 0). `resumeOffset` keeps its honest role as the Control's initial byte count and drops out of the download body entirely.
- **[minor] The backoff-floor comment cited the wrong constant.** The pinned artifact enforces `WorkRequest.MIN_BACKOFF_MILLIS = 10_000` (ten seconds), not five; the seed sat exactly on that floor, so behavior was right and only the number was wrong. Comment corrected to 10s with the constant named.
- `src/__tests__/sMnative002DownloadRetry.gate.test.ts` — leg (1) re-anchored: it asserted `toContain('BackoffCriteria(')`, which the real method's own name satisfies, so the phantom class passed the pin that was supposed to guard it. The leg now pins the full three-argument call shape by regex, forbids the `androidx.work.BackoffCriteria` import, and rejects a "5s floor" comment. New leg (6) pins the resume seeding (offset from `part.length()`, the enqueue-time form gone, the Content-Range validator retained).
- Gates: `npm test` green, `npm run lint` and `npm run typecheck` clean.

### Fix — Android downloads: bounded retry with exponential backoff for transient faults (mobile-native-002) (phlix-mobile-client__native::S-mnative-002) — 2026-12-24

- `android/app/src/main/java/com/phlixmobile/download/PhlixDownloadWorker.kt` — every download fault was terminal: an IOException (OkHttp's shape for a connect break, read timeout or mid-stream cut) or an HTTP 5xx killed the JS row and waited on a human re-tap. The transient family now arms `Result.retry()` while `runAttemptCount < MAX_ATTEMPTS - 1` (five drives total), paced by an EXPONENTIAL `BackoffCriteria` (10s seed) carried on the one shared `buildRequest` spec, so every enqueue path inherits it. Past the ceiling both arms fall through to the exact terminal behavior they came from (finishError + `Result.failure()`). The verdicts stay terminal un-retried: HTTP 4xx, containment/scheme refusals, the foreign-range fail-closed, byte-count validation, publish failure. The single eligibility gate also holds the S-native-08 identity law (`ownsSlot` — a superseded generation never re-drives the row) and the user-intent law (a cancel/pause flag is a stop, never a hiccup); the retry arm emits NO EVENT_ERROR, so the row stays alive across a re-drive, and a pause armed during the backoff window binds through the existing `pendingPauses` install law.
- `src/__tests__/sMnative002DownloadRetry.gate.test.ts` — Kotlin has no CI-executable harness in this venue (the worker's UNTESTED-in-CI disclosure), so, following the S-mnative-013/024/033 precedent, the law rides as a comment-stripped source-shape pin battery: the backoff spec, both classification arms with their ordering (retry strictly before the terminal pair), the ceiling/identity/intent gate, the terminal verdict family, and exactly two `Result.retry()` call sites in the file.
- Gates: `npm test` green, `npm run lint` and `npm run typecheck` clean.

### Fix — Guarded rollbacks: a stale rejection cannot clobber a newer accepted write (mobile-ui-043) (phlix-mobile-client__ui::S-mui-033) — 2026-12-24

- `src/screens/SettingsScreen.tsx` — the two optimistic doors (language picks, theme pick) mirrored the new value locally, then reverted it in the rejection arm **unconditionally**. Two rapid writes race: B's PUT can reject after C's PUT was already accepted, and B's `setLocal(previous)` then wrote B's stale predecessor over C's accepted value — the UI silently lied about a preference the server had just agreed to. Each door now takes a write stamp for its key (`languageWriteRef` per audio/subtitle, `themeWriteRef` for the theme bundle) and the catch reverts only while its own stamp is still the newest write for that key; a stale rejection skips the revert and still Alerts, because the server genuinely refused *that* write. The server-authoritative re-pull (the login `getSettings` effect, the theme gallery read) is kept as the backstop for anything the stamps cannot arbitrate.
- `src/screens/CastScreen.tsx` — the same law on the optimistic seek tally: two ±15s taps fire `seek(B)` then `seek(C)`, and B's late rejection used to `setPositionMs(prev)` straight back to the pressed-from value, rewinding the counter under C's accepted position. The rollback is now the functional-setter equality check — revert only while the tally still reads what THIS operation wrote.
- `src/screens/__tests__/SettingsScreen.sessionsPrefs.test.tsx`, `src/screens/__tests__/SettingsScreen.theme.test.tsx`, `src/screens/__tests__/CastScreen.test.tsx` — one B-rejects-after-C-succeeds pin per site, each driving the real handler with a hand-parked rejection: C stands (no third mirror write, the counter holds 0:30) and the failure Alert still fires. The two Settings harnesses' store mocks gained committing setters so a pin can ask what the mirror holds now; the existing single-rejection revert pins stay green unchanged (their revert is the newest write, so the guard passes).
- Gates: `npm test` green (233 suites, 3593 passed, 1 skipped), `npm run lint` (0 errors, the 6 pre-existing warnings only) and `npm run typecheck` clean.

### Fix — Group media change carries the room's playback state (mobile-ui-037) (phlix-mobile-client__ui::S-mui-029) — 2026-12-24

- `src/screens/PlayerScreen.tsx` — MW-125 made the phone follow the host's title change through `replace()`, but the call carried only the position anchor: the fresh mount started under the PERSONAL Autoplay setting (M-MOBILE-01), so a paused party flashed playing-then-paused on every media change. `handleGroupMediaChange` now also carries `autoPlayStart: group.playbackState === 'playing'` (only the `playing` verdict starts; buffering/stopped/paused hold still and the next command drives the state), and the native `autoPlay` prop reads `autoPlayStart ?? autoplayEnabled` — the param is absent on every non-group entry, where the personal setting holds byte-for-byte.
- `src/types/navigation.ts` — the additive `autoPlayStart?: boolean` on the `Player` route params, documented as the room's verdict written only by the group-follow replace.
- `src/screens/__tests__/PlayerScreen.test.tsx` — five pins: paused/playing/buffering rooms carry the right verdict through the `onGroupStateUpdate` handler; a paused-room route mounts with `autoPlay === false` while the personal setting stays ON; with no verdict on the route the prop still follows the setting ON→true / OFF→false.
- Gates: `npm test` green (233 suites, 3583 passed, 1 skipped), `npm run lint` (0 errors, pre-existing warnings only) and `npm run typecheck` clean.

### Test — Stable module-level navigation spy behind the global nav mock (mobile-ui-019) (phlix-mobile-client__ui::S-mui-017) — 2026-12-24

- `jest.setup.js` — the global `@react-navigation/native` mock's `useNavigation()` used to build a fresh `{ navigate: jest.fn(), goBack: jest.fn() }` on every call, so no test could observe a navigation call unless it hand-rolled a local module override (the PlayerScreen.test.tsx `mockNavigation` precedent, re-copied by the pollLatch tests): press→navigate laws were silently unassertable repo-wide. The factory now hands out ONE module-stable spy pair per test file (the mock instance is cached for the file lifetime) and an `afterEach` resets its call history between tests. Screens may still override the module locally for call-order introspection — a local `jest.mock` wins.
- `src/__tests__/harness/navigationSpy.ts` (new) — the accessor: `navigationSpy` (the pair the setup mock returns) and `resetNavigationSpies()`, so tests import the spy instead of re-faking the module.
- `src/screens/__tests__/globalNavSpyPin.test.tsx` (new) — the demo pin: WatchHistoryScreen mounted through the hook host with NO local nav mock; a card press reads `navigate('MediaDetail', { itemId })` straight off the shared spy, the pair is proven referentially stable across `useNavigation()` calls, and a second test proves the between-test reset (its press is call #1, not call #2).
- Gates: `npm test` green (233 suites, 3578 passed, 1 skipped), `npm run lint` (0 errors, pre-existing warnings only) and `npm run typecheck` clean.

### Fix — Settings biometric/notification switches: in-flight gating (mobile-ui-011) (phlix-mobile-client__ui::S-mui-010) — 2026-12-24

- `src/screens/SettingsScreen.tsx` — both switches that await a native answer (biometric arm/disarm through the keychain vault, notification permission through the OS) had no in-flight door: `onValueChange` fired straight into the async handler, so a rapid second tap interleaved a second `enableBiometric()`/`requestPermissions()` while the first was still pending — two arms racing for one mirror, with the loser's answer overwriting the winner's. The cure rides the AdminAuthProvidersScreen per-row busy precedent: a `busySwitch` state names the row with a live request and that row's Switch renders `disabled`, plus a requested-target ref per row (`biometricTargetRef`/`notificationsTargetRef`) that each handler checks synchronously on entry — the ref is the law (the attr is cosmetic until the next render, exactly the ui-028 hub-submit split), so a re-entrant toggle is refused with zero work and the switch value converges to the last acknowledged target of the single live request. Both handlers gained try/finally so every arm (granted, refused, alert, throw) releases the gate. The mount marker-read correction (M-MOBILE-33) also defers while a biometric toggle is in flight, so a slow vault read can no longer stomp the handler's write from behind.
- `src/screens/__tests__/SettingsScreen.test.tsx` — a new describe drives the real screen through the hook host with hand-parked native promises: a second toggle during a live arm is refused (no second vault call, no mirror write, and for notifications the refused OFF intent never reaches the cancel arm), the busy row alone renders `disabled`, and once the vault/OS acknowledges the FIRST request the value converges to that target with the gate released for the next toggle; a refused arm still clears the busy target (the gate cannot latch shut).
- Gates: `npm test` green (232 suites, 3575 passed, 1 skipped), `npm run lint` (0 errors, pre-existing warnings only) and `npm run typecheck` clean.

### Docs — Establish a release-tag procedure so the checklist diff is operable (mobile-once-046) (phlix-mobile-client__once::S-monce-038) — 2026-12-24

- **The finding, measured before writing**: `git tag --list` at this commit is exactly one tag — `latest`, which `release-latest` in `.github/workflows/build-android.yml` force-moves to the current tip on every green master push. The Release Checklist's "diff against the previous release tag" row (docs/signing.md) therefore named a ref that does not exist and cannot be cut: no procedure anywhere in the repo produced one. This is the docs cure for that gap; the procedure's proof is the next version bump (disclosed below, not claimed here).
- **`docs/signing.md`** — new **§Release Tag Procedure** under the Release Checklist: every version bump is closed by an annotated semver tag `v<version>` named exactly `v` + the `package.json` version, cut on the bump commit and pushed once, never moved. Step 1 mandates `npm version <patch|minor|major> --no-git-tag-version` — bare `npm version` auto-commits and tags `package.json`/lock *before* the four iOS pbxproj literals and the About-screen string move, so its tag would point at a commit where `versionSync.test.ts` is red; the ritual also carries the CHANGELOG release-cut duty (move `[Unreleased]` entries verbatim under a fresh `## [x.y.z]` heading). The rolling `latest` is explicitly kept as a build pointer, never a release ref. The **Permission footprint** checklist row now resolves its diff base through the procedure (`git describe --tags --abbrev=0 --match 'v[0-9]*'`).
- **Honest state**: no `v*` tag exists yet — no release has been cut. The procedure names its own transitional base: until the first cut, "since last release" diffs against the `latest` release's `target_commitish` as recorded *before* the bump (`gh release view latest --json targetCommitish`), never against the rolling tag itself. The next bump is both the first cut and the proof of this ritual.
- **`README.md` §Versioning** and **`CONTRIBUTING.md` §Version duty** — each gains the tag law beside the existing bump law (README points at the signing.md procedure; CONTRIBUTING carries the two commands and the never-move rule), and CONTRIBUTING's bump command picks up the mandatory `--no-git-tag-version` flag so the documented default cannot produce a tag on an incomplete commit.
- **Scope note**: no workflow change. A tag-triggered build step was considered and dropped — it would read as release machinery that does not exist, since `android/app/build.gradle` still carries no `KEYSTORE_*` signing path (docs/signing.md §Store bring-up) and `androidReleaseNotes.gate.test.ts` pins that "NO release-signing machinery" truth. The cut is a human ritual on the bump commit, which is what the finding asked for.
- Gates: docs-only change; `npm test` green before and after (232 suites, 3572 passed, 1 skipped), `npm run lint` (0 errors, pre-existing warnings only) and `npm run typecheck` clean. The `versionSync.test.ts` signing.md pins (`Release Checklist … version-bump`, `GITHUB_RUN_NUMBER`, `+ci`) are untouched by the inserted section and re-read green.

### Fix — PlayerScreen honors the text-scale ceiling law (mobile-ui-008) (phlix-mobile-client__ui::S-mui-007) — 2026-12-24

- `src/screens/PlayerScreen.tsx` — the player chrome is fixed-height 44pt geometry (glyph circles, pills, the top-bar row) but carried no ceiling: OS large text scaled the glyphs past their circles and the pill labels past the row while the rest of the app's chrome had already learned the prop law. `TEXT_MAX_FONT_SIZE_MULTIPLIER` is now imported from `src/utils/textScalePolicy.ts` and applied as the `maxFontSizeMultiplier` prop to every chrome `Text`: the ✕ close, the -15/+15 seek glyphs, the play/pause glyph, the CC/audio/sync/sleep/PiP pill glyphs, the quality/speed/aspect pill labels, the offline badge and the top-bar media title. The one hand-rolled `maxFontSizeMultiplier={1.5}` literal (the cellular badge) is replaced by the shared token, so the ceiling has a single source. Body copy stays fully scalable — the venue law in `textScalePolicy.ts` is prop-level on fixed chrome only.
- `src/__tests__/utils/textScalePolicy.test.ts` — `PlayerScreen.tsx` joins the ceiling-roster `test.each`, so the pin reddens if any chrome Text drops the bounded multiplier.
- `src/__tests__/screens/decorativeGlyphSourcePins.test.ts` — the ⤓ offline-badge pin matched the outer `<Text style={styles.offlineBadgeText}>` tag prop-free; the ceiling prop now rides that tag, so the outer match tolerates attributes (`[^>]*`) while still pinning what the finding convicted: the nested `accessibilityRole="presentation"` glyph child and the spoken word.
- Gates: `npm test` green (232 suites, 3572 passed, 1 skipped), `npm run lint` (0 errors, the 6 pre-existing warnings only) and `npm run typecheck` clean.

### Fix — One in-flight law over BOTH auth entries: passkey ceremony and password submit block each other (mobile-ui-004) (phlix-mobile-client__ui::S-mui-004) — 2026-12-24

- `src/screens/LoginScreen.tsx` — the ui-027 submit gate reads the live store `isLoading`, but the passkey ceremony never touches `useAuthStore` (the `webAuthnService` owns it), so a keyboard 'Go' or button press during a live ceremony dispatched a login/register straight alongside it — and the reverse held too, since `disabled={passkeyBusy || isLoading}` is only a cosmetic attr on that one button and never covers the other entry surfaces. The cure mirrors `passkeyBusy` into a synchronous `passkeyBusyRef` (raised before the ceremony's first await, cleared in its `finally`): `handleLogin`/`handleSignup` now refuse with zero dispatch while a ceremony is live, and `handlePasskeyLogin` gains its own entry gate on the store's live `isLoading` plus the busy ref — returning before ANY work (no error reset, no server-URL write, no ceremony). The state stays cosmetic (spinner swap); the ref is the law.
- `src/screens/__tests__/loginScreen.submit.test.tsx` — two new pins drive the real screen through the hook host: a live ceremony blocks the keyboard and button password surfaces AND signup (asserted by pressing through a Sign-in button whose `disabled` attr is legitimately false — the law lives in the handler, not the attr), then re-arms once the ceremony settles; and a password dispatch in flight blocks the passkey entry before any side effect (the settings write count does not move), with the busy ref keeping the ceremony itself single-flight. The `WebAuthnService` mock became a controllable seam (`__svc`, same `__state` idiom as the store mocks) with `isSupported` defaulting false, so every pre-existing pin renders exactly the old tree.
- Gates: `npm test` green (232 suites, 3571 passed, 1 skipped), `npm run lint` (0 errors, the 6 pre-existing warnings only) and `npm run typecheck` clean.

### Fix — "latest" publish now requires Tests green at the same head SHA (mobile-once-034) (phlix-mobile-client__once::S-monce-033) — 2026-12-24

- `release-latest` in `.github/workflows/build-android.yml` — the job that force-moves the rolling `latest` tag and swaps the downloadable sideload APK — had exactly one precondition: `needs: build-android-release`. The Jest suite, the type check, ESLint, the copyright/i18n/Podfile.lock legs and the audit gate all live in a *different* workflow file (`test.yml`), and no `needs:` relationship can cross a file boundary, so a master push that was gradle-green but Tests-red republished `latest` anyway: the binary a user installed had never passed the repo's own test gate, and nothing in the run said so. A `workflow_run`-triggered gate job was the alternative named in the finding and was rejected deliberately — a workflow that starts when another *finishes* cannot be the writer's precondition, only its post-hoc reporter, so a red Tests run would still have to be caught by a job that then had to undo a publish that already happened. The cure is instead the cross-workflow equivalent of `needs: test`, inside the writer: a new `Gate on Tests success at this head SHA` step that polls `gh run list --workflow test.yml --branch "$GITHUB_REF_NAME" --commit "$GITHUB_SHA"` until that run reaches a terminal conclusion, and aborts unless the conclusion is `success`. Placement is the point — the step sits FIRST among the real steps, ahead of `Download Release APK` and of the publish-first MOB-22 step, so a red Tests run aborts before any tag or asset touch and the previous `latest` stands. Fail-closed on every arm: non-success conclusion, no Tests run for this SHA, or the 1 h deadline reached with nothing completed all exit 1 (the window is 1 h because Tests and the release build start together on the same push and the suite is serial by `jest --runInBand`, so the gate waits a slow job out rather than racing it). `release-latest` gains `actions: read` alongside its `contents: write` — the gate reads another workflow's run status, and a job-level `permissions:` block replaces the workflow default rather than extending it. The finding's "structure shown plus one observed run" is split accordingly: structure is now pinned locally by `src/__tests__/publishRequiresTestsGreen.gate.test.ts` (10 pins — step exists; ordered before the download AND before the publish; the publish it precedes really is the tag mover, so the ordering pin cannot be satisfied by a job that publishes nothing; targets `test.yml` specifically; scoped to the identical SHA *and* branch, since "latest green run on master" would pass on an older commit while publishing the red one; success-only with a wildcard abort arm; both deadline/no-run arms abort; no `|| true`/`continue-on-error`/neutering; `actions: read` present; and `needs:` kept honest at one entry — no imaginary cross-file `needs: test`), and the observed run is the first master push after this lands. README §CI/CD and §Deployment both claimed "every push to `master` republishes `latest`" — true before this change, false after it, so both now carry the Tests-green condition and the fail-closed posture.
- Gates: `npm test` green (232 suites, 3569 passed, 1 skipped), `npm run lint` (0 errors, the 6 pre-existing warnings only) and `npm run typecheck` clean; the workflow file parses as YAML and `npm run copyright -- --check` carries the header on the new test.

### Feat — Sideload versionName folds the CI run number: every `latest` publish is a distinguishable stamp (mobile-once-033) (phlix-mobile-client__once::S-monce-032) — 2026-12-24

- docs/signing.md's monotonic-identity law ("every published artifact needs a fresh, in-band stamp") was a human checklist duty: nothing automated stopped two master pushes between version bumps from rolling the `latest` sideload release under a byte-identical versionName/versionCode, leaving an upgrader (or a support ticket reading the phone's App-info) unable to tell which build it held. `android/app/build.gradle` now folds `GITHUB_RUN_NUMBER` into the sideload `versionName` as SemVer build metadata (`1.0.0+ci501`): consecutive Actions publishes always carry different, strictly-ordered stamps even when package.json never moved, while the store `versionCode` is untouched (the packing still reads the raw package.json string, and a `+build` fragment never carries precedence). A local hand build has no CI env and keeps the plain versionName, byte-for-byte the previous shape. The stamp-file alternative named in the finding was rejected deliberately — a CI job rewriting a committed file is a second source of truth that drifts the moment a run dies mid-publish. `src/__tests__/versionSync.test.ts` rotates its `versionName` wiring pin to the stamped value and gains a describe pinning both derivation arms, strict run-number ordering, the metadata-only guarantee, and the docs update; the signing.md checklist row now states the law is automated.

### Feat — REST error catalog grown to the top-frequency wire codes (mobile-once-032) (phlix-mobile-client__once::S-monce-031) — 2026-12-24

- `REST_ERROR_USER_MESSAGES` (`src/api/client.ts`) was the 21-code auth/session slice it started as: ~90% of the codes the server and hub put on the wire rendered raw quarantined prose on the phone where the web client shows designed copy. The catalog is now frequency-ordered across the whole REST surface — throttle/limits (`rate_limited`, `stream.limit`, `stream.limit_exceeded`, `quota.exceeded`), permission (`forbidden`, `admin_required`, `master_only`, `proxy.scope_denied`, `not_server_owner`, `csrf.invalid_origin`, `access.scheduled`, `consent_required`), the 404 family (`server.not_found`, `profile.not_found`, `user.not_found`, `identity.not_found`, `pairing_not_found`, `request_not_found`, `peer_not_found`), the 400/validation family (`validation_error`, `validation_failed`, `conflict`, `invalid_request`, `invalid_body`, `invalid_payload`, `payload_too_large`), the 5xx/relay family (`storage_unavailable`, `provider_unavailable`, `hub.internal_error`, `gateway.timeout`, `server.offline`, `server.relay_unavailable`, `server.no_tunnel`, `server.key_invalid`), and the profile/account-admin 409s (`profile.use_switch`, `identity.last_sign_in_method`, `identity.already_linked`, `cannot_delete_self`, `cannot_demote_self`, `last_admin`, `invalid_quota`, `invalid_throttle`). Keys were taken from the server + hub `error()` call-site census at the contracts v0.5.9 pin; `forbidden`, `validation_error`, `conflict` and `payload_too_large` are the finding's status-generic names and are marked RESERVED in the catalog comment — the registry has no such code yet, so those keys are inert until a mint lands with the exact wire string (the same mirror-ahead posture `not_found` took for the hub C1 leg). Precedence is untouched: catalog hit → quarantined server prose → transport guidance. Tests: a new describe in `src/api/__tests__/client.test.ts` pins the eight acceptance codes sentence-exact, proves the mechanism for all 36 new keys (catalog hit beats the `Server says:` lane, never leaks the hostile prose, never renders empty), and re-pins the unregistered-code fallthrough and the `error_code` spelling.
- Gates: `npm test` green (231 suites, 3554 passed, 1 skipped), `npm run lint` (0 errors, the 6 pre-existing warnings only) and `npm run typecheck` clean.

### Fix — Track selection seeds from the stored default languages (mobile-once-023) (phlix-mobile-client__once::S-monce-022) — 2026-12-24

- The SettingsScreen language pickers persisted `defaultAudioLanguage`/`defaultSubtitleLanguage` (mirroring the server's `preferred_audio_language`/`preferred_subtitle_language`) and no playback code ever read them — pure theater. New pure matcher `src/utils/trackLanguage.ts` (same idiom as the sibling `components/player/quality.ts` seeder) folds BCP 47 tags to their primary subtag through a curated ISO 639-2→639-1 alias map — the mobile picker writes `en`/`es`/`ja` while the wire rows carry `eng`/`spa`/`jpn`, so a raw compare would have kept the setting theater behind a green-looking wiring — and returns the first matching rail row, `null` on no match so today's fallback (subtitle Off, audio on the server-promoted default row) stands unchanged. `src/screens/PlayerScreen.tsx` consumes it at all three rail writers: the playback-info feeder (`loadMarkers`) seeds both rails in the same breath as the rail writes (subtitle seed gated by the existing transcode-owns-the-rail precedence), the transcode synth rail seeds from the stored subtitle default, and a `ready`-event re-arm re-dispatches the current audio pick on the command channel by its wire ordinal (the same player-instance law as the playback-rate arm; `NativeAudioSelectionBoundary.test.ts`'s ordinal + live-name pins hold). A seeding token keyed on the (rails, language) state keeps the cure a load-time default, never a leash: an explicit user pick (row or Off) is not re-seeded over within a load. `src/components/media/DownloadOptionsSheet.tsx` applies the same default to the download subtitle pick — the sheet now opens on the matching row (matching rows promoted under the leading None), confirming without a touch carries the seeded pick, and a user override inside the sheet still stands; the store read is documented as the sheet's one deliberate exception to its data-in rule (no production caller renders it yet, and a prop nobody passes would keep the finding's charge alive). Tests: `src/utils/__tests__/trackLanguage.test.ts` (alias map both directions, region forms, fallback law, 'und' sentinel), a seeding describe in `src/screens/__tests__/PlayerScreen.test.tsx` driving the fake playback-info payload end-to-end (observable `subtitleUrl` prop + store picks, no-match and blank-pref fallbacks, pick-after-seed honored, transcode rail), and language-seeding legs in `src/components/media/__tests__/DownloadOptionsSheet.test.tsx`; the PlayerScreen settings mock gains blank language defaults (never-chosen) restored in `beforeEach` so every pre-existing suite keeps the old behavior. `src/components/media/index.ts` re-exports the new `seedSubtitleChoiceForLanguage` builder.
- Gates: `npm test` green (231 suites, 3508 passed, 1 skipped), `npm run lint` (0 errors, the 6 pre-existing warnings only) and `npm run typecheck` clean.

### Test — LiveTvManager 401-retry proves fresh per-dial headers (mobile-data-042) (phlix-mobile-client__data::S-mdata-035) — 2026-12-24

- `src/api/__tests__/LiveTvManager.test.ts`: the `getChannelStreamUrl` 401-retry leg proved only that a second dial HAPPENS — `buildRequestHeaders` was mocked to one constant header object, so a manager that cached the first dial's headers and re-flung them at the retry passed green. The mock now yields a stale-then-fresh pair via `mockResolvedValueOnce`, and the leg pins what each dial carried: `buildRequestHeaders` and `global.fetch` both `toHaveBeenCalledTimes(2)`, with `toHaveBeenNthCalledWith` asserting the first dial's `Authorization: 'Bearer stale'` and the retry's `'Bearer fresh'` — the per-origin fresh-pin law in `LiveTvManager.ts` `issue()` (S-data-22). Mutation-checked: hoisting `await buildRequestHeaders(...)` out of `issue()` to reuse across dials reddens the call count AND the `'Bearer fresh'` pin, so the leg cannot go silently green on a header-caching regression. Test-only; no shipped code touched, and the suite total is unchanged because the existing leg was strengthened, not a case added.
- Gates: `npm test` green, `npm run lint` (0 errors, the 6 pre-existing warnings only) and `npm run typecheck` clean.

### Docs — Prose-consistency cluster + CONTRIBUTING.md (mobile-once-051, mobile-once-054, mobile-once-055, mobile-once-056, mobile-once-057) (phlix-mobile-client__once::S-monce-019) — 2026-12-24

- Five doc findings in one pass. `docs/PRIVACY.md` said the device id is "NOT a hardware serial, ANDID, or fingerprint" — a mangled acronym in the text store reviewers transcribe — now reads "an advertising ID (AAID)". The README background-audio blockquote, a five-clause riddle with a dangling "whose" and three PiP spellings, is rewritten as three short sentences that introduce "picture-in-picture (PiP)" once and keep that spelling. Six consistency pairs normalized: "does not speak Jellyfin or Emby APIs" gains its article; README "out-ranks" and "re-publish" become "outranks"/"republish" to match AGENTS.md and the §CI/CD usage; the Troubleshooting section's mid-sentence lowercase "https"/"http" are uppercased to match "dials HTTPS"; the two stray "Hub relay" senses follow the doc's ten-to-one lowercase "hub relay". The seven-line retired-badge rationale comment that split the badge block moved into the §CI/CD Build Android paragraph it explains. DEVELOPER.md nits: the `src/stubs/` phantom-directory argument is dropped (the positive assertion stands), the bare `xcodebuild clean` step folds into the workspace/scheme form it needs, and the over-broad "all base64url <-> binary conversion happens natively" claim takes README's honest split phrasing (iOS native; Android none). CONTRIBUTING.md added as the human entry point: PR/CI duties, commit-subject law, the CHANGELOG prepend duty, and the version-bump duties, pointing at AGENTS.md for ground rules; the README Documentation table carries the new row. Docs-only; no code touched.

### Docs — Re-anchor drifted doc cites and fix build examples (mobile-once-042, mobile-once-043, mobile-once-044, mobile-once-045, mobile-once-049, mobile-once-050) (phlix-mobile-client__once::S-monce-018) — 2026-12-24

- Six doc-drift cures in one pass. The README Photos bullet claimed fixed "2-column"/"3-column" grids while `searchGridColumns` (`src/screens/search/searchScreenHelpers.ts`) is responsive — 2/3/4 by live window width, pinned by `photoGridColumns.test.ts` — so the prose now says responsive and names the seam. The store-review blockquote declared `UIBackgroundModes = [audio]` while `ios/PhlixMobile/Info.plist` ships `[audio, fetch]` with its honest fetch rationale: the sentence now carries both modes and the fetch clause. `docs/data-safety.md` cited `AndroidManifest.xml:11`/`:65` for permissions that live at :12/:78 — both cites are now attribute-named (`android.permission.POST_NOTIFICATIONS`, `android:usesCleartextTraffic` on `<application>`) so they cannot rot on the next line shift. `docs/signing.md` cites rotated to the live lines: `project.pbxproj:321,406` for the `CODE_SIGN_IDENTITY` pair and `android/app/build.gradle:119-141` for the debug-signing `release` block (two sites). The README's iOS build/run examples named "iPhone 15", a device the repo's own Xcode 16.1 floor does not ship, and used `run-ios --device` (which names a PHYSICAL device) to pick a simulator: the xcodebuild legs now use `iPhone 16` marked illustrative with an `xcrun simctl list devices available` note, and the run example uses `--simulator "iPhone 16"` with the `--device`-means-physical distinction spelled out. CI prose said "ruby/setup-ruby 3.3", which reads as a nonexistent action version — it now reads `ruby/setup-ruby@v1.346.0` pinning Ruby 3.3 with `bundler-cache`, matching the SHA-pinned ref in `build-ios.yml`. Docs-only; no code touched.

### Docs — README/DEVELOPER player, language and subtitle copy truth (mobile-once-012, mobile-once-017, mobile-once-020) (phlix-mobile-client__once::S-monce-012) — 2026-12-24

- The STORE-ONLY negation was dead copy: S-mobile-once-36 landed the Settings **Audio language** / **Subtitle language** picker rows that write the whitelisted `preferred_audio_language` / `preferred_subtitle_language` keys through `GET/PUT /users/me/settings` (`SettingsScreen.tsx` `applyLanguageSetting`: optimistic mirror, single-key PUT, revert + Alert on rejection; server pulled back as authority on (re)login), but `DEVELOPER.md` still called the prefs "STORE-ONLY, not yet exposed … no Settings screen exposes them" and pinned `setDefaultSubtitleLanguage`/`setDefaultAudioLanguage` as "no UI caller today" — rewritten to the account-persisted mirror truth, with the honest residual disclosed: no playback code consumes the values as a default-track selector yet, and the subtitle **appearance** rows stay device-local by design (the settings wire carries no appearance keys). The README's blanket "subtitle track selection (applied to the playing video immediately)" was platform-split truth: Android re-prepares with the signed WebVTT sidecar and renders immediately (`PhlixPlayerView.kt` `setSubtitleUrl`), while iOS stores the pick and applies it only where a legible group exists — the server's usual external sidecars ride the disclosed open `TODO(E3-native)` seam (`PhlixPlayerView.swift`). The player bullets now describe the shipped gesture HUD (vertical drag, **left half brightness / right half volume**, `swipeChannel` in `src/utils/doubleTapSeek.ts`, both arms native since S-mobile-once-55b), the **aspect ratio** picker (Fit/Fill/Stretch, live for the session) and subtitle appearance (Settings-persisted, Android-rendered), and the old "Volume follows the system hardware volume (there is no in-app slider)" line — true of a slider, not of the gesture arm — is replaced by the gesture copy. The in-player menu scope is kept honest: picks there are per-title session state, never sent to the account; the account knobs are the Settings rows. Docs-only; no code touched.

### Fixed — Honest rpId matching: bounded suffix depth, truthful name (mobile-native-028) (phlix-mobile-client__native::S-mnative-026) — 2026-12-24

- All three rpId gates (JS `WebAuthnService.ts`, iOS `PhlixWebAuthn.swift`, Android `PhlixWebAuthnModule.kt`) documented their matcher as "the registrable-domain test" while it was really an UNBOUNDED suffix check: any host ending in `.` + rpId passed, so a bare-TLD rpId (`app` while dialed `phlix.app`, or `cc` riding every `*.cc` host) and a two-label suffix (`a.b.phlix.is.cc` under rpId `phlix.is.cc`) were let through. The cure enforces the bound the name always promised: equality still passes (including a single-label host by exact match), a single-label rpId NEVER takes the suffix arm, and the host part above the rpId must be exactly one label (non-empty, no dot). No public-suffix table ships in this client, so the lanes no longer claim a registrable-domain test — the helper is renamed `rpIdIsHostOrOneLabelSuffix` on every gate and the docblocks say what it actually does, with the CredentialManager internal enforcement noted on the Android lane (the provider enforces its own rules underneath, but only once the sheet exists, so the fail-closed pre-flight stays here).
- Tests: `WebAuthnService.test.ts` gains the S-mnative-026 battery (bare-TLD suffix ride refused, two-label depth refused, single-label equality still accepted) and the old "registrable-domain" case is renamed to what it proves; the Swift/Kotlin halves ride as the source-shape pin battery `src/__tests__/sMnative026RpIdSuffix.gate.test.ts` (S-mnative-013/024 precedent — no CI-executable Swift/Kotlin harness in this venue), pinning the honest name, the bare-TLD guard, the depth bound and the refusal routing on all three gates. `src/native/types.ts` docblock de-overclaimed.
- Gates: `npm test` green (see the run log), `npm run lint` and `npm run typecheck` clean.

### Fixed — Notification press handlers navigate; the download notification names its item (mobile-native-026) (phlix-mobile-client__native::S-mnative-024) — 2026-12-24

- The four foreground press arms in `src/services/NotificationService.ts` (`handleLibraryUpdate`/`handleNewContent`/`handleSyncComplete`/`handleDownloadComplete`) were console.log-only — tapping any notification did nothing visible. Each now dispatches a `NAVIGATE` action at the shared `navigationRef` (the S298 hub-relay seam) aimed at routes the linking table already maps: library_update → Library tab, new_content → Home tab (where the Recently Added rail lives), sync_complete → Downloads tab, and download_complete → the item's MediaDetail via the `itemId` the wired producer (`DownloadService.handleNativeComplete`) already stamps into `data`; an id-less completion frame falls back honestly to the Downloads list. The ref is required LAZILY inside the press arm (the S-native-22 import-inert law, the useAuthStore lazy-require precedent) and the actions are hand-built in the CommonActions shape, so no runtime `@react-navigation` import joins the service graph; the M-MOBILE-85 event-only logging law is unchanged.
- `PhlixDownloadWorker.kt`: the foreground notification's title was the fixed literal "Downloading" with the bare filename as text — a shade full of concurrent downloads could not be told apart and the frame never moved. One shared builder (`buildNotification`) now titles the frame with the download's file name (the localPath tail — the worker knows the path, never the server item row) and carries an honest percent (clamped 0..100; an unknown total stays numberless), seeded from the persisted resume offset + total hint for the promotion AND the SystemForegroundService restore path, and re-presented from the live byte count inside the S-mnative-013 dual-watermark arm only (≤~4/s per task, same stable NOTIFICATION_ID, fail-soft try/catch like the promotion itself).
- Tests: `NotificationService.test.ts` gains the S-mnative-024 press battery (each type's exact NAVIGATE payload, the id-less fallback, DISMISSED/unknown-type dispatch nothing, the not-ready door, and a four-arms census so no log-only stub can return); the Kotlin half rides as the source-shape pin battery `src/__tests__/sMnative024WorkerNotification.gate.test.ts` (S-mnative-013/033 precedent — no CI-executable Kotlin harness in this venue).
- Gates: `npm test` green (see the run log), `npm run lint` and `npm run typecheck` clean.

### Fixed — Android PiP expand-to-fullscreen no longer pauses playback (mobile-native-008) (phlix-mobile-client__native::S-mnative-008) — 2026-12-24

- `MainActivity.onPictureInPictureModeChanged` forwarded EVERY false edge to the owning player view as "the user closed the window" — but tapping the expand arrow fires the same false edge, so expanding to fullscreen paused playback that should have carried on in the bigger surface. The false edge is now only an ARM signal; the verdict is rendered from the activity's own posture: `onResume` (with no `onStop` in between) settles it as expansion — no pause, weak owner dropped so no stale dismissal hook survives; `onStop` (the task moved, `onUserLeaveHint` paired as belt evidence per the acceptance) settles it as dismissal — the view is told and pauses, keeping the M14 posture (no audio bed behind a closed app). `onPause` clears the resumed flag, since entering PiP pauses without stopping: a posture flag that survived the floating session would have read every ✕ dismissal as an expansion (the mirror bug, pinned). The :76-81 docblock that equated false with dismissal is rewritten to the real rule.
- Kotlin has no CI-executable harness in this venue (no test source set, no robolectric dependency — same E3-native UNTESTED disclosure the file's header carries), so the law rides as a source-shape pin battery plus a faithful JS replica of the exit state machine in `src/__tests__/sMnative008PipExit.gate.test.ts` (S-mnative-013/027/033 precedent): every replica transition mirrors a pinned Kotlin statement, and the simulation runs both edges in both callback orderings plus the dangling-arm, double-signal, Home-while-floating, failed-entry and stale-owner cases.
- Gates: `npm test` green (see the run log), `npm run lint` and `npm run typecheck` clean.

### Fixed — The REST playback-state mapper speaks the library union and floors its position (mobile-data-036) (phlix-mobile-client__data::S-mdata-032) — 2026-12-24

- `SyncPlayManager.ts` carried a second, 3-member playback union (`'playing' | 'paused' | 'stopped'`) and its own hand-rolled narrowing in `mapPlaybackState()`, so a member who joined a group over REST saw `buffering` — a REAL server-sent SPEC §4 state — erased to `stopped`, while the WS lane has spoken the full 4-member set ever since MW-011. The DTO now types the field as `@phlix/syncplay`'s `PlaybackState` and the mapper calls the MW-011 whitelist: one parse, one truth, and the rogue-value fallback (review M-MOBILE-26/54) comes with it for free instead of being re-implemented per leg. To share the parse the whitelist moved to the pure boundary module `syncplay/wireUnits.ts` (which already names `mapPlaybackState` as a co-consumer of the unit decoders) and is re-exported from `SyncPlayService.ts`, so the service's surface is unchanged — importing the service itself from the REST leg would have dragged its module-load store wiring (hubStore → client's `setRestBaseAuthority`) into every `jest.mock('./api/client')` suite.
- The same mapper decoded the wire's millisecond anchor without the floor every service-side decode applies, so a negative `playback_position` reached consumers as a negative playhead. It is now `Math.max(0, wireMsToSeconds(...))`, matching `bridgeGroupState`/`bridgeCommand`/`handlePlaybackSync` (M-MOBILE-27 law).
- Two pins added to `src/__tests__/syncplay/SyncPlayManager.join.test.ts`: `'buffering'` round-trips through the REST join (with its 12 300 ms → 12.3 s unit check, so a double decode reddens too), and a −42 500 ms wire position clamps to 0 s; a belt pin keeps the rogue-state → `stopped` degradation.
- Gates: `npm test` green (see the run log), `npm run lint` and `npm run typecheck` clean.

### Fixed — Admin row actions speak WHO they act on (mobile-ui-058) (phlix-mobile-client__ui::S-mui-043) — 2026-12-24

- The three admin row surfaces — backups, plugins, users — shipped every row action as a bare verb: VoiceOver read "Delete, button" on a list of backups with no way to tell WHICH one the confirmation would destroy, and "Uninstall"/"Reject" alike. Every row pressable now carries a contextual `accessibilityLabel` that interpolates the row identity (`Delete backup ${label||id}`, `Uninstall plugin ${name}`, `Delete user ${username}`, and the non-destructive siblings — Restore, Upload to S3, Settings, Approve, Disable, Set/Unset admin, Edit, Reset password — likewise) plus `accessibilityRole="button"`; the plugin enable `Switch` gained `Enable plugin ${name}`. The screens' remaining fixed-chrome pressables (create/add buttons, modal close overlays, save/cancel) got static contextual labels too.
- The acceptance census ships as `src/__tests__/screens/adminRowA11yCensus.test.ts`: across `src/screens/admin/` plus the root-level `AdminUsersScreen.tsx` (the seat names it under `admin/`; on disk it predates the folder), it pins that every danger-styled destructive site sits inside a labelled pressable, that per-file `accessibilityLabel` counts never fall below destructive counts, that labels are unique per file and interpolate row identity, and that every labelled pressable declares the button role. Census non-vacuity is pinned at 5 destructive sites.
- Gates: `npm test` green (227 suites, 3430 passed, 1 skipped — baseline 226 + the new census), `npm run lint` 0 errors (6 pre-existing warnings in untouched files), `npm run typecheck` clean.

### Fixed — S-mui-041 round 2: the + button stacks, the ⤓ arm closes, the room row speaks its facts, and the pins the last entry claimed now exist (mobile-ui-054) (phlix-mobile-client__ui::S-mui-041) — 2026-12-24

- The r1 review of S-mui-041 found three majors and two minors that the landing commit shipped with. This round cures all five and corrects the record below.
- **[major] "+ Schedule" stacked on two lines.** The landing commit split one Text into two *sibling* Texts inside the TouchableOpacity, but `styles.createButton` had no `flexDirection`, and React Native's default is column — so the `+` and "Schedule" rendered as two block lines. Jest has no layout engine, so the green suite never saw it. Fixed by declaring `flexDirection: 'row', alignItems: 'center'` on `createButton`; `decorativeGlyphSourcePins.test.ts` regexes the style so a refactor that drops the row direction reddens a gate.
- **[major] The ⤓ acceptance arm was unmet and undisclosed.** The seat names `👑/⚠️/▶/⤓/+`; the diff marked everything but ⤓, because the finding mis-cited it to `DownloadsScreen.tsx:2118` (a 338-line file with no ⤓). The only ⤓ in `src` is `PlayerScreen.tsx`'s E4 offline badge, still unmarked. Fixed by hiding the glyph as a presentation-marked nested child (the PasskeysScreen idiom) so "Offline" stays spoken; a comment-stripped repo census pins that ⤓ now appears exactly once and is marked. Editing `PlayerScreen.tsx` is a seat-external file (owned by S-mui-006/007/025/026/029/039), so the r1 review's own note that the gap "should have been surfaced for an owner row instead of silently omitted" is honored here — the defect is cured and the census guards it.
- **[major] The landing record claimed render-tree pins that did not exist.** The prior entry and commit body both state "verified by render-tree pins on the label/role attributes" — no such test existed at landing (the commit touched zero test files). This round adds them: `decorativeGlyphA11y.test.tsx` (real component bodies against a slot-backed hook host, the wholeCardA11y idiom) and `decorativeGlyphSourcePins.test.ts` (structural pins for the module-private row components). The claim is now true of this tree; the prior entry stays verbatim per the changelog's history law, corrected by this one.
- **[minor] Sibling decoration glyphs left unmarked in DownloadsScreen.** The commit marked the two ▶️ because "their buttons already carry `accessibilityLabel`" — the identical condition held for ⏸️/🔄/✕/🗑️ four lines away and was skipped. All six `actionBtnText` glyphs now carry `accessibilityRole="presentation"`; the pin asserts the count and that each button keeps its own label.
- **[minor] The room-row label suppressed the meta line it complemented.** `accessibilityLabel={`Join ${room.name}`}` on the row replaced the aggregated child text on iOS, so "N members • Host: X" dropped out of the announcement — the row gained a name and lost its facts. The label now folds them in: `` `Join ${room.name}, ${pluralize(room.memberCount, 'member')}, hosted by ${room.hostName}` ``, pinned two-sided.
- **[info] Crown color.** `memberCrown` now sets `color: colors.textPrimary` (it rode in `memberName`, which did). Near-nil impact for a colour emoji, kept for a non-emoji fallback.
- Gates: `npm test` green (see the run log), `npm run lint` and `npm run typecheck` clean.

### Fixed — Decorative glyphs go silent; the meaning stays in the words (mobile-ui-054) (phlix-mobile-client__ui::S-mui-041) — 2026-12-24

- Screen readers were announcing punctuation and emoji that duplicate a label sitting right beside them: VoiceOver read "crown" after a host member's name (the `Host:` line above already says it), "warning sign" before every `ErrorView` message, and "plus" aloud in front of "+ Schedule" / "+ Add a passkey". The 👑 crown and the ⚠️ warning now carry `accessibilityRole="presentation"`; the two leading `+` glyphs ride in a presentation-marked child so the buttons announce "Schedule" and "Add a passkey". The DownloadsScreen ▶️ play/resume glyphs — whose buttons already carry `accessibilityLabel` — are marked presentation likewise. The one glyph that carried meaning alone, the bare ▶ join affordance on the SyncPlay browse rows, gets a real label instead: the row is now `accessibilityRole="button"` with `accessibilityLabel={`Join ${room.name}`}`. VoiceOver smoke note: verified by render-tree pins on the label/role attributes; device pass pending.

### Changed — Navigation tests leave the src/__tests__ mirror; the rules doc now states the layout honestly (mobile-ui-047) (phlix-mobile-client__ui::S-mui-037) — 2026-12-24

- The finding was that `.claude/rules/testing.md` claimed tests live at `src/<dir>/__tests__/` while the navigation suites actually sat at `src/__tests__/navigation/` — the doc quietly lying, and the drift hurting discoverability. Fixed on both acceptance arms at once: the ten navigation files moved into the new `src/navigation/__tests__/` (imports, `jest.mock` targets, `__dirname` reads and header path comments re-anchored; repo-wide comment references in `src/navigation/linking.ts` follow), and the three `AdminLibrariesScreen.*` suites moved out of `src/screens/admin/__tests__/` to `src/screens/__tests__/`, beside the screen they test at `src/screens/AdminLibrariesScreen.tsx`. The rules doc gains a dated amendment naming the surviving `src/__tests__/<area>/` mirror dirs (screens, components, stores, syncplay, hub, utils) and the root-level gate suites as a recognized legacy convention for cross-module law pins — co-location stays authoritative for new tests — with the two retired mirrors recorded. Jest discovery is unchanged: same 224 suites before and after (`testMatch` collects any `__tests__` dir at any depth).

### Fixed — The PIN sheet drops a stale verification, and its field and error speak up (mobile-ui-046, mobile-ui-060) (phlix-mobile-client__ui::S-mui-036) — 2026-12-24

- `ProfilePinSheet` fired `onSubmit` (the server PIN verify) with no ownership check on the response: dismiss the sheet mid-verification and the late resolution still wrote — a stale "Wrong PIN." (or a stale success-clear) landing on the closed sheet or on the next opening's fresh state. The sheet now rides the S-ui-20 generation seam (`useSequencedLoader`): the visible-transition effect bumps the generation, and a submit whose token went stale drops every post-await write — failure text, success clear, and the spinner lower alike. The a11y half: the secure `TextInput` gains `accessibilityLabel="Enter profile PIN"` (a password field announces only "secure text field") and the inline error `Text` gains `accessibilityLiveRegion="polite"`, matching the LoginScreen precedent, so both the local validation message and the server failure are announced, not just painted. Gate: `src/components/ui/__tests__/ProfilePinSheet.test.tsx` pins the dismiss-mid-request stale failure never landing on the re-opened sheet, a stale success never wiping the re-opened digits, the live run's failure still painting (announced, spinner lowered), the local validation error on the live-region field, and the input's label.

### Fixed — A failed deep-link replay after sign-in speaks up once (mobile-ui-042) (phlix-mobile-client__ui::S-mui-032) — 2026-12-24

- M-MOBILE-67's park-and-replay gate drops a parked link that cannot resolve exactly as react-navigation drops it — honest failure, no phantom routes — but until now the drop was MUTE: a foreign-scheme or unmapped path drained after sign-in vanished and the viewer landed on Home with no signal the tap had been swallowed. `replayPendingDeepLink()` now returns a tri-state (`'replayed' | 'empty' | 'failed'`) instead of a boolean, and the drain effect raises the `'failed'` arm through a new root-level `DeepLinkNotice`: a one-time, non-blocking pill in refreshNotice vocabulary (polite live-region sentence "Couldn't open that link", no modal, no Retry — the link is gone and there is nothing to retry), auto-retiring after `DEEP_LINK_NOTICE_MS`. The copy and lifetime constants ship in `src/navigation/deepLinkGate.ts` beside the drop that produces them; the drop law itself is unchanged. Gate: `src/__tests__/navigation/deepLinkReplayNotice.test.tsx` pins both failed arms (foreign scheme, unmapped path) speaking exactly once with zero dispatches, the mapped path and the empty slot staying silent, the one-time auto-retire, and the non-blocking accessibility contract.

### Fixed — Skip cluster offsets from the MEASURED top bar, never the fixed 60 (mobile-ui-034) (phlix-mobile-client__ui::S-mui-026) — 2026-12-24

- MOB-29 moved the Skip Intro/Outro pills onto the live insets but left the crown at `insets.top + 60` — a hardcoded one-row assumption (8 crown + 44 bar + 8 gap) the M-MOBILE-14 degradation law breaks: when the right cluster wraps, the bar grows downward a second 44pt row and the pills landed ON the chrome. The top bar now reports its height via `onLayout` (new `topBarHeight` state + `handleTopBarLayout` in `src/screens/PlayerScreen.tsx`) and the cluster's inline `top` becomes `measured + 8`; the reported height already carries the bar's own `paddingTop: insets.top + 8`, so a single-row bar reproduces the old geometry pixel-identically while a wrapped bar pushes the cluster clear. Pre-layout the old `insets.top + 60` stands as the fallback. Gate: the M-MOBILE-14 describe in `src/screens/__tests__/PlayerScreen.test.tsx` feeds a two-row wrap measurement (96) through the bar's real `onLayout` handler and asserts the cluster lands at 104 — below the chrome, above the old 60 that sat under it — then feeds a one-row 52 and asserts it returns to 60.

### Fixed — LoginScreen renders the auth-expiry copy the store's error slot carries (mobile-ui-002) (phlix-mobile-client__ui::S-mui-002) — 2026-12-24

- The auth store's `error` slot was write-only prose: the M3 `onAuthInvalidated` rail and `checkAuth`'s catch arm both fill it, and the store's own comment calls it "the error slot the sign-in screen renders" — but no screen ever read it, so a session the refresh flow proved dead dropped the viewer onto a silent sign-in form with no reason and no copy. `LoginScreen` now selects `useAuthStore((s) => s.error)` into the banner and consumes the slot ONE-SHOT on mount (crossing the mount boundary is the slot's job — the auth gate lands here with the error already set — and once the screen has taken it the slot clears, so a later remount cannot resurrect a stale post-mortem notice); a local form error outranks the slot while it is on screen. New gate `src/screens/__tests__/loginScreen.authExpiry.gate.test.tsx` drives the REAL chain rather than a mocked reaction — the `client.test.ts` axios venue, so a revoking 4xx on the refresh leg fires the module-private `notifyAuthInvalidated()` in `src/api/client.ts`, which runs the real store rail — and pins the rendered `'Your session expired. Please sign in again.'` copy, the one-shot consumption, live arrival while mounted, no resurrection on remount, and local-over-store precedence (4 convictions proven red on the pre-cure screen). `loginScreen.submit.test.tsx`'s store seam gains the `error` slot plus the `setState` door the mount effect uses; the store docblock premise at `useAuthStore.ts:286-287` is now true.

### Added — Release iOS legs build and ship JS source maps beside the dSYMs (mobile-once-059) (phlix-mobile-client__once::S-monce-042) — 2026-12-24

- A release JS crash arrived as Hermes bytecode offsets with nothing to decode them: neither `xcodebuild` leg set a source-map knob, so `react-native-xcode.sh` never passed `--sourcemap-output` to Metro nor `-output-source-map` to `hermesc`, and the composed map never existed — triage meant hand-matching offsets against the minified bundle. Both Release legs now set `SOURCEMAP_FILE` (the name this RN 0.88 script actually reads; the finding's `SOURCE_MAP_FILE` is the retired pre-0.64 spelling — the workflow header records the rename) to a distinct absolute path per leg, so the embedded simulator and arm64-device bundles each get their own bytecode→original-JS map; the `ios-build-release` upload gains both `.map` entries, the per-slice existence check refuses a missing map the same way it refuses a dropped dSYM (the whole-list-only refusal class once-49 r1 I-1 documented), and the two files are gitignored next to `ios/main.jsbundle.js` so a local release build leaves no stray payload. `src/__tests__/iosDsymPaths.gate.test.ts` rotates its ordered path-list pin to the five-entry set and gains an arm binding each uploaded `.map` to a `SOURCEMAP_FILE` some leg emits (census-pinned at 2, Debug leg convicted if it ever grows one). The Debug leg stays map-free by design — it ships no minified/bytecode payload; `README.md` §CI/CD now states what the maps buy.

### Fix — gradle configuration phase now enforces the versionCode band/ceiling guard (mobile-once-048) (phlix-mobile-client__once::S-monce-040) — 2026-12-24

- The identity guard for the `major*1000000 + minor*1000 + patch` packing lived only in the jest twin, so a hand-run `./gradlew` configured happily on an out-of-band `package.json` version: a minor/patch of 1000+ silently aliases another version's stamp (`1.0.1000` and `1.1.0` both pack to 1001000) and a code past `Int32.MAX_VALUE` wraps backwards — either way the rolling-`latest` sideload artifact breaks Android's install-over upgrade check. `android/app/build.gradle` now throws a `GradleException` at configuration time on the same three shapes the twin refuses (non-`X.Y.Z` core, minor/patch outside the 0..999 band, derived code beyond the 2147483647 ceiling), with the band/ceiling constants shared with the jest side and long arithmetic on the products so an overflowing stamp is caught rather than wrapped; the recorded one-line gradle follow-up in `src/__tests__/versionSync.test.ts` is deleted and its doc-comment now states both gates carry the guard.

### Docs — Android manual signing rewritten to align-then-sign with apksigner (mobile-once-035) (phlix-mobile-client__once::S-monce-034) — 2026-12-24

- The manual signing runbook in `docs/signing.md` shipped the jarsigner-then-zipalign order, which yields a **v1-only APK**: `jarsigner -verify` reads it green, but Android 11+ refuses to install a v1-only APK at this app's `targetSdkVersion 36`, so the documented recipe produced un-installable releases. The steps now run `zipalign -p -f 4` → `apksigner sign` → `apksigner verify --print-certs`, with prose naming why alignment must precede signing (zipalign shifts entry offsets and breaks the whole-file v2/v3 block) and why v2+ is install-gating; the `keytool` key-generation example switches from `-storetype JKS` to PKCS12 (`.p12`, key protected by the keystore password — no separate key password), and the stale "Single JAR signature" Known-Issues row now points at the new flow instead of jarsigner flags. Docs-only; no code touched.

### Docs — Quick Connect and the Appearance card documented; orphaned docs linked (mobile-once-018, mobile-once-019) (phlix-mobile-client__once::S-monce-016) — 2026-12-24

- Two shipped features were invisible in the README and four committed docs were orphaned. Cures, all in `README.md`: a **Quick Connect** bullet in the user-features list after the SyncPlay bullet — the TV's 6-letter code shown on the login screen's entry affordance, the sign-in-then-park flow, the confusable-free alphabet (`QC_CODE_RE` in `src/screens/QuickConnectScreen.tsx`: A C D E F G H J K M N P Q R T V W X Y — no I, L, O, S, U, B, Z), the local shape-gate, the session-is-the-approval-authority law, and the honest spent-pairing notices (approved/denied/expired never re-offer Approve); the Settings card list gains the **Appearance** card in its real position between Playback and Downloads (`SettingsScreen.tsx` section order) with a Theme-row summary pointing at `docs/themes.md`; and the Documentation table gains the four rows it never listed — `docs/themes.md`, `docs/data-safety.md`, `docs/PRIVACY.md` (DRAFT status named in the row itself, per the M34 owner gate) and `CLAUDE.md` (the condensed agent-context regeneration). Docs-only; no code touched.

### Docs — manager/screen counts rotated and the architecture inventory completed (mobile-once-015, mobile-once-016, mobile-once-052) (phlix-mobile-client__once::S-monce-015) — 2026-12-24

- The doc inventory had drifted behind the tree the same way MW-003's four-row table once did: `AGENTS.md` still said **17** `*Manager.ts` modules while `ls src/api/*Manager.ts` answers **18** (`ThemeManager.ts` landed with S-mobile-once-38 and no count was rotated), and both files still claimed "27 root screens plus 6 admin: 33 total" while the census is **29** non-admin root `*Screen.tsx` plus **9** in `screens/admin/` (38 on that split) plus the **3** root-level `Admin*Screen.tsx` that predate the folder — **41** files, all 41 registered in `RootNavigator.tsx` (verified: the registered set and the on-disk set are identical). Cures: `AGENTS.md` counts rotated to 18/29+9 with the `ls` re-count pointer and a RootNavigator authority pointer; the DEVELOPER.md "API Managers" section says eighteen, gains the missing `ThemeManager` row (the `GET /themes` gallery, the whitelisted `theme` settings round-trip, `applyEffectiveTheme()`'s silent degrade), and its stale "static-method class" claim is fixed to what every manager actually is (async-method class exported as a singleton instance); the Screen Components section now enumerates the five root screens it never listed (`AboutScreen`, `AcceptInviteScreen`, `QuickConnectScreen`, `RequestsScreen`, `SharedWithMeScreen`) and all nine `admin/` screens (it stopped at six, missing `AdminHealth`, `AdminStreams`, `AdminTasks`); the architecture tree, layer table and Project Structure Summary gain the two directories they never listed (`src/i18n/`, `src/theme/`), and the syncplay module list gains `frameLimits.ts`, `HubRelayConsumer.ts`, `SyncPlayTransport.ts`, `wireUnits.ts` in both files. Docs-only; no code touched.

### Fixed — Android WebAuthn cancellation settles the promise (mobile-native-029) (phlix-mobile-client__native::S-mnative-027) — 2026-12-24

- Both ceremony legs caught `CancellationException` and ONLY rethrew — the RN promise was left pending forever, so a bridge cancelled mid-ceremony (or torn down with the reactContext via `invalidate()`) stranded the caller on the 180 s `WebAuthnService` backstop with a spinner instead of an answer. Worse, the scope's parent was a plain `Job()`: one failed/cancelled ceremony propagated to it and cancelled every SIBLING ceremony's coroutine too, and a coroutine killed that way never reaches its own catch — so a second promise stranded silently. The cure, per the acceptance: `ceremonyJob` becomes a `SupervisorJob` (one ceremony's end is its own business; `invalidate()` still cancels the parent, which reaches every child); `invalidate()` flips a `hostDestroyed` AtomicBoolean BEFORE `ceremonyJob.cancel()` so the unwinding legs name the honest cause; and each `CancellationException` arm now rejects `'host_destroyed'` (teardown) or `'cancelled'` (ceremony cancelled while the host lives) BEFORE rethrowing — structured cancellation is kept, only the stranding is cured. Every settle inside the coroutines rides a new `SettleOnce` double-settle guard (AtomicBoolean CAS + runCatching, so a reject racing an already-landed resolve can never throw from inside the catch and mask the cancellation). New gate `src/__tests__/sMnative027WebAuthnCancel.gate.test.ts`: Kotlin lanes are UNTESTED-in-CI (no device/Android SDK), so legs (1)-(5) are source-shape pins per the S-native-09 recorded cure (supervised scope, arm-before-cancel ordering, settle-before-rethrow on both legs, guard-is-the-only-settle-path), and legs (6) prove the JS law with fake timers — a bridge `cancelled`/`host_destroyed` rejection settles `registerPasskey`/`loginWithPasskey` with zero timer advance and leaves no live deadline timer, well before the 180 s backstop.

### Fixed — deep-link intents pinned per route on both platforms (mobile-native-023) (phlix-mobile-client__native::S-mnative-021) — 2026-12-24

- The `phlix://` scheme was registered SCHEME-WIDE: one AndroidManifest `<data android:scheme="phlix"/>` filter on the exported MainActivity and iOS `CFBundleURLSchemes` — so any installed app (or any web page on iOS) could fire ANY `phlix://` route and launch the activity, with the react-navigation drop as the only line of defense. Cure: the linking.ts route set is now mirrored into `PHLIX_DEEP_LINK_INTENTS`, derived from `PHLIX_LINKING_CONFIG` by a flatten (a new linked route joins the table in the same commit), and each row maps to its Android pair — first path segment as `android:host`, the param slot as the documented `+` wildcard in `android:pathPattern`; param-free routes pin host ONLY, because a bare-host custom-scheme URI carries an EMPTY path and no anchored pathPattern matches one (pinning `/` would have killed `phlix://favorites`). The manifest carries exactly ONE VIEW filter per row — inside a single filter the `<data>` attributes merge into independent per-attribute sets, so host and path cannot be paired there — and the scheme-wide element is gone. iOS cannot express host restrictions in the plist (platform design, disclosed in the Info.plist note), so the mirrored table is enforced in JS at the intake seam: `deepLinkGate.ts` (both park arms and the replay leg) now refuses any `phlix://` URL whose (host, path) is not a table row — the JS law is deliberately STRICTER than Android's coarsest host-only filter (`phlix://livetv/other` drops even though the platform filter would launch), and it doubles as the second line of defense behind the pinned filters. New gate `src/__tests__/navigation/deepLinkIntents.gate.test.ts` pins row-for-row manifest↔table equality, the dead scheme-wide element, the one-filter-per-row pairing law, acceptance of a sample URL for every row, rejection of the finding's named foreign route (`phlix://whatever`) plus the param-less spelling (`phlix://media`), the gate's never-park-never-forward drop of foreign URLs, and the iOS disclosure pointer; the linking.test.ts manifest pin moved from the bare scheme element to a host+pinned-pattern shape.

### Fixed — biometric status reads an unprotected armed flag, never the OS slot (mobile-native-022) (phlix-mobile-client__native::S-mnative-020) — 2026-12-24

- `isBiometricEnabled()` answered gate STATUS by calling `getGenericPassword` on the `BIOMETRY_ANY`-protected marker slot, and `SettingsScreen` calls it from its mount effect — so merely OPENING Settings raised a Face ID / fingerprint sheet the user never asked for, and a cancelled prompt left the switch showing a gate that was still armed. The status now rides its own unprotected AsyncStorage flag (`phlix_biometric_armed`, the `phlix_`-prefixed non-secret family): `enableBiometric()` writes the protected marker first and lands the flag only after that write settles (a refused arm strands nothing), `disableBiometric()` clears the flag BEFORE wiping the marker, and `isBiometricEnabled()` reads the flag alone — never the keychain. The one-way ordering means the mirror can only ever lag toward `false` (a real gate shown off, which the next toggle-on repairs) and can never claim a gate the OS would not enforce. The protected read stays exactly where it belongs: `authenticateWithBiometric()`, the explicit cold-start action, and `useAuthStore.checkAuth` are untouched, so the gate itself still gates. Tests: the `isBiometricEnabled` block now pins zero-keychain-traffic status, the flag-is-the-source lag case, and the clear-before-wipe ordering by failure injection (a throwing disarm leaves the flag off); `enableBiometric` pins the write-after-arm ordering.

### Fixed — brightness override restored on teardown, both platforms (mobile-native-010) (phlix-mobile-client__native::S-mnative-010) — 2026-12-24

- S-mobile-once-55b landed the brightness GESTURE but no undo: iOS `setBrightness` wrote `UIScreen.main.brightness` — a SYSTEM-WIDE value — and nothing ever put it back, so a viewer who swiped the left edge dim and then closed the player left the whole device dim until they found Settings; Android wrote a window-scoped `screenBrightness` and never cleared it, so a recycled Activity window kept the stale override. This step lands the restoration law per the acceptance: the FIRST override snapshots the current value, and teardown restores. iOS captures `UIScreen.main.brightness` into an Optional slot only while it is nil (a later swipe must not snapshot the dimmed value it is about to write) and restores that snapshot in `teardown()` — the same terminal entry point `removeFromSuperview()` and `deinit` both already route through — nil-ing the slot BEFORE the write so the drop-hook-then-deinit double call restores exactly once and a recycled view snapshots afresh. Android's arm is window-scoped, so its honest undo is not a captured value but the inherit sentinel: a landed `setBrightness` write marks `brightnessOverrideActive`, and `restoreBrightness()` clears `screenBrightness` to `WindowManager.BRIGHTNESS_OVERRIDE_NONE` (-1) — fail-soft when this view never overrode (a window attribute the Activity itself wrote is never stomped), called from BOTH terminal edges (`onDropViewInstance` and `onDetachedFromWindow`) and deliberately NOT from `releasePlayer()`, mirroring the iOS law that `cleanup()` is per-load while `teardown()` is terminal — a mid-session src swap keeps the viewer's gesture. The scope divergence (iOS restores a captured value because the system lever has no inherit sentinel; Android clears to inherit) is the same disclosed one as the write side. New source-shape pin battery `src/__tests__/sMnative010BrightnessRestore.gate.test.ts` (6 legs; Swift/Kotlin are UNTESTED-in-CI here, so the law rides as source-shape pins per the S-native-09 recorded cure); mutation self-proofs: stripping the iOS teardown call reddens exactly (3), deleting the Android restore calls reddens exactly (6), stripping the iOS snapshot capture reddens exactly (1), and deleting the Android active-mark reddens exactly (4) — each with zero collateral, files restored md5-verified.

### Fixed — iOS download start/adopt/resume legs carry an http(s) scheme gate (mobile-native-003) (phlix-mobile-client__native::S-mnative-003) — 2026-12-24

- Android refuses a non-http(s) download URL with the `toHttpUrlOrNull` double-gate BEFORE any work is scheduled, but the iOS `PhlixDownloader` only checked `URL(string:)` parsability — and Foundation parses (and happily streams) `file://` and other custom schemes. An exploited or supply-chained JS layer could therefore read anywhere in the sandbox through the downloader and have the body moved onto a contained documents path: containment (native-036) guards the WRITE side, never the READ side. The scheme gate now mirrors Android at all three legs: `startDownloadOnQueue` refuses a non-http(s) URL before any task is created (same rollback shape as the parse arm — registration, map and ledger settle before the kError, message aligned with Android's "not a valid http(s) URL"); `rebuildTaskMaps` re-audits adopted tasks on relaunch — the ORIGINAL request's scheme AND the stored destination's containment must both pass, so a `file://` ledger row persisted by a pre-gate build is never adopted; and the resume token carries the scheme that minted it (`ResumeToken.isHTTP`, captured from `task.originalRequest?.url` at pause), which BOTH token consumers audit — the startDownload consistency check refuses a non-http token alongside path/offset mismatch, and `resumeDownload` refuses one before honoring it, settling destination + ledger first per the S-native-10b honest-failure law. New source-shape pin battery `src/__tests__/sMnative003SchemeGate.gate.test.ts` (6 legs; native lanes are UNTESTED-in-CI here, so the law rides as source-shape pins per the S-native-09 recorded cure); mutation self-proofs: stripping the start gate reddens exactly (2)+(3), deleting the resume audit and the adoption scheme guard reddens exactly (5)+(6) — each with zero collateral, file restored md5-verified.

### Fixed — auth marker key namespaced with legacy-read arm (mobile-data-039) (phlix-mobile-client__data::S-mdata-015) — 2026-12-24

- The authenticated-boot marker — the commit point S-data-11's crash-residue sweep and S-data-26's snapshot gate both trust — was the last un-prefixed AsyncStorage write in `src/api`: bare `user`, the one name any other module (or any foreign writer in the same sandbox) could squat on and thereby masquerade as a live session to `getCurrentUser()`. It moves to `phlix_auth_user` (the `phlix_` prefix law AGENTS.md states for every other key), with a one-shot legacy arm on the boot read: the first `getCurrentUser()` of a process looks at bare `user` exactly once, migrates-then-deletes (namespaced write lands FIRST, then the sweep — never-orphan per SecureStorage's `migrateSlot`, and a squat arriving after a resident marker is swept unread rather than buried), and logs the move per the downloadStore v1→v2 exemplar. After that single look the latch caches only the FACT of the look — never the value, SecureStorage's `migratedOnce` shape — so every marker read goes back to storage: a planted `user` blob is inert bytes (the read answers the absent arm and sweeps the vault instead of booting off it), and a logout's wipe can never be answered from a cached pre-logout marker. The move also carries migrateSlot's epoch guard: a login or logout committing while the migration is mid-read aborts the stale write rather than stomping the fresh state it raced. `saveCredentials` sweeps the legacy key on every commit and `logout()` wipes both names together, so a signed-out device can never strand a ghost marker. Both boot paths are pinned in `src/api/__tests__/AuthManager.test.ts` (fresh, legacy, post-latch foreign write, squat-over-resident, dual sweep); the DEVELOPER.md key table now names `phlix_auth_user` and drops the "one live key without the prefix" claim.

### Fixed — hub-session expiry re-anchors to elapsed monotonic time, not the wall clock (mobile-data-032) (phlix-mobile-client__data::S-mdata-006) — 2026-12-24

- `HubAuthService.parseSession` baked `expiresAt = Date.now()/1000 + expires_in` into the session and both verdict sites (`hubStore.hubSessionAccessLapsed`, the boot revive arm) re-read `Date.now()` against it, so local trust was a pure function of a clock the user owns: a FORWARD jump expired a live session early (forced re-auth, and the revive leg re-ran the MOB-31 cleartext gate), a BACKWARD jump extended trust past the real server expiry and the device rode a dead bearer until the 401 heal caught it. The session now carries its own anchor pair — `issuedAt` plus the `performance.now()` reading (Hermes' monotonic clock) taken in the same frame — and every verdict runs through the new shared `hubSessionIsExpired`, which measures the TTL's passage as elapsed monotonic time. The pair prefers the hub's SERVER-issued window (`claims.iat`/`claims.exp`, always on the wire per phlix-hub `AuthController::tokenResponse` → shared `JwtClaims::toPayload()`), all-or-nothing: a half-window would put the deadline and its start on different clocks — the skew hazard the cure exists to remove — so it is refused and both fields anchor locally. Boot RE-ANCHORS a restored session (the sanitized blob carries no anchor; a persisted monotonic value is process uptime and meaningless across a restart), and a pre-cure blob without the pair keeps the old wall-clock verdict until that re-anchor stamps it. Tests freeze the monotonic anchor and shift `Date.now()` ±1h to prove both arms, pin the boundary second, the server-window preference and its half-window refusals, and pin at source level that `hubStore.ts` carries no raw wall-clock comparison anymore.

### Fixed — reset() reallocates array state in the store family (mobile-data-047) (phlix-mobile-client__data::S-mdata-026) — 2026-12-24

- Every Zustand wipe in `src/stores/` re-seeded from a module-level `initialState`, and a spread copies the seed SLOTS, not their contents: `set({ ...initialState })` handed the SAME `[]`/`{}` object back to every session (`usePlayerStore.ts:98` was worse still — `set(initialState)` passed the seed object itself). Today every writer replaces wholesale, so nothing bled, but the trap was live: one consumer's in-place `sort()`/`push()` on a post-reset rail would have mutated the module seed and surfaced in the next session. Each `reset()`/`clear()` now re-allocates every array/object field with a fresh literal, per the `syncplayStore.ts:293-299` law (S-mobile-once-35) that already did this for `playbackQueue`/`chatTypingMembers` — the named rails `subtitleTracks`/`audioTracks` included. The wholesale-replace setters are untouched. `src/stores/__tests__/resetFreshArrays.test.ts` pins the law across all 14 stores: after a wipe the rail is never the reference the previous wipe handed out, and an in-place mutation of it does not survive the next wipe (proven red on the pre-cure `usePlayerStore` reset, green on the cure).

### Fixed — collections create-sheet discloses a library-fetch failure instead of a silent empty picker (mobile-ui-010) (phlix-mobile-client__ui::S-mui-009) — 2026-12-24

- `CollectionsScreen`'s `openCreate()` carried `catch { setLibraries([]) }`: a rejected `getLibraries()` landed as a silent empty picker and the sheet rendered "No libraries available" as if it were truth — the viewer had no signal the fetch failed and no way to retry without closing and reopening the sheet. The load now lives in `loadSheetLibraries()`; its catch routes the error through the REST error door (`apiErrorMessage`, S-ui-03) to an `Alert.alert('Libraries Unavailable', …)` offering a Retry that re-runs the fetch in place. `src/screens/__tests__/collectionsCreateSheetFailure.test.tsx` drives the real screen's hooks through the repo's hook-host venue and fails when the catch falls back to the empty picker with no user signal (proven red on the pre-cure code, green on the cure).

### Fixed — first tap on search results is no longer swallowed; results FlatList persists keyboard taps (mobile-ui-009) (phlix-mobile-client__ui::S-mui-008) — 2026-12-24

- `SearchScreen` autofocuses the `SearchBar`, so the keyboard is up when the user first presses a result card; with no `keyboardShouldPersistTaps` the results `FlatList` treated that press as a keyboard-dismiss and dropped it — the card only opened on the second tap. The list now carries `keyboardShouldPersistTaps="handled"`, the sibling idiom (`LoginScreen`, `AdminPluginsScreen`), so the first tap dismisses the keyboard *and* lands on the card. The inline `keyExtractor={(item) => item.id}` moved to the module-scope S-ui-33 pattern (one stable function instead of a fresh closure per keystroke render). `src/screens/__tests__/SearchScreen.test.tsx` pins the prop on the results list and the keyExtractor's cross-render identity.

### Changed — gitignore the CI-mirrored iOS build outputs; wire the orphan icon generator as a documented npm script (mobile-once-058) (phlix-mobile-client__once::S-monce-041) — 2026-12-24

- The iOS Release recipe in `.github/workflows/build-ios.yml` emits two artifacts the root `.gitignore` never covered: the device-slice build dir (`-derivedDataPath ios/build-device`) and Metro's standalone bundle (`npx metro build … --out ios/main.jsbundle.js`). `ios/build/` (the simulator slice) was ignored, but `ios/build-device/` and `ios/main.jsbundle.js` were not, so a local run of the documented Release steps left `git status` dirty on files that are pure build output. Both are now in the iOS block; the three paths (`ios/build/`, `ios/build-device/`, `ios/main.jsbundle.js`) mirror the exact derivedDataPath/out the Release job declares.
- `scripts/generate-ios-app-icons.mjs` was orphaned: no `package.json` script referenced it, even though the AppIcon catalog and its completeness gate (`src/__tests__/iosAppIconAssets.gate.test.ts`) name it as the regeneration entry point — a bare `node scripts/…` path outside the command canon. It is now wired as `npm run generate:ios-icons` and that form is documented in the script's own usage block, so the provisional-icon renderer is reachable through the documented script surface rather than deleted out from under the gate that cites it.

### Fixed — trailer cards open the trailer through a Linking handoff, armed only on an http(s) url (mobile-once-024) (phlix-mobile-client__once::S-monce-023) — 2026-12-24

- The trailer rail (S-mobile-once-36) mounted every card as a bare `View`, so pressing one did nothing. A card whose `url` is an **http(s)** link is now a `TouchableOpacity` that hands the wire url to `Linking.openURL` (the system-browser door AboutScreen already uses), a refused open surfaces through `Alert('Unable to open link', url)` instead of a silent drop, and the card gains a visible `▶ Watch Trailer` affordance with `accessibilityRole="link"`, a press label and a hint. The scheme test is the door, not url presence: the server's local scan populates `url` for local rows too (`'file://' . $path`, `TrailerResolver.php`), and a server disk path is neither a device path nor an http(s) URL — Android rejects a `file://` ACTION_VIEW and iOS refuses a path outside the sandbox, so an "openable" local card is a broken promise that leaks the server filesystem layout into the Alert. Demoting every foreign scheme to informational is also what the neighbouring player seam already legislates (`absolutizeApiPath`, review mobile__secnet m4). The `Trailer` docblock, which had claimed local rows carry `file_path` *instead* of `url` and that the client has no external-browser wiring (both false after this step), now states the real wire shape and the http(s)-only door. Pins in `src/screens/__tests__/MediaDetailScreen.test.tsx`: press calls `openURL` exactly once with the exact wire URL; a rejected open Alerts the target; a real-shape local row (`url: 'file:///…', source: 'local', is_local: true`) and a `content://` row mount no door and never call `openURL`.

### Fixed — download pump reads the subscription-maintained network cache; NetInfo.fetch() only when cold (mobile-native-034) (phlix-mobile-client__native::S-mnative-032) — 2026-12-24

- `pumpQueue` awaited a fresh `NetInfo.fetch()` on EVERY iteration — a bridge round-trip per start candidate and an async boundary where a concurrent cancel/start could slip between probe and pick — even though the Wi-Fi-gate watcher armed in `ensureStarted` already holds the current verdict: NetInfo's listener contract delivers the CURRENT state immediately on subscribe and pushes every change after it. `networkState.ts` now maintains a module cache behind that seam (`onNetworkChange` is its sole writer, classifying each delivered state through the trusted `isCellularConnection` parse), exposed as `isCellularCached(): boolean | undefined` — `undefined` means the subscription has never reported (cold). The gate reads the cache synchronously on the hot path and dials `isCellularNow()`'s one-shot fetch ONLY in the cold arm, keeping the classifier's fail-open law (a cold/unknown cache starts work; a throwing register leaves the slot untouched rather than writing a wrong answer). The re-read-after-probe defense stays on the cold arm; on the cached path there is no await to race. New pins: `DownloadService.networkCache.test.ts` (Wi-Fi start, cellular hold and leave-cellular auto-start all with ZERO `NetInfo.fetch()` calls, plus a source-shape pin that `await isCellularNow()` survives exactly once as the cold fallback) and three cache legs in `networkState.test.ts` (warm-on-subscribe, refresh-on-push, disconnected caches non-cellular, throwing register leaves the cache untouched).

### Fixed — iOS passkey isSupported is an honest OS-version gate, and a refused provider gets its own code (mobile-native-030) (phlix-mobile-client__native::S-mnative-028) — 2026-12-24

- `PhlixWebAuthn.swift`'s `isSupported()` returned `true` for anything on iOS 15+, so a device with **no passkey provider it is allowed to use** — no passcode/biometric enrolled, or Screen Time / MDM restricting passwords-and-passkeys — was told passkeys worked and learned otherwise only when a ceremony failed with the generic `ceremony_failed`. The gap is largely platform-inherent: `AuthenticationServices` publishes **no** "is a platform provider available" query (the one availability-shaped API, `ASAuthorizationWebBrowserPublicKeyCredentialManager`, is iOS 17.4+ and gates registered-web-browser authorization, not this app's provider), so the cure is documentation plus an honest error, **not** a probe. The docblock now states that law at the method, names the asymmetry with Android (whose bridge really does probe API level + `KeyguardManager.isDeviceSecure` + `GoogleApiAvailability` in `passkeyProviderAvailable()`), and records the three fake probes rejected rather than shipped — `LAContext.canEvaluatePolicy` (tests local-auth biometrics, answers false on a Touch-ID-less iPad whose passkeys work and true on a device whose passkeys Screen Time removed), `ASAuthorizationAppleIDProvider.getCredentialState` (a different credential family), and a throwaway sniffing ceremony (it raises the very sheet the gate exists to avoid). In `didCompleteWithError`, `ASAuthorizationError.notHandled` (the request reached no provider) and any `ASExtensionError`-domain failure now reject with their own `provider_unavailable` code and wording the JS helper's unavailable arm already explains, while a user cancel in **either** domain keeps answering `user_canceled` — a choice, not a missing capability. New pin battery `src/__tests__/sMnative028IsSupportedLaws.gate.test.ts` (4 legs; the native lane is UNTESTED-in-CI here, so the gate/probe laws ride as source-shape pins per the S-native-09 recorded cure — with `codeLines()` stripping comments, so a probe that exists only in prose cannot satisfy them, and every rejected fake-probe symbol is pinned absent from CODE file-wide); leg (4) is CI-executable TypeScript and drives the real Swift message literal through `webauthnErrorMessage`, pinning it reaches "Passkeys are not available on this device." rather than the generic sentence. Mutation self-proofs: deleting the refusal arm reddens (3)+(4), renaming the refusal token reddens (3)+(4), swapping the message for unclassifiable text reddens exactly (4), injecting a `canEvaluatePolicy` probe into the gate reddens exactly (1), stripping the docblock law reddens exactly (2).

### Fixed — download progress throttle is a dual watermark: bytes AND time (mobile-native-013) (phlix-mobile-client__native::S-mnative-013) — 2026-12-24

- `EVENT_PROGRESS`/`kProgress` were gated on bytes alone (≥512 KiB since the last emit), so a 20 MB/s stream crossed the bridge ~38 times per second per task — each frame a JS store update and a re-render, and WorkManager-era Android made that load permanent. Both platforms now require **≥512 KiB AND ≥250 ms** since the last emit before a frame is sent, measured on a monotonic clock (`SystemClock.elapsedRealtime` / `ProcessInfo.systemUptime`) so a wall-clock change can never freeze or flood the lane; a fast stream caps near 4 events/s. A frame that clears the byte leg but not the time leg WAITS — neither watermark moves, so the next callback re-offers the larger delta and no progress is lost, only its crossing deferred. A fresh segment (start/resume/re-adopt/pause/cancel/settle) resets BOTH watermarks, and the stamp seeds open (`0L` / `?? 0`) so the first frame of a segment stays byte-gated only — a throttle window can never strand the leading progress. The forced final frame at settle stays unconditional on both platforms (the iOS `didFinishDownloadingTo` kProgress and Android's post-publish EVENT_PROGRESS carry the absolute count past either leg). New pin battery `src/__tests__/sMnative013DualWatermark.gate.test.ts` (5 legs; the native lanes are UNTESTED-in-CI here, so the law rides as source-shape pins per the S-native-09 recorded cure); mutation self-proofs: dropping the Android time leg reddens exactly (1), dropping the iOS time gate reddens exactly (3), dropping the cleanup stamp reset reddens exactly (4).

### Fixed — iOS biometric gate can arm: NSFaceIDUsageDescription declared (mobile-native-004) (phlix-mobile-client__native::S-mnative-004) — 2026-12-24

- `SecureStorage.enableBiometric` writes the marker slot under `ACCESS_CONTROL.BIOMETRY_ANY`, but iOS refuses every Local Authentication read for a bundle that never declared a biometry purpose string — `ios/PhlixMobile/Info.plist` carried no `NSFaceIDUsageDescription`, so the write-path gate could never arm on any device and the Settings switch was inert decor. The plist now declares the key with a real purpose string (what the OS prompt shows); `enableBiometric`'s docblock, which had routed the guaranteed failure to "returns false", states the working posture instead — `true` on a passcode-set device with enrolled biometrics, `false` only as a genuine refusal. New existence pin in `src/__tests__/iosInfoPlist.gate.test.ts` (the blank-string sweep already there covers the other half); the `SecureStorage`/`SettingsScreen` jest mocks are unaffected — behavior unchanged, the arm just becomes reachable.

### Fixed — legacy plaintext group-password arm gets a dated, greppable exit path (mobile-data-040) (phlix-mobile-client__data::S-mdata-033) — 2026-12-24

- `sendLegacyPlaintextPassword` was a bare `= true` whose docblock narrated an exit criterion nobody measured. It now DERIVES from the new exported constant `LEGACY_PLAINTEXT_PASSWORD_EXIT` (`opened`/`reviewBy`/`criterionMet`): the docblock states the measurable criterion — minimum deployed phlix-server parsing SPEC §4 `password_hash` on the REST create/join rails, with server precedent `9d8664a2` cited (that commit taught the WS lane and records "REST rail unchanged") — and the criterion is measured UNMET at pin time (server `7f1be665`: both rails still read `$body['password']` exclusively). Flipping `criterionMet` true is now the single, census-visible way to retire the plaintext arm; the token `LEGACY_PLAINTEXT_PASSWORD_EXIT` greps the debt. New pins in `src/__tests__/syncplay/SyncPlayManager.join.test.ts`: derivation law, dated shape, unmet-measurement belt (both arms still ride), and a source census (≥4 token hits, precedent cited, no bare `= true`). Follow-up recorded here, out of this step's scope: a negotiated capability signal on the create/join envelope — no such field exists server-side today (`{success, group}`; `has_password` is the only gate key), so the handshake needs server cooperation.

### Fixed — AdminLibrariesScreen quarantines the raw scan-failure prose (phlix-mobile-ui-040) — 2026-12-24

- A failed scan job's `job.error_message` — raw server-sourced prose — reached a `<Text>` verbatim on the library card. It now renders only through `quarantineServerProse()` (URLs masked, control/zero-width junk dropped, one capped line) with a fixed fallback sentence when quarantine yields nothing (all-junk payloads); the raw value goes to the dev console (`__DEV__` `console.warn`) only. New pins in `src/screens/admin/__tests__/AdminLibrariesScreen.quarantineProse.test.tsx`: hostile URL/control/zero-width/newline shapes and a 200-char wall never reach the rendered tree, the fallback sentence shows for an all-junk payload, the raw string IS handed to the dev log, and a source pin keeps a bare `{job.error_message}` child from creeping back. (S-mui-031, phlix-mobile-ui-040)

### Changed — audit-gate reviewed-advisory set carries the activesupport alert-96 decision record (ruby pod-toolchain, census-only) (mobdiag rider) — 2026-12-16

- **GHSA-8474-xrp6-wh69 (CVE-2026-126080, HIGH) onto `ALLOWED_ADVISORIES` as a DECISION RECORD — not an npm clearance.** `activesupport` is a RUBY gem reached only through the CocoaPods toolchain (`cocoapods 1.17.0 -> activesupport ~> 7.2`, lock resolves 7.2.4); patched `8.0.5.2` sits ABOVE cocoapods' declared `<8` cap and no 7.2.x backport exists (measured 2026-12-16). The id can NEVER appear in a live `npm audit` report — `collectAdvisoryIds` walks only `report.vulnerabilities` via-objects — so the entry is inert on live runs by construction (subset law unchanged; direct `node scripts/audit-gate.mjs` stays rc=0 on the 2-sanctioned-minimatch live tree). It exists so the estate alert-96 adjudication is census-visible and mirror-bound, mirroring the windows `8469902` allowlist-with-evidence precedent: full gate-header review record (chain, measured unreachability, dev-tooling-only exposure — the pod-install ruby process never ships), the `allowed-mirror.json` gains a neutral synthetic `activesupport` node (mirror == list bond law), and the `workflowInstalls.gate.test.ts` exact-set census rotates 2 → 3 ids. Removal ritual: when cocoapods admits `activesupport >= 8.0.5.2` (or a backport ships), `bundle update activesupport` + verify, then drop entry + fixture node + census row IN THAT SAME COMMIT. RE-VERIFY BY: 2027-03-10 — runs together with the minimatch family duty probe.

### Fixed — test-host unmount clears the 60 s Recently-Added poll — the chronic "Jest did not exit" handle (mobdiag rider) — 2026-12-16

- **Real leak, real cure (no forceExit).** `src/screens/__tests__/sequencedLoaders.test.tsx`'s `HookHost` never ran effect cleanups: HomeScreen mounts armed `useAppActiveInterval`'s REAL `setInterval` (src/utils/useAppActiveInterval.ts:72, the 60 s poll) and the handle outlived the suite — `--detectOpenHandles` convicted exactly 3 such Timeouts, and the battery sat alive after printing 202/3048 green (the chronic hang plate row). The host now carries `unmount()` ported verbatim from the direct hook test's host (`src/__tests__/utils/useAppActiveInterval.test.ts`): run every slot cleanup, drop the slots; `afterEach` calls `host?.unmount()`. Full serial battery exits RC=0 WITHOUT a timeout kill, figures EXACT 202 suites / 3048 pass / 1 skip / 0 fail. Eight other `HookHost` files mount no interval-arming screen today (zero-handle proof) — untouched by design; hoisting a shared controlled host is an optional follow-up.

### Changed — `@phlix/syncplay` re-pin: `#v0.1.10` → `#v0.1.11` (release-cut vendor; wire and time-sync law unchanged) (dep-wave-1216) — 2026-12-16

- **Pin advanced (rider wave atop the v0.1.10 alignment).** `@phlix/syncplay` moves to the `v0.1.11` tag (annotated object `1c54dd0e`, peel `8a091322f02ca7bb0232156645bdff4b66b34f05` — ls-remote-verified; npm resolves the peel). The v0.1.10→v0.1.11 delta is the release ritual plus one API trim — the dead `TIME_SYNC_PROTOCOL_VERSION` export removal (S-syncplay-28; mobile references it ZERO times, `tsc` green is the belt) — and upstream dev-chain churn: no wire, no semantics. Message-type enum pinned byte-identical (19 members, names+values, same census as the v0.1.8↔v0.1.10 belt). Surgical lock move: root echo + the subtree's `version` line and `resolved` `c2fbc3e8…` → `8a091322…` — 3 lines, zero collateral; the `peerDependencies {@phlix/contracts: "*"}` block (landed with v0.1.10) is unchanged, and the contracts pin stays `#v0.5.9`. The three doc-pinned surfaces citing `#v0.1.10` (AGENTS/CLAUDE/syncplay-hub-relay rules) flip in this commit per the docPins currency law; dated CHANGELOG rows naming v0.1.10 are history and stay.

### Changed — time-sync law tests aligned to the `@phlix/syncplay` v0.1.10 vendor (θ sign + pong sanity band + sync-ready stamp gate) (dep-wave-1216) — 2026-12-16

- **Three ruled library-semantics changes landed with the v0.1.8 → v0.1.10 re-pin** (the wire itself is unchanged — see the re-pin entry below), and four `src/__tests__/syncplay/SyncPlayService.test.ts` pins were stale against them (measure-from-red: exactly 4F, zero collateral). (a) S-syncplay-01 θ law: `TimeSync` offset is now `t2 − t1 − rtt/2` (classical NTP; the server twin flipped at phlix-server `262f01d3`, console already agreed) — the two deterministic-clock fixtures moved 90 → −10, and the negative-rtt rejection tail asserts offset-relative so it stayed green untouched. (b) Pong sanity band: seconds-band (`1e9..4e9`) `server_time` stamps are now normalized to ms **inside the library**; the R-MOBILE-01 RAW-jurisdiction pin is retired upstream and re-anchored to the normalization window (out-of-band nonsense is rejected un-sampled). (c) Sync-ready stamp gate: outbound `playback_sync` carries `server_time` only after one accepted sample (`isSyncReady`) — the reportPosition test now pins BOTH halves: cold send omits the field, and after seeding one strict-matched ms pong the second send carries it.
- **Prose flipped in-step:** the `SyncPlayService.ts` class-header TimeSync paragraph now states the θ formula and the sanity band. Full battery re-run EXACT to baseline: 202 suites / 3048 pass / 1 skip / 0 fail (`tsc` 0, `eslint` 0err/3warn baseline, `check:podfile-lock` green, audit-gate green with the two sanctioned minimatch allowlist rows).

### Changed — ruby toolchain: concurrent-ruby floor raised `< 1.3.4` → `~> 1.3, >= 1.3.8` (PR #106 substance at the current latest) (dep-wave-1216) — 2026-12-16

- **Supersedes PR #106 (dependabot, 1.3.3 → 1.3.7 with a `< 1.3.8` ceiling):** per the estate latest-secure rule the current rubygems release `1.3.8` governs (registry-checked same-day). The Gemfile's 1.3.4-regression ceiling becomes an above-the-regression floor; `Gemfile.lock` moves only the concurrent-ruby version line, its DEPENDENCIES echo, and its sha256 — the rest of the iOS toolchain set is untouched. Toolchain sanity proven in-venue: `bundle install` rc=0 and `bundle exec pod --version` prints 1.17.0 under concurrent-ruby 1.3.8.

### Changed — tokens re-pin: `#v0.2.3` → `#v0.2.4` (upstream release; pinned shared-literal value unchanged) (dep-wave-1216) — 2026-12-16

- **Pin advanced (lane: mobile dep wave).** `@phlix/tokens` moves to the `v0.2.4` tag (annotated object `6867f7b2`, peel `9b210f9880443e1db1b1bbadecf87a4a3555adcf` — ls-remote-verified). Surgical lock move: root echo line + the tokens node's `version` `0.2.3` → `0.2.4`, `resolved` `cfae43fd…` → `9b210f98…`, and `engines.node` `>=18.0.0` → `>=20.0.0` — zero collateral.
- **Vendored-literal belt.** The token this repo pins as a shared literal (`--accent: #f5a524`, `src/theme/tokens.ts`) is byte-identical in v0.2.3 and v0.2.4 (checked against the installed `dist/tokens.json`), so `tokens.contract.test` stays green without a fixture rotation — the same-commit docstring in `src/theme/tokens.ts` was refreshed to cite `#v0.2.4`.

### Changed — syncplay re-pin: `#v0.1.8` → `#v0.1.10` (wire-compatible releases; MessageType enum byte-ident, errorCode catalog unchanged at `@phlix/contracts#v0.5.9`) (dep-wave-1216) — 2026-12-16

- **Pin advanced (lane: mobile dep wave).** `@phlix/syncplay` moves to the `v0.1.10` tag (annotated object `10f8b621`, peel `c2fbc3e8aef504be9371e6ae77a28e7ac4579f0b` — ls-remote-verified). The committed lock moves surgically: the root echo line and the syncplay node's `version` `0.1.8` → `0.1.10`, its `resolved` peel `d3cbfc7a…` → `c2fbc3e8…`, and the subtree's `engines.node` block replaced by `peerDependencies.{"@phlix/contracts": "*"}` (the v0.1.10 packaging change) — zero collateral in the lock.
- **Wire-compatibility belt (executed, not assumed).** The `SYNCPLAY_MESSAGE_TYPES` declaration block in `dist/protocol/messages.d.ts` is byte-identical v0.1.8↔v0.1.10 (19 members, values unchanged); the remaining `d.ts` deltas are docblocks plus the additive `WireEnvelope`/`BaseMessage` split and new exports (`isCanonicalFrame`, `startPinger`, `timePingAllowed`, `PING_INTERVAL_MS`). The `SyncPlayErrorCode` union lives in `@phlix/contracts` (unmoved this wave), so `src/syncplay/syncplayErrors.ts`'s exhaustive `Record<SyncPlayErrorCode, string>` stays complete — `tsc --noEmit` green proves it.
- **Doc surfaces flipped in-step** (docPinsCurrency gate): `AGENTS.md`, `CLAUDE.md`, `.claude/rules/syncplay-hub-relay.md` now cite `#v0.1.10`. `CHANGELOG.md` prose and the `src/__tests__/docPinsCurrency.test.ts` example remain verbatim history by design.

### Added — iOS dSYM upload golden gate + a11y header census rotated to measured 28 (S-mobile-once-49 r1-cures) — 2026-12-11

- The dSYM capture shipped across `1b1b167` (M-MOBILE-22: simulator glob + `if-no-files-found: error`) and `7e2c52c` (device slice, review phlix-mobile-once-050) but carried ZERO test teeth — an executed mutation corrupting the device glob left the whole suite green (r1 review M-1). `src/__tests__/iosDsymPaths.gate.test.ts` now pins the shipping shape six ways (fs-gate precedent: iosInfoPlist/androidPermissions): the Release upload path list as an ORDERED EXACT SET (`ios/main.jsbundle.js` + both `…/PhlixMobile.app.dSYM/**` slices verbatim), the Debug leg's DWARF honesty (non-comment dSYM paths convicted — the retired `.zip` fiction may live only in prose), the `if-no-files-found: error` census on both upload legs with warn/ignore convicted file-wide, and every dSYM glob bound to a live `-derivedDataPath` emitter so the orphan-glob class cannot resurrect. Mutation-proven: a DSYMWRONG corruption of the device slice convicts exactly the two verbatim arms; an error→warn flip convicts the census arm alone.
- `src/__tests__/screens/a11yAnnounceAndHeaderPins.test.ts` header census rotated 27 → 28 by measure-at-red (the r1 full-tip battery ran RED at tip — the pin never followed the Dec-10 plate-wave screens). Attribution measured at red: SettingsScreen's 'Subtitle appearance' section title landed WITH `accessibilityRole="header"` in `49a6234` (S-mobile-once-14/-14b); that file alone grew 13 → 14 while the other four swept files held 6/4/2/2 — the per-file anti-rot law passed unchanged, only the count rotated.
- Disclosed residual (owner-plate candidate, not cured repo-side here): a per-entry zero-match inside the shared 3-path Release list stays SILENT while any other entry matches (`if-no-files-found: error` fires only on a total zero), and a static bytes-pin cannot see the emitter stop producing dSYMs — the once-050 loss class was exactly that shape. Remedy (per-slice `test -d` precheck or splitting the dSYM upload leg) deferred to the owner reel; the new gate makes the drop-an-entry half of the class test-visible even where the upload action itself would stay quiet.
- Provenance: the gate + census rotated landed in the r1-cures carrier `f737df79` (test-only); the earlier bookings of this row cited carrier commits that never existed (orchestrator bad-object proof — struck shas are named ONLY in the erratum register, never here as authority). This CHANGELOG entry is itself the r2-minor forward-record (verbatim-history law: the cure commit landed without one).

### Fixed — GHSA-c859-jr93-m5j4 sanctioned onto the audit allow-list; iOS subtitle-appearance divergence documented (plate-wave P5) — 2026-12-11

- The owner ruled the withheld second minimatch advisory (GHSA-c859-jr93-m5j4,
  moderate, CWE-116, CVSS 5.4, `>=7.4.0 <=11.0.7`, first patched 11.0.8)
  SANCTIONED onto `scripts/audit-gate.mjs`'s reviewed allow-list — the
  windows/website precedent ritual. Evidence lives in the entry's review
  record: the sole flagged copy is nested minimatch@10.2.6 under
  test-exclude@7.0.2 (jest-cli → jest-config → babel-jest →
  babel-plugin-istanbul → test-exclude chain); no patched 10.x exists (10.x
  head 10.2.6, full enumeration) and test-exclude @latest 8.0.0 still caps
  `^10.2.2`, so the range is unfixable in-place; the npm `fixAvailable`
  babel-jest@30.4.1 downgrade-major is rejected (jest exact-pin lockstep) and
  overrides are refused per the S430/ch52 precedent. Dev-chain-only exposure
  (coverage/glob over repo-authored patterns). Removal lands when
  test-exclude admits `>=11.0.8` — BOTH minimatch ids then clear in one
  family-clear commit (entries + fixtures + census rows together).
  RE-VERIFY BY 2027-03-10.
- The GHSA-g3hv-75wg-m249 record truth-rotated alongside: its removal floor
  moves from `11.0.1` to the shared `>=11.0.8` family floor (its own advisory
  still closes at 11.0.1), with the earlier 2027-03-10 family probe noted on
  its re-verify line (2027-02-04 individual duty unchanged).
- `allowed-mirror.json` gained the c859 via entry (mirror law: the fixture
  carries EXACTLY the production list); the GHSA-id census rotated to the
  two-id set; a new bond pin asserts the mirror fixture and the gate file
  carry the same id set so the exact-mirror case can never quietly degrade
  to a subset case (`allowed-subset.json` stays g3hv-only — it IS the subset
  law's fixture). The gate went 1 → 0 red-first on the live report before
  the entry landed (`npm run audit:gate` rc1 naming the unallowlisted id,
  proof on record in the lane register); targeted jest green on the two
  touched suites; `package.json`/`package-lock.json` byte-identical — zero
  dependency movement.
- `DEVELOPER.md` now documents the `setSubtitleStyle` platform divergence as
  the repo's disclosed-and-accepted iOS-Swift/Android-Kt parity class
  (Android-only styling arm, no public AVPlayer WebVTT styling API, dispatch
  gated + roster-labeled) per the estate review rows S-mobile-once-14/14b —
  documentation only, no native change. The Build-iOS red from Apple-SDK
  removals (`URLResourceValues.isExcludedFromBackupKey`, `AVAsset.select`) is
  a macOS-venue environmental residual (byte-identical error set across four
  prior tips; Android build leg green), tracked for the hosted-runner era,
  not cured repo-side.

### Fixed — docPins gate shorthand coverage + anti-vacuity probe (S-mobile-once-18 follow-on, r1 review) — 2026-12-11

- The r1 review convicted the gate with a plant: a stale `@phlix/syncplay#v0.1.7` claim written into CLAUDE.md LEFT THE GATE GREEN, because GITHUB_PIN_RE scanned only the `github:detain/phlix-…#ref` literal form while the docs also carry shorthand `@phlix/<pkg>#<ref>` claims (CLAUDE.md:45's live `@phlix/syncplay#v0.1.8` clause). The header comment that claimed the shorthand form was covered was corrected to state what the regex then proved.
- A second regex matching `@phlix/<pkg>#<ref>` shorthand claims (ref must start with a digit, which keeps non-version fragments like `#main` out of reach, matching the github-arm scope) + a shared pure scanner (`scanDocPinClaims`, messages canonicalized to the v-prefixed ref so both claim forms report identically) now cover both forms on all four managed surfaces.
- Anti-vacuity probe added to the same suite: a planted stale shorthand pin in an in-memory copy of the real doc convicts exactly (v-form, no-v-form, and unknown-package datasets) while the control scan of the real CLAUDE.md stays clean — the gate can no longer pass vacuously. Docs themselves untouched (the single live shorthand claim is current and passes); jest 6/6 RC=0, tsc RC=0, eslint RC=0.

### Changed — vendored route manifest advanced to contracts regen #42 (436 tuples @ server 90b1dd4b) (S-mobile-once-58) — 2026-12-11

- `src/api/test/server-route-manifest.json` re-vendored byte-for-byte from phlix-contracts master `febbeac` dist (md5 `8c1bc531…`, regen #42 @ serverSha `90b1dd4b…`: Application 395 / WebPortal 43 / shared 2). The prior vendored era (`413765b6`, 418 tuples, 2026-11-11 lag cure) had never moved despite three contracts regens; the step convicted that stagnation.
- The advance is additions-only: every tuple mobile issues still matches tuple-exact, so the measured red at re-vendor was EXACTLY the gate's provenance pins (`routeManifest.gate.test.ts`), rotated red-first with a new-era narration line above the preserved 418-era history. The manifest SSOT is contracts' scheduled route-currency gate; mobile deliberately does NOT outrun the published artifact (server tip `d5a06d02` awaits regen #43 there). Sibling consumers (ui/tizen/roku/console) vendor older eras — closeout plate rows.

### Added — subtitle appearance controls: size/color/background/position persisted and forwarded via a setSubtitleStyle bridge command (S-mobile-once-14, S-mobile-once-14b) — 2026-12-11

- The finding convicted the whole surface as MISSING: zero `setSubtitleStyle` (or any appearance knob) anywhere in the store, Settings, PlayerScreen, the typed bridge or either native. The plan's own device-verification carve-out stands (rendered look is device-only); every leg that CI can reach is real and pinned.
- `src/native/types.ts` gains the shared appearance vocabulary (size ladder with the Android `textHeightFraction` mapping, color roster, background modes, offset roster, `DEFAULT_SUBTITLE_APPEARANCE`) and the `setSubtitleStyle` command name. Android's `PhlixPlayerView` lands the arm for real — `SubtitleView.Style` with embedded-styles OFF, fractional text size, foreground color, window-color box, drop-shadow edge, and a height-proportional translation for the offset; the manager's `receiveCommand` parses the four-field payload.
- iOS divergence is LABELED, not faked: AVPlayer renders embedded HLS WebVTT with no public styling API (the only lever, `AVTextStyleSettings`, is private/forbidden), so `setSubtitleStyle` joins a new honest `PHLIX_PLAYER_ANDROID_ONLY_COMMANDS` roster (mirror of the existing iOS-only mechanism) and `PlayerScreen.forwardSubtitleStyle` dispatches only on Android — no silently dropped command, no theater arm. `NativeAudioSelectionBoundary.test.ts` was re-anchored red-first to derive the roster from the real managers.
- `useSettingsStore`: four device-local fields (`subtitleFontSize`/`subtitleFontColor`/`subtitleBackgroundMode`/`subtitleOffset`) with whitelist sanitize arms, a `setSubtitleAppearance` partial-patch door, and save/restore in the settings blob. `SettingsScreen` gains the Subtitle appearance section — four sheets reusing the language sheet's shape; `PlayerScreen` re-forwards the persisted style whenever it changes.

### Fixed — stale pin narration swept: the last `#v0.1.5` literal outside the verbatim-history CHANGELOG removed (S-data-31 completion) — 2026-12-10

- The carrier `12dc7afe` swept four of the step's five file tokens but the audit's grep-gate leg still failed at HEAD: `src/__tests__/syncplay/SyncPlayService.test.ts` narrated the frozen `#v0.1.5` pin in literal (current pin is the v0.1.8 era). The comment is restamped to era-narration form (no `#` literal), matching the `syncplayErrors.ts` house style for historical pins; zero behavior change, `#v0.1.5`/`#v0.5.3` census outside CHANGELOG now measures zero.

### Changed — doc pins match package.json; drift law made executable (S-mobile-once-18, phlix-mobile-once-013) — 2026-12-10

- The 2026-12-08 pin wave (`#v0.5.8` → `#v0.5.9`) rotated package.json without a doc rotation, re-opening the finding this step closed once: `CLAUDE.md` claimed contracts `#v0.5.8`; same stale literal also lived in `AGENTS.md` and `DEVELOPER.md` (same-claim twins, disclosed collateral). All three re-anchored to `#v0.5.9`.
- The step's optional gate is funded: new `src/__tests__/docPinsCurrency.test.ts` fails loud whenever any managed doc narrates a `github:detain/…#<ref>` literal that differs from the package.json pin (anti-vacuity: empty-pin-roster arm included; red measured against the stale docs, green after rotation).

### Added — profile switching made real: server-verified PIN sheet + scoped-token switch (S-mobile-once-09, S-mobile-once-09b) — 2026-12-10

- Reland of the closed work from dangling carrier `92826e3b366c1e32ff5536da32f9c594d0cfd25e` (2026-12-03): its push was refused by denyCurrentBranch and the object never entered the master lineage — the audit convicted both split steps as unlanded. Content re-applied onto the current tree (routeManifest census conflict resolved by keeping the later era's PlaybackManager row and taking the carrier's ProfileManager 7 → 9 rotation).
- `ProfileManager`: `verifyPin` (POST `/api/v1/profiles/{id}/pin/verify`) and `switchProfile` (POST `/api/v1/profiles/{id}/switch`); the activation seam is ADOPTED — the scoped token pair returned by the switch is vaulted (host-pinned `storeTokens`) BEFORE the local selection flips, so a refused switch keeps the previous profile fully in force.
- `useProfileStore`: `selectProfile` becomes async (switch → vault → persist → set); new `verifyPin` action mirroring the server's catalog-first reason into the `error` slot; `loadProfiles` prefers the server `is_active` over stale AsyncStorage rehydration.
- `ProfileSelectScreen`: the M-MOBILE-66 on-device 'Courtesy PIN' form-check is replaced by the new `components/ui/ProfilePinSheet.tsx`, which verifies against the server before switching; honest copy ('PIN protected', 'Active').
- `client.ts` catalog gains `profile.pin_mismatch` / `profile.no_pin`; tests for both call-site legs (kids-vs-adult switch vaults DIFFERENT scoped tokens), `profileGateHonesty` re-blessed to the server-verified copy (disclosed), routeManifest coverage census 7 → 9 (both tuples already vendored — tuple-exact leg passes unchanged).

- 2026-12-08 — CI-sweep-1208-L-pin-mobile: `@phlix/contracts` re-pinned `#v0.5.8` -> `#v0.5.9` (tag obj 89c42b5d, peel a7ec45cc; v0.5.9 = NodeNext-safe d.ts specifiers + un-annotated SERVER_ROUTE_MANIFEST literal + media wire-parity — the error-code registry (md5 5d1783a7, 205 codes) and mcp-scopes (8c92c070) are byte-HELD across the tag, so syncplayErrors stays green; the node_modules route manifest rotates to 626e475b while the S280 VENDORED `src/api/test/server-route-manifest.json` deliberately stays c2111cd3-era — the manifest re-harvest is its own later plan step; `src/syncplay/syncplayErrors.ts` pin-currency docblock re-stamped). Same re-resolve carried the dependabot-adjacent in-range clears cross-spawn/minimatch/terser: the unlisted audit findings dropped 6 -> 1 (GHSA-3924-r96c-gp9w + GHSA-6jpm-p5cq-9q44 + GHSA-ghv9-86vm-4v8m + GHSA-m6qr-m48x-3xhh + GHSA-w3gc-668g-rf8f cleared in-range). The deepmerge entry GHSA-gcqx-w48m-w2h4 DIED by the gate's own removal ritual — the advisory is gone from the audit report while deepmerge@4.3.1 stays installed (upstream retraction, not a version clear; 4.3.1 remains the last release ever): entry + mirror-fixture blocks + census row dropped same-wave (full 199-suite battery green on the final tree); the minimatch g3hv record was truth-rotated alongside (flagged 10.2.6 copy's sole declaring parent moved typescript-estree -> test-exclude@7.0.2 (caps ^10.2.2 through @latest 8.0.0, probe-measured); measured fixAvailable = babel-jest@30.4.1 downgrade-major; the 10.x lineage head IS 10.2.6 — no in-range patched release exists). OWNER ROW: the second minimatch alert GHSA-c859-jr93-m5j4 (moderate, '>=7.4.0 <=11.0.7', same flagged 10.2.6 node, patched only 11.0.8+, dev-chain/coverage-only exposure, same node the g3hv entry already accepts) stays UNALLOWLISTED pending owner adjudication — the gate correctly fails on it; a ready-to-apply draft entry mirroring the g3hv record shape is in the lane register (/tmp/opencode/phlix-ci-sweep-1208/L-pin-mobile.md). CI-cure half of the wave (all reds MEASURED pre-existing on pristine 42d89f4a — three of them disk-proven by the once-09 register's Report-only row): textScale floor raised 10/11 -> 12 at the four offending literals (MediaCard unsupportedBadgeText, DownloadsScreen storageCaption, MediaDetailScreen similarMeta, AdminTasksScreen destructiveTag); keyboardAndSkeleton M-MOBILE-47 Search-sheet pins retargeted to the shared `src/screens/search/MediaFilterControls.tsx` (props survive verbatim in filterStyles.modalSheet/modalBody); a11yAnnounceAndHeaderPins header census 25 -> 27 (+AdminDashboard 'Server tools' 6648ad5, +Settings 'Appearance' d76290c) and Music/detail section-header pins rotated per-file (MediaDetail 1 -> 3: Trailers/Similar Titles/Chapters role-bearing since 8d58457); MW-045 import pin widened to tolerate the S-data-23b `{apiErrorMessage, absolutizeApiPathAsync}` form; sequencedLoaders doubles gained the `useSettingsStore` + `AppState` seams the HomeScreen rails now read; mediaCardMemoSurvival doubles gained the `useLibraryStore` seam + the S-mobile-once-54 `libraryManager.browseMedia` alias; gate-test lint cure (`label` -> `_label`); PlaybackTicker house header; `PhlixDownloader.swift` `@objc` selector capitalization for `URLSessionDidFinishEventsForBackgroundURLSession:` (the lowercase `urlSession...` arm never satisfied the protocol requirement — Build iOS red since 3adaf5d). Battery parent-vs-tip: 199 suites / 3018 tests EXACT, 11 failed -> 0, zero count movement; tsc/lint/copyright(197/197)/podfile-lock all green; `npm ls @phlix/contracts` proves 0.5.9 git+ssh #a7ec45cc from the reinstalled tree.

- `updateTaskProgress` no longer resurrects terminal rows: a straggler progress frame for a `completed` / `cancelled` / `failed` task is ignored instead of forcing `status: 'downloading'` — the pump counts `downloading` rows against `MAX_CONCURRENT_DOWNLOADS`, so a resurrected row wedged a concurrency slot forever and the UI falsely showed dead tasks as live.
- `cancelDownload` (store verb and the `DownloadService` verb) is now guarded to non-terminal statuses. Service-level cancel on a settled row no longer nukes the record + file bookkeeping via the native cancel path; `deleteDownload` remains the proper completed-row path (it unlinks first).
- Boot reconciliation ordering: the cold-boot restore (`loadPersistedTasks({ requeueZombies: true })`) now settles before the first queue pump — pump kicks that arrive while the restore is in flight are latched (the constructor's settle-hook re-pumps), so the first real pump always runs on the reconciled store (persisted `downloading` zombies downgraded to `queued`), and a queue no longer freezes behind dead rows after a process kill.
- Restore merge law: `loadPersistedTasks` no longer blind-replaces the in-memory task map. Disk rows fill absent ids; existing in-memory rows win (per-id), so tasks enqueued during the boot window — or by a mid-session screen mount — can never be clobbered by the stale disk mirror.
- Tests: `src/__tests__/downloadStore.test.ts` + `src/services/__tests__/DownloadService.test.ts` — new S-data-01 suites pin terminal-ignore-progress (all three statuses), live-row flip law kept, store + service cancel terminal rejection, boot-window row survival through restore, zombie downgrade before the first pump (resume offset rides the reconciled start), and late-progress-after-complete inert.
- fix1 (r1 cure): boot-window test hardened with a gated disk read so the pump latch is mutation-convicting (review MAJOR-1; no behavior change).

- **Download file lifecycle + honest storage accounting** (`[S-data-02]`, findings phlix-mobile-data-007/028): batch clears (`clearCompleted`, `clearFailed`) and the server-switch sweep (`cancelUnfinishedTasks`) now best-effort unlink the files their removed/cancelled rows own via the native `deleteFile` bridge — rows that never recorded a path are skipped, and a rejected unlink never blocks the row removal. `beginDownload` records its destination path on the row the moment the stream starts, and `cancelDownload` unlinks the path its row owns (covering the `.part` stream file and the rename-race final file); the Android module's `cancelDownload` deletes its containment-checked destination and its `.part` sibling, and its `deleteFile` sweeps the `.part` twin of the final path it is handed. The storage meter is honest: the `availableStorage = 10 GiB − used` fabrication is removed (state field, persisted blob, and the bar UI in `DownloadsScreen`'s storage header now show only bytes held by downloads), and `calculateTotalStorageUsed` counts real disk bytes — completed rows by total size, in-flight/paused/failed rows by bytes actually downloaded (Android `.part`), cancelled/queued rows by zero since the cancel/clear lanes above own their files.
- **fix1 (r1)**: batch-clear unlinks now skip a path a surviving sibling row still names — re-downloading an already-completed item (allowed since the S-data-036 dedupe rule) no longer has its in-flight file deleted under it when the old row is cleared; restored legacy rows without a path no longer reach the native bridge.

- Persist failures are now surfaced instead of silent: `downloadStore.persistTasks()` and `useSettingsStore.saveSettings()` set the store `error` notice when an AsyncStorage write rejects (cause included; retired on the next successful write), so callers no longer report success on data that never reached disk (phlix-mobile-data-023). `resetSettings` now awaits the storage removal and catches a rejection into the same slot instead of floating an unhandled promise (phlix-mobile-data-033).

- The hub access-token refresh path is WIRED: `hubStore.refreshHubSession` (previously a store verb with zero production callers) gains three heal triggers — the relay-mint failure in `HubRelayConsumer` (a `null` token from the status-transparent relay provider paired with the store's expiry stamp fires the heal; a fresh stamp stays the dial-ladder's pure-blip case), a roster-401 arm in `fetchServers` (refresh once and replay the roster with the revived pair; non-401 errors fall through to the display arm unchanged), and a foreground re-arm (a device that slept past `expiresAt` heals while the resumed dial proceeds). The mint wrapper preserves hubRelay's MW-122 sync fast-path contract (a plain-token mint is never deferred by a microtask).
- A successful heal commits through the store, so the existing hub-store subscription re-binds the relay socket with a fresh token provider — no second re-bind path was invented.
- Refresh failure is now classified before disposal, per the S-data-20 / phlix-mobile-data-005 estate law (twin of client.ts `refreshProvesDeath` — the hub credential is separate from the server JWT pair, so client.ts stays untouched): transport-class rejections (ERR_NETWORK / ETIMEDOUT / ECONNABORTED) keep the session and merely propagate; 4xx and shapeless local throws (fail-closed) dispose via sign-out as before.
- `refreshHubSession` is single-flight (`hubRefreshInFlight` memo, the ApiClient.refreshPromise shape): concurrent heals ride ONE refresh leg — two legs would double-POST `/auth/refresh` and token rotation would kill the second refresh token, manufacturing a false sign-out from nothing but two retry triggers.
- MOB-52 boot restore is now refresh-before-discard: an expired access envelope is no longer swept on sight. The check moved behind the MOB-8 host pin (an evil-host blob never sees the refresh token), and the revive arm re-mints through the pinned hub, rewrites the vault pair first and the commit marker last (token-free), then hydrates the session. A death-class failure keeps the old sweep; a transport blip defers honestly — nothing swept, nothing committed, the hydration memo re-arms so the next read retries.
- Tests: new suite `hub access-token refresh wiring (S-data-08)` in `src/__tests__/hub/hubStore.test.ts` — boot revive (valid pair preserved, vault rewritten, marker re-written token-free, roster rides the revived token), boot defer (blip sweeps nothing and the next read revives), boot death (401 sweeps exactly as before), foreign-host expired sweep with NO wire spent, single-flight concurrent callers → one leg, blip-keeps-session / death-disposes, roster-401 heal and heal-with-dead-refresh, `healLapsedHubSession` units, and source pins that REQUIRE the heal call sites in `HubRelayConsumer.ts` (finding 004 was exactly "the refresh path exists but nothing calls it"). The former "discards an expired envelope" pin became the death-leg, now asserting the refresh leg was attempted before the sweep.

- The hub/session AsyncStorage marker is now the COMMIT MARKER end-to-end: `hubStore.signOutOfHub` tears down vault-first, marker-last (previously the marker was removed before the vault pair, so a crash mid-teardown could strand an orphaned vault pair no read path swept).
- Hub boot with NO marker (or a corrupt one — unparseable bytes, scalar, array) now sweeps the vault pair (`clearHubTokens`) and removes the corpse marker; previously the blob-absent early-return touched no vault and the corrupt arms returned with both resident (the non-object shape was re-parsed every boot; the unparseable shape re-threw into the memo-re-arm catch and re-parsed forever).
- Server lane: `AuthManager.getCurrentUser` with an absent profile marker sweeps an orphaned token pair (`clearTokens`); a present-but-corrupt marker still keeps its tokens (S-data-26 recovery law). `isAuthenticated` stays vault-only by law (pinned by AuthManager.test.ts).
- Tests: new suite `hub/session blob-vault commit-marker sweeps (S-data-11)` in `src/__tests__/hub/hubStore.test.ts` (blob-absent sweep, idempotent fresh boot, corrupt-arm remove+sweep per shape, memo-finalise (no re-parse loop), sign-out teardown order, stranded-marker self-heal, server-lane orphan sweep, corrupt-marker token-retention counter-pin).

- SyncPlay REST create/join now send the SPEC §4 `password_hash` (unsalted SHA-256 hex, canonical lowercase) alongside the legacy plaintext `password`, bringing the REST arms to parity with the WS lane; the plaintext arm sits behind the documented compat flag `sendLegacyPlaintextPassword` (default on until the server's REST controllers parse `password_hash`) and is never sent without the hash (phlix-mobile-data-030).

- A 401-triggered token refresh failure is now classified instead of uniformly fatal (phlix-mobile-data-005): when the refresh call rejects with a transport error (ERR_NETWORK/ETIMEDOUT/ECONNABORTED) or the refresh endpoint answers 5xx, the stored tokens, host pin and session are KEPT and the original request re-presents the ORIGINAL 401 response error, so a transient network blip or server hiccup no longer signs the user out. Only a revocation-proving 4xx from the refresh leg (400/401/403) — and the pre-existing fail-closed local refusals (vault-host mismatch, cleartext gate, MW-022 envelope) — clears the keychain and notifies session expiry as before.
- Tests: rotated the `401 refresh-failure flow` law pin in `src/api/__tests__/client.test.ts` to state the classification explicitly — it.each revocation arms (400/401/403) assert the wipe plus the refresh error surfacing; transport-code arms and a 5xx arm assert token/host-pin/session preservation with `rejects.toBe(original401)` identity. Red-first proven: the four keep-class arms failed against the pre-change client before the behavior landed.

- Playback/catalog REST lanes now dial the hub-active server through a single effective-base seam in `src/api/client.ts` (`setRestBaseAuthority`): relay mode rides the hub REST proxy (`{hub}/api/v1/servers/{id}/proxy`, hub-session bearer; the vault server JWT never leaves its origin), direct mode adopts the roster URL only when it is provably the vault-issued host, otherwise the login base stays in force (per-origin pin untouched). Server-relative signed stream paths join to the SAME effective root, so signed-URL hosts match the dial (finding phlix-mobile-data-009).
- Deleted the dead `src/api/hubAwareClient.ts` phantom (zero production consumers, bare global-axios statics, no timeout, bypassed every interceptor law) together with its test; the routeManifest gate EXCLUDED row and the connectionSecurity hubApi law-grep lost their obsolete halves (finding phlix-mobile-data-027).
- fix(api): keep the identity plane on the login server under relay — `/auth/**` legs (login/register/refresh/me, WebAuthn ceremony, Quick-Connect status/approve) are exempt from BOTH re-home doors; the sync door (`getServerRoot`/`getBaseUrl`/`getApiBaseUrl`/`absolutizeApiPath`) is login-pure again; the vault-refresh host law (`refreshToken` vs `hostOf(getBaseUrl())`) is true by construction, so a relay-era 401 can no longer manufacture a false proof-of-death and wipe a healthy vault into a sign-in lockout (review r1 MAJOR + aggravator, findings phlix-mobile-data-009/027); the awaited door now reports every resolved root (hub-proxy included) through the M-MOBILE-51 connection-security seam (r1 MINOR-2).
- ERRATUM (r1 MINOR-3, appended per verbatim-history): the line above claiming "LiveTV raw lanes stay login-root in relay mode" was a FALSE MECHANISM at commit time — `getApiBaseUrl` WAS the relay-aware sync door, so `LiveTvManager` re-homed to the proxy and hub-403'd. The fix1 sync-door login-purity RESTORES that claim's truth; the conclusion stands, the pre-fix mechanism disclosure lives here.
- Disclosures: (r1 MINOR-1) this fix1 commit carries the §3d Co-Authored-By trailer; history of 8d09f28/082cb2a is immutable and was not rewritten. (r1 INFO-1) 8d09f28 vs 082cb2a carried byte-identical subjects/bodies five minutes apart — a should-have-been-amend split, disclosed not repaired. (r1 INFO-2) the `hubProxyDial` module-global window is named in an effectiveHeaders docblock (clear-after-settle rejected: it would break the replay-then-next-dial ordering). (r1 INFO-3) the `refreshAccessToken` docblock now states the door law: login refresh always dials the sync login-pure base; the async roster arm re-points DATA dials only, and when a roster alias IS the server the originsMatch pins make them identical. (r1 fix-direction (c)) no new UI affordance was needed: with the identity plane restored, a relay-active device reaches LoginScreen and signs in again; vault-death-under-relay refresh rejects as network/server-down class per S-data-20 rather than wiping on a local refusal.
- Teeth (fix1): reverting `src/api/client.ts` to the pre-fix blob 082cb2a while keeping the new pins convicts exactly 4/12 in `effectiveBase.test.ts` (LOGIN-PURE sync pin, identity-loop vault-vs-hub-bearer pin, aggravator refresh-dials-login-root regression, MINOR-2 seam-report pin); restored file md5-identical (173a6ed5a0f28bd9b36c43b4feb75a1f) and the suite re-runs 12/12.

- `DownloadService.beginDownload` now consumes the minted stream URL through the awaited effective-base door (`absolutizeApiPathAsync` in `src/api/client.ts`): a server-relative signed path joins the SAME effective root that served the catalog/detail dial (under relay the hub-proxy root, so the HMAC host and the fetch host match — finding phlix-mobile-data-009's signed-URL sentence on the download lane), an absolute mint rides unchanged, and the destination `localPath` is derived from the URL actually handed to the native downloader (finding phlix-mobile-data-027's half-adopted-bridge residue closed at the last remaining consumer).
- New `src/api/__tests__/effectiveBase.consumers.test.ts` — the split step's acceptance sentences at the call sites: with connectionMode relay + activeServerId authority installed, the REAL `playbackManager.createSession`/`reportProgress`/`completeSession`, `libraryManager.getLibraries`/`getMediaItem` and `transcodeManager.startTranscode` legs record their URLs on the single apiClient instance and the request interceptor roots every one of them on the hub proxy (`…/servers/srv-1/proxy/api/v1/...`, hub-session bearer, login host never dialed — "progress lands on the right host"); signed-URL host-match proven both shapes; legacy (no authority) pins byte-for-byte login behavior; and a filesystem grep-gate proves `hubAwareClient` has ZERO production consumers (file gone, no imports, no barrel export).
- `src/services/__tests__/DownloadService.test.ts`: `loadService` now also hands back the isolate-bound client module copy (additive; existing callers untouched) and three new cases pin beginDownload's relay join, absolute pass-through, and no-authority legacy join.
- Gates at this lane (fresh clone atop origin/master 2abdd24, part-2 head): `npx tsc --noEmit` exit 0; `npx jest --runInBand src/__tests__/syncplay src/api/__tests__/ src/__tests__/hub src/__tests__/stores` -> 37 suites / 829 passed / 1 skipped exit 0; extra targeted run `src/api/test/routeManifest.gate.test.ts src/services/__tests__/` -> 9 suites / 168 passed exit 0; eslint clean on the three changed files (targeted batteries per venue law; full suite never run in lane).
- Split-step note: part 2/2 of S-data-23 (part 1 landed the seam + hubAwareClient disposition at 8d09f28/082cb2a + fix1 2abdd24). Managers needed zero code change — they all dial the single apiClient and ride the part-1 seam; this part closes the one consumer outside that shape (the native-download URL handoff) and pins the acceptance at consumer level.

- deviceIdentity: a failed AsyncStorage round-trip no longer caches the temp device id — the temp id is returned for that call only, and the next call re-reads disk and persists the real id, so one transient boot-time storage failure can no longer pin the temp id for the life of the process (phlix-mobile-data-037).

- Fund regression suites for the data/transport hardening arc: 401 refresh→replay and coalescing pins on the API client (now exercisable via a callable axios mock), stall→abort timeout pins on the Live TV stream probe (STREAM_PROBE_TIMEOUT_MS) and the hub relay-token mint (MINT_TIMEOUT_MS, including post-stall recovery), a new quarantineProse edge-matrix suite (forged zero-width schemes, URL masking, control-character collapsing, 140-char cap), and hostile syncplay prose pinned through the real describeSyncPlayError/describeSyncPlayRestError chain. Tests-only; no shipping-code changes. Disclosed gap pin: U+202A–U+202E bidi overrides are not in the sanitizer's strip class and survive into output (asserted current behavior, not blessed — a future widening should redden that test).

- Doc/pin currency sweep (S-data-31): re-stamped the `wsEndpoint.test.ts` relay STATUS header to match the removed interim refusal guard (relay lane live per owner decision #14 / hub cc1e128), and deleted the stale `TODO(E3)` transcode/markers/subtitles-pending claim in `src/api/PlaybackManager.ts` (both managers ship); CLAUDE.md, `.claude/rules/syncplay-hub-relay.md` and the `syncplayErrors.ts` stamp verified already current (#v0.5.8/#v0.1.8) — zero pin bumps, registry md5 5d1783a7 held.

- Parental Controls is now reachable from outside the app: `PHLIX_LINKING_CONFIG` maps `phlix://parental-controls` to the registered `ParentalControls` screen, closing the last leg of the Settings row that previously had a screen and a param-list entry but no linking-table coverage (phlix-mobile-once-001 critical). New `src/__tests__/navigation/registeredRoutesGuard.test.ts` fails loud whenever a route exists in one navigation surface but not another — every linking-table key must be declared AND registered for its nesting slot, every `SettingsScreen` `navigate()` target must resolve to a registered root route, and the ParentalControls deep link must resolve end to end through the real `resolvePhlixUrl` + `getStateFromPath` pipeline. The retired `SeasonDetail` phantom is pinned extinct in this file too (types + config; the navigator-side pin lives in `routeRegistration.gate.test.ts`) (phlix-mobile-once-059 low).

- Screens/components rule: `LocalPlaceholder` (via `firstUsableUri`) is now mandatory for missing artwork; the remote placeholder-service fallback pattern is removed and banned, matching the `noRemotePlaceholder` source-scan law (M-MOBILE-42).

- iOS AppIcon catalog: populated all nine declared slots (8 iPhone sizes at @2x/@3x + the 1024 ios-marketing image) with deterministic, brand-neutral PROVISIONAL PNGs rendered from one source design by `scripts/generate-ios-app-icons.mjs` (opaque truecolor, so the marketing icon satisfies the App Store no-alpha rule), and added `src/__tests__/iosAppIconAssets.gate.test.ts` — an asset-completeness gate that pins the slot roster, filename resolution, git tracking, PNG signature/IHDR dimensions, and the alpha-free marketing slot. Final store artwork and real archive rendering (xcodebuild on a Mac) remain the owner-gated store lane [phlix-mobile-once-005]

- Books/audiobooks: honest "Not supported on mobile yet" gating in browse and detail (phlix-mobile-once-008) — MediaCard badges the class, the detail screen replaces the dead primary Play/Resume with an inert notice and withholds poster-play, Cast, Download and Watch-with-friends for it; reader rails remain a separate future project.

- 2026-12-03 — S-mobile-once-09 (part 1/2) [carrier commit 92826e3b366c1e32ff5536da32f9c594d0cfd25e, on clone master at /tmp/opencode/phlix-exec-1124/scratch/S-mobile-once-09/repo; push to shared-tree master refused by denyCurrentBranch (tree checked out, lane forbidden to touch it) — awaiting orchestrator sync]: profile switching made real on mobile. `ProfileManager` gains `verifyPin(id, pin)` (POST /profiles/{id}/pin/verify — server truth, never on-device-only) and `switchProfile(id)` (POST /profiles/{id}/switch — activation seam ADOPTED: the returned scoped token pair is vaulted via `secureStorage.storeTokens` BEFORE the local selection flips, so identity never desyncs half-way; old "deliberately unadopted" docblock law superseded). `useProfileStore.selectProfile` is now async: switch → store scoped creds → persist id → set state (browse requests after selection carry the switched token, which is what the server's RatingGate scopes by — there is NO client-passed rating-filter param on /media per the server read; that is the existing contract this step rides, and true filtered-response semantics remain unverifiable without a live server per the step's could-not-verify clause). New `verifyPin` store action surfaces catalog copy (`profile.pin_mismatch`/`profile.no_pin` added to the client error catalog) and returns false on refusal. New `src/components/ui/ProfilePinSheet.tsx`: the PIN sheet now verifies against the server before switching (replaces the inline 'Courtesy PIN' on-device form-check modal in `ProfileSelectScreen`, whose M-MOBILE-66/MOB-2 honesty comments are retired with it — copy flips from 'Courtesy PIN'/'Active (this device)' to 'PIN protected'/'Active'). `loadProfiles` prefers the server-side `is_active` profile over the stale AsyncStorage-id rehydration. DISCLOSED GOLDEN MOVES: profileGateHonesty.test.ts re-blessed (MOB-S2 pins OLD courtesy-copy TRUE — the step's whole point is killing that; new version pins the honest server-verified copy), routeManifest.gate coverage census rotated ProfileManager 7→9 (both new tuples were already vendored in the server manifest; tuple-exact leg passes). Report-only: three gate tests were RED on pristine base 7cc4026 before this lane (textScalePolicy M-MOBILE-45 floor: MediaCard.tsx:145 + AdminTasksScreen.tsx:222; keyboardAndSkeleton M-MOBILE-47 ×2 SearchSheet) — disk-proven pre-existing, untouched. Edge noted: deleting the active profile leaves its scoped token vaulted until the next switch (server 401/refresh path handles it). Gates: tsc --noEmit clean; targeted jest (ProfileManager, useProfileStore, profileGateHonesty, safeAreaEdges, routeManifest.gate) green — 100 passed, only the 3 pre-existing reds remain.

- README audio-track honesty split: the player feature list no longer sells audio-track selection as a live capability. Subtitle selection is stated as live (applied through the native `subtitleUrl` arm); audio-track selection is stated as preference-only — the choice persists, the native bridges do not yet switch the played audio, and the picker's in-app note says so (phlix-mobile-once-010). Three sites corrected: Media Playback bullet, the reworded **Subtitle & Audio Tracks** bullet, and the App Language track-menu sentence.
- The typed player bridge interface now PROVISIONS the audio-track switch: `PHLIX_PLAYER_COMMANDS` gains `setAudioTrack` (name frozen ahead of the S-mobile-once-10b iOS/Android arms), with a new `PHLIX_PLAYER_PENDING_COMMANDS` roster honestly enumerating interface names that live on NEITHER manager (currently exactly `setAudioTrack`). `PHLIX_PLAYER_CROSS_PLATFORM_COMMANDS` stays the six dispatchable-safe commands until graduation.
- `dispatchPlayerCommand` fails fast: dispatching a pending command throws a named error instead of vanishing silently into a bridge with no branch for it. The audio picker still persists-only — no premature dispatch, no audio-bearing native prop.
- `NativeAudioSelectionBoundary.test.ts` re-anchored from the flat refusal law to the staged graduation law: declared surface === live bridge set ∪ pending roster, the pending roster is pinned to `['setAudioTrack']` and pinned ABSENT from both parsed managers (both-direction tripwires — landing the native arms without retiring the pending entry reddens the equality; so does dispatching it), every declared audio-ish name must be pending, and PlayerScreen's dispatch sites are pinned to the live bridge set with the fail-fast seam asserted. All S-native-01 pins (reactTag-first, unified names, no-selection-API absence on both platforms) unchanged.
- PlayerScreen's `AUDIO_TRACK_APPLY_UNSUPPORTED_NATIVE` copy and the S407 docblock updated to the staged truth (command declared, native arms named to S-mobile-once-10b); retirement of the note rides that graduation.

- Added "Add to Collection" action sheet: new `AddToCollectionSheet` component lists the user's hand-editable collections (smart collections hidden with a disclosure note), supports multi-select, and calls `addItem` for single items or `bulkAdd` for batches (S-mobile-once-11).
- `MediaDetailScreen` gains an "Add to Collection" row (authenticated users) plus an "Add Shown Episodes" row on series detail that batches the currently displayed episode window; `MediaCard` responds to a long-press with the same sheet for that item.
- `useCollectionStore` gains a `bulkAdd` mutator following the existing `addItem` law (clears/sets `currentError`, rethrows, reloads the collection when it is the open one), wired to `CollectionManager.bulkAdd` (`POST /collections/{id}/bulk-add`).
- Tests: store `bulkAdd` law pins (success reload, rethrow + error, no reload when not open) and a new `AddToCollectionSheet` suite covering listing/filtering, lazy load, single-item `addItem`, batch `bulkAdd`, multi-collection adds, and selection reset on reopen.

- Add playback-rate control: native `setPlaybackRate` command arms on iOS (AVPlayer.rate, 0.5-3.0 clamp, survives recreation) + Android (Media3 PlaybackParameters) and a 0.5x-3x speed sheet on PlayerScreen (phlix-mobile-once-012).

- Picture-in-picture is now live on Android, not just iOS: the 📺 control renders on both platforms (the `Platform.OS === 'ios'` render gate is widened), the Android view accepts the `startPiP`/`stopPiP` bridge commands the iOS-only carve-out retired, `MainActivity` declares `supportsPictureInPicture` and drives `enterPictureInPictureMode` with the video's real aspect ratio, and the host-pause auto-pause defers while the PiP window owns playback so the floating video keeps running. Both PiP exit edges (explicit stop and system dismissal) pause the player, and devices without the PiP system feature decline cleanly instead of hiding the control as decoration. The iOS/Android command-name sets now fully coincide (finding mobile-once-031, S-mobile-once-13).

- downloads: completed rows play offline via the tested navigate->Player->getItemLocalPath chain; new DownloadOptionsSheet collects quality + subtitle selections at creation time and the options ride the download task through queue, retry and persistence (phlix-mobile-once-030)

- Enforce the monotonic version-identity law for sideload upgrades: `src/__tests__/versionSync.test.ts` now fails loud when minor/patch leave the 0..999 versionCode digit bands (an out-of-band component silently aliases the next version's stamp — `1.0.1000` and `1.1.0` both packed to `1001000`), refuses non-numeric/short cores and codes past Android's 32-bit versionCode ceiling, pins in-band strict ordering, and documents the prerelease policy band (a `-prerelease` suffix never moves the versionCode). [S-mobile-once-27, phlix-mobile-once-022/049]
- `docs/signing.md`: truthful `KEYSTORE_*` env-driven release-signing recipe (FILE/PASSWORD/ALIAS/KEY_PASSWORD contract, `$RUNNER_TEMP`-confined keystore, fail-loud on a partial set, debug-sign fallback until wired) replacing the stale keystore.properties flow, and a Release Checklist version-bump row tying every published artifact to a fresh in-band stamp. [S-mobile-once-27]

- Android release posture (phlix-mobile-once-025): code shrinking is now property-gated — `-PenableMinify` drives `phlixEnableMinify` in `android/app/build.gradle` while default `assembleRelease` stays the unminified debug-signed sideload artifact — and a new `android-r8-probe` CI leg runs `assembleRelease -PenableMinify` on every push, so the first real R8 exercise against this graph happens in CI, not on a store bring-up day; the `android.enableR8.fullMode` flag is re-prosed from "DORMANT" to wired-with-effect, `docs/signing.md` gains the separate store-bring-up lane note, and `androidReleaseNotes.gate.test.ts` / `workflowInstalls.gate.test.ts` (leg count 5→6) are re-anchored to that truth. [S-mobile-once-30]

- Quick-Connect approver leg: authenticated pairing-code screen (GET status + POST approve) with code/secret entry, server-alphabet shape gate, honest pending/approved/denied/expired copy, deep-link park from LoginScreen; no new wire codes and friendly-error catalog copy deliberately skipped (apiErrorMessage fallback already honest).

- **SyncPlay protocol delegated to `@phlix/syncplay`** (phlix-mobile-once-034, medium): the hand-rolled watch-party state machine in `src/syncplay/SyncPlayService.ts` (local NTP `TimeSync` copy, the frame-routing switch and every per-type handler across ~1,700 lines) is replaced by the library's `SyncPlayClient`, reached through a new React-Native transport adapter `src/syncplay/SyncPlayTransport.ts`. The adapter owns the socket-facing plumbing the library deliberately leaves to transports — the send sink (SEND_FAILED loud rail, watchdog arming at actual frame egress), the inbound size-cap/JSON boundary with the legacy loud wordings, the store-truth priming seam (the mobile store is the session truth that survives reconnects; the library cache re-primes from it when frames land before the first snapshot), and the two verbs the library carries no sender for: the bare `syncplay_group_list` request (`requestGroupList()`, answer mirrored to the new `onGroupListUpdate` event) and the `syncplay_host_transfer` offer (`requestHostTransfer(memberId)`, SPEC §724-729 wire keys). The service keeps the mobile shell byte-compatible: endpoint law, generation guards, the capped equal-jitter reconnect ladder with park-at-cap re-arm, the 30 s sync cadence + pong watchdog, background/foreground handling, the group-gate cache, `your_id` identity adoption and the SECONDS decode law. Screens and store consumers need no changes; `SyncPlayService` is now additionally exported as a class (two-socket unit proof).
- Library-law deltas (disclosed): the `playback_play/pause/seek` family is now self-echo suppressed (a member's own claimed command never re-enters as a command — library law); a `time_pong` lands only against the outstanding ping (an omitted `client_time` auto-matches; bare/mismatched pongs drop silently and the watchdog stays armed); `INFO` join announces require the cached group (SPEC §6); the command family is group-gated inbound (covered by the priming seam); `server_time` values in the `4e9..1e12` gap now fall back to the synchronized clock instead of a millisecond scaling guess (the seek unit-normalization boundary test was re-anchored to the library law); the group wire fixture's `current_media_duration: 5400` fiction was corrected to the SPEC §4.1 milliseconds (`5_400_000`) — the library's position clamp consumes that ceiling and convicted the stale fixture. A non-hex cached gate digest is now dropped with a loud warning instead of riding the wire (the library parses digests fail-fast).
- Could not verify: multi-device watch-party feel (needs two devices + a server; unit/two-socket tests only).

- **SyncPlay chat + typing send paths and an overlay composer** (`src/syncplay/SyncPlayService.ts`, `src/components/syncplay/SyncPlayOverlay.tsx`, `src/store/syncplayStore.ts`) — watch-party chat was receive-only on mobile: the service handled `syncplay_chat` frames but had no send verb, the `onMemberTyping` arm was a documented refusal, and the syncplay chrome carried no composer. Now `sendChat()` / `sendTyping()` emit the library-consistent wire shapes (`{group_id, member_id, message}` / `{group_id, member_id, is_typing}`), inbound typing edges land on a room-scoped store rail, and the pill opens a bottom-sheet composer with draft, send-gate, and typing announcement. Laws honored: the chat echo from the server is the transcript source (no local append on send), blank sends are gated at the button (the server drops blanks in silence), typing is announced on empty-boundary edges only (never per keystroke), and the rails are wiped by leaving/switching the room exactly like the MW-125 queue. [S-mobile-once-35] (finding phlix-mobile-once-035)
- **Typing rail expires on departure and binds to roster presence** (`src/components/syncplay/SyncPlayOverlay.tsx`, `src/syncplay/SyncPlayService.ts`) — SPEC §4.3 makes the consumer own typing expiry: a typer that vanishes never sends the `false` edge, and the rail rendered "typing…" forever. The overlay's announcement is now presence-bound (ids off the current roster render nothing; the "Someone" fallback is deleted), and the service's `onMemberLeft` arm clears that member off the typing rail (same-ref idempotent when absent, so it cannot churn). [S-mobile-once-35 fix1] (review r1 MAJOR-1)

- Home rails: "Next Up" (`GET /users/me/next-up`) and "Most Watched" (`GET /media/most-watched`) MediaLists on HomeScreen, signed-in-gated, graceful partial failure (never fed to the M-MOBILE-02 blackout policy — sealed three-key shape untouched).
- MediaDetail manual watched marking: ✓/○ toggle in the user-data row via `POST /media/{id}/watched` / `POST /media/{id}/unwatched` (optimistic, revert-on-failure, busy-guarded).
- MediaDetail Trailers section (`GET /media/{id}/trailers`, informational cards — trailer URLs may be external) and Similar Titles rail (`GET /media/{id}/similar`, navigable cards; camelCase `posterUrl` wire truth honored).
- Settings → Account: "Active Sessions" sheet listing `GET /auth/sessions` with per-session revoke (`DELETE /auth/sessions/{id}`); the current device's session is tagged and revoke-disabled.
- Settings → Playback: cross-device Audio/Subtitle language pickers backed by `GET/PUT /users/me/settings` (`preferred_audio_language` / `preferred_subtitle_language`) — pull on mount, optimistic push with revert on failure.
- `UserManager` API surface: `getNextUp`, `getMostWatched`, `getTrailers`, `getSimilar`, `listAuthSessions`, `revokeAuthSession`; `PlaybackManager`: `markWatched`, `markUnwatched`.
- Types: `Trailer`, `SimilarItem`, `AuthSession` wire shapes in `src/types/media.ts`.
- `UserManager.test.ts` +6, `PlaybackManager.test.ts` +2 (exact paths incl. `encodeURIComponent` legs); `MediaDetailScreen.test.tsx` UserManager manual mock extended for the extras effect + hermetic PlaybackManager stub; route-manifest gate coverage rotated UserManager 6→12, PlaybackManager 4→6 (measured red → green same commit).
- `sequencedLoaders.test.tsx` S-ui-20 HomeScreen trio fails identically at origin/master 3bda5c8 (probe worktree) — pre-existing foreign red (zustand/`useSyncExternalStore` vs the file's react mock), not lane-caused, left untouched.

- Screen-level mocked unit tests completing finding-036 acceptance for the rail-priority slice (part-1 @8d58457 landed the wiring + API-door tests; this is the mounted-screen half, hook-host convention): - `homeDiscoveryRails.test.ts` (new): HomeSource-pin laws for the Next Up / Most Watched rails — signed-in gate on both requests, `.catch(() => [])` graceful-hide, the sealed `homeServerBlackout` input stays exactly three keys with NO rail-failure flags (discovery outages can never blank home), and each section mounts only when non-empty on its intended door (Next Up = resume door, Most Watched = browse door). - `MediaDetailScreen.test.tsx` (+2 describes, mock factories now export `__playbackManager` / `__userManager` handles): the ✓/○ watched toggle through the real `handleToggleWatched` — seeds from `user_data.watched` both ways, optimistic flip visible while the POST is in flight, busy-guard refuses a second dispatch at the handler level, un-mark uses the sibling door, rejection reverts the flip and Alerts 'Watched Failed' with the server message; Trailers/Similar extras through the real generation-guarded effect — empty lists render nothing, seeded lists paint the informational cards ('youtube · 1080p' meta) and navigate similar rows to their own `MediaDetail`, a rejected rail swallows to [] and the survivor still paints. - `SettingsScreen.sessionsPrefs.test.tsx` (new, defaultQuality-fixture port + UserManager mock): P4 Active Sessions — guests get no row/no fetch, sheet open lists `/auth/sessions` once, current device tagged + revoke-disabled (self-logout hazard), nameless rows fall back to `device_type`, revoke DELETEs one session then refetches, list failure Alerts 'Sessions Failed' with an honest empty sheet, revoke failure Alerts 'Revoke Failed' without refetching, close dismisses silently. P5 language prefs — mount pull seeds both store mirrors from the two whitelisted string keys only (absent/non-string legs untouched, rejected pull silent), rows display curated labels or the raw server value, pickers mount only when open with the current option checked, audio/subtitle writes each push EXACTLY one whitelisted key, same-value press is a no-op, rejected push reverts the mirror (optimistic write then revert) and Alerts 'Settings Failed'.
- Zero production-code changes in this part: the five priorities' call sites, API doors, types, and route-manifest coverage were verified live at origin/master @8ebe3d81 (grep battery + suites) and left byte-identical.
- Gate evidence: targeted jest battery 7 suites / 84 tests green at the fix head (new 29 legs + pre-existing quality/detail/api/routeManifest suites); `tsc --noEmit` rc=0; eslint clean on all three touched files. `sequencedLoaders.test.tsx` S-ui-20 trio remains pre-existing foreign red — untouched, excluded from this lane's battery.

- Admin parity slice wiring (S-mobile-once-37b, part 2 of S-mobile-once-37): the part-1 health/metrics, active-streams, and maintenance-tasks screens are now declared routes (`AdminHealth` / `AdminStreams` / `AdminTasks`), registered on the admin Stack, and reachable from entry cards on the Admin dashboard; each screen keeps its `is_admin` self-guard. README documents the remaining web-only admin surfaces as intentionally **not on mobile** (webhooks + webhook logs, full remote-access config, DLNA control, transcoding settings, services/OAuth clients, updates, restart, duplicates/merge, admin history, requests queue, cast-device admin, SyncPlay group admin, collections curation). New source-shape gate `adminParitySlice.gate.test.ts` pins declaration/registration/entry-cards/guards/doc-note.

- feat(themes): mobile theme SELECTION now exists. Settings gains an Appearance section (signed-in only) whose picker lists the built-in themes plus the server's installed plugin-theme gallery, persisting the choice as a single-key `PUT /users/me/settings {theme}` through the themeManager facade door — the same optimistic-mirror/revert-on-reject shape as the language rows. On every verified login path the effective theme is read and resolved (`themeManager.applyEffectiveTheme()`): the mapped palette bundle (id + palette + disclosure note + dark flag) is written into the settings store (`themePalette`/`serverThemeNote`/`serverThemeDark`, never blob-persisted; `serverTheme` id kept as a device-global mirror), where it is EXPOSED FOR INCREMENTAL ADOPTION — as of this step no app surface consumes `themePalette` yet (the visible result is the Appearance row label, checkmark and disclosure note); consumer wiring, starting with the status bar, lands in S-mobile-once-38b. The mapping law itself (`src/theme/serverTheme.ts`): plugin themes are layered from their own tokens over their `extends` chain onto a built-in base with a React-Native-renderability gate per slot (hex/rgb(a) adopted, `var()`/CSS-math lose the slot to the base); an id the server no longer knows renders the Nocturne palette with a disclosure note; a hub deployment (no `/themes`) or unreachable server degrades silently to the boot palette. Wire law: ids only, never display names; `dark` follows the server gallery flag. New: `src/theme/serverTheme.ts`, `src/api/ThemeManager.ts`, `docs/themes.md`, suites `serverTheme`/`ThemeManager`/`useAuthStore.theme`/`SettingsScreen.theme`; the settings store gains the `serverTheme` mirror plus the transient slots.

- feat(themes): the theme CONSUMERS land (part 2/2 of the phlix-mobile-once-038 split, discharging part 1's disclosure "consumer wiring, starting with the status bar, lands in S-mobile-once-38b"). React Native 0.88's StatusBar is a declarative props stack (mount-push/unmount-pop, per-prop last-non-null wins) that tracks ONLY `barStyle`/`hidden` — the legacy Android `backgroundColor`/`translucent` props were removed from the component and its stack entirely, and the imperative `set*` methods are overridden by any later mount — so the theme flows through the app's two declared doors instead of any single-site call. New `src/theme/useTheme.ts`: `barStyleForShell(dark)` (pure contrast rule: dark shells — Nocturne/Midnight/every plugin theme by default — get `light-content`, Daylight gets `dark-content`), the live selectors `useStatusBarBarStyle()`/`useThemeShellColor()` (primitive-slot reads) and `useThemePalette()`, the documented door for incremental surface conversion. `App.tsx` (root door) and `SafeContainer.tsx` (per-screen door, 90 mounted JSX doors across 35 files (r1 measured 91 JSX matches incl the SafeContainer.tsx:30 generic-annotation false positive; fix1 truth-cured again at 50417a4e: grep -rof '<SafeContainer' src/ = 91; the earlier '228' figure matched no disk count — cured per r1 review)) now declare `barStyle={useStatusBarBarStyle()}` live; at the untouched store defaults both doors byte-reproduce the pre-38b static posture (`light-content`, shell `#0f0f1a` — literal-pinned boot-parity tests), and a live theme change reflows them without remount. SafeContainer's unpass-through shell default becomes the LIVE palette `appBackground` (an explicit caller `backgroundColor` still wins the shell; the contrast rule stays the theme's dark flag). `PlayerScreen`'s own `<StatusBar hidden />` is fullscreen intent and stays untouched. No new wire surface, no store shape change: the doors consume exactly the bundle part 1 exposed. Docs: `docs/themes.md` gains the chrome-wiring section (RN-stack law, doors, incremental-adoption posture). New suite `src/theme/__tests__/useTheme.test.ts` (8 tests: pure rule x2, boot parity with pinned literals, live-follow, palette identity, SafeContainer default/reflow/explicit-shell + the pinned RN-0.88 truth that the bar receives no color prop). Battery: targeted 6 suites 84 green; full `jest --runInBand` 193 suites/2999 tests with the SAME 11 pre-existing failures as a clean base clone at f303a71 (sorted ●-signature diff identical: M-MOBILE-45/47, MW-045, S-ui-16/20/33 classes in files this step never touches); `tsc --noEmit` 0, eslint 0 on changed.
- 2026-12-04 (fix2 81076d5): stamp correction — the r2 review proved the doc "measured 2026-12-06" ran two days ahead of fix1 50417a4e own commit date; the measurement genuinely ran 2026-12-04 (host clock + fix1 author/committer dates), so the repo doc now states "measured 2026-12-04". Figures 90 mounted doors / 35 files / 91 raw matches were re-verified true at r2 and are untouched.

- Settings now has an About section: a minimal About screen (route `About`, deep-linkable as `phlix://about`) showing the app version and user-facing documentation links (Getting Started, Mobile Guide, FAQ, Docs Home) that open in the system browser (phlix-mobile-once-044). The version copy is derived from package.json — the Settings footer literal stays the sole pinned literal per the versionSync single-source law — and the route registers across the types/navigator/linking trio the registeredRoutesGuard keeps honest.

- Add player slide gestures + aspect control: right-half vertical drag drives the live `volume` prop, left-half drag drives session brightness committed through the staged `setBrightness` guard (pure classifier in doubleTapSeek.ts; up raises, taps keep their chrome meaning), and a new aspect pill opens a Fit/Fill/Stretch sheet dispatching the staged `setVideoGravity` command on graduation — both arms graduate natively with S-mobile-once-55b (phlix-mobile-once-056).

- Land the native halves of the player brightness and aspect controls: iOS gains a `setBrightness` extern (writes `UIScreen.main.brightness`, view-side clamp) and a `setVideoGravity` extern (maps `fit`/`fill`/`stretch` onto `AVPlayerLayerVideoGravity`, stored and re-adopted across player recreations); Android gains the matching `receiveCommand` branches (`WindowManager` `screenBrightness` over the activity window — app-scoped vs iOS's system-wide, a disclosed platform divergence — and `AspectRatioFrameLayout.RESIZE_MODE_*` resize modes, stored view-side). Both command names graduate out of the staged-pending roster (now empty) into the live cross-platform set of nine; gesture and aspect picks dispatch end-to-end (phlix-mobile-once-056, part 2/2).

- Land the interim push substitute and document the deliberate skip: `NotificationService.notifyRecentlyAdded` announces titles above a high-water id mark as a local "New on Phlix" notification (first observation is a silent baseline — history is not news; stable notification id so the shade summary replaces itself; rides the general channel with `data.type = 'new_content'` so the existing press router lane handles it like a future real push), and `HomeScreen` polls the Recently Added rail on `useAppActiveInterval` gated by the Notifications switch (reactive disarm; the watermark does not advance while off, so re-enabling re-bases silently instead of firing a backlog burst). README gains a "Push posture (deliberate skip)" section and DEVELOPER.md a matching one: FCM/APNs stay OUT of scope until the owner provisions the push infra (project keys, APNs certs, server sender) — full push is a separate infrastructure project, not a code change (phlix-mobile-once-057).

- Settings: Playback card gained a "Default video quality" row (Auto/2160p/1080p/720p/480p) bound to the persisted `defaultQuality` store field, which was previously reachable only from inside a playback session [S-mobile-once-57, review phlix-mobile-once-058]

- fix(native): iOS player commands now route by reactTag on the view-manager (they were silently dead before), command names unified with Android (setVolume/setMuted), iOS volume/muted apply live to the running player instead of only at next load, and src/native/types.ts declares the real command surface (PhlixPlayerInterface's phantom module methods removed). Device-build leg not observable in this venue; JS-side acceptance ran via tsc + NativeAudioSelectionBoundary/PlayerScreen suites. [S-native-01] (phlix-mobile-native-001, phlix-mobile-native-029, phlix-mobile-native-030)

- iOS: switching subtitles no longer tears down and rebuilds the player — the selection is applied to the live item and the playhead survives the change (previously a subtitle swap restarted playback with no rendering gain). Where the loaded source carries an embedded legible media-selection group (muxed/direct-play files), the track picked from the rail is now actually selected on the live asset, and choosing "Off" deselects it.

### Fixed — iOS player: explicit teardown on drop, audio-session deactivation, interruption/route observers (phlix-mobile-native-027/028) — 2026-12-04

`ios/LocalPods/PhlixPlayer/PhlixPlayerView.swift`: the wrapper now owns a
single terminal-release entry point, `teardown()` — the iOS mirror of
Android's `onDropViewInstance()`/`releasePlayer()` (PhlixPlayerView.kt:499/
:486). It runs `cleanup()` (time observer, KVO, NotificationCenter), stops
and releases Picture-in-Picture, drops the `playerLayer`→player retention
edge, and deactivates the shared playback session with
`setActive(false, options: .notifyOthersOnDeactivation)` (fail-soft). The
hook is `removeFromSuperview()`, the drop signal the RN 0.88 Fabric
legacy-view interop adapter actually sends (verified in
RCTLegacyViewManagerInteropCoordinatorAdapter.mm); `deinit` runs the same
teardown, and neither is trusted alone — the S-native-01 tag registry can
keep a recycled wrapper alive with no deinit ever firing (finding 027's
audio-session pin). Per load, interruption and route-change observers are
now armed (stripped by the same `cleanup()`): interruption `.began` pauses
through the existing `pause()` when (and only when) something was actually
running — honest single `'pause'` event, no fabricated play-state churn;
route-change pauses only on `.oldDeviceUnavailable` (headphones/Bluetooth
sink pulled); `.ended` deliberately does not auto-resume — a resumed `'play'`
the JS side never asked for would falsify the event grammar. No new exported
command: the JS-visible surface stays pinned 1:1 with the src/native command
manifest (release is native-lifecycle-driven on both platforms). Runtime
proof requires a device build; CI-side the bridge-surface parity pins
(NativeAudioSelectionBoundary) stay green.

- Android player: the 1 Hz progress runnable no longer re-posts unconditionally — emission and re-post sit inside the isPlaying gate and onIsPlayingChanged is the sole arm/disarm point, so a paused/buffering/ended view costs zero main-looper wakeups; seekTo now emits one progress event per seek so a scrub while paused surfaces the new position to the JS UI (native-018). releasePlayer also clears playerView?.player so the detach path no longer leaves the PlayerView bound to a released ExoPlayer (native-041).

- Android downloads publish atomically and COMPLETE only after byte accounting validates: the stream lands on `<dest>.part` (the final path is never written in place), completion requires the written count to equal the known total (unknown totals are the only exemption), a shortfall is an honest EVENT_ERROR that keeps the .part resumable, and only then an atomic rename puts the file at its real name — a crash mid-stream can no longer leave a half-written "downloaded" file the player would open (finding mobile-native-002).
- The Android resume arm now trusts the server, not its own hope: continuation is honored only on a 206 whose Content-Range starts exactly at the offset we asked to continue from; a server answering Range with a 200 gets a clean restart from 0 (the .part is truncated and the full body rewrites), and a 206 for some other range fails closed instead of appending foreign bytes at a bogus seek position (finding mobile-native-003).
- A bad download URL can no longer kill the app process: the URL is parsed to http(s) on the caller thread BEFORE the downloader thread exists (refusal rides the EVENT_ERROR contract), and the thread body's sole catch widened from IOException to Throwable — RuntimeExceptions and Errors on the bare download thread previously reached the default handler, and Android terminates the process there (finding mobile-native-004).
- Venue honesty: the Gradle/device build of PhlixDownloaderModule.kt is impossible in this execution environment (no Android toolchain here — same posture as every prior native lane in this repo). The four stream laws are instead pinned as permanent jest source-shape guards in `src/services/__tests__/DownloadService.test.ts` (S-native-07 describe; red-first convicted at HEAD, green after the cure), matching the repo's established fs-read gate precedent for the Kotlin/Swift lanes. The JS mirror (DownloadService.test.ts + failureCopy table) runs green under jest; on-device verification of the rename/resume paths remains owner-gated.

- Android download tasks are now owned by the generation that started them: every control carries its own identity, map removals are compare-and-swap (`controls.remove(taskId, control)`), and a superseded worker can no longer evict a live task's registration or fire a bogus EVENT_ERROR against it when its own stream dies mid-handover (finding mobile-native-014). Starting a fresh download for a taskId that is still in flight now also cancels the previous OkHttp call outright instead of leaving it burning bandwidth against the new generation's file.
- Cancel is honest about its window: `cancelDownload` flags the control and calls `Call.cancel()` — it no longer deletes the registration out from under the still-running thread, so the writer's late IOException is recognized as the cancel it was, instead of surfacing a spurious failed-task error the UI never asked for. The cancelled control's entry is swept by the thread's own `finally`, and the success path claims its slot with the same compare-and-swap BEFORE emitting COMPLETE, so a cancel racing the final rename can never unlink the bytes a COMPLETE is about to announce (finding mobile-native-015).
- Delete/cleanup closes the orphan gap: `deleteDownload` now honors every TERMINAL row — completed, failed and cancelled — not just completed ones, so clearing a failed or cancelled download finally unlinks the partial bytes that row still names (with the native `.part`-sibling sweep S-native-07 added) instead of orphaning them forever the moment the list row disappears; non-terminal rows stay the cancel lane's contract (finding mobile-native-013).
- Venue honesty: the Gradle/device build of PhlixDownloaderModule.kt is impossible in this execution environment (no Android toolchain here — same posture as every prior native lane in this repo). The lifecycle laws (identity CAS everywhere, stored Call, cancel-without-eviction, ownsSlot catch guard, finally-sweep, pre-thread refusals as emit-only, cancel-aware publish leg) are instead pinned as permanent jest source-shape guards in `src/services/__tests__/DownloadService.test.ts` (S-native-08 describe; red-first convicted at HEAD, green after the cure), and the delete-lane widening runs as real behavioral jest. On-device verification of the cancel/rename race remains owner-gated.

- `PhlixDownloader.swift` bookkeeping dicts (tasks/destinations/resumeData/identifierToTaskId — the data race: plain CoW dicts mutated from the RN module queue and the URLSession delegate queue concurrently) are now owned exclusively by a serial OperationQueue (`maxConcurrentOperationCount = 1`): the session is constructed with `delegateQueue: sessionQueue` and every exported RN method hops its whole body onto that queue before touching state. Zero dict accesses remain on the module queue (grep proof, 33 sites all inside delegate callbacks / addOperation bodies / the delegate-only cleanup).
- PROGRESS events now ride a 512KiB watermark mirroring Android's `PROGRESS_THROTTLE_BYTES` (`PhlixDownloaderModule.kt:39`): `didWriteData` emits only when `totalBytesWritten - lastEmitted >= 512KiB`; `didFinishDownloadingTo` emits one unconditional final PROGRESS carrying the absolute byte count before COMPLETE (Android post-loop final-emit law), so throttling can never strand the JS store short of the true total.
- Pause completion arm now drops the `identifierToTaskId` entry (fixes the per-pause reverse-map leak: `didCompleteWithError` early-returned whenever resume data was captured), making the delegate lookup the single suppression point; the stray `NSURLErrorCancelled` kError after a resumeData-less pause is suppressed with it. Watermark entries clear on every new/removed task. No event names, payload keys, or signatures changed; no new wire error codes; `resumeOffset`/`totalBytesHint` remain ignored (E4-native TODO owns the stale-URL resume redesign).
- r1: a move failure during completion no longer leaks its bookkeeping — `didFinishDownloadingTo`'s catch now calls `cleanup()` before its kError return (same shape as the destination-guard arm). Completion progress now reads the real `URLSessionTask` API (`countOfBytesExpectedToReceive`); the r0 `countOfBytesExpectedToWrite` task property does not exist on Apple platforms and reddened Build iOS 47094324841 — `src/__tests__/iosDownloaderLaws.gate.test.ts` (6 legs, measured 6/6 red at 8bc85aa / green at tip, 7 mutation self-proofs) now pins that property name out of existence along with all three r0 laws. `hasListeners` RN-queue/sessionQueue race documented in-source as benign per RN contract (RN 029 follow-up owns the actor wrapper).

- Background URLSession relaunch handoff (phlix-mobile-native-006): AppDelegate implements `application(_:handleEventsForBackgroundURLSession:completionHandler:)` and reaches the static-library pod through the ObjC runtime (no import exists); the pod retains the completion handler under a lock, re-adopts the background session after merging a persisted destinations ledger (gap-fill only, live map wins), and flushes the handler on `urlSessionDidFinishEvents`. `didFinishDownloadingTo` resolves an unknown taskIdentifier through the stamped `task.taskDescription` with map backfill and ledger merge, so a finished file is never silently dropped; a destination the ledger never learned of now surfaces as kError instead of a void return.
- Resume honesty (phlix-mobile-native-007): pause tokens carry the original request path and the bytes truly captured at pause; `startDownload` consumes a token only when the fresh signed URL has the same path and the offset claim does not exceed the captured bytes, otherwise the token is discarded and the supplied URL is re-streamed (never the stale embedded request). `byProducingResumeData` yielding nil now emits kError and NOT kPaused — the false-resumability lie chain into the store's resumeOffset is closed.
- Completion honesty (phlix-mobile-native-008): the completed temp file moves onto the final path only after the 2xx HTTPURLResponse status gate AND the non-empty / announced-exact-size sanity gate; refusals emit kError (the wrong signed-URL 403 error page can no longer be reported as a COMPLETE media file).
- Backup exclusion (phlix-mobile-native-034): completed downloads get `isExcludedFromBackupKey` set on the final file after the move, and the ledger file itself is excluded — gigabyte-scale re-downloadable media no longer rides into iCloud.
- Source-shape gate battery `src/__tests__/sNative10BackgroundLaws.gate.test.ts` (13 tests; mutation self-proofs: bridge removal 2-red, pause-lie restoration 2-red, backup-attribute-before-move 1-red, relaunch-fallback removal 1-red); tsc exit 0; targeted jest 7 suites 96/96. Landed via clone-replay as 3adaf5d atop origin aa6c896 (adopted the S-native-09 r1 `countOfBytesExpectedToReceive` correction during merge).
- test(ios) r1: battery leg (5a) now pins the size gate's source verbatim (`let expected = max(0, downloadTask.countOfBytesExpectedToReceive)`), convicting both constant-neuter and stale-property swaps that previously left it green [S-native-10 r1].

- iOS relaunch now re-adopts IN-FLIGHT downloads, not just completed ones: `ensureBackgroundSessionAdopted` rebuilds the taskId↔task maps from `session.getAllTasks` (running/suspended tasks whose stamped `taskDescription` still anchors in the persisted destinations ledger, hopped back onto the serial session queue), and the progress + terminal-failure delegate callbacks (`didWriteData`, `didCompleteWithError`) share one ledger-anchored resolver with a `taskDescription` fallback — a download that FAILS after a process death now emits `kError` instead of stranding its JS store row in 'downloading' forever, while settled/cancelled tasks' late callbacks stay silent; `didCompleteWithError` early-exits the nil-error success before resolving (no post-success map re-pollution); the nil-resume-data pause arm settles destination + ledger before its honest `kError` so Foundation's follow-up cancel echo cannot overwrite it (S-native-10b, phlix-mobile-native-006; part 2/3 of the S-native-10 background-completion split — remaining legs land in S-native-10c).

- iOS: `UIBackgroundModes` now declares `fetch` alongside `audio` (S-native-10c, plan step S-native-10 part 3/3). The background-download relaunch machinery shipped in S-native-10/-10b (retained `handleEventsForBackgroundURLSession` handler + session re-adoption + ledger-anchored task resolution) is driven by the system transfer daemon via `URLSessionConfiguration.background` + `sessionSendsLaunchEvents`, which needs no declared mode — and `UIBackgroundModes` has no download/background-transfer value (an invented one fails App Store validation). `fetch` is the documented mode covering background network content retrieval and is the entry the plan mandates for this capability; the plist carries an honest XML comment recording exactly that.
- Tests: `iosInfoPlist.gate.test.ts` gains the background-transfer leg — pins BOTH `audio` and `fetch` present in `UIBackgroundModes` and that every declared value is one of Apple's fourteen documented modes (the invented-transfer-value class stays convicted). Mutation-proven: deleting the `fetch` string reddens the presence pin; swapping in a `background-downloads` value reddens the documented-value pin.

- Android PhlixDownloader: gate EVENT_* emits behind an addListener/removeListeners count, restoring hasListeners parity with the iOS module's startObserving/stopObserving gate (native-031). Pinned by a source-text fs-read test (listenerCount guard/increment/floor + iOS symmetry) in DownloadService.test.ts.

- Download queue self-heals across process death: persisted `downloading` rows are zombies (the native downloader registries died with the app), so the storage restore boundary now rewrites them to `queued`, writes the repair back to AsyncStorage, and the boot pump immediately re-issues them with their saved resume offsets — two stuck rows can no longer wedge the whole queue forever (finding mobile-native-011).
- The queue pump fills every free slot in one kick instead of starting exactly one task per event, so several queued downloads (or a swept boot set) start concurrently up to the limit of 2 (finding mobile-native-025).

- **Android downloader runs on WorkManager (S-native-13, finding phlix-mobile-native-012):** the native download engine moved off a bare Kotlin `thread{}` inside the bridge module onto `androidx.work` (work-runtime 2.12.0) with a `NetworkType.CONNECTED` constraint and a data-sync foreground promotion (`setForegroundAsync`, fail-soft), so active pulls survive host churn and system reclaim instead of dying with the process. The React surface is unchanged: same `PhlixDownloader` module name, same guards and refusal strings answered on the caller thread, same four `PhlixDownload*` events and identity-keyed cancel/pause semantics. Download law (identity-sweeps, 206/Content-Range resume validation, `.part` staging with atomic publish, byte-accounted COMPLETE) is preserved verbatim in the new engine trio (facade / `PhlixDownloadRegistry` / `PhlixDownloadWorker`); the worker independently re-validates containment and URL scheme before registering anything, because persisted `InputData` can start a headless worker that never passed a bridge guard. Declaration layer: `FOREGROUND_SERVICE_DATA_SYNC` permission plus the Android-14 `tools:node="merge"` `foregroundServiceType="dataSync"` element on the library-contributed `SystemForegroundService` entry. Source-guard pins re-anchored to the three-file layout plus five new S-native-13 pins (scheduler REPLACE, headless re-validation, fail-soft promotion, onStopped-interrupts-only, declaration layer). Verification: gradle `compileDebugKotlin` + `processDebugMainManifest` BUILD SUCCESSFUL with merged-manifest evidence; jest 5 suites / 106 tests green; no JS/TS source behavior touched (facade delegates to the same contract). UNTESTED on a device/emulator on this host (no Android runtime available) — engine semantics are pinned by source guards, as before.
- **S-native-13 fix1 (post-closure cure, carrier 393a4c47 → cure a5597d4c65ae40f15dce83b9509d16c0ff567302):** three review-r1 findings cured. MAJOR-1: `PhlixDownloadWorker` now overrides `getForegroundInfo()` (the androidx default THROWS; WorkManager calls it on the `SystemForegroundService` restore path after process reclaim) via a single shared `buildForegroundInfo()` that the in-worker fail-soft promotion also uses — same NOTIFICATION_ID/CHANNEL_ID on both paths; the mispinning test comment is replaced by a pin asserting the override itself. MAJOR-2: the base-era flag-before-interrupt supersede law is restored at the facade — `PhlixDownloadRegistry.supersedeRunning(taskId)` (mark cancelled + interrupt Call, NO eviction, NO byte sweep, clears any queue-window pause marker) runs after both guards pass and BEFORE the `enqueueUniqueWork` REPLACE, so a same-taskId re-issue can no longer fire a spurious EVENT_ERROR through the unflagged `onStopped` interrupt; `install()` stays as the worker-start backstop. MINOR-1 (choice documented per verdict): pause during the constraint-queued window now binds honestly via a process-wide `pendingPauses` marker armed by `pause()` when no control exists and consumed by `install()` — the generation starts paused and exits at its first loop check with the real EVENT_PAUSED frame before writing bytes; `supersedeRunning`/`resume`/`cancel` clear stale markers (a `WorkManager.updatePause` bind was rejected: unverifiable API shape on this SDK-less host and it cancels a RUNNING generation through the error arm; a JS optimistic flip was rejected: it lies about state the worker has not agreed to). INFO-1: the fail-soft promotion pin got a bounded slice (old slice ran to EOF so a later runDownload catch satisfied it vacuously). INFO-2: no action (headless frame-drop is by-design hasListeners parity, per verdict). JS/TS behavior surface untouched. Verification: red-first proven at the carrier (3 new/rotated pins fail exactly on their defects — missing override / missing caller-time mark / missing queue-window bind — then 69/69 green in `DownloadService.test.ts` after the cure; `DownloadService.failureCopy.test.ts` 24/24), `tsc --noEmit` RC 0, eslint on the changed test file RC 0. Kotlin cures verified by source-guard pins only: no Android SDK on this host and no build files were touched (no gradle obligation); device semantics remain UNTESTED as before.

- iOS WebAuthn ceremony lifetime (S-native-14, findings phlix-mobile-native-009/033): the ASAuthorizationController and its delegate are now stored as a strongly-held (controller, delegate) pair keyed by controller identity until the didComplete callback fires (Apple documents controller.delegate as weak — the old local-only controller could be deallocated mid-ceremony, hanging the JS promise forever); concurrent ceremonies live side by side in the map instead of the first's resolve/reject pair being orphaned by an activeDelegate overwrite; a server allowCredentials list whose ids all fail base64url decode now rejects the request (allow_credentials_invalid) instead of silently dropping the credential constraint; a missing foreground presentation anchor rejects honestly (presentation_unavailable) instead of attaching the sheet to a fabricated invisible window; and the JS service races every native ceremony against a bounded CEREMONY_TIMEOUT_MS deadline, rejecting with a typed WebAuthnTimeoutError when the bridge goes dark.

- Android `PhlixWebAuthnModule.isSupported()` no longer resolves `true` unconditionally: it now probes API level (≥26), a configured screen lock (`KeyguardManager.isDeviceSecure`), and the Play Services passkey provider state (`GoogleApiAvailability`), degrading to `false` on any failure. `play-services-base:18.3.0` declared explicitly (compile-transitive of the runtime-scoped credentials-play-services-auth POM, resolved version unchanged).
- Relying-party host binding on BOTH native bridges + the JS service: ceremonies carry `expectedRpId` (hostOf of the connected API base); a ceremony whose `rp.id`/`rpId` is missing or not the connected host (nor a registrable-domain suffix of it) is refused fail-closed before any sheet — JS `WebAuthnRpIdError` with `WEBAUTHN_RP_ID_MISMATCH` / `WEBAUTHN_RP_ID_MISSING`, native `rp_id_mismatch` / `rp_id_missing` rejections. Mirrors the token `issuedHost` pin law. Jest pair (WebAuthnService + PhlixWebAuthn) updated: new mismatch/missing/subdomain cases red-first → 22/22 green; `tsc --noEmit` clean.

- Android WebAuthn: ceremonies now run on a module-held CoroutineScope tied to the reactContext lifecycle (Job cancelled in `invalidate()`); previously each call launched on an orphan `CoroutineScope(Dispatchers.Main)` that could outlive the bridge. (S-native-16, phlix-mobile-native-032)

- The vault write-ordering law now covers the hub pair: `storeHubTokens` and `clearHubTokens` serialize on a dedicated hub vault lane, so a hub sign-out's resets can no longer bury a concurrent hub login's freshly-written pair (silent hub sign-out), while server operations never queue behind hub keycalls (disjoint slots, disjoint lanes).
- The legacy-token migration's write leg now runs on the server vault lane under an epoch counter bumped by `storeTokens`/`clearTokens` as they dequeue: an in-flight first-read migration whose captured plaintext values predate a completed revoke aborts its write instead of resurrecting the revoked tokens (or burying a fresh re-issued pair under a stale plaintext copy).

- Android cleartext posture: recorded a dated ruling in AndroidManifest.xml retaining the app-wide usesCleartextTraffic grant for user-typed self-hosted LAN servers — scoped network-security-config arm rejected as untestable in venue (NSC domains are parsed at install time; no runtime-rewrite API; the server set is not enumerable); per-connection cleartext ledger (useConnectionSecurityStore, M-MOBILE-51) named as the shipped compensating control [S-native-18 / phlix-mobile-native-035]

- Download bridge path containment (phlix-mobile-native-036): both native filesystem entry points (`PhlixDownloader.startDownload` writer and `deleteFile` on Android `PhlixDownloaderModule.kt` and iOS `PhlixDownloader.swift`) now canonicalize the JS-supplied `localPath` and require it to resolve under the documents root published as `documentsPath`; escape paths (`..` traversal or symlink redirection out of the root) fail closed — startDownload reports through the existing `PhlixDownloadError` event (the task is marked failed) and deleteFile rejects with code `path_not_allowed`. iOS additionally re-checks containment at move time, replacing the old `?? location.path` fallback that could write onto the temp location. JS-supplied honest paths are unaffected: completion still echoes the original string, preserving the `isContainedLocalPath` restore-gate law. Second layer beneath the already-sanitizing JS side (`DownloadService.getLocalPath`).

- Strip URL query strings and fragments from native player/download failure strings before they are logged or cross the RN bridge (iOS `PhlixPlayerView.swift`, Android `PhlixPlayerView.kt`, `DownloadService.handleNativeError` console line) — a failing AVKit/Media3 error can embed the signed stream URL, whose `exp`/`sig` delegation credentials previously reached the device console (adb logcat / USB-debug output). scheme+host+path are kept for field diagnosis; user-facing copy was already the MW-045 mapped prose (S-native-20, phlix-mobile-native-037).

- Offline downloads now get an honest container name: the file extension is derived from the stream URL's path (never its signed query or fragment) against a closed whitelist of video container suffixes, and a URL with an unrecognized or absent suffix — the estate server's extensionless `/media/{id}/stream` mint among them — stores NO fake `.mp4` extension. Previously every download was stamped `.mp4` whatever container actually arrived, so export/share/Quick Look could hand on a misnamed file (finding mobile-native-038, S-native-21).

- Cold start is leaner: the download and notification services no longer do any boot work while their modules are being loaded. Creating the Android notification channels, registering the foreground-event handler, reading the persisted download queue, subscribing to the native download events and arming the Wi-Fi-gate watchers all moved behind a deliberate `ensureStarted()` call — fired by the app's mount effect, and self-fired by the first real use of either service as a backstop. Importing (or requiring) these modules is now side-effect-free. (finding phlix-mobile-native-024, S-native-22)
- The auth store no longer pulls the notification module into its boot graph through a top-level import; sign-out teardown requires it inline at the moment it is actually needed, with the same synchronous leg order and the same best-effort catch as before.
- Device cold-start timing (the acceptance's "measure boot before/after" leg) requires a gradle/Xcode device build — owner-gated; NOT run in this lane. Verified repo-side instead: import-time inertness is pinned by tests (fresh-isolate NotificationService arm law + DownloadService no-listeners/no-restore-kick pins), full behavior preserved by the existing 186-test touched-suite battery.
- Pre-existing red, not caused by this step and left untouched: `src/__tests__/screens/w09L1ErrorRouting.test.ts` "MW-045 … the JS-side beginDownload catch rides apiErrorMessage" fails at BASE 2a6161e — its source-read pin expects the old standalone `import { apiErrorMessage } from '../api/client';` while DownloadService.ts:25 has carried the merged `{ apiErrorMessage, absolutizeApiPathAsync }` import since the S-data-23b era. Evidence: scratch s22-jest-4.log + `git show HEAD:src/services/DownloadService.ts` line 25 vs the pin's literal.
- Test-design notes carried for the reviewer: jest.spyOn cannot ride a zustand state fn (setState copies the wrapper forward; mockRestore leaves a reset zombie on live state — crashed the later suites at gate run 1); the lazy-boot counter therefore installs/restores through `useDownloadStore.setState` itself. The NotificationService lazy pin captures the notifee module record the fresh isolate actually binds (setup-level jest.mock beats in-test doMock) and count-pins only the branch-independent `onForegroundEvent` leg.

- i18n foundation [S-ui-04]: grow-only catalog machinery in the console client's shape, ported to TS — `src/i18n/lang/en.json` (source-of-truth catalog), the single `t` resolver in `src/i18n/index.ts` (per-key fallback ladder, `{token}` interpolation, no locale switcher: English-only ships honestly, per the syncplayErrors doctrine), the grow-only key pin `src/i18n/keys.json`, the AST-based checker `scripts/check-i18n-catalogs.mjs` (`npm run check:i18n`; locale key/placeholder parity + pinned-file prose law + `--self-test` teeth proof), and the CI mirror suite `src/__tests__/utils/i18nFoundation.test.ts`. First pinned-file tranche (2 files): `src/screens/syncplayNoticeCopy.ts` and `src/utils/serverUnreachableCopy.ts` now speak through the catalog with byte-identical output; the rest of the ~535 literals adopt incrementally — files join the pinned list by converting, never by being born raw.
- [S-ui-04 fix1 · disclosure] Forward-correction of the carrier commit's gate figures (the commit message is immutable; corrected measured values here): `npx jest --runInBand src/__tests__/utils` measured 7 suites (6 passed / 1 failed) at 25bf980, not the 8-of-9 the commit claimed; 6 suites (5 passed / 1 failed) at pristine bf0b15c. The lone-red textScalePolicy suite's offender set is FOUR foreign files — MediaCard.tsx:145, AdminTasksScreen.tsx:222, DownloadsScreen.tsx:314, MediaDetailScreen.tsx:1450 — not the two the commit named; it predates S-ui-04 on the base and stays unpinned (ceiling-silence). fix1 additionally pinned the grow-only file list to a machine-checked artifact (src/i18n/pinned-files.json + checker equality law + equality-mirror test), replacing the floor-count that let an entry be deleted silently.

- i18n: catalog-backed the hub-relay label (`labels.relay_mode`), the home server-blackout tail (`errors.home_server_blackout_tail`) and the seven admin failure titles/bodies (14 `admin.users.*` / `admin.libraries.*` keys); all moved strings byte-identical, zero behavior change (S-ui-04b, phlix-mobile-ui-004).
- i18n: grow-only catalog 6 -> 22 keys; pinned-file list 2 -> 4 (syncplayNoticeCopy, homeFailurePolicy, serverLabel, serverUnreachableCopy) — admin screens converted in place but honestly left unpinned until their remaining copy lands.
- i18n: `syncplayErrors.ts` LANGUAGE docblock brought current (foundation exists at `src/i18n`; the quoted 'half-wired' doctrine sentence kept verbatim); `theme/tokens.ts` precedent citation now notes the in-repo checker.

- PlayerScreen render perf (phlix-mobile-ui-007): the 1 Hz playback tick is isolated into a new PlaybackTicker island (src/components/player/PlaybackTicker.tsx) — progress events publish to a subscription clock plus the live position ref instead of screen state, so the 2,300-line screen no longer re-renders every second; qualityOptions and the intro/outro skip-marker bounds are memoized; all six bottom sheets (SyncPlay, subtitles, audio, quality, sleep timer, speed) are mount-gated — closed means unmounted; the inline `require('react-native')` UIManager fetch in dispatchPlayerCommand is hoisted to a typed module import; loadPlaybackInfo is a stable useCallback. The hook-host test harness gained island-aware mounting (trees()/tickerElements()); 13 new convictions pin the tick isolation, the shared clock object, the mount-gating, and the require hoist; the wireUnits static skip-leg pins re-anchor to the currentPositionRef/durationRef operands (device build required for the real fps leg).

- Downloads: a completed download row is now playable — both the full row (screen-reader button) and a dedicated play action navigate to the Player, which opens the local file through its offline-first path resolution (phlix-mobile-ui-008). The tab's empty-state copy teaches the same gesture.
- Media detail: tapping "Downloaded ✓" no longer deletes the local file on a single unconfirmed press — it now shows the same Downloads-tab delete confirmation (byte-identical copy), and deletion runs only from the destructive arm (phlix-mobile-ui-070).
- Tests: first render-driven suites for MediaDetailScreen and new behavior pins for DownloadsScreen — download status switch, favorite/rating round-trips with optimistic revert-on-error, continue-watching-driven Resume with long-press start-over, playable completed rows, and confirm-gated deletes (phlix-mobile-ui-043).

- ParentalControls and Settings touch targets raised to the 44pt floor (phlix-mobile-ui-016): section tabs, + Add/Edit, per-row Edit, destructive Delete, day-of-week chips, connection-mode segments and the hub Sign-out button all carry `minHeight: 44` with centred ink; the w12L10 touch-target pin now covers these seven files' sites (red-first on the unfixed tree, green after).

- Honest alerts and canonical terms (phlix-mobile-ui-035, phlix-mobile-ui-036): the relay connection mode now carries ONE canonical user-facing term — `RELAY_MODE_LABEL` in `src/utils/serverLabel.ts` — rendered by both the ServerSwitcher mode rail and the Settings connection toggle (they previously spelled the same state two different ways); bare `Error` alert titles became named failures (`Biometric setting failed`, `All fields are required`), AdminUsers refusals now name the missing field (`Username is required`, `Email is required`, `Password is required`) instead of calling empty values "Invalid", the hub sign-out row is scope-qualified (`Sign out of Hub`, matching its dialog title), and the login Server URL placeholder now models the https-default law (`https://phlix.example.com:8096`) instead of advertising `http://`.

### Added — monotonic version identity gate (fail-loud minor/patch >= 1000) + sideload keystore recipe docs (S-mobile-once-27, phlix-mobile-once-022/049) — 2026-12-06

`src/__tests__/versionSync.test.ts` re-anchored to the monotonic
version-identity law for sideload upgrades: the versionCode packing
(`major*1_000_000 + minor*1_000 + patch`) reserves three decimal digits per
band, so the previously unguarded derivation silently aliased stamps across
bands — `1.0.1000` and `1.1.0` both packed to `1001000`, making the rolling
`latest` APK indistinguishable for install-over. The gate now fails loud on
minor/patch leaving the 0..999 band, on non-numeric or short cores, and on
any derived code past Android's signed-32-bit versionCode ceiling; pins
in-band strict ordering; and documents the prerelease policy band (a
`-prerelease` suffix never moves the versionCode — a beta shares its core
release's stamp, Android replaces equal codes cleanly, only a lower code is
refused). `docs/signing.md` gains the truthful `KEYSTORE_*` env-driven
signingConfig recipe (FILE/PASSWORD/ALIAS/KEY_PASSWORD contract,
`$RUNNER_TEMP`-confined keystore, fail-loud on a partial set, debug-sign
fallback) replacing the stale keystore.properties flow, plus a Release
Checklist version-bump row tying every published artifact to a fresh in-band
stamp. Honest scope: `android/app/build.gradle` is byte-unchanged (outside
the step's lock set) — the recipe is documented, not yet wired, and the
release build remains debug-signed until a follow-up lane lands the gradle
half (recorded in the commit body as the one-line gradle follow-up).

### Fixed — retired link hex #0066cc cured to the @phlix/tokens daylight accent; JS/JSON artifacts made load-bearing by a new contract fixture (phlix-tokens-019, phlix-tokens-035) — 2026-11-27

`src/theme/tokens.ts` `colors.link` carried the CON-23-retired hex
`#0066cc` long after the estate palette moved on. It now equals the
`@phlix/tokens` package truth `dist/tokens.json`
`tokens.daylight['--accent']` = `#f5a524` (the package defines no separate
`--link` key; the link token's role — interactive accent — IS the daylight
accent role). New dependency edge `github:detain/phlix-tokens#v0.2.3`; the
consumed field is byte-identical at v0.2.3 and package HEAD, so the pin
needs no re-tag ritual. `src/theme/tokens.contract.test.ts` pins the literal
against BOTH package artifacts (JSON map + `resolveTheme()`), ending
phlix-tokens-035's dead-artifact state and making future package-side drift
go RED instead of silent. User-visible: the `colors.link` surfaces
(SyncPlayModal controls, PlayerScreen accent) shift from the retired blue to
the amber accent — the same palette phlix-ui already ships.

### Fixed — parental.ts hand-copies retired; stream-limit wire keys fixed to the server's snake_case (S-contracts-23, phlix-contracts-016) — 2026-11-24

`src/types/parental.ts` re-declared `DayOfWeek`, `AccessSchedule`,
`ProfileTag` and `ProfileStreamLimit` under a stale "@phlix/contracts
v0.4.4" stamp while the pin rode v0.5.8. The mirror had one LIVE
divergence: phlix-server's `StreamLimitController` reads and emits ONLY
snake_case (`profile_id` / `max_concurrent_streams` /
`max_total_bandwidth_kbps`, per `ProfileStreamLimit::toArray()`) — this
route never gained S234's additive camelCase acceptance — so the old
camelCase PUT body 400'd on every stream-limit save and the GET response
was read through fiction-typed fields. The four declarations are retired
in favor of verbatim `@phlix/contracts` re-exports (the
`src/types/playback.ts` precedent); `ParentalControlsManager`
(`updateStreamLimit` body, `getStreamLimit` return) and
`ParentalControlsScreen` (wire reads at the edit/display sites, canonical
body on save) now speak the contract shape, with the camelCase
`limitForm` kept as internal UI state mapped at the boundary exactly like
the schedule form. `AccessSchedule`/`ProfileTag` keep their historical
`profileId` member per the contracts' documented S234 scope; the GET
`profile_id`→`profileId` mapping is unchanged. The types smoke test is
no longer self-referential: it pins shim↔package type identity in both
directions and asserts the three snake_case limit fields. Gates:
`tsc --noEmit` clean, targeted jest 2 suites / 23 tests green, eslint
clean on all five touched files.

### Fixed — Android/iOS native build repaired for React Native 0.88.1 — 2026-11-13

The RN 0.88.1 dependency upgrade left both native build workflows red.
Android: `MainApplication.kt` still built a legacy `DefaultReactNativeHost`
(`Argument type mismatch: ReactNativeHost.Companion`); it now follows the 0.88
template — `reactHost` is created with `getDefaultReactHost(context,
packageList)` and the manual `Phlix*Package` registrations ride on that
package list (new-architecture only, behaviour unchanged). iOS: the committed
`ios/Podfile.lock` still pinned the RN 0.85.3 pod graph, so `pod install`
aborted on `React-Core-prebuilt`; the lock is regenerated (`pod update
--no-repo-update`, every pod is a local/node_modules path pod) at 0.88.1.
VENUE DISCLOSURE: generated on Linux CocoaPods 1.17.0 (the lock's own stamp)
with inert scratch shims for `xcodebuild -version` and the `command -v
ccache` probe, as for the earlier Linux regeneration; `PODFILE CHECKSUM`
unchanged. Owner macOS re-verification: `cd ios && pod install && git diff
ios/Podfile.lock` (expect zero diff).

### Changed — estate dependency upgrade (npm + CI actions) — 2026-11-13

- Lock re-resolved to the newest in-range transitive set; `npm audit` unchanged
  at 28 (6 low / 22 moderate, all already adjudicated by `audit:gate`).
- `typescript` ^5.9.3 -> ^6.0.3. TypeScript 7.0.2 (native port) was tried and
  rejected: it ships no JS compiler API (breaks `profileGateHonesty.test.ts`'s
  `ts.createSourceFile`) and `@typescript-eslint` 8.x peers `<6.1`, so npm nested
  the whole ESLint stack and ESLint 8 could no longer resolve
  `eslint-plugin-jest`. `tsconfig.json` drops the removed-in-7 `baseUrl` and
  uses `paths: {"@/*": ["./src/*"]}` (valid on 6 and 7).
- Held on purpose: `@babel/*` 8 (`@react-native/babel-preset` 0.88 requires
  Babel 7), `eslint` 10 (`@react-native/eslint-config` 0.88 peers ^8 || ^9),
  and `@react-native-async-storage/async-storage` 3 (renames the iOS pod
  `RNCAsyncStorage` -> `AsyncStorage` and drops `multiGet`/`multiSet`/
  `multiRemove`; needs a macOS `pod install` to regenerate `ios/Podfile.lock`,
  which `check:podfile-lock` enforces, and cannot be done off-macOS).
- GitHub Actions: `actions/checkout` v7, `actions/setup-node` v7,
  `actions/setup-java` v6, `codecov/codecov-action` v7 (others already latest).

### Changed — dependency + toolchain upgrade to latest compatible set (React Native 0.88.1 / React 19.3.1) — 2026-11-13

Whole-set upgrade, kept consistent: react-native 0.85.3 -> 0.88.1, react 19.2.7 -> 19.3.1 (RN 0.88 peer),
all `@react-native/*` 0.88.1, `@react-native-community/cli*` 21, react-native-reanimated 4.7.1 with
react-native-worklets 0.13.1 (reanimated 4.7 peer is `worklets 0.13.x`, `react-native 0.86-0.88`),
react-native-keychain 11, jest/babel-jest 30, typescript 5.9.3, prettier 3.10.1, axios 1.21.1,
`@babel/*` latest 7.x. Source migrations: RN 0.88 ships only the strict generated types, so
`tsconfig.json` now extends `@react-native/typescript-config` (bundler resolution), `TextInput`
refs use `ComponentRef<typeof TextInput>`, `FlatList` empty/header/footer slots return `undefined`
instead of `null`, `StatusBar.backgroundColor` is dropped (ignored under edge-to-edge, targetSdk 36),
and two now-dead `react-hooks/exhaustive-deps` disables were removed. Android build aligned to the 0.88
template (buildTools/compileSdk 37, Kotlin 2.2.0, Gradle 9.4.1, AGP 9 `builtInKotlin`/`newDsl` opt-outs).
Held back on purpose: `@react-native-async-storage/async-storage` stays 2.x (3.x is a storage-engine and
API rewrite — no `multiGet`/`multiSet`, on-device data migration — not drop-in for the keychain/vault
migration paths), `@babel/*` stays 7.x (Babel 8 is incompatible with `@react-native/babel-preset`),
eslint stays 8.57 (`@react-native/eslint-config` peers `^8 || ^9`; ESLint 10 is unsupported), and
typescript stays 5.9 (TypeScript 7 is the native port and breaks the RN/ESLint tooling).
`eslint-plugin-ft-flow` is now a direct devDependency because the RN config nests it. Audit: same two
advisory ids as before (allow-list unchanged). `ios/Podfile.lock` still records 0.85.3 pod versions and
must be refreshed with `pod install` on macOS (the lock-sync gate only checks pod presence).

### Fix — Settings UX cluster (MOB-14, MOB-16, MOB-41, MOB-42) — 2026-11-12

- Settings Live TV row follows the server's Live TV-enabled flag: hidden only
  when the admin settings bag states it explicitly false, otherwise shown
  (older servers carry no flag). Helper: `isLiveTvEnabled`
  (`src/utils/serverLabel.ts`).
- The Settings server card falls back to the server host, then the shared
  default-host label, when the server has no name (`serverCardLabel`).
- The Autoplay toggle is renamed, and the Hub sign-in fields chain
  next/go on the keyboard.
- SyncPlayModal merges its duplicate ModalSheet imports (MOB-S10 minor).
- Landed in 5a4f1a5; this entry was not prepended at the time.

### Fixed — minors sweep: library pager races + non-blocking refresh failure, double-tap seek off for live, restore hardening, Hub copy — 2026-11-13

- **Library pager (MOB-S6).** A load-more fired after a reset opened its new
  generation but before the screen re-rendered used a stale offset and
  appended onto the reset's page 1, skipping a page. Load-more is now refused
  while a reset is in flight, and the offset lives in a ref written only when
  a page lands. A background focus-refetch / pull-to-refresh that fails while
  items are on screen no longer sets the blocking page error (which stalled
  the auto-pager and offered only a bottom-of-list Retry that reset the grid):
  the grid stays usable and a header notice carries its own Retry.
- **Player (MOB-S25).** Edge double-tap seek is disabled on live / direct-URL
  streams (no seekable timeline); every tap toggles the chrome immediately.
  The tap/timer state machine moved to `createTapController`
  (`src/utils/doubleTapSeek.ts`) and is now unit-tested.
- **Downloads restore (MOB-S22).** Tasks pruned at restore are written back
  to AsyncStorage, and an empty/absent native `documentsPath` no longer turns
  the containment prefix into `/` (any non-empty restored path is rejected).
- **Episode list (MOB-S18).** The 40-row chunk window is keyed to the season
  (`src/utils/episodeWindow.ts`), so a season change resets it by
  construction; chunk cap, growth and reset are covered by tests.
- **Settings (MOB-S12).** The Live TV visibility probe honours only
  `livetv_enabled` (the guessed aliases are gone; phlix-server declares no such
  key today, so the row fails open).
- **Hub copy follow-up (MOB-S14).** The `hub.*` catalog lines in
  `src/api/client.ts` now say "Hub" (capital H), completing the MOB-32/33/34
  sweep for the strings that reach users via the Hub sign-in Alert and
  `hubError`. The earlier entry above is left as landed.
- Docs: `CALIBER_LEARNINGS.md` and the README badge comment now describe the
  publish-first `latest` release recipe (MOB-22) instead of delete-first.
- Test: `profileGateHonesty` asserts against AST-extracted literals, not raw
  source text (MOB-S2).

### Changed — MOB-32, MOB-33, MOB-34: user-facing string sweep (Hub caps, role term, error punctuation) — 2026-11-12

- Hub is written with a capital H everywhere a user reads it, matching the
  existing "Sign in to Hub" button and README Hub Mode section. Changed:
  the sign-in success alert, the sign-out confirm title and body, the
  sign-in modal intro, and the `hubStore` fallback/thrown messages
  ("Failed to sign in to Hub.", "Not signed in to Hub.").
- LoginScreen names the server-side role the same way in all three places,
  using "server administrator" like the rest of the app (admin screens,
  `auth.not_admin` copy). It replaces "its administrator", "household admin"
  and "server admin".
- Full-sentence validation and fallback errors now end with a period, as the
  REST and SyncPlay catalogs already do: LoginScreen, SettingsScreen Hub
  sign-in, SyncPlayModal ("Room name is required.", "Room ID is required.")
  and the `hubStore` `apiErrorMessage` fallbacks. The SyncPlayModal
  malformed-row errors say "room ID" to match the Room ID label.
- Updated copy pins: `src/__tests__/hub/hubStore.test.ts` (2) and
  `src/__tests__/components/syncplay/SyncPlayModal.inflight.test.tsx` (2).

### Changed — MOB-35: server-unreachable copy single-sourced — 2026-11-12

- New `src/utils/serverUnreachableCopy.ts` exports `SERVER_UNREACHABLE_STEM`
  ("Can't reach your Phlix server. Check that it's running and that this
  device is on the same network."), dependency-free so the pure Home policy
  need not import the axios client graph.
- `SERVER_UNREACHABLE_MESSAGE` (`src/api/client.ts`) and
  `HOME_SERVER_BLACKOUT_MESSAGE` (`src/screens/homeFailurePolicy.ts`) now
  build on that stem; the two copies had drifted ("you're" vs "this device
  is", `;` vs `.`). Each keeps its own remedy tail because the remedies are
  genuinely different: the transport lane also fires at sign-in, so it keeps
  the full-address hint (`http://192.168.1.100:8096`); the Home blackout only
  fires with an address already stored, so it keeps sign out → sign in at
  the new address.
- New pin `src/utils/__tests__/serverUnreachableCopy.test.ts`.

### Docs — MOB-9 follow-up: ATS comment qualifies the WAN claim (raw public-IP literals stay exempt; banner flags them) — 2026-11-12

- `ios/PhlixMobile/Info.plist`: the comment above the
  `NSAppTransportSecurity` dict now says a WAN *hostname* can never ride
  plaintext, and adds that a raw public-IP literal is still exempt under
  `NSAllowsLocalNetworking` (the insecure-connection banner,
  `src/components/ui/InsecureConnectionBanner.tsx`, flags it). Comment-only:
  no key or value changes, `iosInfoPlist.gate.test.ts` unchanged. Qualifies
  the "every fully-qualified internet host keeps ATS enforcement" wording of
  the MOB-9 entry below, which stays verbatim.

### Security — MOB-9: iOS ATS swaps NSAllowsArbitraryLoads for NSAllowsLocalNetworking — 2026-11-12

- `ios/PhlixMobile/Info.plist`: the `NSAppTransportSecurity` dict now carries
  `NSAllowsLocalNetworking=true` instead of `NSAllowsArbitraryLoads=true`.
  Arbitrary loads let ANY internet hostname ride plaintext http; local
  networking exempts only the LAN class (IP-address literals, `.local`
  hosts, unqualified single-label names), so every fully-qualified
  internet host keeps ATS enforcement. Supersedes the M-MOBILE-12 rationale
  ("per-domain exceptions are not expressible") — the local-networking key
  expresses the LAN set without enumerating domains. The M-MOBILE-03
  comment beside `NSLocalNetworkUsageDescription` is reworded to match
  (the purpose string remains a separate, still-required gate).
- **Disclosed behaviour change (WAN-refusal posture, as ratified):** a
  user-typed `http://<FQDN>` server address — e.g.
  `http://media.example.com:8096`, even one that resolves to a box on the
  LAN — is now refused by iOS ATS. Use https, the raw IP
  (`http://192.168.x.x:8096`), or the `.local` name. `http://<IP>` and
  `http://<name>.local` keep working. Scheme-less input still defaults to
  https (LoginScreen), and the `useConnectionSecurityStore` insecure-session
  banner is unchanged.
- Android keeps its global `android:usesCleartextTraffic="true"`
  (`AndroidManifest.xml`): `network_security_config` has no
  local-network-only switch, a documented platform limitation.
- Pinned by `src/__tests__/iosInfoPlist.gate.test.ts`: the ATS dict must
  hold `NSAllowsLocalNetworking=true`, and no `NSAllowsArbitraryLoads*` or
  `NSExceptionDomains` key may appear anywhere in the plist.

### Changed — latest-secure dependency wave: glob override ^13.0.6 → ^14.0.5, one allowlist entry retired by its removal ritual — 2026-11-11

- Owner ruling 2026-11-11 (estate latest-secure dependency wave): for every
  open dependabot item, do NOT take the PR's version — find the LATEST of
  each related library, advisory-check it, take latest-SECURE, and close the
  PR as superseded. At dispatch this repo carried ZERO open dependabot PRs
  (every in-range fix had already landed via the 2026-11-08 group PRs; all
  three residuals are beyond declared ranges, so dependabot opens none) — the
  wave's real work here was the three standing ALERTS: adjudicated below.
- glob advisory 3g3m (dev-chain, hoisted copy held by THIS repo's own
  override "glob": "^13.0.6"): CURE EXECUTED. The gate entry's own removal
  ritual was run verbatim — override bumped to "^14.0.5" (registry @latest,
  clean of both known glob advisories: the 3g3m line ends at 14.0.1; the
  11.x-only 5j98 CLI-injection line is below it; engines node
  18/20/22-compatible with CI's 24.x), FULL jest battery re-run green on the
  bumped tree, then the allowlist entry + its mirror fixture + the census row
  dropped IN THE SAME commit. The v8-provider law in `jest.config.js` held
  untouched (the test-exclude@6 `promisify(require('glob'))` shape never
  executes under `coverageProvider: 'v8'` — it didn't under the ^13 pin
  either; the battery is the executed proof).
- minimatch advisory g3hv (`>=7.0.0 <11.0.1`): NO-CHANGE adjudication —
  latest-secure (11.0.8) was TAKEN where reachable: glob@14 declares
  minimatch ^11.0.5 and now materialises a CLEAN 11.0.8 nested under glob.
  The flagged hoisted copy stays 10.2.6 because its ONLY remaining declaring
  parent, @typescript-eslint/typescript-estree, caps at ^10.2.2 (@latest
  still declares it — probe-measured); the entry's docblock/justification
  were truth-rotated from the two-parent coupling law to the single-parent
  reality same-commit. Alert stays open (dependabot can't PR it either);
  re-verify duty 2027-02-04. The three HIGH minimatch advisories (7r86,
  23c5, 3ppc) sit below the 10.2.x patch lines — 10.2.6 is not in any of
  their ranges.
- deepmerge advisory gcqx: NO-CHANGE, TRUE no-patch — registry version list
  ends at 4.3.1, which IS the vulnerable copy (first_patched null, upstream
  dormant since 2023; dependabot opened no PR — no remedy to supersede).
  Entry + fixture + census row stay; re-verify 2027-02-04.
- @phlix curated pins (contracts #v0.5.7, syncplay #v0.1.8) untouched per
  estate law; react/react-native EXACT pins untouched (0.88.x is the
  rejected-major lineage per the 11-08 adjudication — no RN major in a deps
  wave).
- Lock mechanics: the bump re-resolves 398 lock lines — glob/path-scurry/
  minimatch/nested-@isaacs-subtree moves, a root picomatch hoist inversion
  (root 2.3.2 → 4.0.7, prod-reachable both eras; 2.x consumers keep nested
  2.3.2 — npm's correct re-dedupe), and 149 dev/devOptional/prod marker-only
  flips. All five workflow install legs run bare `npm ci --allow-git=all`
  with no `--omit` flag, so markers cannot change any CI installed set; the
  output is accepted verbatim rather than hand-reverted (a hand-edit would
  diverge from what npm regenerates and re-churn later). Strict
  `npm ci --allow-git=all` re-clone proof green on the final lock.
- Files: `package.json` (the glob override line is the only dependency edit),
  `package-lock.json`, `scripts/audit-gate.mjs` (entry deleted, minimatch
  record truth-rotated, HISTORY gained the 2026-11-11 line),
  `src/__tests__/workflowInstalls.gate.test.ts` (census 3→2),
  `src/__tests__/fixtures/audit-gate/{allowed-mirror,allowed-subset,unknown-id}.json`
  (glob block dropped / anchor rotated to the minimatch copy),
  `jest.config.js` (comment `^13`→`^14` wording only).

### Fixed — w36L4-MAJOR-1: key the access/stream-limit Alerts on the wire code; cure the born-broken AccessSchedule matcher — 2026-11-10

- The friendly `Playback error` Alert for server playback-lane denials was
  dead on arrival: `PlayerScreen`'s 403 arm strict-matched
  `data.error === 'AccessSchedule'`, but the server has never emitted that
  byte string — `AccessScheduleMiddleware.php` (:112/:122/:130) emits
  `error(403, 'access.scheduled', 'AccessScheduled', …)`, and `Response::error`
  renders the body as `{error: <message>, code: <code>, …}`. The arm shipped in
  mobile `10a3cb2` AFTER the server string had already landed (server
  `982d94ad`), so the matcher never had a chance to fire.
- Cure (wire-contract law: the error CODE is the frozen contract surface,
  English messages drift): BOTH arms — the 403 access-schedule and the 429
  stream-limit — now key primarily on the registered codes
  `access.scheduled` / `stream.limit_exceeded` (present in the
  `@phlix/contracts` error-code registry; zero new codes), with the EXACT
  legacy texts `AccessScheduled` / `StreamLimitExceeded` kept only as the
  fallback for code-less payloads from pre-code servers. This mirrors the
  in-estate template `@phlix/ui` `src/pages/playerErrors.ts` (code-primary,
  legacy-text fallback) and this repo's own W5 code-primary Alert doctrine.
- Tests: a new `PlayerScreen.test.tsx` describe drives the REAL Alerts through
  both screen call sites (direct-play `getStreamUrl` rejection and the
  transcode-fallback `prepare()` rejection). It pins the premise — each
  fixture asserts byte-faithfulness to the quoted server emitter — then, per
  arm: a faithful server body fires the friendly Alert (red at the parent for
  the born-broken 403 arm), a correct code with DRIFTED message text still
  fires (proving no strict-message dependency survives in the primary path),
  a legacy text-only payload still fires via the fallback, unrelated codes and
  wrong statuses fire nothing, and the bare word `AccessSchedule` (no code)
  must NOT fire — the broken literal is gone, not kept as a fallback. OK on
  the Alert navigates back through the real handler.

### Fixed — CP-022 doc-currency: name the hubRelay dial seam in the wsEndpoint carrier-law proof — 2026-11-09

- The `:8097` `?token=` -> `['bearer', <jwt>]` two-entry subprotocol
  migration (cookie program CP-022, COOKIE-DESIGN.md §4.5) had ALREADY
  landed at `bdbe1e1` ("fix(syncplay): flip :8097 direct lane to
  bearer-subprotocol carrier"), an ancestor of this entry's parent
  `de4ceb5a`; the design doc's "wsEndpoint.ts still mints the `:8097`
  `?token=` URL" premise is stale disk-wise. Verified this lane end to
  end: the CP-006 premise is live (server `SyncPlayAuthMiddleware::
  resolveHandshakeToken()` — bearer subprotocol priority-1 TARGET carrier,
  echoed on the 101 — and hub `:8804` bearer-only via
  `ClientRelayWorker::extractClientToken()`), both mobile lanes hand
  `protocols: ['bearer', …]` to the two-value `WebSocket` constructor
  (`resolveSyncPlayWsEndpoint` + `SyncPlayService` `openSocket` dial), no
  `?token=` producer survives in `src/`, and planting the pre-migration
  query shape into a scratch copy reddens exactly 8 law-pinning tests
  (URL-equality, no-`token=`/no-`?` negatives, mock-WebSocket
  `lastProtocols` captures on first dial and the reconnect ladder).
- Delta shipped here: two stale raw-line coordinates in the
  `wsEndpoint.ts` docblocks — the in-repo two-arg-constructor proof cited
  `hubRelay.ts:256`, but that dial lives at `hubRelay.ts:454` inside
  `connectHubRelaySocket()` — now cite the seam BY NAME (estate LW-037
  rot-proof prose law). Comment-only; zero behavior change; relay lane
  untouched and stays bearer-conformant. Battery parent-vs-post
  identical: jest `--runInBand` 134 suites / 1944 pass + 1 skip (1945),
  tsc 0, eslint 0 errors / 2 pre-existing held warnings.

### Changed — LW-089 re-pin cascade: @phlix/contracts #v0.5.6→#v0.5.7 + @phlix/syncplay #v0.1.7→#v0.1.8 — 2026-11-09

- Tag-form pins bumped to `github:detain/phlix-contracts#v0.5.7` (tag object
  `eee7e776…`, peel `bedfe69b…`) + `github:detain/phlix-syncplay#v0.1.8`
  (tag object `b150e236…`, peel `d3cbfc7a…`), both ls-remote-verified.
  `package-lock.json` moved EXACTLY 6 lines (+6/−6: root-echo pair + each
  node entry's version/resolved pair, resolved SHAs = the tag peels) — hand
  applied, no `npm install` churn; `npm ci` (npm 11, `--userconfig=/dev/null`)
  exits 0 against the hand-edited lock and re-materializes byte-identical
  dist payloads (contracts `dist/phlix-contracts.js` md5 `2bde36ad…`,
  syncplay `dist/phlix-syncplay.js` md5 `f7e19892…`, each cmp-equal to its
  tag blob) — the idempotency + supply-chain proof (CI re-runs the same form).
- Incident-law procedure (the .23-era crown) EXECUTED for the behavioral
  `#v0.1.7→#v0.1.8` bump: parent baseline measured FIRST (jest --runInBand
  134 suites / 1945 tests, 1944 pass + 1 sanctioned skip — the dispatch
  card's 121/1720 era figures were stale; measure-at-red governs), then the
  bump, then the re-run: EXACT parent figures, suite list identical, every
  syncplay decode/law suite green — zero inbound-decode reds, zero law-test
  adaptations. v0.1.8 lands clean on this client.
- contracts v0.5.7 (the LW-001..071 docs-currency + wire-truth DTO rewrite
  wave) moved one type surface onto mobile: `SubtitleTrack` now REQUIRES
  `delivery: 'external'` — verified wire truth at server
  `StreamTrackShaper.php:165/:198` (S507/AD-8: every subtitle is a signed
  sidecar, none muxed; vectors provenance re-verified at server `a63dc0db`).
  12 compile sites (TS2741/TS2345, measured from red) fixed honestly: the
  production transcode-synthesised picker rows (`PlayerScreen.tsx`) carry
  the key the server would emit, and every `SubtitleTrack` fixture row —
  the golden ones RE-VENDORED from the tag's
  `test/fixtures/stream-track-vectors.json` @ `da8c1e3` (its subtitle rows
  gained `delivery`; the audio rows are byte-held and untouched), plus the
  wire-shape exemplars in `playback.test.ts`/`usePlayerStore.test.ts`.
  Golden provenance stamps rotated to the tag era with the delta disclosed;
  S404/S407 historical narration kept verbatim.
- S280 re-vendor: HONEST-ZERO, measured — the route-manifest trio is
  byte-held across v0.5.6→v0.5.7 (tag-vs-tag-vs-installed-vs-vendored all at
  md5 `90b79e35…` / registry `5d1783a7…` / scopes `8c92c070…`), so
  `src/api/test/server-route-manifest.json` was NOT re-vendored; only the
  integrity comment records the v0.5.7 measurement.
- Union hazard probe: `error-codes.json` is byte-identical across the tag
  pair, so `SyncPlayErrorCode` stands UNMOVED at 20 (12 legacy + 8 twins) —
  zero `syncplayErrors.ts` catalog rows, zero count-pin rotations, zero
  union TS2741 (the delivery cohort above is a DTO surface, not the
  registry). Live pin-era stamps in `syncplayErrors.ts`/`.test.ts` and the
  two playback-info era cites (`playback.ts`, `PlayerScreen.tsx`) rotated to
  #v0.5.7/`a63dc0db` truth; the pin-scoped `serverTimeToMs` mirror-retirement
  follow-up stays open (export verified live at v0.1.8).
- Gates: `jest --runInBand` 134 suites / 1945 tests (1944 pass + the
  sanctioned skip) — EXACT vs the measured-at-parent baseline, zero
  suite/test drift; `tsc --noEmit` clean (0); eslint 0 errors / the 2
  pre-existing warnings held; copyright `--check` 179/179; `npm ci` rc 0.

### Fixed — wave w20 mobile L8: relay-lane liveness (watchdog + OS suspend/resume), the player follows the group (media/queue/chat), design-token SSOT + raw-hex ratchet — 2026-11-09

- Hub-relay liveness (MW-122, review mobile__crossfe #3):
  `src/syncplay/hubRelay.ts` gained the two halves the SyncPlay lane
  already carried. (1) A ping/pong watchdog: every opened relay socket
  fires a canonical `syncplay_time_ping` immediately and then on a
  30s cadence (`RELAY_PING_INTERVAL_MS` / `RELAY_PONG_TIMEOUT_MS`); an
  answer older than the pong window declares the socket a zombie and
  kills it on OUR terms (handlers detached before close, so the ladder
  never double-drives), then re-dials. The hub answers this frame from
  `SyncPlayRelayWorker::handleCanonicalTimePing` with NO room guard, so
  liveness outlives rooms; the pong is consumed by the watchdog before
  the pending-command parse and never reaches the navigation seam.
  (2) OS lifecycle: `handleHubRelayBackground()` closes the socket
  while KEEPING the dial intent (config survives; the armed ladder and
  ping loop are torn down; the connect generation bumps so a leg parked
  mid token-mint can never materialise a socket into a backgrounded
  process — the MW-010 lesson, relay edition);
  `handleHubRelayForeground()` re-dials from attempt 0, and VALIDATES
  before trusting: a pipe the OS buried without an event (readyState
  CLOSED) is dropped and re-dialed, while a CONNECTING dial in flight
  is left alone. `HubRelayConsumer` subscribes the `AppState` `change`
  rail for the relay half (background/active routed; `inactive`
  deliberately NOT a teardown, matching the App.tsx SyncPlay law) —
  App.tsx itself unchanged: it already owns the :8097 rail, and the
  consumer owns the relay socket's whole lifecycle (one owner, one
  teardown story). The review's rec (a) half was already disk-law for
  the :8097 lane (single `connected` setter `handleOpen` arms
  `startSyncInterval()` on every path); the register carries the proof.
- Group media + queue/chat rails (MW-125, review mobile__crossfe #2):
  the phone had been silently evaporating the server's
  `syncplay_playback_queue` and `syncplay_chat` fan-outs for its whole
  life — the message switch's `default:` arm broke without a sound.
  Now: `syncplay_playback_queue` parses at the boundary into typed
  `SyncPlayQueueEntry[]` (host's `media_info.name` optional → id
  fallback; a non-array `queue` drops WHOLE and loud — no partial
  snapshot), lands on the store's new `playbackQueue` rail (pairing
  law: `setCurrentGroup(null)` clears it with the room; `reset()`
  re-allocates the seed), and fires `onQueueUpdate`.
  `syncplay_chat` decodes to `{memberId, message}` (either missing =
  loud drop) and fires `onChatMessage`. `syncplay_typing` is refused
  BY NAME in a documented arm (per-keystroke signal, no mobile
  surface); any OTHER unroutable type now warns with its name — the
  silent `break` is dead law. `PlayerScreen` finally acts on group
  ownership: `onGroupStateUpdate` follows a genuinely-differing
  `currentMediaId` through the same `replace()` seam autoplay-next
  uses (null and already-there echoes do not re-navigate), anchoring
  the new title at the room position in seconds (S441 — no
  re-conversion); queue and chat ride the established overlay notice
  rail (sender resolved from the roster at event time, MW-101 law),
  the store rail keeps the FULL list for whoever mounts a surface
  later. The review's `setWatchPartyActive` clause is a stale premise:
  no such call exists anywhere in `src/` (zero grep hits, register).
- Design tokens + raw-hex ratchet (MW-123, review mobile__gameux #8):
  `src/theme/tokens.ts` names the color family the census convicted
  (47 distinct raw hex values hand-copied 865 times across 66 files,
  measured at this wave's parent) — including the two
  near-identical-dark confusables (`appBackground` #0f0f1a vs
  `sheetBackground` #1a1a2e, one value two roles each, finally
  told apart by their names). Convicted retired inks get NO token
  home: the 666-gray that MW-104 proved cannot clear either contrast
  floor was not re-baptised as `textTertiary` — PlayerScreen's last
  survivor site was PROMOTED to the floor-clearing #888 token
  instead, the same cure the seven promoted screens already carry,
  and the MW-104 `#666` census survivor list rotated in this commit
  (measured red first — the rotation law the test itself states).
  `PlayerScreen.tsx` and `SyncPlayModal.tsx` (42 sites: 34 literals +
  8 JSX props) are fully tokenized, and `.eslintrc.js` gained the
  grow-only ratchet: raw hex literals are ERRORS in the listed
  converted files (rule teeth probed by planting one), new files join
  by converting. rgba() alpha composites stay legal per the
  documented scope note in tokens.ts.
- Tests: 29 new (hubRelay watchdog + OS lifecycle + rec-b validation
  12; HubRelayConsumer AppState rail 3; service queue/chat/typing/
  loud-default boundary 5; store pairing law 4; playerGroupRails
  source pins 5 — new suite file). Mutation-toothed: watchdog-arm
  strip 3 reds, pong-consumption strip 1, queue-arm strip 2,
  silent-default restore 1, typing-arm strip 1, foreground-validate
  strip 1, planted raw hex 1 lint error.
- Pins: none moved — `@phlix/syncplay` stays `#v0.1.7`, `@phlix/contracts`
  untouched, zero new wire codes, `syncplayErrors.ts` not edited (no
  TS2741 surface touched).
- Battery: jest `--runInBand` 134 suites 1,944 passed + 1 skipped
  (parent 9a599d7 measured baseline 1,915 + 1 skip; +29 exact);
  tsc 0; eslint 0 errors / the two pre-existing era-held warnings
  (era pins rotated ONLY from measured red: the #666 census above).

### Fixed — wave w13 mobile L9: stack bottom safe-area opt-in, vault read memo, inset-aware player chrome, issued-origin logout revoke, single-source modal keyboard sheet, watch-party entry surfaces — 2026-11-07

- Behavior (review mobile__gameux #6): root-stack screens render WITHOUT the
  tab bar, and the earlier home-indicator fix only grew the TAB BAR itself —
  so a stack screen keeping the SafeContainer top-only default parked its
  last row under the gesture strip (the profile-select CTA was the measured
  victim). SafeContainer now exports a single-source `STACK_EDGES`
  (top + bottom) and the profile screen's three branch states opt into it;
  tab screens must not (the bar carries the inset — a new source pin holds
  the no-double-pad law for all five).
- Perf (review mobile__crossfe #13): the request interceptor ran a fresh
  keychain decrypt plus two storage reads on EVERY api call. The three
  server-vault reads now serve a read-through memo inside the vault facade —
  one physical read per session snapshot — with write-side invalidation at
  both ends of every store/wipe and never-cached failed reads, so a rotated
  or revoked pair is visible to the very next request. Semantics (host
  binding, fail-closed pre-pin) unchanged; three interceptor pins measure the
  read count and the two invalidation laws.
- Behavior (review mobile__gameux #7): the player chrome used hardcoded
  20pt paddings while hiding the status bar — the notch sat under the top
  bar in portrait and intruded edge-side in landscape, and the progress rail
  ignored the home indicator. The top bar and the rail now pad by the LIVE
  safe-area insets of the ACTIVE edge (the rotation lesson: never assume
  the cutout sits at the top).
- Security (review mobile__secnet #2): logout POSTed its best-effort revoke
  leg to the CURRENT server setting — after a server change that was a no-op
  for the host that actually minted the pair, whose refresh token stayed
  valid there. The vault now pins the raw minting base URL beside the
  canonical host (absolute http(s) origins only; bare-host and pre-existing
  pairs keep the old fallback), and the revoke leg targets the issuing
  origin with an explicit bearer header read before the wipe — immune to
  the cross-host ride refusal it previously depended on.
- Behavior (review mobile__gameux #1 + mobile__crossfe #6): six modal sheets
  — SyncPlay's in-group panel AND its room browser, the hub sign-in form,
  collection create, profile editor and PIN prompts, passkey add, admin
  user form — placed TextInputs with no keyboard avoidance, so the keyboard
  buried the focused field and its submit button. `src/components/ui/
  ModalSheet` makes the fix single-source with the repo's established
  modal law (behavior="padding" on both platforms); the seven sheet mounts
  across the six files now render through it, and source pins forbid
  hand-rolling the avoidance away again.
- Behavior (review mobile__gameux #2): the watch-party pill was chrome — it
  faded with the controls, silently leaving an active member without even a
  reminder of the room. It now lives on an always-on, tap-through layer in
  its historic top-right home (with a stable testID), the chrome's entry
  glyph appears only when NOT in a room, and the media-detail page gained a
  labeled "Watch with friends" row opening the shared room modal, so the
  feature is findable before playback.

### Docs — correction: the w12 contrast entry's 2.98:1 quote for the retired meta ink should read 2.97:1 — 2026-11-07

- The previous wave's entry quotes 2.98:1 for `#666` on the darkest
  back-office ground. The repo's own assertion anchor and a fresh WCAG
  relative-luminance computation both say 2.97:1 (2.9707). Prose-only
  rounding drift in the quoted figure — the code comment and the test
  always carried the correct number; no behavior, threshold or file census
  changes. The other three quotients the entry quotes (2.33:1, 4.81:1,
  3.77:1) measure correct. History stays verbatim per the append-only law;
  this entry IS the correction.

### Fixed — wave w12 mobile L1: bootstrap hub-hydration memo, CI audit allowlist gate, SyncPlay liveness rail + membership notices, touch-target sizing, CloseGlyph law, meta-text contrast, download-copy arm order — 2026-11-06

- Behavior (hub): the persisted-state restore of the hub store ran ONLY from
  the Settings screen, so the relay consumer could boot against a
  pre-hydration store. The restore is now an idempotent memo — one shared
  round-trip per process; a swallowed error or a vault-deferred migration
  re-arms it per the M-MOBILE-12 deferral law — and App.tsx hydrates at
  bootstrap BEFORE the relay consumer starts; the Settings path remains a
  belt. A `__resetHubHydrationForTests()` seam mirrors the relay
  token-provider reset precedent; four new laws pin the memo, the re-arm and
  the bootstrap order.
- CI (security): a reviewed-allowlist audit gate (`scripts/audit-gate.mjs`,
  mobile port of the windows design: subset law over advisory ids, exact
  GHSA census, exit 0/1/2 taxonomy, anti-neutering — a broken audit can
  never read clean) runs as its own test.yml leg, replacing the severity-
  floor posture that hid 35 sub-high advisories and greened on garbage.
  The committed package-lock.json IS the in-range re-resolve: 12 advisories
  cleared (all six highs: body-parser, follow-redirects ×3, joi,
  launch-editor ×3, qs, zod, image-size via the metro-family patch bump);
  every package.json dependency RANGE untouched; react-native-reanimated
  stays at 4.5.1 — inside its declared range — so the strict-peer `npm ci`
  CI runs resolves clean (4.7.1's peer floor is react-native 0.86–0.88).
  Exactly three dev-chain advisories cannot clear in-range and are
  allowlisted with measured justifications, removal plans and a 2027-02-04
  re-verify duty: glob (held by this repo's own `^13.0.6` test-tooling
  override), minimatch (declaring parents cap below 11.0.1), deepmerge (4.3.1
  is the last version ever published). Eight fixture-driven gate tests + the
  census pin cover the exit taxonomy.
- Behavior (SyncPlay): the overlay's member-count pill was a LIVENESS LIE —
  it kept counting members while the socket was down. The pill now carries a
  rail ("Disconnected" / "Reconnecting…", gray dot when offline) and
  PlayerScreen surfaces membership notices ("X joined" / "X left" /
  "host changed") for 4 s, with the pending timer cleared on unmount; the
  service's snapshot diff now carries member NAMES on leave events (roster
  is a name-carrying map, previously ids only).
- Accessibility (touch targets): the 28pt collection-item remove control and
  the 20pt blocked-tag × are widened by hitSlop to a 44pt effective box and
  named to assistive tech; the direct/relay mode rail announces button +
  selected state and its segments clear the 44pt floor.
- Accessibility (close glyphs): new `ui/CloseGlyph` component — the 20pt ✕
  with 10pt slop per side (44pt), mandatory `accessibilityLabel`,
  `role="button"`, bounded `maxFontSizeMultiplier` — replaces the eight
  bare un-governed close glyphs (SyncPlayModal ×2, ServerSwitcher, subtitles
  / quality / audio / sleep-timer menus, the schedule-recording modal);
  dead per-screen close styles deleted with the swaps.
- Visual (contrast): the recurring 40% gray text token failed WCAG on BOTH
  of this repo's dark grounds (2.98:1 / 2.33:1 against the 4.5:1 / 3.5:1
  floors); 22 meta-text and placeholder sites across seven screens are
  promoted to the 53% gray token (4.81:1 / 3.77:1 — clears both). The
  contrast math itself is now code: `relativeLuminance` / `contrastRatio`
  with named floors live in `textScalePolicy`, fail loud on bad hex, and a
  census pin lists the nine back-office files whose residue is deliberately
  out of this wave's scope.
- Copy (fold, from the previous lane's review): the download-failure mapper
  comment asserted "connectivity is tested BEFORE resource-gone" without
  the code enforcing it; the arms are reordered so the comment is the law,
  and a hostname-carrying "could not be found" message now lands in the
  connectivity bucket (new inventory row pins the double-hit case).

### Fixed — wave w09 mobile L1: actionable download-failure copy; cast/detail error surfaces ride the apiErrorMessage door; writer doc-currency pass — 2026-11-06

- Behavior (review mobile__casualgamer #2 / MW-045): a failed download
  rendered the RAW native string after "Failed: " — Android `finishError`
  emits `HTTP ${code}`, "Empty response body" and unwrapped OkHttp exception
  text; iOS emits `NSError.localizedDescription`. The new pure boundary
  mapper `describeDownloadFailure` (src/services/DownloadService.ts) maps
  the whole inventory to short actionable prose (expired link for 401/403,
  item-gone for 404/410 and the iOS resource-missing wording, server/storage/
  connectivity sentences, code-carrying copy for other HTTP shapes) and
  falls back to generic retry prose for unmappable text — machine noise
  never reaches the UI; the raw string now rides a console diagnostic in
  `handleNativeError`. The `beginDownload` JS-side catch, which previously
  stored `err.message` verbatim, routes through `apiErrorMessage` (the
  app's own throw sentences pass through quarantine unchanged). The existing
  pin that stored the raw echo verbatim was converted to the new law.
- Behavior (review mobile__casualgamer #1 / MW-098): seven error surfaces
  printed raw `err.message` as the entire user-facing response — CastScreen
  through a local `errText` helper (now retired) at its four Alerts, and
  MediaDetailScreen at its load-failure ErrorView plus the favorite/rating
  Alerts. All seven now call the repo's existing REST error door
  `apiErrorMessage(err, fallback)`: catalog copy for a known wire code,
  quarantined "Server says:" prose otherwise, the reachability checklist for
  transport-class failures, and the surface's own fallback for junk. Pinned
  behaviorally through the real CastScreen hook-host harness (transport copy
  and `not_found` catalog copy asserted at the Alert) and by source-routing
  pins (src/__tests__/screens/w09L1ErrorRouting.test.ts,
  w04L4StructuralPins.test.ts precedent).
- Docs (review mobile__writer #4/5/6/7 — MW-041..044): CLAUDE.md's summary
  said React Navigation v6 while AGENTS.md and the pinned dependency say v7
  — now v7 with the pinned shape; README's Live TV section quoted a friendly
  string neither screen shows — replaced with the actual "Live TV is not
  set up" empty-state title and both screens' real body copy; DEVELOPER.md's
  screen paragraph had a line-initial `+` (Markdown bullet artifact) — moved
  to end of the previous line; and the structure docs no longer label
  `src/index.ts` (a types re-export barrel) as the app entry point — the
  real registration entry, the root-level `index.js` (AppRegistry), joined
  the Project Structure Summary tree and both labels were corrected.
- Tests: +32 (failure-copy inventory table + store wiring 23, error-routing
  source pins 7, cast Alert copy behavior 2); battery 128 suites,
  1829 pass + 1 skipped (parent 126/1797+1); skip identity unchanged
  (`deviceIdentity.test.ts` stored-id pin); tsc 0; eslint 0 errors with the
  two pre-existing unused-disable warnings (PlayerScreen, SleepTimer) held.

### Fixed — wave w08 mobile L1: hub server-roster parse degrades wire-legal empty labels per row; writer doc pass — 2026-11-06

- Behavior (carry-in, review w05L3 verdict): one roster row with an empty or
  non-string `serverName`/`version` threw inside `servers.map(parseHubServer)`
  and failed the user's ENTIRE hub server list — the client boundary was
  stricter than the wire. The hub's own read projection coerces NULL/non-string
  `server_name`/`version` to `''` before constructing the DTO
  (`ServerInfoHandler.php:203,205`), so an empty label is a reachable row
  value, not a contract violation. `parseHubServer` now degrades labels per
  row: an empty/non-string name falls back to the row's guaranteed identity
  (`serverId`), the version to `''`, mirroring the hub's degradation. Identity
  (`serverId`) and session fields keep the fail-loud law — the pin above owns
  that. Red-first at the parent (the new `listServers` conviction threw
  `carried no usable 'serverName'` pre-fix); battery 126 suites
  1796P+1skip -> 1797P+1skip exact (+1, same file).
- `src/api/SyncPlayManager.ts` epoch-guard docblock re-told to the w07L2
  wire-truth pass (comment-only): the production conviction lane is
  `members[].joined_at` on the create/join envelope (`GroupState.php:433`
  emits from `time()`); list rows carry no `created_at` at all
  (`SyncPlaySnapshotService::listGroups`), so the `mapRoom` epoch arm is belt.
- Writer pass (review mobile__writer #8-#13): README "not a generic
  multi-server client" reworded to kill the collision with "Multi-Server
  Support"; serial comma restored ("Chromecast, Roku, AirPlay, and DLNA"),
  "Seek bar" lowered to match the file's "seek bar", "Favorites & ratings"
  title-cased to its sibling labels; passkey note says "the server"
  throughout (server/host drift); the mode table row "Via Hub Relay" was
  trimmed to "Relay" so its name derives from the list's "Relay Mode"
  (parallel with the untouched "Direct"/"Direct Mode" pair);
  `ios/PhlixMobile.xcworkspace` is now marked created by `pod install` at its
  first mention in each document (README, docs/signing.md).
- DEVELOPER.md heading separators unified to the em dash and the opaque
  ticket markers "(E10e)" / ", M7" dropped from headings; docs/signing.md
  bundle-id parenthetical comma splice split into "note: ... — the two are
  not the same string."

### Fixed — wave w07 mobile L2 docs forward-correction: component inventory completed; boot-gate visual wording corrected — 2026-11-06

- Forward-correction to two documentation claims in the wave w07 mobile L2
  entry below. History stays verbatim — newer truth rides this fresh entry,
  never an edit of the old one.
- The component-inventory bullet (review mobile__docmaint #11) claimed four
  shipped components had been added to the DEVELOPER.md inventory —
  `ErrorBoundary` (layout section) plus `ContentSkeleton` /
  `InsecureConnectionBanner` / `LocalPlaceholder` (UI section), "each
  described from its real source behavior". Only the `ErrorBoundary` bullet
  actually landed in that change. The other three are real shipped
  components (`src/components/ui/`) whose promised inventory coverage was
  never delivered. It is delivered now: three bullets in the UI Components
  section, each described from verified source behavior at this tip.
- The boot-gate bullet (review mobile__gameux #9) called the swap to
  `<LoadingSpinner fullScreen />` "the identical prior visual (centered
  ActivityIndicator on #0f0f1a)". It was not identical: the prior gate was
  static centered Text ("Loading…", white 16pt) on that same background —
  there was no ActivityIndicator before the swap. The background and
  centering carried over; the indicator is precisely the text→spinner
  unification the finding asked for — new behavior, not a preserved visual.

### Fixed — wave w07 mobile L2: shared boot-gate spinner, hub-concept copy, yarn/overrides caveat, CocoaPods floor, settings-store doc regen, component inventory (MW-029–MW-034) — 2026-11-06

- MW-029 (review mobile__devops #6): the README's yarn endorsement now
  qualifies the hazard — yarn v1 ignores npm's `overrides` field, so the
  declared transitive mitigations (`glob`, `rimraf`, `compression`,
  `shell-quote`) silently do NOT apply on a plain yarn install; the
  Prerequisites bullet and the install-step comment both say so and name
  the `resolutions`-entries path for anyone who installs that way.
- MW-030 (review mobile__devops #7): the CocoaPods prerequisite moves from a
  bare `sudo gem install cocoapods` to Homebrew-preferred with a v1.17 floor
  — the floor is the generation version recorded in the committed
  `ios/Podfile.lock` footer (`COCOAPODS: 1.17.0`); an older pod rewrites
  that header line and churns the very diff `check:podfile-lock` protects.
- MW-031 (review mobile__docmaint #10): DEVELOPER.md's `useSettingsStore`
  block was a fossil (theme/playbackQuality/subtitlesEnabled/subtitleLanguage/
  autoPlay + loadSettings/updateSettings never existed together; only the
  quality field had been corrected in prose). Regenerated from the real
  store: all 14 fields with their defaults, all 14 persisting setters, the
  load/save/reset trio, and the `sanitizeSettings` boundary law
  (unknown-key drop, type-mismatch drop, theme whitelist) — the subsumed
  correction note is gone.
- MW-032 (review mobile__docmaint #11): the component inventory was missing
  four shipped components — `ErrorBoundary` (layout section) and
  `ContentSkeleton` / `InsecureConnectionBanner` / `LocalPlaceholder` (UI
  section), each described from its real source behavior.
- MW-033 (review mobile__gameux #9): the cold-boot auth-hydrate gate rendered
  a hand-rolled Text while every other loading surface speaks through the
  shared components. The gate now returns `<LoadingSpinner fullScreen />` —
  the identical prior visual (centered ActivityIndicator on #0f0f1a) from
  the component that owns it — with the now-dead `loadingContainer`/
  `loadingText` styles and the unused `Text` import retired. Pinned by the
  new source-read `rootNavigatorBootGate.test.ts` (3 pins, measured RED 3/3
  at parent b4a6338 — repo doctrine: no React renderer in test deps, so the
  gate's render shape is pinned against the real source on the
  w04L4StructuralPins precedent).
- MW-034 (review mobile__casualgamer #5): the Hub sign-in modal asked only
  for a "Hub URL". One honest explainer now sits under its title — a hub is
  the OPTIONAL remote-access service for reaching claimed servers from
  outside the home network, and the address comes from the hub's operator
  (the app ships no default hub to point at) — and the signed-out card's
  hint now leads with "Optional". Inline copy per the repo's no-catalog
  precedent.
- Review carry-in (w06L3 minor): `SyncPlayManager.rooms.test.ts` told a
  false wire story — it drove room-LIST rows carrying `created_at` (and
  `group_id`), but the live list wire (`SyncPlaySnapshotService::listGroups`
  at server tip a63dc0db) emits only `{id, name, member_count,
  has_password, current_media, is_playing}`. The header now says what is
  true: the list-path epoch leg is BELT (a fabricated field must degrade,
  never throw — still pinned that way), and the guard's PRODUCTION
  conviction arm is `group.members[].joined_at` on the create/join envelope
  (`GroupState::getState` members), so the out-of-range suite
  (1e20/-1e20/8.641e12/non-numeric) moved there. Test-only: zero behavior
  change; suite 5→7 pins, full battery 125/1,792+1skip → 126/1,797+1skip
  (new gate-pin file +3, rooms net +2, exact attribution).
- Zero wire codes; no dependency or lock churn; `@phlix/contracts`/
  `@phlix/syncplay` pins unmoved.

### Fixed — wave w06 mobile: SyncPlay room-list hardening, login server-field guidance, hub display identity, download fail-loud, signing-docs re-anchor (MW-023–MW-028) — 2026-11-06

- MW-023 (review mobile__exploiter #3): the room-list Refresh button is now
  a gated control — `disabled={isLoadingRooms}` with the repo's existing
  dim style — and `loadPublicRooms()` carries a monotonic request-sequence
  token: every state write (rooms, error, loading-clear) belongs to the
  LATEST press, so an out-of-order response can no longer overwrite a fresh
  room list with a stale one. Pinned by the new renderer-free
  `SyncPlayModal.inflight.test.tsx` (SlotHost doctrine, testID seam like
  SeekBar's): the control is disabled mid-flight and live after; two
  overlapping loads resolve second-then-first and only the fresh roster
  renders.
- MW-024 (review mobile__casualgamer #3): the Server URL field is now
  optional by law, matching how `client.ts` already resolves the target
  (runtime setting → build-time `PHLIX_BASE_URL` → `https://api.phlix.app`).
  A blank field means "no override": the persisted address is cleared and
  the tiers dial the built-in default; typed addresses keep the audit-M6
  prefix-less → https law untouched. All three handlers (sign-in, signup,
  passkey) share one `resolveServerTarget()`, and the field gained the plain
  sentence the finding asked for — what the app connects to, where the
  address comes from, and what blank does. The README's "No configuration is
  required to start" promise is now TRUE at the UI instead of contradicted
  by it. fs-gate pins in `loginScreen.gate.test.ts` (+4).
- MW-025 (review mobile__casualgamer #4): "Signed in as {36-char UUID}" is
  gone. `HubAuthService.parseSession` now reads the hub's
  `createAuthResponse` `user` object (provenance re-read at phlix-hub
  @30012378: `AuthManager.php:673-688`; the row carries `username` and
  `email`) into an optional `HubSession.displayName` (username, else email;
  `claims.sub` is deliberately NOT a display candidate — it re-couples to a
  JWT payload field), the sanitized AsyncStorage blob persists it next to
  `userId` (same non-secret envelope class, needed on cold start), and
  `refreshHubSession` carries a known label across rotation when an older
  hub's refresh envelope omits `user`. SettingsScreen renders
  "Signed in as {displayName}" and degrades to "Signed in to Hub" — never
  the raw id. 7 new pins (service parse 4, store persistence 3) +
  `mw025HubIdentity.test.ts` source pin.
- MW-026 (review mobile__exploiter #7): hostile-epoch room lists can no
  longer redden themselves — `isoFromUnixSeconds` range-checks against the
  Date ceiling (±8.64e12 s) and degrades an absurd `created_at` to an empty
  timestamp while the row itself still maps; and an id-less create/join
  response is refused BEFORE the socket dial in both modal paths (empty
  `group_id` never reaches `connectWithRoom`/`joinRoom`), with the failure
  surfaced through the existing error lane. New `SyncPlayManager.rooms.test.ts`
  (+5) + 3 modal pins in the inflight file.
- MW-027 (review mobile__crossfe #14): `downloadSimulated` is deleted.
  When `NativeModules.PhlixDownloader` is unregistered, `beginDownload`
  now fails the task up front — before the stream-URL dial — with the named
  missing-module error, instead of faking progress to 100% and marking the
  task completed over a file that was never written. The old test that
  celebrated the phantom was flipped to pin the refusal; the Wi-Fi-gate
  suite now runs on a stubbed native module (its sim-interval rationale
  retired with the simulator). `DEVELOPER.md`/`src/native/types.ts`/
  DownloadService prose corrected to match.
- MW-028 (review mobile__devops #5): `docs/signing.md` coordinate drift
  re-anchored at this tip (all three claims re-verified on disk first):
  build-ios.yml `CODE_SIGNING_ALLOWED=NO` sites `:56,:121` → `:67,:141`;
  `android/app/build.gradle:43-48` debug signingConfig → `:63-79`
  (`signingConfig signingConfigs.debug` at :75); build-android.yml release-APK
  upload `:98-104` → `:125-133`. The pbxproj `:317,:402` cite re-checked —
  still true, untouched.
- Battery: 122 → 125 suites, 1767 → 1792 tests (+25: rooms 5, modal 6,
  login gate 4, hub service 4, hub store 3, SettingsScreen pin 3;
  DownloadService sim-fallback pin flipped in place), 1 skipped unchanged;
  tsc 0; eslint 0 errors, the 2 pre-existing warnings held. 21 pins measured
  RED at parent 018acc5a3 (`/tmp` red capture 21 failed / 93 passed across
  the seven files) before any source edit; zero new wire codes.

### Fixed — wave w05 mobile: hub wire-truth boundary parsing + doc-truth pass (MW-017–MW-022) — 2026-11-06

- MW-022 (review mobile__exploiter #5/#6) is the behavior cure: every hub
  payload this client parses is now checked at the BOUNDARY against the wire
  the hub actually answers — provenance re-read at phlix-hub @30012378
  (`ServerListController.php:46-61` → `ServerInfoDto::toPayload()`:
  camelCase `serverId`/`serverName`/`version`/`status`/`hostnameCandidates`,
  and `AuthController` login/refresh → `createAuthResponse` snake_case token
  envelope). The old `listServers` mapping read `server_id`/`server_name`/
  `relay_hostname`/`capabilities` — fields that NEVER exist on the
  `/api/v1/me/servers` body — so against a real hub every roster row
  resolved `undefined` and direct-mode sign-in TypeErrored inside
  `resolveEffectiveUrl`; the repo's own fixtures fabricated the same dead
  snake_case shape, which is how it stayed green. `HubServer` is now
  `{serverId, serverName, version, status, hostname}` (hostname = first
  non-empty candidate — the hub's own best-direct law; the roster carries no
  relay string, so the relay lane's estate-pinned URL is BUILT from the
  encoded serverId exactly as the secnet m8 law always intended); a body
  without the `servers` array or a row without a usable `serverId`/
  `serverName`/`version` fails loud; every non-`online` hub status
  convention collapses to `offline`; `signIn`/`refresh` parse
  `access_token`/`refresh_token`/`expires_in` with fail-loud boundary checks
  (no more `Bearer undefined` persisted from a malformed 200), the same law
  curing the server-refresh leg in `src/api/client.ts`; and `fetchServers`
  routes failures through the code-first `apiErrorMessage` choke point
  instead of surfacing raw axios prose. 11 new/converted pins measured RED
  at parent a5f7d1f (`/tmp` red capture: 11 failed / 80 passed across the
  three files); suite 122/1757 → 122/1767 (+10 exact: HubAuthService +8
  net — 1 fabricated-shape test flipped to 5 wire pins + 3 signIn + 1
  refresh boundary pins, hubStore routing pin +1, client garbage-envelope
  pin +1); zero new wire codes, envelopes untouched.
- MW-017 (review mobile__docmaint #5, mobile__writer #3): DEVELOPER.md store
  table gains the missing `useConnectionSecurityStore` row (16 rows) and the
  tree count reads `16 use*Store.ts modules total` — both measured against
  `src/stores/`.
- MW-018 (review mobile__docmaint #6): DEVELOPER.md iOS pod tree shows all 9
  files (four families: `PhlixPlayer*`, `PhlixDownloader*`, `PhlixRandom*`,
  `PhlixWebAuthn*` — the "holds both" claim corrected), new native-module
  sections document iOS `PhlixDownloader` (event names byte-ident with
  `DOWNLOAD_EVENTS`, JS falls back to the simulated downloader) and
  `PhlixRandom` (CSPRNG device-id minting, `SecRandomCopyBytes` /
  `SecureRandom`, sole consumer `src/api/deviceIdentity.ts`); the repo
  structure tree gains `android/.../random/`; AGENTS.md header describes the
  pod/package inventory truthfully.
- MW-019 (review mobile__docmaint #7): README SyncPlay bullet now states BOTH
  WS lanes carry the JWT in the `Sec-WebSocket-Protocol: bearer, <jwt>`
  subprotocol and NEVER in the URL (was relay-only — the law lives in
  `src/syncplay/SyncPlayService.ts` transport docblock).
- MW-020 (review mobile__docmaint #8): AGENTS.md layout inventories marked
  representative-with-totals (api: 17 managers; stores: 16 hooks; screens:
  27 root + subfolders) — the 2026-era partial lists that read as complete
  inventories, each pointing at DEVELOPER.md for the full table.
- MW-021 (review mobile__docmaint #9): README maintenance scripts document
  `npm run check:podfile-lock` (M-MOBILE-09 auto-linked-pod presence gate,
  CI leg `test.yml:60`, no macOS needed) and DEVELOPER.md's iOS native-work
  workflow gains the Podfile.lock regeneration step.

### Fixed — wave w04 mobile: playback-state union parity, roster identity, media-permission retirement, global route params, sleep-timer purity, CI serial truth (MW-011–MW-016) — 2026-11-06

- MW-011 (review mobile__crossfe): `wirePlaybackState` admitted only 3 of the
  4 SPEC §4 states — a legitimate `buffering` group frame collapsed to
  `stopped`, telling the group UI the party had ended. `SyncPlayGroup.playbackState`
  is now the library union itself (`PlaybackState` from @phlix/syncplay,
  messages.d.ts:64) and the whitelist carries all four members; typing the
  array `readonly PlaybackState[]` makes drift in EITHER direction a compile
  error. Pinned by a new exhaustive `Record<PlaybackState, true>` parity
  section in `wireUnits.test.ts` (6 tests) — the M-MOBILE-26/54 hostile
  narrowing law stays intact (garbage still lands `stopped`); the parser is
  now exported. Zero wire codes touched; the syncplay error-union tests are
  unmodified.
- MW-012 (review mobile__crossfe): the phone broadcast a hardcoded
  'Mobile User' on every join/create frame, leaving it anonymous in shared
  rosters other clients fill with profile names. `getMemberName()` now reads
  the signed-in user from the auth store (display_name → username → the
  'Mobile User' fallback reserved for signed-out); the auth store imports
  this module statically, so the reverse edge is resolved by lazy `require`
  at call time (PlayerScreen's own lazy-require precedent), keeping the
  module graph cycle-free. Pinned by 2 new join-frame tests; the existing
  signed-out pin stays green as the fallback law.
- MW-013 (review mobile__crossfe): the `READ_MEDIA_IMAGES/VIDEO/AUDIO` trio
  retired — the M-MOBILE-13 note beside it already stated the premise that
  indicts the trio (zero MediaStore/Environment usage in `android/` and
  `src/`, zero `PermissionsAndroid` calls anywhere, so on API 33+ it was
  never even requested; it only surfaced in the Play Store disclosure). The
  contradicting "stays as the review directs" clause is gone; the retirement
  is fs-pinned by 5 new ABSENCE pins in `androidPermissions.gate.test.ts`
  (the trio + the legacy external-storage pair).
- MW-014 (review mobile__crossfe): `PlayerScreen` and `MediaDetailScreen`
  dropped their private route-param twins; both now derive from the GLOBAL
  param lists in `src/types/navigation.ts` (`RouteProp<RootStackParamList,
  'Player'>`; the Home|Library stack union for MediaDetail — the two stacks
  that actually mount it). The episode-advance `replace()` cast — the twin's
  hidden second consumer — moved to `RootStackParamList['Player']`.
  Structural law pinned by source-read tests (wmin61UiPins precedent).
- MW-015 (review mobile__crossfe): the sleep-timer tick is now a PURE
  decrement; `clearTimer`/`onFire` moved out of the `setRemainingSeconds`
  updater into a transition effect guarded by the still-armed interval
  handle — React 19 StrictMode double-invokes updaters in dev, which had
  been double-dispatching the terminal pause. Cancel-vs-expiry semantics
  preserved (an explicit `clearTimer()` nulls the handle first, so the
  effect stays inert). Structural law pinned by source-read tests.
- MW-016 (review mobile__devops): README claimed the CI Jest suite runs
  serial while `test.yml` executed default parallel workers. The
  `package.json` `test` script is now `jest --runInBand` (estate law, the
  form every CHANGELOG-gated local run already used), so CI's
  `npm test -- --coverage` and the README sentence describe the same
  execution; the workflow comment and the README line carry the proof.
- Suite attribution: parent 121 suites / 1,737 tests (1 sanctioned skip) →
  122 / 1,757 — +20 tests exactly = MW-011 (6) + MW-012 (2) + MW-013 (5) +
  structural pins MW-014/MW-015 (7); +1 suite = `w04L4StructuralPins.test.ts`.
  Red-first: all 17 behavioral/absence pins and 6 of 7 structural pins
  measured RED at parent 23032fffb (the seventh is an invariant pin, green
  by design). Gates: tsc 0, eslint 0 errors / 2 warnings (parent-identical
  pair), copyright 176/176, Podfile.lock in sync.

### Fixed — wave w01 mobile: SyncPlay re-anchor reaches the player + toolchain/docs truth (MW-118, MW-001–MW-004, LW-099-d) — 2026-11-06

- MW-118 (behavior, Critical): the room's authoritative position rode every
  `syncplay_playback_sync` echo and host-stamped play/pause command, was
  decoded at the service boundary — and then dropped: `PlayerScreen`'s
  play/pause arms applied only the state change (position reached the native
  player exclusively on explicit `seek`), and the server's DIRECTED S446
  nudge frame (same family + additive `nudge` object,
  SyncPlayManager::sendOutOfSyncNudge :1593-1630) was never parsed at all —
  a mobile member stayed parked at the wrong position while its own
  position-report loop kept the server informed. The service now marks nudge
  frames `forceReanchor` (parse-not-cast: a non-object `nudge` degrades to
  the plain echo), and the member play/pause arms re-anchor FIRST: the
  command position is applied — through the M-MOBILE-27 clamp — before the
  play/pause dispatch, unforced only past a tolerance window mirroring the
  server's own in-sync law (`GroupState::POSITION_TOLERANCE` = 2000 ms,
  GroupState.php:136), a forced nudge unconditionally (its 1 s server
  cooldown bounds churn). No rate command was invented — the native bridge
  still exposes none (S407 refusal stands); the mobile answer to drift is
  the authoritative seek the frame already carries. Zero new wire codes; the
  syncplay error union stays frozen; hub-relay frames carry no nudge and are
  untouched. New pins: 4 in `wireUnits.test.ts` (decision table + the
  source-carries-proof read-pin), 3 in `SyncPlayService.test.ts` (whole-
  shape nudge command, inert echo, malformed-nudge vectors), 6 in
  `PlayerScreen.test.tsx` (apply-beyond-window play AND pause, tolerated
  small delta, forced inside-window apply, clamp leg, host-gate stands).
- LW-099-d (recorded, behavior untouched): `TimeSync.addSample` gained the
  ruling comment — the `+rtt/2` offset sign is ESTATE WIRE LAW, byte-matching
  the server's compute (phlix-server src/Session/SyncPlay/TimeSync.php:153)
  and phlix-syncplay SPEC §5, not a textbook-NTP porting slip; any future
  sign flip is a lockstep estate-wide wire change, never a local edit.
- MW-001 (README truth): the iOS toolchain floor moved v15.0 → v16.1 — RN
  0.85's `pod install` hard-fails below it (`min_xcode_version_supported`
  returns '16.1'; react-native `scripts/cocoapods/helpers.rb:87-88`).
- MW-002 (README truth): the install step is now the CI form
  `npm ci --allow-git=all` (all three workflows; verbatim-lock install + npm
  11 hardening admitting the `@phlix/*` github: tag pins), with the `.env`
  narrative line carried to the same form and yarn kept as the honest
  floating alternative.
- MW-003 (DEVELOPER.md truth): the API Managers table listed 4 of 17 —
  completed with every manager's real exported surface, plus the three
  non-manager supporting modules; the structure-tree `api/` block matches.
- MW-004 (DEVELOPER.md truth): the TypeScript Interfaces section documented
  `NativePlaybackSession`/`SubtitleTrack`/`AudioTrack` as `src/native/types.ts`
  exports — none of the three is declared there (or anywhere in the repo).
  Replaced with the file's real export surface (player/download/WebAuthn/
  random interfaces + event payload shapes + `DOWNLOAD_EVENTS`), a pointer
  that the store's track types are the verbatim `@phlix/contracts` re-export
  (`src/types/playback.ts:55`), and the iOS Integration example rewritten to
  the actual `PhlixPlayerViewProps` (`src`/`autoPlay`/`startPosition`/…, not
  the invented `streamUrl`/`onPlaybackStart`).

### Fixed — wave w03 mobile docs truth + login/syncplay cures (MW-005–MW-010) — 2026-11-06

- MW-005 (DEVELOPER.md truth): dropped the `UserRatingPicker` component
  bullet — no such component exists in `src/` (the personal star row is an
  inline `handleStarPress` row inside `MediaDetailScreen`, documented in
  README's Features; the absence is gated by `wmin61UiPins.test.ts`).
- MW-006 (DEVELOPER.md truth): rewrote both native "Key Features" lists
  from the executed bridge surfaces. iOS: deleted "Playback rate control"
  (zero rate APIs in `PhlixPlayerView.swift`/`.m`) and demoted "Subtitle
  rendering via AVPlayerLayer" to the honest open `TODO(E3-native)`
  sidecar seam; added PiP + background-audio + the actual prop/command
  surface. Android: deleted "DASH" (`dash_url` is type-only, zero
  consumers) and "Quality selection" (no track-selector surface); stated
  the media3 1.4.1 HLS + WebVTT-sidecar reality and the five-command
  bridge (no PiP/speed).
- MW-007 (terminology): the one user-facing Group/Room mix — the active
  party's "Leave Group" button in `SyncPlayModal` — now reads "Leave
  Room", matching every other visible string. Wire payloads and internal
  identifiers (`currentGroup`, `hashGroupPassword`, …) keep the protocol's
  "group" law; README's SyncPlay bullet unified to room voice.
- MW-008 (behavior): keyboard Go on the login Password field dispatched
  `handleLogin` regardless of mode — in signup it fired POST /auth/login
  and the signup path was unreachable by keyboard (exploiter #1). The
  submit now mirrors the button (`mode === 'signup' ? handleSignup :
  handleLogin`), the Username step walks the signup Email field, and the
  focus-chain refs are finally ATTACHED to their TextInputs (at the parent
  zero `ref=` props existed — the whole chain was inert decoration).
  Red-first: mode-ternary + chain pins measured 2 red at the parent.
- MW-009 (behavior): `useAuthStore.login()` gained a module-level
  in-flight re-entry guard — a second concurrent call no-ops instead of
  double-dispatching /auth/login (a dedicated flag rather than an
  `isLoading` gate because the store boots `isLoading: true` for
  hydration; the initial-state law is pinned by this suite). `register`
  left unguarded (out of card scope). Red-first: guard test measured
  `Expected number of calls: 1, Received: 2` at the parent.
- MW-010 (behavior): `handleAppBackground()` now bumps
  `connectionGeneration` before closing, so a dial still awaiting
  endpoint resolution is superseded instead of constructing a WebSocket +
  30s ping timer while backgrounded (exploiter #4; pairs with the M10
  close-on-our-terms law). Red-first: mid-dial background test measured
  `Expected: 0, Received: 1` socket builds at the parent.

### Changed — wave-5 contracts re-pin: @phlix/contracts #v0.5.5→#v0.5.6 + S280 route-manifest re-vendor (regen #36) — 2026-11-04

- Tag-form pin bumped to `github:detain/phlix-contracts#v0.5.6` (tag object
  `9f04fc50…`, peel `c89c8420…`, ls-remote-verified). `@phlix/syncplay`
  `#v0.1.7` HELD — its tag still peels to the lock's `1a80b1d…` (drift
  checked, none). `package-lock.json` moved EXACTLY 3 lines (+3/−3: root
  echo + the contracts node's version/resolved pair, resolved SHA = the tag
  peel) — no `npm install` churn; `npm ci` (npm 11, `--userconfig=/dev/null`)
  exits 0 against the hand-edited lock, the idempotency proof (CI re-runs
  the same command with its npm 12 `--allow-git=all` form).
- S280 fixture re-vendor (this wave's real work):
  `src/api/test/server-route-manifest.json` replaced byte-for-byte with the
  v0.5.6 payload's `dist/server-route-manifest.json` — regen #36: 415 tuples
  @ serverSha `58530ec2…`, md5 `90b79e35…`; cmp-proven tag blob → codeload
  tarball → installed package → vendored file. The 412-era bytes it replaces
  had held since the v0.5.3 re-vendor. Gate pins rotated IN THE SAME COMMIT:
  provenance serverSha/total/length, test title, scan-log prose (412→415).
  Parent-red measured: with the new fixture over the OLD pins the integrity
  test failed exactly on the serverSha assert and the other six legs stayed
  green — the +3 tuples (`GET /api/v1/me/history`, `GET /api/v1/servers/{id}`,
  `GET /api/v1/users/me/history`) are strictly manifest-growth; no mobile
  call-site moved, no tripwire (S279-class, ws/relay-out) perturbed.
  The CS46 currency-ritual survival token stays in place (no external
  referent rotates it; presence is the assertion).
- Trio law measured, not assumed: the v0.5.5→v0.5.6 payload delta is the
  route-manifest regen ONLY — error-codes registry byte-held (`5d1783a7…`,
  205 codes) and mcp-scopes byte-held (`8c92c070…`); the `errors.ts`/
  `errors.d.ts` churn (cite re-anchors) classified comment-only via the diff
  (zero non-comment lines), so `SyncPlayErrorCode` stands at 20 — zero TS2741,
  zero catalog-row/count-pin rotations (jest census anchors re-attested,
  docblock pin references moved to v0.5.6 truth).
- Docs currency carried by the bump: stale `#v0.5.4`/`#v0.1.6` Wire-contracts
  line in `AGENTS.md` corrected (pre-existing staleness from the v0.5.5 wave,
  now doubly stale — made honest at this pin).
- Gates: `tsc --noEmit` clean (0); eslint 0 errors / the 2 pre-existing
  warnings held; `jest --runInBand` 121 suites / 1721 tests (1720 pass +
  1 sanctioned skip) — EXACT vs the measured-at-parent baseline, zero
  suite/test drift from the wave.

### Fixed — contracts/syncplay re-pin cascade (`#v0.5.4→#v0.5.5`, `#v0.1.6→#v0.1.7`) — 2026-11-03

- Tag-form pins bumped to `github:detain/phlix-contracts#v0.5.5` (peel
  `e215981…`, ls-remote-verified) + `github:detain/phlix-syncplay#v0.1.7`
  (peel `1a80b1d…`, verified). `package-lock.json` moved EXACTLY 6 lines
  (root-echo pair + each node entry's version/resolved pair, resolved SHAs =
  the tag peels) — no `npm install` churn; `npm ci` (npm 12.0.2, scoped
  `allow-git=all` userconfig) exits 0 against the hand-edited lock, which is
  the idempotency proof (CI re-runs the same command).
- S280 re-vendor: `src/api/test/server-route-manifest.json` verified
  BYTE-IDENTICAL tag → installed package → vendored file (md5
  `915796837d38a77733c169996d97640c`, 412 tuples @ serverSha `758f9149`) —
  the v0.5.5 wave moved only error-codes.json, so the manifest gate keeps its
  provenance pins untouched (zero rotation, re-vendor-verified).
- Registry 204→205 (`common.not_found` minted, md5 now
  `5d1783a71a3c4e128b2021327cad3717`): the syncplay domain is UNMOVED, so
  `SyncPlayErrorCode` stays 20 codes — MEASURED zero TS2741 (`tsc` clean at
  the new pin, contrast the v0.5.3 era where the union growth forced the
  playback-cap row), zero count-pin rotations (`jest --runInBand` re-attested
  121 suites/1720 green on the new pins before any prose edit). The
  era-honest mirror law was taken ahead of the emitters: `REST_ERROR_USER_MESSAGES`
  gains the bare `not_found` row + a catalog-beats-prose pin (the hub C1 flip
  onto the code is owed by the hub lane; this client is ready day-one), and
  the stale "frozen at `40c1da48`" prose in `syncplayErrors.test.ts` /
  `syncplayErrors.ts` / `routeManifest.gate.test.ts` was re-worded per the
  estate-wide truth law (CHANGELOG history entries stay verbatim).
- `wireUnits.ts` / `SyncPlayService` mirror notes updated to v0.1.7-era truth:
  `SyncPlayClient.serverTimeToMs` is importable at the live pin, but the wave
  stayed pin-scoped (contracts RESULT: consumers "Pin bump only") — the
  mirror retirement is recorded as an open follow-up, behavior-identical and
  unit-pinned meanwhile. No runtime code changed.
- Gates: `tsc --noEmit` clean; eslint 0 errors / 2 pre-existing warnings;
  copyright 176/176 (no new files this leg), `--check` green;
  `jest --runInBand` 121 suites / 1721 tests (1720 pass + the sanctioned skip)
  — +1 test exact vs the review-cures baseline (the `not_found` pin).

### Fixed — review-cures lane: Major 1–2, Minor 1–3, Info 6 (adversarial review of `fdc82f4..201a39d`) — 2026-11-03

- **Major 1 (ios/Podfile.lock drift — M-MOBILE-09 lock law):** the range's
  two new native pods (`react-native-netinfo` 12.0.1,
  `react-native-vector-icons-material-icons` 14.0.0) had ZERO entries in the
  committed lock while build-ios.yml's BARE `pod install` (non-deployment)
  silently re-resolved them every run — the caret float the lock exists to
  pin. CURED by regeneration against this range's node_modules, +34/−3
  lines: the two pods enter PODS/DEPENDENCIES/CHECKOUT/SPEC CHECKSUMS, and
  three spec-checksum lines (`PhlixPlayer`, `React-Core-prebuilt`,
  `ReactNativeDependencies`) move — the committed lock was STALE against
  today's podspecs even before the drift, now disclosed, not hidden.
  `PODFILE CHECKSUM` and the `COCOAPODS: 1.17.0` stamp are UNCHANGED.
  VENUE DISCLOSURE: generated on a Linux host (CocoaPods 1.17.0, the same
  version the lock stamps). React Native's Podfile pipeline shells out to
  exactly two macOS-flavored commands; both were inert probes for
  lock-metadata purposes and were shimmed in scratch only:
  `xcodebuild -version` (feeds a minimum-Xcode warning gate) and
  `` `command -v ccache` `` (a shell builtin Ruby backticks exec'd as a
  binary — ENOENT on Linux; ccache is not installed here). Podfile.lock
  content is resolver metadata (spec graph + checksums) — neither probe can
  alter it; the podspec inputs are this repo's own node_modules files. The
  canonical macOS re-verification stays paste-ready for the owner:
  `cd ios && pod install && git diff ios/Podfile.lock` (expect zero diff).
  PERMANENT TOOTH: `scripts/check-podfile-lock.mjs` (+ `npm run
  check:podfile-lock`, + a blocking test.yml step per the M38 copyright-gate
  posture) asserts every pod `react-native config` auto-links is named in
  the lock — host-agnostic (node only), so the Linux test job catches
  iOS-lock drift the macOS build leg structurally cannot see. Teeth proven:
  against the pre-cure lock it reddens on EXACTLY the two convicted pods;
  against the regenerated lock it greens on all 13.
- **Major 2 (+ Minor 2, iOS notification storm):** the M14 playback lane is
  now ENFORCED Android-only (`Platform.OS !== 'android'` early-return in
  `PlayerScreen.updatePlaybackNotification`) — its own docblock always said
  iOS MPNowPlayingInfoCenter is a companion follow-up, but the bare
  notifee display posted a REAL UNUserNotificationCenter banner on every
  play/pause and the first-play `requestPermissions()` prompted the OS
  (both fields `ongoing`/`channelId` are Android-only; presentation is
  not). Minor 2 rides the same path: a permission-grant resolve landing
  AFTER a pause taken during the OS prompt used to resurrect a "Now
  Playing" banner for paused media — a generation counter now voids the
  in-flight ask. Five jest pins in `PlayerScreen.test.tsx` (iOS no-display
  ×2, Android full lifecycle, delayed-grant race, toggle-OFF): the iOS and
  race pins measured RED (3 convictions) against the pre-cure source;
  Android behavior is held identical by the same suite.
- **Minor 1 (Kotlin listener leak):** `PhlixPlayerView.onDropViewInstance`
  now mirrors the detach-side `removeLifecycleEventListener` — a view
  dropped WITHOUT ever attaching (closed mid-mount) skipped detach and
  leaked the whole view via the ReactContext-held listener; on the normal
  detach-then-drop order the reference-based removal is a safe no-op.
  Source-shape pins ×3 in the new `androidPlayerLifecycle.gate.test.ts`.
- **Minor 3 (stale pinned notification):** the SettingsScreen Notifications
  OFF arm now calls `notificationService.cancelPlaybackNotification()` —
  flipping OFF mid-play used to leave the ongoing "Now Playing" up (the
  player's update path early-returns on the setting, so its dismiss arms
  never ran). Source-shape pin added to the store's settings gate describe.
- **Info 6:** `deviceIdentity.csprng.test.ts` layout comment corrected
  (hex[16] is byte 8's high nibble; byte 7 is hex[14..15]) — comment-only,
  arithmetic was already right.
- Gates: `tsc --noEmit` clean; eslint 0 errors / 2 PRE-EXISTING warnings
  (SleepTimer/PlayerScreen unused `exhaustive-deps` disables — not this
  lane); copyright check 176/176; `jest --runInBand` 121 suites / 1720
  tests (1719 pass + the sanctioned skip) — baseline 1711+1 skip, +9 new
  pins exact, +1 suite exact.

### Added — deferred-items lane (M3, M7, M14, M29, M36, M38 landed; M1 wave-2; M20/M21/M34 owner-only) — 2026-11-03

- **M3 (data-plan guard):** `@react-native-community/netinfo` 12.0.1 added
  (dep-add now permitted by owner). `src/utils/networkState.ts` classifies the
  connection (fail-OPEN by law: a broken probe never strands downloads);
  `DownloadService.processQueue()` became a coalesced async pump that HOLDS
  queued tasks (status stays `queued`) while `downloadOverWifiOnly` + cellular
  are both true, auto-starting them via a live NetInfo subscription when the
  connection leaves cellular — the switch is back in Settings as a Downloads
  section, wired and consumer-pinned (the M-MOBILE-01 theater-cure pins were
  inverted in the same commit: a real toggle must stay IN). The player shows an
  amber "⚠ Mobile data" badge in the top bar instead of blocking an in-progress
  watch. Cellular video-quality capping deliberately NOT in this slice —
  follow-up.
- **M7 (CSPRNG device id):** no third-party crypto package — new in-repo
  native module `PhlixRandom` (Android `java.security.SecureRandom`, iOS
  `SecRandomCopyBytes` + `Security` framework on the podspec) exposed as
  `randomHex(byteCount)`. `deviceIdentity.generateUuidV4Async()` maps OS-random
  bytes onto the RFC-4122 v4 template (version/variant nibbles forced); the
  documented Math.random path remains the Jest/bridge-absent fallback, and the
  pre-boot `TEMP_DEVICE_ID` is unchanged. **device-test-pending** (CI compiles
  both arms; no device venue here).
- **M14 (Android audio focus + playback notification):** `PhlixPlayerView.kt`
  builder gains `setAudioAttributes(AudioAttributes.DEFAULT,
  handleAudioFocus=true)` + `setWakeMode(C.WAKE_MODE_NETWORK)`, and a
  ReactContext `LifecycleEventListener` pauses playback on host-pause
  (manual-resume posture; listener removed on detach). The DEAD
  `showPlaybackNotification`/`cancelPlaybackNotification` API is now driven by
  the `play`/`pause`/`ended` events + screen teardown, gated on
  `enableNotifications`, with the M-MOBILE-72 ask-on-first-use doctrine.
  Full media3 MediaSession/lock-screen controls and iOS
  MPNowPlayingInfoCenter are named companion follow-ups.
  **device-test-pending.**
- **M29 (tab-bar icons):** emoji-as-Text replaced by
  `@react-native-vector-icons/material-icons` v14 (the maintained family
  successor; `react-native-vector-icons` itself is DEPRECATED) via the
  expo-modules-free `/static` export — Android font copy is the family gradle
  plugin's own step; iOS gets `UIAppFonts=[MaterialIcons.ttf]` in Info.plist;
  node10-tsc bridged by `src/types/rnvi-static-bridge.d.ts`; icons tint on
  focus. Metro android bundle probe resolves the graph.
- **M36 (CI caching):** `actions/cache@v6` Gradle caches (`~/.gradle/caches`,
  `~/.gradle/wrapper`; key over gradle scripts + wrapper props + npm lock) in
  both Android jobs; CocoaPods DOWNLOADS cache keyed on `ios/Podfile.lock` in
  both iOS jobs — the `ios/Pods` purge (M-MOBILE-09 law) is untouched.
- **M38 (copyright gate):** `scripts/add-copyright.mjs --check` mode + a
  blocking `Copyright headers` step in test.yml (planted-file probe: exit 1 on
  drift, 0 clean). All 172 walked src files already carry the header.
- **Gates:** tsc 0; eslint 0 errors / 2 baseline warnings; jest --runInBand
  120 suites / 1711 tests (baseline 117/1689 + 3 suites / +22 tests, exact
  additions: networkState 10, wifiGate 5, csprng 7), 1 pre-existing skip held;
  mutation probe: neutering the gate reddens exactly the 3 gate laws.
  **Dep adds:** netinfo 12.0.1 + @react-native-vector-icons/{common,material-icons}
  14.0.0 — lock +187/−0 lines (12 packages; npm 12 under
  `NPM_CONFIG_USERCONFIG=/dev/null --allow-git=all`), `npm audit` shows none of
  the added packages in the vulnerability map (pre-existing dev-chain entries
  only).
- **Dispositions NOT landing here:** M1 (QR/LAN pairing discovery) = WAVE-2
  feature build — needs server pairing endpoints (none exist) + camera/mDNS
  native modules; design note in the owner reel. M20 (rolling-release
  permanence), M21 (store signing/pipeline), M34 (store copy/privacy policy) =
  OWNER-ONLY decisions.

### Fixed — review-campaign UX/hygiene minors batch (Minor 1–5, 11, 15–28, 30–33, 35, 37, 39) — 2026-11-03

- **Minor 1 (M-MOBILE-73):** LoginScreen now pre-fills the server field from
  the persisted `serverUrl` — sign-out no longer forces retyping the address.
- **Minor 2 (M-MOBILE-72):** the notifee permission prompt moved off app boot
  to the first download completion and the Settings notifications toggle;
  `configure()` no longer requests at cold launch (channels/handlers stay
  boot-safe). A denial is no longer permanently baked in at launch.
- **Minor 3 / Minor 15 (M-MOBILE-74 / 75):** `MediaCard`/`PosterCard` art now
  swaps to the local placeholder `onError` (dead/expired image URLs stop
  rotting into grey voids), and every remote `<Image>` site on the hot rails
  got `resizeMethod="resize"` (Android downscales instead of full-decode).
- **Minor 5 (M-MOBILE-89):** `showAdultContent` — persisted, typed, read by
  nothing — was removed per the M-MOBILE-33 theater-switch doctrine ("make
  it real or remove it"); real restriction lives server-side via profile
  `content_rating`. Old blobs self-clean through `sanitizeSettings`.
- **Minor 11 (asphp m3):** dead REST `SyncPlayManager.leaveRoom` deleted (the
  WS `leaveGroup` is the live path; one shared server-side member map made
  the twin a drift trap). S280 per-file census rotated 4→3 with the
  POST-not-DELETE wire lore kept in the rotation comment.
- **Minor 16 (M-MOBILE-76):** `ServerSwitcher` and `SettingsScreen` dropped
  whole-store hook subscriptions for `useShallow` selector blocks — no more
  re-render on unrelated state churn.
- **Minor 17 (M-MOBILE-90, JS side):** PlayerScreen's `any`-typed shadow of
  the native contract deleted; the screen consumes the canonical
  `PhlixPlayerViewProps` (`NativeSyntheticEvent` handlers, `style` moved into
  the canonical type). The three-way native COMMAND surface (Android
  `setVolume` vs iOS `updateVolume` vs the never-called
  `PhlixPlayerInterface`) stays a deferred native-code item.
- **Minor 18 (crossfe m4, M-MOBILE-82):** LiveTvRecordingsScreen's fake
  `<FlatList data={[]}>` (all rows crammed in a ListHeaderComponent) became a
  real `SectionList` — Upcoming/All-recordings sections window properly, the
  series-rules footer is static, and the pasted-empty props lie is gone.
- **Minor 19 (crossfe m5, M-MOBILE-83):** MusicScreen keyExtractors — albums
  key on `artist::name`, artists stay on name (the wire aggregates by name;
  no ids exist to key on — law comment records that per list).
- **Minor 20 (crossfe m6):** the false-stub `src/stubs/reanimated.js` (zero
  references, comment claims a role it never played — jest uses the official
  mock) deleted. The twin `src/store/` vs `src/stores/` merge is deferred as
  structural, not hygiene.
- **Minor 21 (M-MOBILE-84):** the LogBox non-serializable ignore is now gated
  under `__DEV__` — release builds no longer silence real warnings.
- **Minor 22 (M-MOBILE-85):** notification handlers stopped printing payload
  `data` objects to device logs — event type only. The full 45-site
  `console.*` → gated-logger sweep stays deferred; the worst instances are
  cured.
- **Minor 23 (M-MOBILE-88):** `UIUserInterfaceStyle=Dark` pinned in
  Info.plist — Alert/share/keyboard chrome on a light-mode iPhone no longer
  clashes with the all-dark app; matches the Android dark commitment.
- **Minor 24 (M-MOBILE-77):** `CastSessionPill` computes its bottom offset
  from `useSafeAreaInsets()` with the tab-bar height law — no more overlap
  on gesture-bar phones.
- **Minor 25 (M-MOBILE-80):** SearchScreen debounces (350 ms) while typing —
  the dead zone between "typed" and "ran" is gone — and the field auto-focuses
  via a new explicit `autoFocus` prop on SearchBar.
- **Minor 26 (M-MOBILE-81):** SyncPlayModal's two sheets and QualityMenu
  became scrim-tap-dismissible, matching the ProfileSelect/Settings law.
- **Minor 27 (M-MOBILE-79):** the U+2BE8 half-star (tofu on many Android
  fonts) replaced by a dimmed full star (`starHalf` opacity) in both the
  detail row and `RatingBadge`.
- **Minor 28 (M-MOBILE-78):** CastScreen shows `formatTime` instead of raw
  seconds — one clock across the product again.
- **Minor 30:** `.env.example` no longer claims a Settings-screen server-URL
  input exists; both it and the SettingsScreen comment now say the editable
  field is on the login screen (README truth).
- **Minor 31 (M-MOBILE-86):** the Settings "Version 1.0.0" literal is now
  pinned by `versionSync.test.ts` (positive containment of
  `Version ${pkgVersion}`) — the first `npm version` bump can no longer make
  the About screen lie silently.
- **Minor 32:** ParentalControlsScreen's five raw `e.message` surfaces route
  through `apiErrorMessage` like every other screen (code-first catalog →
  quarantine → fallback); the two Alerts got the house titles.
- **Minor 33 (M-MOBILE-87):** Alert titles normalized to the dominant
  sentence case ("Cancel download", "Delete download", "Delete schedule");
  "Transport failed" — internal vocabulary — became "Playback control failed".
- **Minor 35:** `docs/signing.md` coords re-anchored (`build-ios.yml :56,:121`
  for the `CODE_SIGNING_ALLOWED=NO` legs) and the phantom
  `app-release-unsigned.apk` claim corrected — the release job's uploaded
  artifact is the DEBUG-SIGNED `app-release.apk`; no unsigned file exists.
- **Minor 37:** README §CI/CD now states the simulator-only gate's blind
  spot: the arm64 device slice never compiles in CI; device-only breaks
  surface at the manual archive.
- **Minor 39:** README §Deployment gained the iOS personal-device story:
  manual Xcode + free Apple ID only, with the 7-day free-provisioning
  expiry trap stated plainly (and what a paid account changes).

### Fixed — review-campaign UX-major batch: card memoization + hoisted render fns, couch-facing a11y labels, audio-picker honesty, ErrorBoundary — 2026-11-02

- **Major 15 (crossfe):** `PosterCard`/`MediaCard`/`RecommendationCard` are
  now `React.memo` at BOTH export names, and the cards gained an unbound
  `onPressItem(item)` seam — per-cell `() => onItemPress(item)` arrows change
  identity every render and defeat memoization entirely. `MediaList`,
  `ContinueWatching`, `LibraryScreen` and `HomeScreen` hoisted their
  render fns/handlers through `useCallback`. The review's `getItemType`
  ask: verified absent from RN 0.85's Lists layer (zero prop across
  `Libraries/Lists`) — passing it would be theater, recorded in-place.
- **Major 16 (crossfe):** labeled the surfaces the review ranked first —
  the raw "▶" resume target (`Play {title}`), "View All" (`View all
  {title}`), both card kinds (whole-card label; decorative art opted out),
  and the library grid tabs (tab role + selected state — the active tab was
  color-only before). M-MOBILE-68.
- **Major 2 (casualgamer):** the audio rows read as live controls while the
  saved choice reaches nothing (verified: no native command, no wire param).
  Copy now states remembered-vs-heard plainly, and every row carries an
  `accessibilityHint` saying the same to screen readers. M-MOBILE-70.
- **Major 19 (devops):** new `ErrorBoundary` wraps the app tree —
  render-phase crashes report to the device log through `console.error`
  (the sanctioned release sink; a future crash-upload hooks in beside it)
  and show a recoverable "Try again" card instead of the white screen.
  No new dependency; async/timer errors deliberately NOT claimed.
  M-MOBILE-71, +6 seam tests (the repo keeps its no-renderer doctrine).

### Fixed — review-campaign Major 9: signed-out deep links now survive sign-in (M-MOBILE-67) — 2026-11-02

- **Major 9 (gameux):** a `phlix://…` link arriving while the session was
  unauthenticated resolved against the Login-only tree and was silently
  dropped — for a media-sharing app, the acquisition moment died. The
  disclosed gap in `linking.ts` is now cured: `deepLinkGate.ts` wraps the
  SAME prefixes/config with a park-and-replay gate (latest-wins, one slot);
  RootNavigator's gate reads auth state per-event and drains the slot the
  tick the authenticated tree can host routes, replaying through the
  identical resolve → `CommonActions.reset` pipeline react-navigation uses.
  THE LAW is untouched: unmapped paths still drop honestly, the gate parks
  requests, it invents no routes. 13 new gate tests + a rotated
  container-wiring pin (the review's own verdict changed that law).

### Fixed — review-campaign docs/truth batch: Direct-mode example contradicted the https-default law, no user-facing connect checklist, profile PIN gate disclosed as verification it never performs — 2026-11-02

- **Major 17 (writer):** the Hub-Mode table advertised
  `https://192.168.1.100:8096` — TLS to the plain-HTTP server port, a
  copy-paste guaranteed failure that contradicts the same README's build
  example and the LoginScreen hint. The Direct row now shows `http://`.
- **Major 18 (writer):** Troubleshooting covered only developer build
  failures. Added a "Can't connect?" checklist for the app's core journey:
  the prefix-less-https trap, the iOS Local Network permission denial
  (silent-failure recovery path: Settings → Privacy & Security → Local
  Network), DHCP address drift, self-signed https refusal-by-design,
  offline/off-network guidance, and the Android 13+ notification-denial
  consequence.
- **Major 5 (exploiter, honest-label arm):** `handleConfirmPin` accepts any
  well-formed 4/6-digit PIN — no server round-trip, and the bearer token is
  never scoped per profile (`/profiles/{id}/switch` deliberately unadopted).
  The sheet said "requires a PIN" with an "Unlock" button, implying
  enforcement it does not provide. It now reads "is PIN-gated" with an
  explicit note that the check is an on-device courtesy lock, the button
  says "Continue", and the code comment no longer claims server validation.
  Full token-scoping adoption stays an owner-gated wire-flow decision.

### Fixed — review-campaign security/network batch: hub-HTTP cleartext lane, boot-order token loss, unbounded fetches, stalled refresh, path-bending ids, backup-migratable vault, foreign-scheme player URLs — 2026-11-02

- **M6 (exploiter):** the cleartext banner listened to three lanes and the
  hub HTTP traffic was a fourth, invisible one — an explicit `http://hub…`
  carried username/password sign-in, refresh, `/me/servers` and
  relay-token mints in plaintext with zero UI signal. `hubApi` joins the
  lane union in `useConnectionSecurityStore`; the three hub-HTTP seams
  (`HubAuthService.normalizeHubUrl`, the raw-fetch mint provider,
  `hubAwareClient.buildUrl`) now report their resolved origin.
  Posture unchanged (LAN http stays accepted-but-visible).
- **M8 (exploiter):** `checkAuth()` used to boot CONCURRENT with
  `loadSettings()`, so on a cold settings hydrate it could dial `/auth/me`
  against the build-time fallback host; the per-origin vault pin refused
  the token and a foreign-host 401 routed to `clearTokens()` — a
  legitimate session destroyed by load ORDER. Settings hydrate first now;
  the device-id leg (which never rejects) stays parallel.
- **M12 (asphp):** RN's `fetch` has NO default timeout. The Live TV
  stream probe (`LiveTvManager.getStreamUrl`) and the relay-token mint
  (`RelayTokenProvider`) awaited captive-portal stalls forever — the probe
  froze the channel tap (documented fallback never fired); the stall froze
  the relay lane pre-socket (no ladder, no status). Both now abort inside
  15 s and take their existing failure paths.
- **M13 (asphp):** the refresh single-flight rode the bare global axios
  with no timeout — one stalled `/auth/refresh` held `refreshPromise`
  forever and every concurrent 401 (and the whole REST surface) froze
  with no path to `clearTokens()`. A 30 s per-call timeout makes a stalled
  refresh reject, `finally` releases the promise, failure routes to the
  honest signed-out leg.
- **m8 (secnet):** two path seams interpolated HUB-SUPPLIED server ids
  raw — the `relay.phlix.app` fallback in `hubStore.resolveEffectiveUrl`
  and the relay prefix in `hubAwareClient.getBaseUrl`. Both now
  `encodeURIComponent` exactly like the live WS lane (`hubRelay.ts`) and
  the mint already did, so no id can bend the request path.
- **m13 (secnet):** the token vault wrote with the keychain DEFAULT
  (backup-eligible) while the biometric marker deliberately pinned a
  THIS_DEVICE_ONLY class — a device-backup extraction could carry live
  JWTs the marker's own policy would refuse, mitigated on Android only by
  `allowBackup="false"`. Vault secret writes now pin
  `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (no backup, no device migration;
  unlike WHEN_PASSCODE_SET, a legitimate passcode change does not
  silently vaporize the session).
- **m4 (secnet):** `absolutizeApiPath` demotes server-supplied strings
  that LOOK scheme-bearing but are not http(s) (`file://…`, `content://…`)
  to a same-root path, loudly, instead of handing the native player an
  arbitrary-scheme fetch primitive.

### Fixed — review-campaign sync cluster: watch-party reconnect, host liveness, position reporting, socket lifecycle, gate-digest replay, reconnect park, WS-error quarantine — 2026-11-02

- **C1 (asphp):** the auto-rejoin sent a BARE `group_join` into gated rooms
  (no credential) — a reconnect silently dropped the member from their own
  watch party. The service now caches the SPEC §4 `password_hash` digest
  process-locally (keyed by group id; cleared on leave/disconnect);
  `connectWithRoom` carries it for the REST-proven create/join legs and
  `joinGroup` replays it on every rejoin. An `invalid_password` landing
  during the auto-rejoin wipes the stale group from the store (the UI stops
  presenting a party this phone is not in) instead of lying connected.
- **C2 (asphp):** the command handler closed over RENDER-TIME `isHost` —
  host promotion/demotion never reached the command path. The check now
  reads the store at DISPATCH time.
- **C3 (asphp):** `reportPosition` had ZERO callers — the member's drift was
  invisible to the S291 host re-anchor and the S446 policy. PlayerScreen's
  progress tick now feeds `noteLocalPosition` (wire-ms, S293), throttled to
  one `playback_sync` frame per 2 s inside the service.
- **C4 (asphp):** PlayerScreen's unmount wiped the store + socket MID-PARTY
  (rotate/episode-advance lost the member's own group) and unregistered
  handlers without identity. `off(event, handler)` is now identity-guarded
  and the socket only comes down when no group is active.
- **M10 (asphp):** AppState pair — background closes the socket on the
  app's terms (iOS jetsam / Android Doze were the unpredictable owners);
  foreground re-dials an intended group at attempt 0. Plus a pong
  watchdog: a `time_ping` unanswered for 10 s declares the OPEN-but-deaf
  socket dead and lets the ladder re-dial.
- **M11 (asphp):** both reconnect ladders (SyncPlay socket + hub relay)
  self-terminated after 5 attempts — one ~31 s commute-zone outage stranded
  the phone deaf forever. Park-at-cap (hub Federation 229d3d1 shape): after
  the fast budget a 60 s probe keeps retrying and restarts the ladder. The
  two budget-tail assertions were CONVERTED to the new law (disclosed).
- **M7/M9 (exploiter/asphp):** the WS `syncplay_error` fallback renders
  server prose QUARANTINED (URL-masking, control-strip, one-line, 140-cap —
  same sanitizer as REST, lifted to `utils/quarantineProse.ts`); and the
  connection state + pong results now mirror into the store (the modal's
  time-sync row read constants before).
- **M4 (gameux):** the Join tab gained its missing password field (gated
  rooms were unjoinable by shared Room ID — the exact purpose of the tab);
  both modal connect legs carry the gate digest. Plus m6 (secnet: hub-relay
  rebind identity is the serverId+hubBaseUrl PAIR — a hub switch kept the
  dead socket), m10 (secnet: relay ladder equal-jitter + 30 s ceiling — the
  docblock claimed it, the code did not), m12 (casualgamer: identical
  SyncPlay failures Alert once per 5 s window, not per frame), m4 (gameux:
  the member's display-only seek bar now says WHY on the bar itself).- **Spec read-only law honored:** no wire fields, codes or payload shapes
  changed — everything above aligns the client to `phlix-syncplay` SPEC
  §4/§9/§10 as documented.

### Changed — tag-wave C5 re-pin: @phlix/contracts #v0.5.3→#v0.5.4, @phlix/syncplay #v0.1.5→#v0.1.6 — 2026-11-02

- **Inert-by-measurement cascade landing:** contracts v0.5.4 carries the
  frozen trio UNMOVED (error-codes.json md5 `40c1da48…`, route manifest
  `91579683…`, mcp-scopes `8c92c070…` — all md5-verified at the tag peel
  `c491985317` and again in the installed tree) and its errors.ts delta vs
  v0.5.3 is comment-only (cite-law sweep; strip-comments diff of the two
  peels is empty). The `SyncPlayErrorCode` union therefore did not move:
  the catalog census in `syncplayErrors.ts` stays 12 legacy + 8 twins = 20
  with ZERO row rotations — the v0.5.3-era TS2741 hazard class did not
  recur this wave (tsc measured exit 0 on the new bytes, not just inferred).
  The vendored S280 route fixture is byte-identical to the v0.5.4 artifact
  (md5 equality proven both directions) — no re-vendor, gate-test comment
  now records the equality. syncplay v0.1.6 (peel `081687742`) grows the
  client +1053 lines (chat/queue frames, seek-throttle, host_elect cure,
  SPEC-correct time-sync) but its public export surface (`src/index.ts`)
  is byte-identical to v0.1.5, `SYNCPLAY_MESSAGE_TYPES` holds 19 members,
  and every constant this app consumes is value-unchanged
  (PROTOCOL_VERSION 1, OFFSET_SAMPLE_COUNT 5, MAX_ACCEPTABLE_RTT 1000,
  STABILITY_VARIANCE_THRESHOLD 50). No new wire codes; chat/queue client
  seams are NOT adopted here (opt-in feature work, not pin hygiene).
- **Currency folded in the same commit:** `syncplayErrors.ts` header now
  tells the v0.5.4-era truth — `syncplay.queue_limit_exceeded` is LIVE on
  the server since srv `7baa398a` (it was RESERVED when this catalog
  localized it at the v0.5.3 pin, per the registry's "localize early" rule);
  the census test comment records the HELD-UNMOVED state at v0.5.4 with the
  19→20 precedent kept verbatim as history. AGENTS.md pin prose rotated.
- **Lock mechanics:** package.json 2+/2−; package-lock.json surgical 6+/6−
  hand-edit (root-mirror pair + version + resolved per pin, the 32fc7b8
  shape at two-pin scale — both local npm builds rewrite unrelated
  metadata so no `npm install` touch was allowed near the lock); integrity
  proven by `npm ci --allow-git=all` under npm11 exiting 0 WITHOUT lock
  rewrite (M-MOBILE-08's own CI law used as the verifier).
- **Gates on the new bytes:** tsc 0 errors; eslint 0 errors / 2 warnings
  (pre-existing `no-unused-disable` pair, held era); jest `--runInBand`
  115 suites / 1646 passed + 1 skipped, 0 failures — the brief's carried
  "83 suites / 1243+1skip" figure is the v0.5.3-era (38d5a63) baseline:
  52 landed review-campaign commits since then added 43 test files
  (M-MOBILE-*, R-MOBILE-01, W-min*, playjump cure); this lane added zero
  tests and rotated zero floors.

### Fixed — playjump incident class: transcode fallback now re-anchors the start position to the LIVE playback clock — 2026-11-02

- **startTranscodeFallback stale re-anchor (INCIDENT-playjump-clients.md,
  mobile latent defect):** the direct→transcode fallback swapped the player
  `src` without re-pointing `playerStartPosition`, so a mid-playback
  direct-URL failure (e.g. an expired signed stream URL) restarted the item
  from the MOUNT-time position — a resumed item jumped back to its resume
  point, a fresh one jumped to 0. The G3 finding-1 law already lived in
  `handleQualitySelect` (native players restart from `startPosition` on a
  `src` change; snapshot `currentPositionRef` immediately before the swap);
  the fallback path simply never obeyed it. Fix reuses that exact idiom —
  `setPlayerStartPosition(Math.max(0, currentPositionRef.current || 0))`
  directly before `setStreamInfo(hlsStreamInfo)`. New pin mirrors the
  quality-swap test: mount at a non-zero resume (42 s), advance to 300 s,
  fire the direct-play error, assert the swapped player carries
  `startPosition === 300` — red on the pre-fix tree (received 42), green
  after. Gates: tsc clean, eslint 0 errors (2 pre-existing warnings held
  identical), jest --runInBand 115 suites / 1645→1646 pass +1 skip (delta
  exactly the one new pin).

### Fixed — M-MOBILE-08 (majors): every CI install leg now honors the tracked lockfile — `npm ci --allow-git=all` replaces `npm install` x5, with a workflow fs-gate — 2026-10-31

- **M-MOBILE-08 (MAJORS queue; review mobile__devops MAJ-2 — not the
  same-numbered minors-era item):** all five legs (`test.yml`,
  `build-android.yml` ×2, `build-ios.yml` ×2) ran `npm install` against a
  tracked `lockfileVersion 3` lock — the command that silently rewrites the
  committed lock mid-CI (this repo's CHANGELOG records exactly that churn:
  152 devOptional→dev marker flips, 2026-10-01). All five now run the
  tizen-proven `npm ci --allow-git=all`: lock-verbatim install, failing loud
  on drift (npm ci IS the drift gate — a redundant
  `git diff --exit-code package-lock.json` step was deliberately not added).
  Satisfiability proven on a clean clone at tip: npm 11 `ci --allow-git=all`
  exit 0 with ZERO lock drift after install. New fs-gate pins the count at
  exactly five legs. DISCLOSED residuals, out of this lane's authority: no
  dependency-audit leg / allowlist exists yet (the known-red transitive
  `image-size` and the windows/website audit-gate port need their own
  owner-approved dispatch — external advisory data), and no Dependabot
  config lives in-repo (org-level scope).

### Fixed — M-MOBILE-07 (majors): Android release-chain docs told a story the repo doesn't ship — publish notes now disclose debug signing + runner-identity churn; the fictional CI-secret/tag-trigger Gradle comment replaced with truth — 2026-10-31

- **M-MOBILE-07 (MAJORS queue; review mobile__devops MAJ-1 — not the
  same-numbered minors-era item):** the rolling `latest` `app-release.apk`
  is deliberately debug-key-signed (an unsigned APK can't be sideloaded) —
  but the release NOTES promised it without saying so, and the Gradle
  comment pointed at "CI secrets on a version tag" machinery that exists
  nowhere (verified: no workflow has a `tags:` trigger; only CODACY +
  GITHUB_TOKEN secrets are read; no keystore seeding). Runner debug
  keystores are per-machine, so consecutive `latest` builds may not
  upgrade in place. Both texts now carry the truth, with fs-gate pins
  across the three docs that make the claim. The finding's other clauses
  were already terminal at tip: eternal `versionCode 1` is cured (the
  version stamps derive from package.json under a sync test — SHA-cited
  era commits) and the README store claims were already honestly rewritten
  to sideload-only + manual-store procedure (SHA-cited era commit; the
  fixlog carries the ancestry proofs).

### Fixed — M-MOBILE-02 (majors): connection-failure honesty — Home server-blackout view with retry, transport-class error guidance, visible https-default law — 2026-10-31

- **M-MOBILE-02 (MAJORS queue; review mobile__casualgamer #2 — not the
  same-numbered minors-era item):** first-evening and connection-change
  pain. LIVE cures here: Home's rails no longer swallow failures into
  empty arrays — when EVERY rail the screen attempted fails (the classic
  router-reboot IP change), the connection-error `ErrorView` with retry
  renders instead of a cheerful empty shelf-world (pure policy extracted to
  `src/screens/homeFailurePolicy.ts`, homeEmptyState pair-law precedent);
  `apiErrorMessage` gained a transport lane — response-less
  `ERR_NETWORK`/`ETIMEDOUT`/`ECONNABORTED` failures now show the app's own
  reachability checklist (including the explicit `http://` LAN path)
  instead of the raw axios string "Network Error" after the 30 s timeout;
  and the Login server field SAYS that prefix-less input dials https
  (audit-M6 law deliberately untouched — the complaint was silence, not
  the rule). The scheme-less→https law and display-only Settings card
  clauses carry dispositions in the fixlog: automatic server DISCOVERY
  (mDNS/QR) is an honest PARK — a native-feature decision, not a JS fix —
  and direct-mode address recovery is now the clean one-step sign-out →
  sign-in flow M-MOBILE-10's vault teardown made safe.

### Fixed — M-MOBILE-03 (majors): iOS local-network privacy purpose string declared; blank-usage-string class guard — 2026-10-31

- **M-MOBILE-03 (MAJORS queue; review mobile__casualgamer #3 — not the
  same-numbered minors-era item):** iOS 14+ gates local-network access with
  a privacy prompt that requires `NSLocalNetworkUsageDescription`; the key
  was absent from `ios/PhlixMobile/Info.plist`, so the prompt could never
  appear and LAN-server connections were silently denied on modern iOS.
  The ATS block's `NSAllowsArbitraryLoads` (deliberate, documented) subsumes
  `NSAllowsLocalNetworking` but NOT this purpose string — separate gate.
  The finding's sibling clauses were already terminal: the empty-string
  `NSLocationWhenInUseUsageDescription` was trimmed in the W-min59 era
  (SHA-cited), and arbitrary-load ATS is the documented LAN tradeoff. New
  gate test pins the key with a real string and guards the whole
  blank-`NS*UsageDescription` class.

### Fixed — M-MOBILE-01 (majors): settings theater completed — defunct Wi-Fi-only toggle removed, Autoplay wired to the native start prop, notifications row honestly labeled — 2026-10-31

- **M-MOBILE-01 (MAJORS queue; review mobile__casualgamer #1 — not the
  same-numbered minors-era item):** five Settings toggles were claimed
  theater. At tip, the Autoplay-next-episode and Biometric rows were already
  genuinely consumed (wired under other findings — fixlog carries the
  ancestry proofs, no re-cure invented here); what remained is closed in this
  commit. The "Download over Wi-Fi only" toggle had ZERO readers and bare RN
  exposes no network-type API (no netinfo in the lock) — a data-fear guard
  that cannot exist in JS; the honest minimal cure is removal of the lying
  row and key (an old persisted blob simply loses the unknown key at the
  sanitize boundary — tolerance pinned). `autoplay` gained its real consumer:
  PlayerScreen now hands the setting to the native `autoPlay`
  start-immediately prop that was hardcoded `true` (default ON = byte-same
  behavior). The "Push notifications" row is labeled "Notifications": no
  FCM/APNs registration exists anywhere — the toggle gates the LOCAL
  notifee lane wired by the M-MOBILE-06 fix above.

### Fixed — M-MOBILE-06 (majors): notifications shipped — download-complete wired through the service, POST_NOTIFICATIONS declared, press router routes the wired type — 2026-10-31

- **M-MOBILE-06 (MAJORS queue; review mobile__crossfe M3 — not the
  same-numbered minors-era item):** `@notifee/react-native` shipped full
  native code and `NotificationService` implemented channels, permission
  request and a press router — with ZERO production call sites, while the
  manifest omitted `POST_NOTIFICATIONS`, so `notifee.requestPermission()`
  could never grant at Android 13+ (targetSdk 36): the review's landmine.
  Shipped, not dropped: `DownloadService.handleNativeComplete` displays the
  completion notification through the service, gated by the existing
  `enableNotifications` setting (which ceases to be theater with this); the
  foreground press router learned the wired `download_complete` type; the
  manifest declares the permission. Laws: call-site ON/OFF pair
  (DownloadService.test.ts), press routing with an unknown-type control
  (NotificationService.test.ts), manifest fs-gate
  (androidPermissions.gate.test.ts). The playback-notification lane and the
  sibling router stubs stay unwired (no producer ships), and press
  navigation is an open service-layer seam — both disclosed, not silent.

### Fixed — M-MOBILE-04 (majors): Android downloads now land in the native-published private dir — the scoped-storage-forbidden hardcoded path is gone (JS↔native contract unified) — 2026-10-31

- **M-MOBILE-04 (MAJORS queue; review mobile__crossfe M1 — not the
  same-numbered minors-era item):** `getLocalPath()` consumed the native
  `documentsPath` constant ONLY on iOS; on Android it returned the literal
  `/storage/emulated/0/Download/Phlix/<file>`, where enforced scoped storage
  at targetSdk 36 forbids raw `File` creation (no `MANAGE_EXTERNAL_STORAGE`,
  legacy `WRITE_EXTERNAL_STORAGE` a no-op) — jest could not see it because
  the suite's own fallback mock fed the simulated lane. The Kotlin module had
  been exporting `reactContext.filesDir` as `documentsPath` all along; JS
  simply never used it there. Cure: ONE constant on both platforms
  (`documentsPath || ''` + filename); the forbidden literal is pinned OUT of
  the file by a source-text law gate (versionSync/routeManifest fs-read
  precedent) and an exact-destination Android test (the harness already
  loads the service under `Platform.OS === 'android'`). The manifest's
  existing "downloads land in app-private dirs" claim becomes literally true.

### Security — M-MOBILE-10 (majors): the vault token and refresh token can never ride to a host that did not mint them — per-origin binding on both REST legs + target-change teardown — 2026-10-31

- **M-MOBILE-10 (MAJORS queue; review mobile__exploiter M1 — not the
  same-numbered minors-era item):** switching the server URL leaked the
  PREVIOUS server's entire credential set to the NEW host. The request
  interceptor attached `secureStorage.getAccessToken()` unconditionally —
  including to the login POST aimed at a just-typed host B — and the first
  401 POSTed A's REFRESH token to `{B}/auth/refresh`; a crafted 200 from B
  then replaced the vault pair, keeping the victim connected to the
  attacker. Cure, three belts, one parser (`hostOf`, the same machine-identity
  anchor the direct SyncPlay pin already uses):
  - `api/client.ts` request interceptor: a vault token is attached ONLY when
    `getIssuedHost()` (written by every `storeTokens` since the M2-era pin)
    equals `hostOf` of the dialled base URL; a pre-pin (migrated) session has
    no vouched origin and fails CLOSED — one honest re-login, same law the
    SyncPlay lane already enforces.
  - `api/client.ts` refresh leg: refuses BEFORE the POST when the vault pin
    and the dialled host disagree; the failure route wipes the vault and
    drops the store to signed-out, so attacker B never receives — and never
    gets to re-issue — A's refresh token.
  - `stores/useAuthStore.ts`: a module-level settings subscription performs
    target-change teardown — ANY host change (even a FAILED login attempt)
    clears the vault and signs the UI out before the next request leaves.
- **`services/SecureStorage.ts` write ordering:** `storeTokens`/`clearTokens`
  now serialize on one internal chain, so the teardown's async wipe can never
  land after a same-gesture login's fresh issuance and orphan the new session
  (call order is the law; rejections still propagate; reads stay unchained).
- **Tests (+8, one law test rotated):** three interceptor laws replace the old
  "stored token → header" pin (bound-attach / cross-host refusal / migrated-
  orphan fail-closed); cross-host refresh refusal asserts `axios.post` was
  NEVER called; two chain-ordering tests (held-reset gate proves the FIFO;
  later wipe still wins); `useAuthStore.targetWipe.test.ts` (3) drives the
  real settings store + vault: host-change teardown, same-host re-entry NOT
  wiping, port-only hop NOT wiping. Mutation teeth: strip the interceptor
  binding → exactly 2 reds; strip the refresh guard → exactly 1; unchain the
  vault → exactly 1; disable the subscription → exactly 1. The existing 401
  test was rotated (pin to the dialled host) to keep its failure-mode meaning
  under the new guard.

### Fixed — R-MOBILE-01: the `server_time` carrier unit is normalized at the decode boundary — the mixed-unit field no longer leaks :8097 seconds into the ms-declaring command event — 2026-10-31

- **R-MOBILE-01 (review rider):** the four playback-family decode sites in
  `SyncPlayService` (`handlePlaybackPlay/Pause/Seek/Sync`) read
  `msg.server_time` through the plain finite-check parser, bypassing the
  carrier normalization the library itself applies (`SyncPlayClient.serverTimeToMs`,
  shipped post-v0.1.5 by M-SYNCPLAY-04): the :8097 server worker stamps that
  field UNIX SECONDS (`SyncPlayManager` `time()` echoes and `?? time()`
  fallbacks) while the hub relay stamps ms (`nowMs()`) — so over the server
  carrier the event's `serverTime`, whose contract declares milliseconds,
  arrived 1000×-small. The frozen `#v0.1.5` tag-pin predates the library
  export (the v0.1.6 wave is owner-scheduled and rider lanes do not bump
  pins), so the law now lives as `serverTimeToMs` in `src/syncplay/wireUnits.ts`
  — a byte-mirror of the library function beside its unit-decode siblings —
  composed with the boundary parse as `wireServerTimeMs` at the four sites.
  Scope kept exact: the `time_pong` `t2` stays RAW (ms on BOTH carriers —
  server `TimeSync.php` `microtime(true)*1000`, hub `nowMs()`), the
  `time_sync` advisory keeps its seconds-by-contract name, outbound frames
  keep the local synchronized clock, and the absent/non-numeric fallback to
  `getSynchronizedTime()` is untouched (M-SYNCPLAY-19 law).
  -9 tests: five service-level pins (server/hub carrier vectors, the 1e12
    boundary pair, the non-numeric fallback, the pong-raw jurisdiction pin)
    + four `wireUnits` table pins; the existing `playback_sync` fixture's
    honest seconds-shaped `server_time` now also pins its ms delivery —
    inert before the cure, decisive after (the raw leak reads 1.7e9).
  -`onPlaybackCommand` consumers (`PlayerScreen`, `HomeScreen`) never read
    `serverTime` today, so nothing downstream changes behavior; the fix
    makes the declared ms contract true the moment they do.

  Gates: jest `--runInBand` 108 suites / 1606 tests (1 skipped, 1605 passed;
  baseline 1597 + 9, exact) exit 0; `tsc --noEmit` clean; eslint on all four
  touched files 0 errors. Tag-pins frozen and untouched: contracts `#v0.5.3`,
  syncplay `#v0.1.5`; no plaintext-token surfaces added (SecureStorage law
  era untouched); CHANGELOG history verbatim.

### Fixed — W-min58 rework (M-MOBILE-20): README CI/CD note corrected to truth — manual dispatch is real, additive, and present on all three workflows — 2026-10-30

- **M-MOBILE-20 (REWORK cure)**: the batch's doc-only cure had replaced the
  stale "manual trigger" prose with an annotation claiming no
  `workflow_dispatch` existed on any of the three workflows — false at the
  shipping commit (test.yml since b8dad21; build-android.yml and
  build-ios.yml since 1b1b167). The README note now states the shipped-bytes
  truth: dispatch EXISTS on all three, is ADDITIVE, and never replaced the
  push/PR triggers; the visible section gained the manual-run sentence.
  Triggers, jobs, and artifact prose unchanged. Doc-only, no code surface.

### Fixed — W-min59 minors cluster (M-MOBILE-08, -13, -14, -17, -37, -42, -55): media3 migration, manifest/plist residue trimmed, day-one Home guidance, local placeholder art, relay replay window — 2026-10-30

- **M-MOBILE-08 (CURED)**: legacy (pre-API-26) launcher bitmaps generated in
  the exact adaptive-icon art (`#0066CC` field + white diamond from
  `ic_launcher_foreground.xml`) across mdpi–xxxhdpi, square + circle-masked
  round variants. minSdk 24 sat below the anydpi-v26-only resources' API 26
  floor — Android 7.x installs had no launcher icon.
- **M-MOBILE-13 (CURED)**: `READ`/`WRITE_EXTERNAL_STORAGE` retired from the
  manifest (zero MediaStore/Environment usage; downloads are app-private);
  the API-33 `READ_MEDIA_*` trio stays per the review's own advice.
- **M-MOBILE-14 (CURED)**: `com.google.android.exoplayer` 2.19.1 (archived
  line, no security fixes) → maintained `androidx.media3`
  (media3-exoplayer/media3-ui 1.4.1). The single consumer
  (`PhlixPlayerView.kt`) is a direct API rename; E3-native surface stays
  compile-gated by CI Build Android. Doc prose followed.
- **M-MOBILE-17 (CURED)**: iOS Info.plist template residue trimmed —
  empty `NSLocationWhenInUseUsageDescription` (CoreLocation never linked)
  and `UIRequiredDeviceCapabilities` armv7 (RN 0.85 ships no armv7 slice).
- **M-MOBILE-37 (CURED)**: day-one Home (no history, no recently-added, no
  rendered library content) now shows the `EmptyState` guidance tile with a
  Browse-library action instead of a blank scroll region; decision extracted
  as the pure `homeShowsEmptyState` (slice(0, 3) render-window mirror) with
  unit pins.
- **M-MOBILE-42 (CURED)**: all six `via.placeholder.com` fallbacks retired —
  a self-hosted client phoning a third-party image service leaked user IPs
  and rendered nothing offline. Missing art now renders the local
  `LocalPlaceholder` tile through the pure `firstUsableUri` seam; a
  source-scan law test keeps the service URL out of `src/` permanently.
- **M-MOBILE-55 (CURED — clause b; clause a same-defect credit to
  W-min60)**: `parsePendingCommandFrame` no longer mints the phone's own
  clock for a missing/non-finite `issued_at` (that made every replay of a
  stamp-less frame look fresh to the dedupe key — the negative-contract test
  that pinned the fallback was flipped to the new law). Strict parse +
  documented seconds-scale replay window
  (`PENDING_COMMAND_MAX_AGE_SECONDS` 900 / future skew 60) with an injected
  clock seam; every wire fixture rotated to stamps fresh-in-window so the
  M-MOBILE-29 server_id-contradiction test keeps its mutation teeth.
  Clause a (server_id vs bound socket) was landed by W-min60 — verified.
- **M-MOBILE-01 (STALE-VERIFIED)**: the deep-link-entry ask was cured
  pre-queue (`8467014`: `src/navigation/linking.ts` + NavigationContainer
  `linking` prop; iOS `CFBundleURLTypes phlix`; Android intent-filter — all
  on-disk at tip, cat-file + merge-base exit 0). The windows-client's
  `accept-invite` family remains a DISCLOSED route-law gap in linking.ts's
  own header (no mobile screen exists; registering phantom routes is
  forbidden) — feature-scale, not silently re-claimed here.

### Fixed — W-min58 minors cluster (M-MOBILE-20, -56): CI/CD section to workflow truth, unresolvable version badge retired — 2026-10-30

- **M-MOBILE-20 (CURED)**: README §CI/CD now states the verified workflow
  truth — all three workflows trigger on push AND pull request
  (`main`/`master`/`develop`); "iOS Build … manual trigger" was live-false
  (no `workflow_dispatch` exists on any file; iOS is an unsigned simulator
  compile gate on every push/PR), and the Android line now covers PR
  builds, the master-only release job, and the rolling `latest`
  prerelease republish. Doc-only change; claims re-read from
  `.github/workflows/*.yml` at this tip.
- **M-MOBILE-56 (CURED — second clause; first clause STALE)**: the
  header's `github/v/tag … sort=semver` version badge queried tag data
  the repo never publishes (`git tag -l` and `ls-remote --tags` = the
  CI-reset rolling `latest` alone, non-semver) — retired with an honest
  HTML comment. The React Native badge clause was already cured
  pre-queue by `0a9969f` (0.76 → 0.85, content-verified + ancestor).
- **M-MOBILE-11 (STALE-VERIFIED — cured by sibling batch W-min57)**:
  `.env.example` lists `PHLIX_SYNCPLAY_WS_PORT` (added in `1b1b167`,
  ancestor-verified) and `src/syncplay/wsEndpoint.ts` reads the
  react-native-config seam — the queue item predated the sibling cure.

### Fixed — W-min61 minors cluster (M-MOBILE-26, -27, -28, -32, -41, -48, -49, -50): seek clamped at the native boundary, frame admission capped, hold-to-delete discovered, detail-page IA untangled, hub roster scheme-allowlisted, WS predicate unified — 2026-10-30

- **M-MOBILE-26 (CURED — same defect as M-MOBILE-54)**: the review's number/
  object payload vector is the un-narrowed `playback_state` cast; the W-min60
  `wirePlaybackState` whitelist parser landed the cure, and its hostile-shape
  it.each (number 7, object, null, absent, garbage string) already pins this
  exact clause. Proof-over-recode: `wmin61UiPins` additionally pins the
  routing so the checked cast inside the parser is the only one left.
- **M-MOBILE-27**: seek targets are now BOUNDED, not just finite —
  `clampSeekSeconds(position, duration)` caps at the known duration (24 h
  sanity ceiling when it is unknown, 0 floor for negatives/NaN) and the
  `PlayerScreen` seek arm runs every host command through it before the
  native module; the SyncPlayService decodes floor at 0, and `formatTime`
  answers `0:00` for non-finite/negative input instead of sci-notation
  garble. The review's `1e303` vector lands exactly on the duration edge.
- **M-MOBILE-28**: both inbound JSON lanes ask the size question BEFORE the
  parse — `MAX_INBOUND_FRAME_BYTES` (1 MiB, shared `syncplay/frameLimits`)
  caps `SyncPlayService.handleMessage` and the `hubRelay` socket alike;
  oversize frames are dropped loud and the socket keeps running (one bad
  byte must not evict every member).
- **M-MOBILE-32 (CURED BY SIBLING — verified, not re-implemented)**: the
  badge this finding asked for shipped in the W-min62 lane as
  `useConnectionSecurityStore` + the root-mounted `InsecureConnectionBanner`
  (recorded there as M-MOBILE-51; the two asks are the same cure — a
  VISIBLE cleartext indicator instead of silent degradation). Disk-verified
  at 3b4ef40: all three dial seams report, the banner listens, and the
  platform-file posture (usesCleartextTraffic/NSAllowsArbitraryLoads) stays
  the ratified LAN tradeoff.
- **M-MOBILE-41**: the long-press delete on WatchHistory and Collections is
  now DISCOVERABLE — a stated hint rides the existing header row
  ("Press and hold an item to remove it" / "…a collection to delete it").
- **M-MOBILE-48**: five detail-page IA tangles — the poster's dead
  `onPress={() => {}}` Pressable now starts/resumes playback for playable
  items; Resume keeps a start-over path (long-press + stated caption); the
  duplicate rating UI is gone (inline optimistic row stays, the
  zero-call-site `UserRatingPicker` component was deleted with it); tapping
  a queued/downloading download answers with an Alert pointing at the
  Downloads tab instead of silently no-oping; and the Login footer stopped
  asserting agreement to a Terms of Service that does not exist.
- **M-MOBILE-49**: `resolveEffectiveUrl` parses the hub roster instead of
  trusting it verbatim — only `https://`/`http://` may become the base URL
  (the http LAN lane stays reachable and is made visible by the banner);
  scheme-less or foreign-scheme hostnames are refused loud into the
  existing no-server degradation.
- **M-MOBILE-50**: the two WS scheme predicates (`startsWith('https')` on
  the direct lane, `startsWith('https://')` on the relay lane) collapsed
  into ONE shared strict helper, `utils/serverHost.isHttpsBase` — the
  security-relevant direction of the drift is what stayed.

### Fixed — W-min60 minors cluster (M-MOBILE-05, -06, -16, -29, -31, -33, -54): signup path wired, private Room ID surfaced, safe-area back button, path-param encoding + relay server_id gate, restore shaping, biometric gate made real, `playback_state` boundary parser — 2026-10-30

- **M-MOBILE-05**: `AuthManager.register` had no call site — the app could not
  create an account. `LoginScreen` gains a sign-up mode (toggle row, email
  field, server-decides hint), `useAuthStore.register` returns
  `{outcome:'authenticated'|'pending'}` so an approved registration lands a
  session and a gated one shows the server message without faking login.
- **M-MOBILE-06**: after creating a private room the Room ID was never shown.
  The in-group panel now carries a selectable Room ID row (long-press copy on
  both platforms — no new dependency) plus a hint pointing friends to the
  Join tab, which was always functional but unreachable without an ID.
- **M-MOBILE-16**: the detail-screen back button hardcoded
  `Platform.OS==='ios'?50:20`; it now reads `useSafeAreaInsets()`
  (`insets.top + 8`), the repo standard (SafeContainer/PhotoViewer idiom).
- **M-MOBILE-29**: every path-interpolating `src/api` manager now wraps
  identifiers in `encodeURIComponent` (13-file sweep, ~77 sites) closing the
  traversal family a hub-relay `media_id` could reach; and the relay socket
  drops any `pending_command` whose `server_id` contradicts the bound
  socket's server (cross-server command injection).
- **M-MOBILE-31**: the three JSON restore sites are now parsed boundaries —
  `useSettingsStore` type-checks every persisted key (a non-string
  `serverUrl` previously made `getServerRoot` throw on every later call),
  `downloadStore` keeps only shaped task entries (a scalar blob previously
  crashed `Object.values` at boot), `hubStore.loadPersistedState` requires a
  string hub URL, string server id and `{expiresAt:number, userId:string}`
  session before hydrating, else refuses without touching state.
- **M-MOBILE-33**: the biometric toggle was theater — nothing ever consumed
  it. `authenticateWithBiometric` now reads the access-control-protected
  marker slot WITH a prompt (the only item whose read forces biometry; an
  absent slot means no gate), `checkAuth` runs it before touching the vault,
  the Settings switch arms/disarms the real marker (a device refusal shows
  an Alert and the flag never sticks), and a mount effect re-syncs the flag
  to marker truth.
- **M-MOBILE-54**: `handleGroupState` cast `playback_state` to the union
  un-narrowed; a `wirePlaybackState` whitelist parser (anything else falls
  back to `'stopped'`) matches the boundary-parser law every other field
  follows.

### Fixed — W-min62 minors cluster: Android hardware-back exit-confirm at dead roots, module-scope `Dimensions` frozen everywhere (6 surfaces → live `useWindowDimensions` + responsive grid seam), first haptics layer (Vibration wrapper — no new pod against the pinned lock), cold-load skeletons, 12pt font floor + bounded chrome scaling, keyboard traps (filter sheet, Login Enter path), cleartext-lane reporting + persistent insecure banner — 2026-10-30

- **M-MOBILE-35 (CURED)**: the app registered zero `BackHandler`s — hardware
  back from Login or the first tab with an empty stack silently quit.
  `src/utils/exitGuard.ts` is the pure decision (declines while the navigator
  can pop; pops are untouched law, including bottom-tabs' back loop),
  `RootExitGuard` in `RootNavigator` feeds it live `navigationRef.canGoBack()`
  verdicts and raises an explicit Exit/Stay confirm at true roots; iOS
  registers nothing (no hardware back exists). Player parity verified, not
  coded: ✕ is a plain `goBack()` and the hardware key pops the same route.
- **M-MOBILE-39 (CURED, one clause stale-verified)**: module-scope
  `Dimensions.get('window')` froze foldables/tablets/landscape at the
  import-time snapshot in HomeScreen, MediaDetail, MediaList, MediaCard and
  ContinueWatching — all five now read `useWindowDimensions()` (the pattern
  the Photos screens already demonstrated). The Search grid's hardcoded
  two-column literal became the pure seam `searchGridColumns(width)`
  (2/3/4 at <600/≥600/≥900). The review's sixth named file, SeekBar, was
  already cured by 2666d4f's responder rewrite (no `Dimensions` import
  remains; ancestor-verified). Law test fails any new module-scope snapshot.
- **M-MOBILE-40 (CURED — Android; iOS honestly deferred)**: new
  `src/utils/haptics.ts` wrapper on RN-core `Vibration` — light 8ms / medium
  16ms / destructive double-tap, never throws. Call sites: tab switches
  (light), long-press-delete starts on WatchHistory + Collections
  (destructive), the exit confirm (destructive), SyncPlay join success
  (medium). Why not expo-haptics: this is BARE RN and `ios/Podfile.lock` is
  deliberately pinned (M-MOBILE-09); an Expo module drags
  `expo-modules-core` pod-tree + AppDelegate-runtime integration behind it —
  that is its own native-wave lane, not a minors-cluster gamble. iOS
  `Vibration.vibrate()` is a documented no-op; the seam is swappable in one
  file when the pod wave lands.
- **M-MOBILE-43 (CURED; hold-clause already shipped)**: cold loads painted a
  spinner in the void; `ContentSkeleton.tsx` (RN-core Animated, no new pod)
  now shows the layout SHAPE — `DetailSkeleton` (hero + poster + rails) for
  MediaDetail, `GridSkeleton` for Search's first query and Home. The
  review's other half (previous-content hold across re-fetches) is
  M-MOBILE-17 law, already live (`setIsLoading(item === null)` re-pinned).
- **M-MOBILE-45 (CURED, two laws)**: FLOOR — all ten sub-12 `fontSize` sites
  (×5 at 10pt, ×5 at 11pt; worst the SyncPlayOverlay stats) now sit at
  ≥12pt and the scan test reddens anything lower. CEILING — the fixed-height
  chrome the review named (60pt tab bar, 44pt A–Z rail squares, the player
  pill, the two 44pt glyph circles) carries `maxFontSizeMultiplier={1.5}`
  as props. Venue truth recorded: RN 0.85's Fabric Text has NO app-wide
  `Text.maxFontSizeMultiplier` static anymore (verified in the vendored
  `Libraries/Text/Text.js`), so a global assignment would have been dead
  code pretending to be a fix.
- **M-MOBILE-47 (CURED)**: the Search filter sheet gained a
  `KeyboardAvoidingView` (`padding` — inside a transparent Modal Android's
  activity-level adjustResize never sees the dialog window) and
  `keyboardShouldPersistTaps="handled"` on its body ScrollView (first tap
  hits the field instead of dismissing the keyboard). Login's three fields
  now walk Server→Username→(go)Sign-in via `returnKeyType` + a focus chain,
  and Enter on the password SUBMITS (`onSubmitEditing={handleLogin}`).
- **M-MOBILE-51 (CURED — visibility; digest clause CROSS-REPO-ROUTED)**:
  the review's own minimum — a persistent insecure-connection indicator —
  shipped as `useConnectionSecurityStore` (one predicate, per-lane write-
  gated ledger) + `InsecureConnectionBanner` mounted at the root. The three
  dial seams report: `client.ts` server-root resolver (`rest`),
  `wsEndpoint.resolveSyncPlayWsEndpoint` both branches (`syncplayWs`),
  `hubRelay` pre-dial (`hubRelay`); logout resets the ledger. NOT changed,
  deliberately: `usesCleartextTraffic`/`NSAllowsArbitraryLoads` (the
  ratified LAN-http working mode) and the dial schemes themselves. The
  REST-join password-digest clause cannot be client-side honest: the
  server's `SyncPlayController` parses ONLY `password` from the body
  (`password_hash` is silently dropped — disk-verified at server master),
  while the WS lanes already ship `hashGroupPassword` SHA-256 per SPEC §4.
  Server roster item: have the controller read `password_hash` and forward
  it to the ALREADY-EXISTING `$passwordHash` parameter of
  `SyncPlayManager::createGroup/joinGroup` (canonical precedence, one-line
  change + tests); mobile flips the REST body to the digest when it lands.

### Fixed — Forward-fix W-min57 version stamping: the Gradle package.json lookup resolved one directory too shallow, failing `:app` evaluation (and the CI Android build) — 2026-10-30

- The JsonSlurper line shipped in the W-min57 cluster read
  `new File(projectDir, '../package.json')`. In `:app` that is
  `android/app/../package.json` = `android/package.json`, which does not
  exist — Gradle died with "Unable to process file" during configuration.
  Caught by a local `./gradlew :app:properties` probe before CI verdicts.
  The lookup now reads `new File(rootProject.projectDir.parentFile,
  'package.json')` (`android/..` — the repo root), and
  `src/__tests__/versionSync.test.ts` pins the corrected spelling plus a
  regression pin forbidding the wrong-depth one.

### Fixed — W-min57 minors cluster: committed Podfile.lock + CI stops deleting it, fail-loud CI artifact uploads (the iOS job had uploaded NOTHING while green), per-ref concurrency with master-safe cancellation, AGENTS.md drift (React Navigation v7, three-tier base URL), version stamping single-sourced to package.json with a drift gate test, README env-key truth (`PHLIX_SYNCPLAY_WS_PORT`, yarn float, versioning story), gradle lint gag narrowed to the one by-design suppression — 2026-10-30

- **M-MOBILE-09 (CURED)**: `ios/Podfile.lock` committed (242 dependency pins,
  `PODFILE CHECKSUM bb02a6b3…` matching the Podfile byte-for-byte). Venue
  truth: the lock was generated by CocoaPods 1.17.0 installed on this **Linux**
  host with two thin PATH stubs (`xcodebuild -version`, `command -v`) — pod
  resolution and lock writing are pure-Ruby/platform-independent; only the
  Xcodebuild version gate and RN's `command -v ccache` probe (a bash builtin
  that exists as a binary on macOS but not Ubuntu) needed faking. CI's two
  `rm -rf ios/build ios/Pods ios/Podfile.lock` steps now keep the lock so
  `pod install` honors the pins instead of floating every caret pod.
- **M-MOBILE-22 (CURED, four clauses)**: (1) `concurrency` groups on
  workflow+ref across all three workflows, `cancel-in-progress` conditional —
  PRs supersede, master/main never cancel mid `release-latest` (tag-reset
  stranding); (2) `if-no-files-found: error` on every upload-artifact step —
  which immediately caught real theater the warn-default had hidden: the iOS
  jobs' upload paths never matched anything (Metro appends `.js` to
  `--out ios/main.jsbundle`; a plain `build` emits no `*.app.dSYM.zip` and the
  Debug configuration emits no dSYM at all). Paths corrected to the real
  outputs (`ios/main.jsbundle.js`; Release-only dSYM glob
  `Products/**/PhlixMobile.app.dSYM/**`; Debug artifact is bundle-only, the
  docblock now says so); (3) `workflow_dispatch:` added to both build
  workflows; (4) `android/app/build.gradle` lint block: blanket
  `abortOnError false` removed (it gagged every finding; CI runs no lint task,
  so behavior there is unchanged), keeping only `disable 'ReleaseLifecycle'` +
  `checkReleaseBuilds false` with the debug-signing-hedge rationale.
- **M-MOBILE-10 / M-MOBILE-57 (CURED)**: `AGENTS.md` header said React
  Navigation **v6** (deps: `@react-navigation/native ^7.3.4` + v7 peers) and
  described `client.ts` as carrying `BASE_URL = 'https://api.phlix.app'` — the
  module has long resolved its base in three tiers (`getServerRoot()`/
  `getBaseUrl()`), so both sentences now tell the truth; the layout line also
  names the new code-first `apiErrorMessage` choke point from W-min56.
- **M-MOBILE-15 / M-MOBILE-25 (CURED)**: version stamping was three drifted
  literals (`1.0.0` / `1.0.0` / `1.0`; `versionCode 1` frozen — every rolling
  `latest` re-publish indistinguishable). Now `package.json` version is THE
  source: `build.gradle` derives `versionName` + `versionCode`
  (`major*1000000 + minor*1000 + patch`) from it at configure time; the pbxproj
  (Xcode can't read package.json) was realigned to `1.0.0`/`1000000` and the
  new `src/__tests__/versionSync.test.ts` gate fails the suite on ANY drift.
  README gained the Versioning story (bump = `npm version`; touch the four
  pbxproj lines in the same commit). Disclosed: `CURRENT_PROJECT_VERSION`
  jumping 1 → 1000000 is a one-time big step, monotonic from here.
- **M-MOBILE-18 (CURED — residual of the 69c432e pass)**: README step 4 still
  claimed "No other keys are read today" while `src/syncplay/wsEndpoint.ts`
  reads `PHLIX_SYNCPLAY_WS_PORT` (default 8097, malformed→fallback). The key,
  the hub-relay port asymmetry (compiled `8804`, no env override), and
  `.env.example` all brought to code truth.
- **M-MOBILE-19 (STALE-cured)**: prereq/toolchain trio — Node `v18.x`→v24
  +engines truth and the API-36/minSdk-24 SDK line landed in `0a9969f`; the
  `your-org/phlix-mobile` clone placeholder in `35669df`; both verified
  ancestors of `origin/master` this session (raw exit-0 merge-base).
  Forward-fix here: the npm/yarn prerequisite now discloses that only
  `package-lock.json` is committed — the yarn path installs floating.

### Fixed — W-min56 minors cluster: self-service profile routes, download-path id sanitization, code-first + quarantined REST error prose, full sign-out teardown, app-wide ellipsis normalization — 2026-10-30

- **M-MOBILE-07 (family access, casualgamer)**: `ProfileManager` repointed
  from the admin-gated `/admin/users/{userId}/profiles…` lane to the server's
  SELF-SERVICE `/api/v1/profiles…` routes (plain auth; the bearer token is the
  identity — no admin hat, no userId path). `useProfileStore.loadProfiles/
  createProfile` drop the userId parameter; `ProfileSelectScreen` loses its
  non-admin "managed by an administrator" wall — a signed-in parent can now
  make child profiles on their own phone. The create/update bodies carry the
  `content_rating` LABEL the self-service route speaks (the int 0–6 encoding
  stays documented as the admin-lane form). Every new URL leg is
  manifest-backed (`src/api/test/server-route-manifest.json` carries all of
  `/api/v1/profiles*`); activation via `POST .../switch` is deliberately NOT
  consumed yet (token-re-minting flow, documented seam in the manager).
- **M-MOBILE-30 (exploiter)**: `DownloadService.getLocalPath` now sanitizes
  `item.id` with the same class-preserving replace as the title — previously
  a server-minted id like `../../etc/passwd` smuggled separators into the
  filename and escaped the download directory.
- **M-MOBILE-34 + M-MOBILE-52 (phishing surface / code-first)**: the REST
  error lane stops rendering untrusted server prose verbatim. New doctrine
  mirrors `describeSyncPlayError`: app-owned catalog copy for every contract
  auth code wins; unknown-code server text renders only through
  `quarantineServerProse` (URLs masked, control/zero-width junk stripped,
  single line, 140-char cap) with an explicit `Server says:` attribution;
  thrown messages are quarantined too. The SettingsScreen hub sign-in alert
  and the hubStore error field route through the same parser instead of raw
  `err.message`.
- **M-MOBILE-53 (logout completeness)**: sign-out now tears the session down
  everywhere instead of only wiping the keychain. `AuthManager.logout` fires
  the root-level `/auth/logout` revocation leg (the server mints the JWT
  deny-watermark + ends all sessions for an attached bearer; the browser
  redirect answer is irrelevant) best-effort before wiping locally;
  `useAuthStore.logout` additionally disconnects the live SyncPlay socket and
  cancels scheduled notifications; `HubAuthService.signOut` — a literal
  no-op — now POSTs the hub's JSON `POST /api/v1/auth/logout` (204, refresh
  lineage revoked) before `hubStore` wipes the vault. Every network leg
  swallows failure by design: an offline device must not strand a signed-in
  app, and the local wipe always proceeds.
- **M-MOBILE-64 (writer)**: the two ellipsis styles are unified on the
  single-character `…` across the UI (Loading/Syncing/Saving/Adding/Creating/
  Signing-in/spinner placeholders) including `truncateText`'s suffix, whose
  kept prefix gains two characters; the three-dot pins in `formatters.test.ts`
  rotate to the new law.
- **M-MOBILE-03 (stale-verified, no code)**: hub-session keychain migration
  already landed at 8e3f717 — `persistSession` stores the JWT pair in the
  vault and AsyncStorage holds only non-secret metadata; verified at tip
  (ancestor of origin/master), no re-cure needed.


### Fixed — the progress bar survives the 3s chrome auto-hide (M-MOBILE-44 first clause) — 2026-10-30

- **M-MOBILE-44 r2 (player chrome, gameux — W-min55 review leftover)**: the
  W-min55 batch cured this item's title/label clauses but the review
  convicted its FIRST clause as untouched — "controls auto-hide after 3s …
  while the *decorative* seek bar is part of what hides". The cure is
  structural: the SeekBar now renders on a persistent rail OUTSIDE the
  auto-hiding overlay (VOD lane), so progress stays on screen after the
  chrome fades. While hidden the rail is display-only
  (`pointerEvents='none'`) — a tap there falls through to the video surface
  and reveals the controls instead of risking an unintended seek; with the
  chrome up it is the same interactive scrubber M-MOBILE-13 built, and the
  SyncPlay host-only `canSeek` law rides with it. Live TV grows no rail:
  with no duration clock its bar is a 0:00 artifact and hides with the
  chrome, honestly. The overlay keeps a fixed-height spacer where the row
  lived, preserving the space-between chrome geometry; the M-MOBILE-14
  no-ScrollView responder law is untouched (the rail sits beside the
  overlay, not inside a scroll host). Three new PlayerScreen pins —
  survive-the-hide, reveal-rearms-interactivity, live-gate — red against the
  pre-cure tree, green now. No wire surface touched.

### Added — changelog currency backfill (second pass): five more landed commits that never got an entry — 2026-10-30

- **Backfill (review W-min54 r2, M-MOBILE-61 leftover), no new code** — the
  independent review convicted the first pass above: its disk audit still
  missed the whole `mobile__writer` M21–M25 fix chain — five landed commits,
  each individually audited `git show --name-only` → zero CHANGELOG touches.
  Recorded here verbatim, one line each, newest first (subjects re-verified
  with `git show -s` before writing): `07556b3` brought the storage claims to
  shipped vault truth — the AsyncStorage oxymoron cured in README, CLAUDE and
  DEVELOPER; `8b93331` brought the compatibility claims to shipped truth —
  Phlix server/hub only, the Jellyfin/Emby fiction removed from README,
  AGENTS and CLAUDE; `69c432e` brought the configuration surface to code
  truth — the real env key documented, the fiction deleted (README +
  DEVELOPER); `35669df` fixed the clone coordinate to the real repo URL and
  swept placeholder coordinates; `0a9969f` brought the Node prerequisite to
  engines truth (>=24) and swept the README's version claims. The nine-row
  first-pass entry stays exactly as landed — history verbatim; this is the
  fresh top entry the currency law requires.

### Fixed — W-min55 minors cluster: iOS background audio + PiP honesty, player title & control labels, tab-bar insets + focus pill, 44pt chrome targets outside/inside the player, README feature-truth (SyncPlay/volume/speed), signing-doc contradictions — 2026-10-30

- **M-MOBILE-02 (background/lock-screen media, casualgamer)**: iOS gains the
  missing half of the "music in pocket" story — `UIBackgroundModes = [audio]`
  in `Info.plist` plus a `.playback` `AVAudioSession` activated before
  play/autoplay in `PhlixPlayerView.swift` (fail-soft: a refused session
  configuration degrades only the background promise, never the video). The
  📺 PiP button was decorative on Android (native `receiveCommand` implements
  only play|pause|seekTo|setVolume|setMuted — `startPiP` matched no branch);
  it now renders iOS-only, pinned both ways by a new PlayerScreen suite. The
  Android MediaSession/foreground-service gap stays feature-scale and is now
  disclosed in the README. The S407 iOS-boundary law was amended from a bare
  `/audio/i` substring ban (whose iOS quietness was incidental) to
  selection-specific tokens — the anti-fakery teeth are preserved and
  mutation-probed; the Kotlin-side substring pin is untouched.
- **M-MOBILE-44 (player chrome orientation, gameux)**: the top bar now shows
  WHAT is playing — the `liveTitle` route param verbatim when present (zero
  catalog reads), else exactly ONE fail-soft `getMediaItem(itemId)` lookup
  for on-demand; a failing lookup renders no title rather than an error arm.
  ✕ / ±15 / play-pause carry screen-reader labels that flip live. Four new
  PlayerScreen tests pin the dispatch law.
- **M-MOBILE-36 (tab-bar geometry, gameux)**: the bottom bar grows with
  `insets.bottom` instead of the fixed `height: 60` that collided with home
  indicators, and the focused tab gains a tinted pill behind the existing
  scale so selection is legible at a glance.
- **M-MOBILE-38 (Home profile button, gameux)**: 40×40 → 44×44 with an
  accessibility label ("Switch profile").
- **M-MOBILE-46 (sub-44 targets outside the player, gameux)**: Downloads
  action buttons 36 → 44 (five labels added), SearchBar clear gains hitSlop +
  label, MediaDetail back 40 → 44 and favorite/star/season controls get
  hitSlop + labels.
- **M-MOBILE-58 (README never mentions SyncPlay, writer)**: the feature list
  now states watch-parties/SyncPlay — the shipped `SyncPlayModal`/`Overlay`,
  contracts-pinned error catalog and wsEndpoint law make the claim true.
- **M-MOBILE-04 (README feature-trust, casualgamer)**: the README no longer
  promises an in-app volume slider or playback speed (system-volume is
  honest); the Jellyfin/Emby mis-claim was already cured at tip — verified,
  not re-fixed.
- **M-MOBILE-21 (docs/signing.md contradicts the project, devops)**: bundle
  id corrected to the committed `com.phlixmobile.PhlixMobile` (with the
  Android-vs-iOS id trap called out); the impossible unsigned-APK walk-through
  now leads with the truth that the committed release config debug-signs
  `app-release.apk` (and is conditionalized on removing it); all three
  `base64 --decode --output` snippets — broken on GNU (no `--output` at all,
  verified) and BSD alike — became portable `base64 -d > FILE`; and a new
  block documents the half-manual pbxproj vestige (`CODE_SIGN_IDENTITY[
  sdk=iphoneos*] = "iPhone Developer"`, zero `DEVELOPMENT_TEAM`/
  `CODE_SIGN_STYLE`, CI compile-gate only). The README-links-signing sub-claim
  was already cured pre-lane (three links at HEAD).

### Fixed — W-min54 minors cluster: security-rationale comments, dormant-flag truth, deployment/docs inventories, unified sign-in/sign-out + sentence-case alert copy — 2026-10-30

- **M-MOBILE-12 (cleartext rationale, crossfe)**: `usesCleartextTraffic="true"`
  and the iOS ATS `NSAllowsArbitraryLoads` now carry the tradeoff comment
  (self-hosted client, user-typed LAN servers over plain http, no domain
  allowlist expressible; scheme-less input defaults https at the RN layer).
  The redundant `NSAllowsLocalNetworking` key — already subsumed by
  arbitrary-loads — was dropped from `Info.plist` (plist parse verified).
- **M-MOBILE-23 (dormant-flag truth, devops)**: `gradle.properties` no longer
  claims R8 is enabled — `app/build.gradle` ships `minifyEnabled false`, so
  the full-mode flag is documented as dormant-by-design until shrinking is
  switched on. Both `build-ios.yml` metro-bundle steps now state their
  purpose: inspection artifacts uploaded beside the dSYM, NOT an OTA payload
  (the app embeds its own copy via the xcodebuild bundle phase).
- **M-MOBILE-24 (deployment fiction, devops)**: README §Deployment rewritten
  to shipped truth — Android: rolling debug-signed `latest` GitHub prerelease
  (sideload); Play/F-Droid are manual paths gated on docs/signing.md, no
  upload automation exists. iOS: CI builds simulator-only (unsigned);
  TestFlight/App Store is a manual Xcode archive. The "Sign the release APK
  and upload to Google Play Console" fiction is gone.
- **M-MOBILE-60 (format claim, writer)**: the CHANGELOG header no longer
  claims plain "based on Keep a Changelog 1.1.0" — the repo-local convention
  (single `[Unreleased]` pre-1.0, dated `###` headings, history verbatim) is
  now declared honestly.
- **M-MOBILE-61 (currency vocab, writer)**: added a "Reading this changelog"
  glossary (M-MOBILE/W-min/S-number/csNN/regen #N/era-N) and the backfill
  entry recording the nine landed commits that never got one.
- **M-MOBILE-62 (DEVELOPER.md inventories, writer)**: `src/` tree, layer
  table, screen roster (27 root + admin/ + six helper subfolders), component
  roster (cast/, syncplay/, track lists, sleep timer, rating widgets,
  ServerSwitcher), store tables (15 hooks + the four `src/store/` modules,
  with the store-vs-stores trap called out), and the bottom tree (fake
  `assets/` entry removed, android package dirs corrected to player/ +
  download/ + webauthn/) rewritten to disk truth.
- **M-MOBILE-63 (copy consistency, writer)**: user-facing alerts unified to
  sentence case — `SyncPlay Error` → `SyncPlay error`, `Playback Error` →
  `Playback error` (the 4 catalog-pin assertions re-anchored red-then-green);
  auth verbs unified on sign in/sign out — LoginScreen button `Login` →
  `Sign in` (+ failure string/footer), SettingsScreen `Logout` → `Sign out`
  everywhere (dialog, buttons) and hub modal `Sign In`/`Sign Out`/
  `Sign In Failed` → `Sign in`/`Sign out`/`Sign-in failed`.
- **M-MOBILE-65 (orphan docs/scripts, writer)**: README gained a Documentation
  table linking DEVELOPER.md, docs/signing.md, CHANGELOG.md and AGENTS.md;
  `scripts/add-copyright.mjs` is no longer orphaned (`npm run copyright`
  script + README mention) and its convergence claim is proven — the one
  unstamped file (`src/utils/mediaType.ts`) is now stamped; a second run
  updates 0 files.

### Added — changelog currency backfill: nine landed commits that never got an entry — 2026-10-30

- **Backfill (review M-MOBILE-61), no new code** — disk audit at `07556b3`
  found work that landed without a changelog entry. Recorded here verbatim,
  one line each, newest first: `31a56fd` (also `3ab6413`, its pre-rebase
  twin) catalog-routed the SyncPlay REST errors through
  `describeSyncPlayRestError` and fixed logout/library article copy;
  `13715d0` un-refused the hub relay lane now that `:8804` speaks the
  canonical `syncplay_*` catalog (estate owner decision #14); `d938608` +
  `5ef5b9b` dropped `--passWithNoTests` from the CI jest step (a zero-match
  run must exit 1) and updated the testing rule doc (estate CI-gate audit);
  `9e7f083` + `b790049` implemented and hardened the playback progress
  reporter (resume rails populate; session bound to account id to kill the
  stale-session 403 on account switch); `675c2ad` pinned CI to
  ubuntu-26.04 ahead of the `ubuntu-latest` rollover; `3bec415` bumped the
  codecov action to v6 for estate parity; `07e39a6` / `41f2478` merged the
  dependabot npm_and_yarn security updates.

### Fixed — Hub vault crash-residue sweep: both-copies state ends vault-won and plaintext-swept (M-MOBILE-20) — 2026-10-29

- **The last unsealed window of the hub token lane is closed** (review
  `mobile__secnet.md` M1, queue item `M-MOBILE-20`): the headline claim —
  hub JWTs persisted plaintext in AsyncStorage — was already cured at
  `d72dc0c` (vault slots `com.phlix.mobile.hub.access`/`.hub.refresh`,
  sanitizing `persistSession`, migrate-on-first-read) and hardened at
  `23482a5` (ordering pins). What stayed open was the residue of the
  migration's own crash window: if the process died (or the blob rewrite
  threw) AFTER `storeHubTokens` settled but BEFORE the sanitizing
  `setItem`, the next read took the vault branch, skipped migration, and
  **never rewrote the blob — plaintext JWTs living on** until an unrelated
  write happened to replace them. The server precedent
  (`SecureStorage.migrateSlot`) has no such hole: once the secure side is
  settled the legacy copy goes unconditionally. Cure: `loadPersistedState`
  now detects the both-copies state (vault holds the pair AND the blob
  still carries legacy strings), keeps the vault's pair for hydration
  (vault wins, observable via distinct fixture values), and sweeps the
  blob to the sanitized shape; a throwing sweep is fail-soft (blob stays
  for the next load's retry; the vault pair hydrates regardless — the
  sweep is hygiene, never the credential source). Both sanitizing writers
  now share one serializer (`buildSanitizedHubBlob`) so a migration
  rewrite can never drift from the issuance shape. Field classification
  carried from the server lane and documented at the builder: JWTs are
  secrets (vault); `hubUrl`/`activeServerId`/`connectionMode` and the
  `expiresAt`/`userId` envelope are configuration (blob). No token
  material is logged on any hub auth path (zero `console.*` call sites in
  `hubStore.ts`/`HubAuthService.ts`, pinned by grep at close).
  Sign-out already wipes blob + vault slots (M-MOBILE-05 pin held).
- Tests: 3 new in `src/__tests__/hub/hubStore.test.ts` (both-copies
  sweep with stale-vs-vault value discrimination and metadata-retention
  pins, idempotence guard for healthy v2 state — no rewrite churn, and
  the fail-soft sweep-failure leg using a whole-test implementation swap
  so an unconsumed rejection can never poison later suites). Mutation
  teeth: stripping the residue branch reddens exactly the two sweep
  tests (idempotence test stays green by design); the M-MOBILE-05
  migration pins keep the strip-the-migration mutation red.
- Gates: jest `--runInBand` **96 suites / 1466 pass + 1 skip (1467)** vs
  self-baseline at tip `6ca274a` of 96 / 1463 + 1 skip (1464) — delta
  exactly +3 new tests, zero moved; `tsc --noEmit` exit 0; eslint 0
  errors (2 pre-existing warnings held).

### Fixed — Search rail consumes the geometry seam; screen-level law pin (M-MOBILE-19 r2) — 2026-10-29

- **The 44pt law is now pinned through the RENDERED screen, not only the
  helpers** (review `M-MOBILE-19__r1` MAJOR-1): the r1 review's mutation M2b
  — `railButton: {...RAIL_BUTTON_LAYOUT, minHeight: 15}`, lint-clean and
  tsc-clean — left all 1459 tests green while silently re-breaking the exact
  law the item exists for, because no test imported `SearchScreen`. Cure
  (no geometry change — the r1 review judged the shipped numbers correct):
  the screen now computes its rail touch geometry **through the seam**
  (`railLetterTouchRect()` feeds both the 44pt column width and every
  letter's laid-out footprint; values identical to r1, only the conduit
  changed) and the NEW `src/screens/__tests__/SearchScreen.test.tsx` (5
  tests) drives the real screen through the repo's hook-host venue
  (PlayerScreen/CastScreen pattern — no React renderer in test deps) and
  pins the flattened style of the rendered tree: the rail root is a
  `ScrollView` SIBLING of the results list (never nested), all 27 letters
  carry a literal-44x44pt footprint with per-letter helper==inline
  equivalence, zero `hitSlop` anywhere plus exact row tiling (pitch ==
  touch height, no margins) — the reviewer's 12.3pt neighbour-bleed
  scenario is now structurally impossible **and screen-pinned** — and the
  1188pt > 320pt scroll premise holds from the tree. Mutation proofs:
  M2b (`minHeight: 15`) reddens 2 named screen tests (was: whole suite
  green); the 24x15 defect shape reddens 2; `RAIL_TARGET_MIN_SIZE_PT`
  44→40 reddens 7 tests across 2 suites (r1: 3).
- **Test-only seam removed** (review minor-1): `railContentHeightPt` had no
  production caller and cannot get one honestly — an explicit px column
  height in `contentContainerStyle` would override the blessed
  `minHeight: '100%'` percentage centering (r1 review §1), so it is deleted
  and its 27 × 44 = 1188 arithmetic is now pinned as a literal through
  `railLetterTouchRect()` in both the helper and the new screen test.
  `railLetterTouchRect` gains its production caller via the wiring.
- Gates: jest `--runInBand` **96 suites / 1463 pass + 1 skip (1464)** vs
  self-baseline at `fcd1118` of 95 / 1458 + 1 skip (1459) — delta exactly
  the new file (+5); `tsc --noEmit` 0 errors; eslint 0 errors / 2
  pre-existing warnings (law intact), none from touched files.

### Fixed — Search A–Z rail meets the 44pt touch-target law (M-MOBILE-19) — 2026-10-29

- **Every rail letter is now a laid-out 44x44pt square; the 27-square column
  scrolls.** The pre-cure rail sized letters with `paddingVertical: 1` around
  `fontSize: 11` text in a 24pt column — a ~15pt-tall target, 27 of them
  stacked shoulder-to-shoulder with no vertical budget to expand into
  (27 x 44pt = 1188pt exceeds any phone viewport), so mis-tapping a
  neighbour was structural, not incidental (review `mobile__gameux` M-H).
  Cure: the rail root became a `ScrollView` (`decelerationRate="fast"`,
  scroll indicator kept as the "more letters" affordance) and each button now
  takes its minimum from **layout, never hitSlop** — vertical slop across
  stacked siblings makes neighbour rects claim the same points, which is the
  failure mode the review called out. Geometry lives in
  `searchScreenHelpers.ts` (`RAIL_TARGET_MIN_SIZE_PT` 44,
  `RAIL_BUTTON_LAYOUT`, `railLetterTouchRect`, `railContentHeightPt`) as the
  single source the screen renders and the tests pin. Visual density is kept:
  11pt glyphs centred in invisible 44pt rows.
- **a11y honesty:** `accessibilityRole="button"`,
  `accessibilityLabel={letter}` (a single A–Z/"#" glyph is alphabet, not UI
  copy — no message-catalog entry is needed, and none would render correctly
  across locales), `accessibilityState={{ disabled }}` mirrors the no-entry
  letters. Press feedback: `TouchableOpacity`'s built-in `activeOpacity`
  already reports touches honestly; no `onPressOut` handler exists to
  contradict it.
- **New `src/screens/search/__tests__/searchRailTouchTargets.test.ts` (5
  tests)** — red 5/5 at parent (measure-from-red), asserting the platform
  floor as a literal against the exported StyleSheet object, the computed
  per-letter touch rect (44 x 44pt), the non-overlap row-pitch invariant,
  and the 1188pt > 320pt arithmetic that makes the ScrollView mandatory.
- Gates: jest `--runInBand` **95 suites / 1458 pass + 1 skip (1459)** vs
  self-baseline at `05a139a` of 94 / 1453 + 1 skip (1454) — delta exactly
  the new file; `tsc --noEmit` 0 errors; eslint 0 errors / 0 warnings on the
  three touched files.

### Fixed — hub server switch: caches, mounted screens, cross-server write trap (M-MOBILE-18) — 2026-10-29

- **`hubStore` gained `serverGeneration` and one switch law.**
  `setActiveServer` previously swapped `activeServerId`/`effectiveServerUrl`
  and persisted while every screen kept rendering the OLD server's cached
  rows and every queued write still carried OLD-server ids (review
  `mobile__gameux` M-G). All four identity sites — `setActiveServer`,
  `signInToHub`, `signOutOfHub`, `loadPersistedState` (lazy Settings-screen
  hydration can land a different id under warm caches) — now route through
  `switchServerIdentity()`: identity moves ⇒ `resetServerScopedState()` drops
  every old-server cache BEFORE the `set()` that commits (a synchronous
  generation subscriber can never observe a row of the server being left) and
  `serverGeneration` bumps; same-id re-select is a true no-op (no cascade, no
  stampede). `setConnectionMode` deliberately stays silent: same server, same
  ids — direct↔relay re-routes transport, not data.
- **New `src/store/serverScope.ts` — the single cascade owner** (imports
  stores, never `hubStore`; acyclic law): resets library (new `reset()` +
  hoisted `initialState`), favorites, watch-history (new `reset()` — local
  eviction, NOT the server DELETE `clearHistory`), search, collections,
  music, photos, live-TV, profiles (new in-memory `reset()`; the persisted
  `phlix_active_profile_id` pin survives — `.find() ?? null` rehydration
  makes a foreign id inert), discards an unconsumed `pendingPlayMedia`
  (new `discardPendingPlayMedia()`, distinct from consume for auditability)
  and cancels queued/paused download tasks (`cancelUnfinishedTasks()`:
  `cancelled`, not `failed` — retry would re-drain old ids; one persist;
  `downloading` tasks keep streaming — their signed URL is already
  old-server-bound, so the bytes are content-correct). Deliberate exclusions
  docblocked: player stream, syncplay ROOM state and cast (M-MOBILE-16
  lifecycle laws), direct-login settings/auth, admin/webauthn.
- **Mounted screens wake through the M-MOBILE-17 idiom (no second
  mechanism):** `createFocusRefetchGate` gains `onInvalidate(nowMs)` —
  invalidation outranks the staleness window and re-arms it (the next focus
  cannot double-fetch); pre-mount it stays silent (load-on-mount owns the
  first fetch). `useFocusRefetch` subscribes to the hub store's generation
  channel and refetches through the same extracted quiet fire-and-forget
  path — a synchronous loader throw can never poison the switcher's own
  `set()` notify loop.
- **The progress-report write trap is disarmed by generation stamp.**
  `PlaybackProgressReporter` mirrors its account-drift idiom: `ensureSession`
  stamps `sessionGeneration` beside `sessionOwner`; every entry point
  compares LIVE (`forgetSessionIfStale`); and `createSession`'s post-await
  commit guard re-reads the live generation — a session minted across a
  switch is discarded, never committed, never written to (mid-flight drift
  is invisible to a field-vs-captured compare: the live read is load-bearing,
  pinned by a red test before it was green).
- No new UI copy (a confirmation toast is not what the evidence demands; the
  post-switch truth is cache-drop + immediate refetch).
- **Tests:** +28 across 5 files (new `src/store/__tests__/serverScope.test.ts`
  ×8; hubStore switch law ×6 at the mocked `serverScope` seam; gate ×4; hook
  ×6 through the slot host's new mount-semantics `useEffect`; reporter ×4 with
  transport spies). Mutation teeth measured: cascade strip → exactly the 3
  named hubStore law tests red; sweep strip → 3 named serverScope tests red;
  forget-guard removal → 2 named reporter tests red; commit-guard removal →
  exactly the crossing-switch test red. Full suite serial: **94 suites,
  1453 passed + 1 skipped (1454)** vs parent `530bec7` measured
  **93 / 1425+1 (1426)** — +28 exact, zero moved baselines. `tsc --noEmit` 0,
  eslint 0 on all touched paths.

### Fixed — PhotoAlbum deep-link param law (M-MOBILE-17 r2) — 2026-10-29

- **Rework atop `8467014` per review `M-MOBILE-17__r1` (verdict REWORK).**
  MAJOR-1: the r1 mapping `PhotoAlbum: 'album/:albumId/photos'` carried only
  `albumId` while `RootStackParamList` requires BOTH `albumId` and
  `libraryId` — the bare canonical form deterministically rendered ErrorView
  (`getAlbum(albumId, undefined)` → server error), and a green test had
  pinned that broken resolution as spec (r1 `linking.test.ts:145-148`).
  Cured by LAW, not by guard: the mapping is removed and the test now pins
  the exclusion itself — `PhotoAlbum` is absent from the config AND
  `phlix://album/al-1/photos` resolves to `undefined` (measured: a full
  honest drop, not a stray `album/:albumName` match). Chosen over a
  screen-side libraryId guard because ZERO estate producers emit the link:
  windows' `deepLinkValidator.ts` owns only media/play/accept-invite/
  server/internal, and a grep of server/hub/ui/roku/tizen for
  album-photos link emission found none; the only real entry to the screen
  (`PhotosScreen.tsx` album tap) always passes both params in-app. Matches
  the file's own Cast/PhotoViewer param-law precedent. Mutation teeth:
  re-adding the mapping reddens the new law test exactly ×1.
- **MINOR-3 cured:** iOS `CFBundleURLName` was the label
  `app.phlix.mobile`, which no file in the project owns; set to the real
  bundle identifier `com.phlixmobile.PhlixMobile` (`project.pbxproj`) and
  pinned by a new cross-file equality test (plist label == pbxproj
  `PRODUCT_BUNDLE_IDENTIFIER`, no duplicated literal). Mutation: restoring
  the stale label reddens it exactly ×1. plist re-parsed with `plistlib`
  after the change.
- **MINOR-1 disclosed (not cured):** a link arriving while unauthenticated
  resolves against a tree rendering only `Login` and is dropped — no
  pending-URL replay after sign-in. Documented in `linking.ts` as an
  auth-gated `linking` callback follow-up.
- **MINOR-2 prose corrected:** the r1 entry above said "gate law ×7 /
  linking ×28"; measured per-file at r1 the counts were gate ×8, hook ×4,
  linking ×27 (sum 39 unchanged). Corrected in place.
- **Measured:** linking suite 27 → 29 tests; full serial
  `jest --runInBand` 93 suites / 1426 tests = 1425 passed + 1 skipped,
  0 failed (baseline 1424: +2 = the two new law tests). `tsc --noEmit`
  clean; eslint 0 errors (same 2 pre-existing warnings in files untouched
  here). Zero new deps, wire codes, or user-facing strings.

### Fixed — cross-device liveness and a `phlix://` front door — 2026-10-29

- **M-MOBILE-17 (review mobile__gameux M-F).** No screen had a focus
  listener and the app registered no OS URL scheme: every tab's data loaded
  once per mount (grep: `useFocusEffect`/`'focus'` = zero sites estate-wide
  for this client), and nothing external could deep-link in.
- **Liveness.** New `src/utils/focusRefetchGate.ts` (pure stampede guard:
  mount-focus never refetches; re-focuses inside the 15 s staleness window
  reuse loaded data; past it, exactly one refetch re-arms) +
  `src/utils/useFocusRefetch.ts` (react-navigation v7 `useFocusEffect`
  adapter; loader errors owned by the screen, sync throws and rejections
  swallowed by the adapter). Wired into all 14 consumer-facing server-data
  screens: Home, Library, WatchHistory, Favorites, Collections,
  CollectionDetail, Recommendations, MediaDetail, Music, MusicAlbum, Photos,
  PhotoAlbum, LiveTv, LiveTvRecordings. MediaDetail/MusicAlbum loaders now
  arm the full-screen spinner only on COLD loads (`item === null` /
  `album === null`), so focus refreshes repaint in place instead of
  blanking. Deliberately unmaintained-kept: Search (query-driven),
  Downloads (local store), Cast (owns its status polling), Admin screens
  (mount-load; the hook is available for a follow-up).
- **External entry.** New `src/navigation/linking.ts`: `phlix://` scheme →
  react-navigation `LinkingOptions` consumed by ONE new prop on the
  NavigationContainer (the library's own `useLinking` handles cold-start
  `getInitialURL` + warm `url` events — no new dependency). Paths are
  windows-client parity (`phlix://media/{id}`, `phlix://play/{id}` mean the
  same thing on every desktop) plus the five tabs and the param-self-
  sufficient routes; EXISTING routes only — unknown links resolve to nothing
  (no phantom routes). `Cast` is absent by law: its required `streamUrl` can
  never come from a URL. OS side: Android gains a VIEW+BROWSABLE
  intent-filter on `scheme="phlix"`; iOS gains `CFBundleURLTypes`
  (`app.phlix.mobile` / `phlix`). https app-links stay OUT — they need
  assetlinks / apple-app-site-association hosting this client does not
  control (disclosed gap, owner call).
- **Tests.** +3 suites / +39 tests (gate law ×8 incl fail-fast on bad
  intervals; hook law ×4 driven by the repo's slot-backed host with the
  focus callback captured as the event; linking ×27 driving the REAL
  `getStateFromPath` over the production config, incl windows-parity
  assertions and manifest-tripwire reads of both OS config files).
- **Measured full suite @this tree:** 93 suites, 1424 tests = 1423 passed +
  1 skipped, `jest --runInBand` serial, 0 failed. tsc --noEmit clean;
  eslint 0 errors (2 warnings pre-existing at parent in files untouched
  here). Zero new user-facing strings (code + XML config only) — this client
  carries no locale catalogs, so the estate locale-mirror law is not engaged;
  zero new wire codes; zero new dependencies.

### Fixed — the cast controller stays reachable after dismissal — 2026-10-29

- **M-MOBILE-16 (review mobile__gameux M-E).** Re-verified LIVE at HEAD
  (`6f3f3977`): `CastScreen`'s "Done (leaves X playing)" called
  `disconnect()`, clearing `activeDevice` from `useCastStore` — and the
  screen's transport view was that state's ONLY consumer. One dismissal
  therefore deleted every trace of a live cast: no pill, no entry point, no
  way to stop from the phone except re-finding the SAME title's detail page
  (3–4 taps cold). The native header back (the route has `headerShown: true`)
  never called the handler at all — two exits, two session semantics.
- **Why retention is honest here, not wishful:** the cast transport is
  server-mediated HTTP keyed by DEVICE ID (`CastManager.ts` — no native
  Google Cast SDK anywhere in the dep set). `status/pause/resume/seek/stop`
  are all re-attachable from the retained `CastDevice` alone, and the server
  `/status` routes report `active:false` ONLY when their per-(device,user)
  session map truly has no entry. Re-attachment is real wire capability, not
  a fabricated control channel; no new dependency was needed.
- **Cure — the store keeps the session; the screen only closes.** New root-
  mounted `CastSessionPill` (`src/components/cast/CastSessionPill.tsx`,
  rendered beside the `Stack.Navigator` in `RootNavigator`): "📡 Casting to
  {device}" while a session lives and the Cast screen is NOT mounted — tap
  re-opens the transport view with the STORED session params
  (`castPillNavigateParams` from `activeMedia`, never the launching route
  params, so re-entry from a different title can't mislabel the cast). Pure
  visibility/mapping law lives in `castPillHelpers.ts`. `CastScreen` "Done"
  becomes `goBack()` only; mount/cleanup publish `screenVisible` (one control
  surface at a time, and the two exits — Done and native back — now have
  IDENTICAL semantics by construction). New explicit "Switch device (leaves X
  playing)" inside the transport view preserves what old Done silently did,
  as a labelled choice. Stop remains reachable from re-entry for every
  backend that can serve it (`canStop` gates unchanged).
- **Lifecycle law (`useCastStore`).** `castTo` now retains `activeMedia`
  (the re-entry contract). The slot clears ONLY on: explicit switch
  (`disconnect()`), `stopAndDisconnect()`, or a SERVER-CONFIRMED end —
  `refreshStatus()` retiring the session on `active:false` so the pill
  cannot outlive the cast (a status ERROR never retires: fail-safe). The
  pill owns a 10s status poll while it stands in for the screen (immediate
  read on becoming visible); `CastScreen`'s 2.5s poll owns it while mounted.
  Documented residual: session retention is memory-only (no persistence
  exists in this store family) — an app RESTART still forgets a live cast;
  the device keeps playing and re-casting from the title page remains the
  recovery path.
- **Red→green:** `+3 suites / +24 tests` — measured full serial
  (`--runInBand`) baseline at HEAD was 87 suites / 1360 pass + 1 skip;
  this tip is **90 suites / 1384 pass + 1 skip** (1385 total). New
  `CastScreen.test.tsx` (6), `CastSessionPill.test.tsx` (6),
  `castPillHelpers.test.ts` (6), `useCastStore` lifecycle describe (+6) —
  screens/pill run the REAL store state machine through the house hook-host
  (HTTP manager stubbed only). Mutation probes: restoring
  `disconnect()`-on-Done reddens exactly the Done law (1); stripping the
  `active:false` retirement reddens the 3 retirement pins (store/pill/
  screen); ignoring `screenVisible` in the pill helper reddens its 2 pins.
- **Venue cure (pre-existing, worktree-proven at HEAD):** a real-timer
  describe in `SyncPlayService.test.ts` left the singleton's time-sync
  interval armed past the file's `afterAll`, which deletes the global
  `WebSocket` shim — the stray tick killed the jest worker at process
  teardown (`ReferenceError: WebSocket is not defined`) and aborted FULL
  serial runs. `afterAll` now disconnects the singleton before restoring
  globals (counts unchanged; exit 0 restored).
- **Gates:** `tsc --noEmit` 0; `eslint` 0 errors (2 pre-existing
  `no-unused-disable` warnings in untouched `SleepTimer.tsx`/
  `PlayerScreen.tsx`); full jest serial as above; `package.json` +
  `package-lock.json` byte-identical (zero new deps).

### Fixed — "Auto-play next episode" is wired (the toggle's first reader) — 2026-10-29

- **M-MOBILE-15 (review mobile__gameux).** Re-verified LIVE at HEAD
  (`37771ce`). The Settings toggle persisted (default true;
  `useSettingsStore` field + setter, `SettingsScreen` row) but NO component
  ever read it — `PlayerScreen`'s `'ended'` arm set `isPlaying: false` and
  that was the whole story: every episode ended in a dead stop regardless of
  the setting. Pure settings theater.
- **Cure — path (A), client-side over the EXISTING wire contract.** No new
  endpoints, no new wire codes (contracts law). The server's per-item next-up
  truth rides the rails the client already has: `GET /api/v1/media/{id}`
  detail + `GET /api/v1/media?parentId=` children browse both carry
  `parent_id`/`season_number`/`episode_number`/`episode_title`
  (`MediaItemShaper.php` `shape()` :303-313, `shapeDetail` :343-345).
  `GET /users/me/next-up` was evaluated and REJECTED as the cure vehicle:
  `WebPortalRouter.php` :358/:1864 serve a whole-user, per-series rail
  (recency-ordered, `WatchHistory::getNextUp` :331) — not a per-item
  end-of-episode decision. The rail stays discovery.
- **New `src/utils/autoplayNextEpisode.ts`:** positional continuation
  mirroring the server's ordering law (`NextUpSelector.php`: seasons
  participate only when numbered ≥1 — Specials excluded :123-131; episodes
  sort `episode_number` asc with unnumbered last and a
  `episode_title ?: name` tie-break :133-148; NO wraparound, the finale
  resolves to nothing :171-196). Deliberate documented divergence: the
  server rail is state-aware (skips watched/in-progress); autoplay is
  positional — finishing S1E3 advances into S1E4 even if watched, which is
  what the user's toggle means. Paging is mandatory: `Request.php`
  `PageLimit` DEFAULT=50/MAX=100 (:42,:51,:54) and `getSeasons`/
  `getEpisodes` page not at all — the resolver walks `limit=100` pages to the
  reported `total` with a 500-row ceiling, so a 30-episode anime season
  resolves its true successor instead of a wrong "finale".
- **New `PlayerScreen` ended-arm hook:** toggle read via
  `getState()` at event time (no subscription churn); suppressed for live /
  E8 direct-URL streams and for SyncPlay groups (the group owns media
  selection — per-episode rooms are a separate program); loop-protected by a
  one-shot `useRef` keyed on `itemId` registered BEFORE the async fetch (a
  failed next-load never retry-storms, a duplicate `'ended'` never
  double-navigates); `navigation.replace('Player', …, startPosition: 0)` so
  Back returns to where the viewer came from across a binge; EVERY refusal
  and failure path degrades to the exact stop-behavior that existed before
  (which is what toggle-OFF is).
- **Tests: +31** — 8 wiring cases in `PlayerScreen.test.tsx` (fires with
  toggle on, zero wire reads with off, non-episodic unchanged, failure =
  silent single attempt across double `'ended'`, single attempt on success,
  season→season crossing skipping Specials, SyncPlay-group suppression,
  live suppression; 4 of the 8 re-verified RED at the parent commit — the
  negative guards pass at parent by construction); 21 law cases in the new
  `src/utils/__tests__/autoplayNextEpisode.test.ts` (ordering table incl.
  string-typed numbers treated unnumbered, specials excluded, no-wraparound,
  degenerate self-successor, pagination offsets 0/100/200, 500-row cap,
  short-page stop); 2 persisted-key pins in `useSettingsStore.test.ts`
  (`autoPlayNextEpisode` round-trip, unknown-key tolerance). Suite measured
  at parent (re-baselined from the brief's stale 85/1292): 86 files → 87
  files, 1329 → 1360 passing + 1 pre-existing skip (exact +1 file/+31
  tests, serial `--runInBand`). `tsc --noEmit` 0, `eslint` 0 errors (2
  pre-existing `no-unused-disable` warnings byte-identical at parent, as is
  the pre-existing post-run `SyncPlayService` open-handle exit-1 — not
  lane-caused). The C17 seek/ended, M-MOBILE-13 and
  M-MOBILE-14 cures (`2666d4f`/`37771ce`) hold untouched.

### Fixed — the player top bar degrades gracefully on 320–390pt phones — 2026-10-29

- **M-MOBILE-14 (review mobile__gameux).** Re-verified LIVE at HEAD
  (`2666d4f`). The top bar's right cluster (✕ + quality + CC + audio + sync +
  sleep + PiP) renders up to six simultaneous targets on the online path
  (offline badge and the quality ladder are mutually exclusive by load
  path). The zero-glyph structural minimum of one cluster row is ≈316pt
  (4×44 circles + overlay `minWidth: 80` + sleep padding + 5×8 gaps) against
  a ≈224pt budget at 320pt (or ≈294pt at 390pt) — RN's default
  `flexShrink: 0` kept the row at full width and `justifyContent: 'flex-end'`
  packed the overflow off the LEFT edge, clipping the ✕ (the exit affordance)
  — worst during a SyncPlay group, when the overlay pill (minWidth 80) joins
  the row.
- **Cure — the wrap law, not a scroller:** `topBarRight` gains
  `flexWrap: 'wrap'` + `flexShrink: 1` (the shrinkable cluster box is the
  hinge — without it Yoga never constrains the row and wrap cannot fire);
  the ✕, every 44 circle, the quality pill, the offline badge and the
  SyncPlayOverlay pill gain explicit `flexShrink: 0` (targets never squish
  below their footprint); the bar top-aligns wrapped rows (`alignItems:
  'flex-start'` — identical render while single-line). The bar grows a second
  chrome row over the video instead of losing a button. A horizontal
  ScrollView in the overlay is deliberately NOT used: the M-MOBILE-13 seek bar
  captures the RN core responder system in this same chrome
  (`src/components/player/SeekBar.tsx` header @`2666d4f`) — no competing
  touch surface returns next to it.
- **Long text:** the bar has no item title; its only unbounded string is the
  SyncPlay room name, which already truncates (`numberOfLines: 1` under
  `maxWidth: 100`) and now announces the FULL name via
  `accessibilityLabel` (the accessible-name pattern for a truncated label).
  The quality pill and the previously unlabeled ungrouped 👥 button gained
  `numberOfLines: 1` / `accessibilityLabel="SyncPlay"` respectively.
- **Tests:** +6 (`PlayerScreen.test.tsx` — "M-MOBILE-14 narrow-screen top bar
  law"). No renderer exists in the repo's test deps (HookHost idiom), so the
  proof is a STATIC layout measurement: styles are read from the same
  StyleSheet objects the mounted tree references (jest resolves
  `StyleSheet.create` to plain objects) and summed against the 320/390pt
  budgets — overflow premise asserted first, then the wrap law, the non-shrink
  footprint of every rendered target, real affordances behind every press,
  and the overlay's truncate/announce/cap law via a direct FC call.
  Mutation-proven: parent styles 4 red; strip `flexWrap` 2 red; strip
  cluster `flexShrink` 2 red; strip ✕ `flexShrink: 0` 1 red; strip the
  overlay label 1 red. Full suite serial 1330 (1329 pass + 1 pre-skip),
  exact +6 vs the 1324 parent; `tsc --noEmit` 0; eslint 0 errors (2
  pre-existing warnings); CI-identical parallel run exit 0.

### Fixed — the player seek bar actually seeks: responder drag, single commit, syncplay-aware choke point — 2026-10-29

- **M-MOBILE-13 (review mobile__gameux).** Re-verified LIVE at HEAD (`23482a5`),
  not stale: `SeekBar.tsx` destructured `onSeek` as `_onSeek` and rendered the
  track/thumb as plain decorationless `View`s — zero responders — so dragging
  the bar did NOTHING (only the invisible double-tap/skip surfaces moved the
  clock). The screen side was already wired (`onSeek={handleSeek}` at the JSX);
  the defect lived entirely in the component.
- **Cure — dependency-free responder scrub:** the track surface captures the
  RN core responder (`onStartShouldSetResponder`/grant/move/release — the same
  no-package idiom the repo's modal surfaces already use;
  `@react-native-community/slider` sits in package.json wired to NOTHING and
  stays untouched, zero lock churn). The bar measures itself via `onLayout`
  and refuses capture until measured — an unmapped track can never commit a
  bogus position-0 seek. While a drag is in flight the bar renders the LOCAL
  drag position (`dragSeconds` state flag): the native `onProgress` ticker
  keeps its real-position feed to PlayerScreen (the resume reporter still
  eats every tick) but cannot repaint the thumb mid-drag. The seek COMMITS
  EXACTLY ONCE on release — per-move seeking (the native thrash bug class) is
  structurally absent; `onResponderTerminate` abandons without committing.
- **Units:** seconds end to end across the component (the native `seekTo` is
  a SECONDS API — the Android impl multiplies by 1000 at its own boundary);
  the wire-milliseconds law (`toSyncPlayPositionMs`) stays parked at the
  PlayerScreen SyncPlay send boundary where S293 put it.
- **SyncPlay disposition — `handleSeek` is THE seek choke point** (scrub-bar
  commit, ±15 buttons, SkipButton jumps all share it) and is now group-law
  aware: grouped HOST applies locally AND broadcasts `syncplay_playback_seek`
  with `(from_ms, to_ms)` — curing the second live defect this sweep found:
  `sendSeek` had ZERO production callers estate-side, so even a host's ±15/skip
  seeks silently desynced the group. Grouped NON-host member: seeking is a
  HOST-ONLY wire command (phlix-syncplay SPEC.md §9 item 2 — the server
  authorizes it by the connection's host identity), so the member's seek is
  REFUSED outright at the choke point (member-local seeks = the desync bug
  class), and the bar renders as a live, non-capturing display via the new
  `canSeek={currentGroup === null || isHost}` prop — the early exit is the
  belt for the button/skip surfaces sharing the choke point.
- **Tests:** +15 (`SeekBar.test.tsx` 12 — capture gating, drag preview with
  ZERO commits, ticker-cannot-repaint-mid-drag, single commit with the exact
  final SECONDS value, tap-commit, terminate-abandon, member non-capture,
  [0,duration] clamps, pure `scrubSecondsFromLocation` exactness; PlayerScreen
  M-MOBILE-13 describe 3 — host commit broadcasts `sendSeek(42_500, 480_000)`
  EXACTLY once with 1000×-sensitive wire ms, member seek refused with the
  clock held on the host timeline, ungrouped stays local with zero wire
  traffic). Mutation teeth M1–M8 all killed: decorative reversion (7 reds),
  seek-per-move (2), ticker-override (2), terminate-commits (1),
  member-local-seek (1), host-broadcast-stripped (1), seconds-on-wire (1),
  canSeek-unwired (1). Suite 85→86 files, 1309→1324 tests (1 skip held);
  tsc 0, eslint 0 err (2 pre-existing warnings).

### Fixed — hub session JWTs: plaintext-era audit closed at HEAD, vault LAW pinned by order- and failure-toothed tests — 2026-10-29

- **M-MOBILE-12 (review mobile__exploiter).** The queue entry — "HUB session
  tokens persist in PLAINTEXT AsyncStorage" — carried review-era evidence.
  Re-verified at HEAD (`74cce0f`): the cure had already landed one commit
  earlier (`d72dc0c`, the crossfe-M2 lane) — `persistSession` writes both hub
  JWTs to the dedicated keychain slots (`com.phlix.mobile.hub.access` /
  `.hub.refresh`) and keeps only `{hubUrl, expiresAt, userId, activeServerId,
  connectionMode}` in the `phlix_hub_session` blob; `loadPersistedState`
  migrates legacy plaintext blobs; `signOutOfHub` wipes blob AND vault.
  This lane re-swept EVERY AsyncStorage write site instead of re-doing the
  move: settings (no password/token fields exist in the state shape),
  download tasks (media metadata + local paths), the `user` envelope (profile
  data; `saveCredentials` routes both server JWTs to the vault), device id /
  active profile / the minted-host pin (identifiers, already judged
  configuration by the vault docblock). **No credential material remains in
  AsyncStorage plaintext.**
- **Bundle-shape judgment (disclosed, keeping the shipped split):** non-secret
  connection metadata stays in AsyncStorage rather than the vault — mirroring
  the ratified server-pair idiom (`AuthManager` keeps the profile envelope
  plaintext, tokens vaulted), and keeping boot honest: `loadPersistedState`
  awaits the async vault read inside a total try/catch, so nothing crashes
  before the vault resolves; the session simply hydrates when both halves
  agree, and an unsalvageable row (keychain wiped under a sanitized blob) is
  swept, never opened without a credential.
- **The real gap was unpinned LAW, and tests close it.** Four end-state-blind
  spots became order-aware pins (new `hub token vault ordering & failure law
  (M-MOBILE-12)` block in `src/__tests__/hub/hubStore.test.ts`): (1) sign-in
  writes the blob only after the vault already holds the pair — observed at
  the instant of each write, plus a hostile full-dump scan (no token material
  in ANY AsyncStorage payload); (2) the legacy migration's sanitizing rewrite
  is likewise vault-gated; (3) a keychain failure at sign-in fails LOUD —
  the rejection surfaces and zero plaintext is ever written; (4) a keychain
  failure mid-migration degrades honestly: the session stays usable from the
  retained plaintext row, no sanitize/sweep fires, and the retry after
  recovery completes the move (no silent token-loss loop).
  Mutation-proven: flipping `persistSession`'s order reddens (1)+(3);
  flipping the migration order reddens (2)+(4) and M-MOBILE-05's pin;
  deleting the legacy sanitizing sweep reddens (2)+(4) + the M-05 pin;
  removing the migration's catch-fallback (feeding a vault failure into the
  unsalvageable sweep) reddens (4) exactly.
- **Gates:** jest `--runInBand` 85 suites / 1309 tests (1308 pass + the
  pre-existing 1 skip) = parent 1305 + 4 exact; `tsc --noEmit` 0; eslint 0
  errors (2 pre-existing warnings in untouched `SleepTimer.tsx`/
  `PlayerScreen.tsx`). Venue note: the local jest process can exit with a
  stray `WebSocket is not defined` ReferenceError from a leaked
  `SyncPlayService` timer AFTER totals print — pre-existing at the parent
  baseline, totals unaffected.

### Fixed — the server JWT never rides to a hub-suggested host (direct-lane minted-host pin) — 2026-10-29

- **M-MOBILE-11 (review mobile__exploiter.md M2).** The direct SyncPlay lane
  presented the vault's SERVER JWT (`wsEndpoint.ts` direct branch, bearer
  subprotocol) to `effectiveServerUrl` — a hostname coming from the HUB's
  `/me/servers` payload (`hubStore.resolveEffectiveUrl` →
  `HubAuthService.listServers`, zero validation). A malicious or compromised
  hub listing `attacker.example` made the app dial `wss://attacker.example:8097`
  with the victim's real media-server token: the :8097 listener is
  possession-equals-auth, so one room join handed the attacker live access to
  the victim's private server. The hub is a DISCOVERY trust domain; the vault
  pair belongs to the server-AUTH domain — the code conflated them at the
  only place either was consumed. (M-MOBILE-05's vault migration changed the
  token READ path, not this dial law.)
- **Shipped (minted-host pin):** `SecureStorage.storeTokens` now REQUIRES the
  minting host (normalized through the new shared `utils/serverHost.hostOf`
  parser, fail-fast on empty) and stores it beside the pair; `clearTokens`
  wipes it with the pair — never an orphaned pin, never a token without its
  origin. Both server-token issuance sites pass it: `AuthManager.saveCredentials`
  (login/register/passkey/refresh — all POST through `getBaseUrl()`) and the
  `client.ts` refresh leg (the host that serves a rotation re-pins the pair,
  which also self-heals migrated pre-pin sessions). `resolveSyncPlayWsEndpoint`'s
  direct branch throws a typed `SyncPlayHostPinError` — codes
  `SYNCPLAY_HOST_MISMATCH` / `SYNCPLAY_HOST_UNPINNED`, copy owned by the
  `syncplayErrors` catalog (client-local codes; the contracts wire registry is
  frozen and gained nothing) — when the dial host ≠ the minted host or the
  vault holds no pin; `SyncPlayService.openSocket` surfaces it through the
  same `onError` → Alert rail as every other SyncPlay failure (fail-loud:
  never a silent error-state drop, never a downgrade to tokenless). The
  RELAY lane is untouched — it already presents only a hub-minted relay token
  to the hub itself, the conformant shape for hub-connected users.
- **Pins:** wsEndpoint suite — mismatch throws (never returns an endpoint),
  unpinned fails closed, same-host pass-through unchanged, case/port
  normalization pinned, relay proven pin-immune; service suite — refusal emits
  the catalog code+sentence with ZERO WebSocket builds; vault suite — pin
  write/normalize/wipe/migrated-stays-unpinned; AuthManager suite — login
  pins `login.example`.

### Fixed — hub session JWTs move into the keychain vault (SecureStorage law extended to the hub lane) — 2026-10-29

- **M-MOBILE-05 (review mobile__crossfe.md M2).** Audit M1's token-vault
  migration genuinely covered only the SERVER pair: `store/hubStore.ts`'s
  `persistSession` serialized the whole hub session — both hub JWTs
  (`HubAuthService.HubSession.accessToken`/`refreshToken`, minted by
  `signIn` and rotated by `refreshHubSession`) — into one plaintext
  AsyncStorage blob under `phlix_hub_session`, and the relay-token mint read
  them back from there. Same sandbox-exposure class the vault was built to
  close, with `SecureStorage.ts`'s "ONLY sanctioned home" docblock
  overstating coverage.
- **Shipped:** `SecureStorage` gains hub-scoped slots
  `com.phlix.mobile.hub.access` / `.hub.refresh` (mirroring the server
  ACCESS/REFRESH shape) with `storeHubTokens`/`getHubAccessToken`/
  `getHubRefreshToken`/`clearHubTokens`; `persistSession` routes the pair to
  the vault and the blob keeps only the non-secret envelope
  (`expiresAt`/`userId`) + `hubUrl`/`activeServerId`/`connectionMode`;
  `loadPersistedState` hydrates vault-first and MIGRATES pre-vault plaintext
  blobs on first read (secure-write BEFORE the sanitized re-persist — the
  never-orphan order of `migrateSlot`; a keychain failure leaves the blob
  intact for retry); `signOutOfHub` wipes the hub slots alongside the blob;
  a sanitized blob with an empty vault (OS keychain wipe) sweeps the
  unusable session instead of half-hydrating — the wsEndpoint
  "never open a socket without a credential" law. Lane isolation both
  ways: hub sign-out cannot clobber server tokens, server sign-out cannot
  clobber hub tokens.
- **Relay-URL core class verified STALE at HEAD:** the brief's
  `/api/v1/relay/syncplay` era-finding was already replaced — `src/syncplay/
  hubRelay.ts` ships the SPEC wire shape (`ws(s)://<hub-host>:8804/
  syncplay/<server_id>` at `buildHubRelayUrl` :151-167,
  `new WebSocket(url, ['bearer', token])` at :256, zero query-string
  tokens), matching `phlix-syncplay/SPEC.md` §8.4 (hub relay `:8804` —
  `Sec-WebSocket-Protocol: bearer, <token>` two-entry only, `?token=`
  refused per S237; JS idiom `new WebSocket(url, ['bearer', token])`)
  and the hub/server S298-era law; the crossfe review itself lists it
  as INFO-shipped. No
  relay-URL change was needed; this lane pins the persistence half.
- **Tests:** +11 (7 `hubStore` vault-law cases incl. blob-content negative
  pin, migration round trip, lane isolation, sign-out wipe, corpse sweep; 4
  `SecureStorage` hub-slot cases). Red-from-parent: 9 of 11 fail at parent
  HEAD (the 10th — vault-agnostic round trip — passes by design, its teeth
  live in the blob-content pins). Mutations killed inside the fix: blob
  re-serialization of the full session → `blob never carries JWT material`
  red; sign-out clear stripped → wipe test red; migration strip → migrate
  red AND the pre-existing legacy-blob restore test red (proven, restored).
  Full suite serial 85 files / 1292 pass / 1 skip (parent 1281+1, +11
  exact); `tsc --noEmit` 0; eslint 0 on all four files.

### Changed — contracts re-pin: `#v0.5.2` → `#v0.5.3` (registry-expansion release; SyncPlay union 19→20, S280 manifest re-vendored 410→412) — 2026-10-01

- **Pin advanced (lane: contracts-repin-v0.5.3 cascade).** `@phlix/contracts`
  moves to the `v0.5.3` tag (annotated object `eb90e6d`, peel
  `430981e3b231a04c9464382642f54c2eeea33c1c` — live-verified), closing the hub
  S181 flag that had this consumer pinned 1-behind. The committed lock moves
  surgically (3+/3−: root echo, the contracts node's `version` `0.5.2` →
  `0.5.3`, its `resolved` peel) — installed content proven against the tag:
  `dist/error-codes.json` 204 codes (md5 `40c1da48…`), registry additively
  expanded 202 → 204 (`leaf_hub_id_already_bound` +
  `syncplay.queue_limit_exceeded`). Note: `npm install` on this lock with local
  npm 11.21/12.0.2 rewrites 152 of the dependabot-era `devOptional` markers to
  `dev`; the edit was applied surgically instead, preserving the committed
  marker style with zero resolution change.
- **The union grew — measured from red.** `syncplayErrors.ts`'s
  `Record<SyncPlayErrorCode, string>` is compile-pinned to the CONTRACTS union
  (not to `@phlix/syncplay` — measured: syncplay `v0.1.5` declares
  `dependencies: {}`, so it carries no contracts edge and its own surface did
  not move). Minting the RESERVED `syncplay.queue_limit_exceeded` twin grew
  `SyncPlayTwinErrorCode` 7 → 8 and `SyncPlayErrorCode` 19 → 20, and the first
  `tsc` after the pin arrived exactly as designed: `TS2741 Property
  '"syncplay.queue_limit_exceeded"' is missing`. Fixed by measurement-from-red:
  one new catalog sentence (queue-cap overflow copy, distinct from the
  room-count `group_limit_reached` line the server stretches there today) and
  the header/census prose corrected to the honest era (7 twins LIVE since srv
  #798 + 1 RESERVED — the stale "4 on wire, 3 reserved for Wave-2" comment
  predates #798 and is retired). `syncplayErrors.test.ts` census rotates
  12/7/19 → 12/8/20 by measurement.
- **S280 route gate re-vendored from the v0.5.3 tag.**
  `src/api/test/server-route-manifest.json` is now byte-for-byte
  `git show v0.5.3:dist/server-route-manifest.json` (md5 `91579683…`, 412
  tuples, provenance serverSha `758f9149…`), superseding the 2026-09-16
  `730e55b7`/410-era vendoring that had outlived two contracts releases without
  movement (85bd68e7/32fc7b8 held it because those tags did not touch the
  manifest; this one did). Gate pins rotated to `758f9149…`/412/412; the
  per-module client-scan denominators are untouched (client code unchanged) and
  the S279 tripwires re-measured GREEN against the NEW manifest
  (`/api/v1/syncplay/rooms` still unserved; ws/relay still pinned out).
- **Doc prose carried:** `AGENTS.md`/`CLAUDE.md` wire-contract lines advanced to
  `#v0.5.3` (32fc7b8 precedent).
- **Gates.** `tsc --noEmit` 0 errors · `eslint` 0 errors / 2 pre-existing
  warnings · full `jest` — 83 suites, 1243 passed / 1 skipped (baseline
  1243+1-skip @ bdbe1e1 held exactly; the census changes moved within existing
  suites, no suite added or dropped).

### Changed — syncplay direct lane: `?token=` query carrier → bearer subprotocol (client flip, phlix-server 424c14d0) — 2026-09-29

- The server's `:8097` handshake now ships the TRANSITIONAL DUAL-CARRIER law
  (phlix-server `SyncPlayAuthMiddleware::resolveHandshakeToken()` +
  `docs/dev/WEBSOCKET_AUTH_CARRIERS.md`): priority 1 is the
  `Sec-WebSocket-Protocol: bearer, <jwt>` subprotocol (TARGET), priority 2 the
  legacy `?token=` query (RETIRING), with the 101 echoing the `bearer` marker
  so strict clients complete. This client flips to the TARGET, per the
  retirement table's `mobile wsEndpoint.ts direct lane` row:
  `buildDirectSyncPlayWsUrl` is now a credential-FREE location builder
  (`ws(s)://{host}:{port}/api/v1/syncplay/ws`, port/path law unchanged) and
  `resolveSyncPlayWsEndpoint` returns the direct lane as
  `{url, protocols: ['bearer', <serverJwt>]}`. `SyncPlayService.openSocket`
  needed no code change — it already constructs
  `new WebSocket(endpoint.url, endpoint.protocols)` whenever the descriptor
  carries protocols (the relay lane's shape since 3288b55; in-repo proof RN's
  global WebSocket honours the 2-arg form: `hubRelay.ts` dials `:8804` with
  `['bearer', token]` against the real hub). The relay refusal guard stays
  first, untouched.
- **Log-leak removal:** the JWT no longer exists in the connect URL, so it
  cannot surface in any URL-bearing surface — the app's RN network inspector /
  dev-tool request logs, upstream access/proxy logs, or future handshake
  diagnostics. Verified the app itself has no explicit `console.*` site
  dumping `endpoint.url` (`SyncPlayService` logs carry no URL material), and
  the test mock's `lastUrl` pin now asserts a credential-free string.
- `SyncPlayManager.getWebSocketUrl` (legacy accessor, no in-app caller) keeps
  its vault gate and returns the location only; its docblock states the dial
  law and points consumers at `resolveSyncPlayWsEndpoint`.
- Tests: direct URL-shape pins re-anchored credential-free + exact
  `['bearer', <jwt>]` offer asserted on first dial (wsEndpoint unit +
  service-level `MockWebSocket.lastProtocols`), a negative pin reddens any
  regression re-introducing `token=`/query in the builder output, the
  reconnect ladder additionally pins the carrier riding EVERY redial, and the
  vault-empty / no-server-root refusals keep dialling nothing. Relay-lane
  builder pins and the interim relay refusal unaffected.
  Gates: `tsc --noEmit` clean, eslint clean, jest 1243 pass + 1 pre-skip
  (baseline).

### Changed — syncplay relay lane: interim fail-loud refusal (reviewer follow-ups #1/#2) — 2026-09-29

- **#1 Relay dialect mismatch:** the hub's `:8804/syncplay/{server_id}` relay
  speaks its own bare room vocabulary (`group_join`, `playback_*`,
  `time_sync` in; `room_state` out — phlix-hub `SyncPlayRelayWorker::
  handleTextFrame`), not the server's `syncplay_*` typed frames this client
  sends. A relay socket connected, then every frame fell through the hub's
  default arm — group watch silently no-opped. `SyncPlayService.openSocket`
  now refuses relay mode up front (before the relay-token mint and before any
  `WebSocket` construction): `onError('RELAY_NOT_SUPPORTED', <clear
  sentence>)` + terminal `error` state, no ladder. The `wsEndpoint.ts`
  S237-law relay builder (URL + `['bearer', token]` carrier) stays wired and
  test-pinned for the day hub dialect bridging lands — delete the guard then.
- **#2 `hashGroupPassword` guard honesty:** the docblock promised a non-empty
  guard the function lacked (the call sites guarded). The guard now lives in
  the function as a fail-loud throw on `''` (signature unchanged; existing
  call-site omission guards make it unreachable today — it is the tripwire
  for future callers), and the call sites carry the omission-law comments.
- Tests: relay refusal pinned (zero `WebSocket` builds, zero token-provider
  creation, exact sentence via the exported `RELAY_UNSUPPORTED_MESSAGE`,
  terminal `error` state) on both `connect` and `connectWithRoom`;
  `hashGroupPassword('')` throw pinned. Gates: `tsc --noEmit` clean, eslint
  clean, jest suite green.

### Changed — contracts re-pin: `#v0.5.1` → `#v0.5.2` (version-alignment release; manifest-only, additive) — 2026-09-25

- **Hygiene pin bump (lane: contracts-repin-v0.5.2).** Advances the
  `@phlix/contracts` pin to the live `v0.5.2` tag (contracts PR #83). The
  annotated tag object peels to merge commit
  `7afb6a9171c33c18a2303716516572a4dfc405d9`, recorded as the lock `resolved`
  sha, keeping this repo's MASTER-pin row current against live contracts tags
  for the hub ui-pin-skew gate.
- **Version-field skew ENDS at this tag (new truth, supersedes the skew note
  in the `#v0.5.1` entry below).** `v0.5.2` is precisely the release that
  aligns the lagging `package.json` `version` field `0.4.7` → `0.5.2` —
  contracts' own CHANGELOG states this honestly ("version-field alignment
  ONLY … registry content untouched"). The lock entry's `"version"` therefore
  moves `0.4.7` → `0.5.2` and the field now agrees with the pinned tag for the
  first time since `v0.5.0` shipped ahead of it.
- **Manifest-only, zero code churn, proven from the tags.** `git diff
  v0.5.1..v0.5.2` in contracts is tooling/docblock/CI work only (#79 CI
  freshness gates + honest test claims, #80 `server.not_found` reuse-target
  docblock, #81 the third `src/errors.ts` coordinate re-sweep +
  `npm run verify:cites` tripwire, #82 `.gitattributes` LF shield):
  `dist/error-codes.json` is **byte-identical** across the tags — md5
  `b919685d3816940fc76f2f67c9b9eee2`, census holds at 202 codes / 37 domains —
  `dist/errors.d.ts` is declaration-surface identical once comments are
  stripped (verified programmatically, comments-only churn), the package
  `version` + a dev-only `verify:cites` script are the sole `package.json`
  changes, and no `prepare`/`postinstall` script exists to perturb installs.
  `dist/server-route-manifest.json` is untouched between the tags, so the S280
  route gate's provenance assertions (`730e55b7…`, total 410) hold unchanged
  against the newly-installed artifact. Mobile imports only wire types,
  `AUTO_QUALITY`, the `X_PHLIX_*` header constants + `buildPhlixHeaders`, and
  the tick/format helpers — none touched — so this remains zero code churn
  (the registry stays AVAILABLE to mobile, not consumed).
  Verification: `tsc --noEmit` 0 errors; eslint 0 errors (2 pre-existing
  warnings); jest 81 suites / 1 skipped / 1196 passed — the post-#100 baseline
  held exactly (re-derived on pristine master before the pin edits).

### Changed — contracts re-pin: `#v0.5.0` → `#v0.5.1` (W1b registry-expansion tag; additive) — 2026-09-23

- **Hygiene pin bump (lane: contracts-repin-v0.5.1).** Advances the
  `@phlix/contracts` pin to the live `v0.5.1` tag (contracts PR #78, the W1b
  error-registry expansion — 202 codes / 37 domains, +55 dotted codes over
  `v0.5.0`, every one re-verified file:line against server `838da686` and hub
  `c023a341`). The annotated tag object peels to merge commit
  `e3c14f07e8927224978a921e1f79406629ceb6c5`, recorded as the lock `resolved`
  sha, keeping this repo's MASTER-pin row current against live contracts tags
  for the hub ui-pin-skew gate. The tag is strictly additive over `#v0.5.0`:
  only the errors surface grows (`src/errors.ts`, `dist/errors.d.ts`,
  `dist/error-codes.json` — now carried IN the tag — and the rebuilt bundle);
  no code removed, renamed or re-parented, and no existing export moved.
  `dist/server-route-manifest.json` is byte-identical between the tags, so the
  S280 route gate's provenance assertions (`730e55b7…`, total 410) hold
  unchanged against the newly-installed artifact. Mobile imports only wire
  types, `AUTO_QUALITY`, the `X_PHLIX_*` header constants + `buildPhlixHeaders`,
  and the tick/format helpers — none touched — so this is zero code churn
  (the expanded registry remains AVAILABLE to mobile, not yet consumed).
  **Version-field skew, documented (windows lockwalk precedent):** the `v0.5.1`
  tag's own `package.json` `version` field still reads `0.4.7` (deliberate estate
  skew — the field lags the tag), so `package-lock.json`'s `@phlix/contracts`
  entry keeps `"version": "0.4.7"`. Pin identity is the package spec ref
  (`#v0.5.1`) plus the lock `resolved` commit sha (`e3c14f07…`); the field is
  derived data, not the pin, and no check in this repo asserts on it.
  Verification: `tsc --noEmit` 0 errors; eslint 0 errors; jest 80 suites /
  1 skipped / 1181 passed — baseline held exactly (same figures as the
  `#v0.5.0` entry below).

### Changed — contracts re-pin: `#v0.4.7` → `#v0.5.0` (error-code-registry tag; additive) — 2026-09-23

- **Hygiene pin bump (lane: contracts-repin-v0.5.0).** Advances the
  `@phlix/contracts` pin to the live `v0.5.0` tag (contracts PR #77, the estate
  error-code registry; tag peels to commit `8ef65d30be42623765c29ced34fc86d8ab3c51b5`,
  recorded as the lock `resolved` sha), clearing this repo's MASTER-pin row of
  the hub ui-pin-skew gate (hub PR #317 grades all four pinner repos' pins
  against live contracts tags). The tag is purely additive over `#v0.4.7`:
  new `src/errors.ts` / `dist/errors.d.ts` / `dist/error-codes.json` re-exported
  from the index; no existing export moved. Mobile imports only wire types,
  `AUTO_QUALITY`, the `X_PHLIX_*` header constants + `buildPhlixHeaders`, and the
  tick helpers — none touched — so this is zero code churn (the errors registry
  is AVAILABLE to mobile, not yet consumed by this lane). The `dist/phlix-contracts.js`
  bundle also carries the cs#47 route-manifest CONTENT regen (404→410 tuples,
  regen #34, folded between the tags): the v0.5.0 `dist/server-route-manifest.json`
  is byte-identical to the fixture cs#47 vendored, so the S280 gate's provenance
  assertions (`730e55b7…`, total 410) hold against both the vendored copy and the
  now-installed artifact.
  **Version-field skew, documented (windows lockwalk precedent):** the `v0.5.0`
  tag's own `package.json` `version` field still reads `0.4.7` (deliberate estate
  skew — the field lags the tag), so npm keeps writing `"version": "0.4.7"` in
  `package-lock.json`'s `@phlix/contracts` entry. Pin identity is the package
  spec ref (`#v0.5.0`) plus the lock `resolved` commit sha (`8ef65d30…`); the
  field is derived data, not the pin, and no check in this repo asserts on it.
  Verification: `tsc --noEmit` 0 errors; eslint 0 errors; jest 80 suites /
  1 skipped / 1181 passed — baseline held exactly (same figures as the
  `#v0.4.6` era anchor above).

### Changed — W111 (cs47b): route-manifest CONTENT re-vendor (404→410 tuples) — 2026-09-17

- **cs#47 currency re-vendor (lane cs47b) — CONTENT regen, not provenance-only.**
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from the
  `@phlix/contracts` canonical master export (untagged regen #34), and
  `routeManifest.gate.test.ts` advances its it-title cite, full
  `provenance.serverSha`, the `total`/`routes.length` pins and the scan log's
  tuple wording in the same commit. This span IS a route change upstream — the
  quick-connect device-pairing endpoints and consent-gated client telemetry —
  so the union rises from 404 to 410 tuples (Application guard count 367→373;
  WebPortal 48 and shared 11 hold); route-content bytes move alongside the
  provenance lines. Mobile's own client-scan counts (`PER_MODULE_COVERAGE`) are
  HELD — no request site moved; mobile issues nothing against the new surface.
  No md5 currency pin exists in this repo by design. The contracts dependency
  stays pinned at the `#v0.4.7` tag (no tag was cut for the regen), so
  `package.json`/`package-lock.json` are unmoved; the change is the fixture +
  the gate test + this bullet.

### Changed — W93 (cs46a): route-manifest PROVENANCE re-vendor (404 tuples — route bytes unmoved) — 2026-09-15

- **cs#46 currency re-vendor (lane cs46a) — PROVENANCE-only, not a content regen.**
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from the
  `@phlix/contracts` canonical master export (untagged regen #33), and
  `routeManifest.gate.test.ts` advances its it-title cite and full
  `provenance.serverSha` to the current phlix-server master tip in the same
  commit. The diff against the previous vendored bytes is provenance-only: no
  route-registration change upstream, so the `[method, path]` tuples are
  byte-for-byte identical and `total`/`routes.length`/unique all HOLD at 404 —
  only the embedded provenance moves, which rotates the vendored blob while the
  described route surface is unchanged. Mobile's own client-scan counts
  (`PER_MODULE_COVERAGE`) are HELD — no client request site moved this wave.
  The contracts dependency stays pinned at the `#v0.4.7` tag (no tag was cut
  for the regen; the vendored fixture carries the current canonical bytes), so
  `package.json`/`package-lock.json` are unmoved; the change is the fixture +
  the gate test.

### Changed — W85 (cs45): route-manifest PROVENANCE re-pin (404 tuples — route bytes unmoved) — 2026-09-13

- **cs#45 currency cascade (lane cs45) — PROVENANCE-only, not a content regen.**
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from the
  `@phlix/contracts` canonical master export (untagged regen #32), and
  `routeManifest.gate.test.ts` advances its it-title cite and full
  `provenance.serverSha` to the current phlix-server master tip in the same
  commit. The server span since the previous pin is bundle-only: no
  route-registration file and nothing under the server's `include/` or `src/`
  moved, so the `[method, path]` tuples are byte-for-byte identical and
  `total`/`routes.length`/unique all HOLD at 404 (the dynamic human-readable
  scan line self-derives the new sha). Only the embedded provenance moves, which
  rotates the vendored blob while the described route surface is unchanged.
  Mobile's own client-scan counts (`PER_MODULE_COVERAGE`, the 404-era figures)
  are HELD — no client request site moved this wave. The post-S240
  `MusicManager` query-param migration is untouched. No survival-token home in
  this repo — the wave token lives in its two verified code homes.
  `package-lock.json` unmoved (pin already at the `#v0.4.7` tag); the change is
  the fixture + the gate test.

### Changed — W83 (cs44): route-manifest PROVENANCE re-pin (404 tuples — route bytes unmoved) — 2026-09-13

- **cs#44 currency cascade (lane cs44) — PROVENANCE-only, not a content regen.**
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from the
  `@phlix/contracts` canonical master export, and `routeManifest.gate.test.ts`
  advances its it-title cite and full `provenance.serverSha` to the current
  phlix-server master tip in the same commit. The server span since the previous
  pin is bundle-only: no route-registration file and nothing under the server's
  `include/` or `src/` moved, so the `[method, path]` tuples are byte-for-byte
  identical and `total`/`routes.length`/unique all HOLD at 404 (the dynamic
  human-readable scan line self-derives the new sha). Only the embedded provenance
  moves, which rotates the vendored blob while the described route surface is
  unchanged. Mobile's own client-scan counts (`PER_MODULE_COVERAGE`, the 404-era
  figures) are HELD — no client request site moved this wave. The post-S240
  `MusicManager` query-param migration is untouched. No survival-token home in this
  repo — the wave token lives in its two verified code homes. `package-lock.json`
  churn (if any) is reclassification-only; the change is the fixture + the gate
  test.

### Changed — cs43 currency CONTENT regen (regen #30; 402→404 tuples) + S240 query-param client migration — 2026-09-12

- **cs#43 currency cascade (lane cs43) — this is a CONTENT regen, not a
  provenance re-pin.** phlix-server S240 merged two ADDITIVE query-param rails
  (`GET /api/v1/music/artist?name=` and `GET /api/v1/music/album?name=[&artist=]`)
  alongside the existing legacy `/music/artists/{mbid}` + `/music/albums/{mbid}`
  path routes, so the vendored route manifest grows **402 → 404 tuples**.
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from
  `@phlix/contracts` master (untagged regen #30 against the current
   phlix-server tip of the era); the blob is content-identical across the whole
   estate.
- **S240 client migration.** `MusicManager.getArtist` and `getAlbum` now call
  the query-param rails: `/music/artist?name=${encodeURIComponent(name)}` and
  `/music/album?name=${encodeURIComponent(name)}` (was
  `/music/artists/${…}` / `/music/albums/${…}`). Mobile's `apiClient.get(url)`
  takes the whole path as a single literal (base already carries `/api/v1`), so
  the value rides in the query string, still `encodeURIComponent`-encoded —
  matching the repo's single-string convention for these detail methods.
- **Gate moves in the same commit.** `routeManifest.gate.test.ts`: it-title cite
   and the full `provenance.serverSha` advance to the era tip, `total`/`routes.length`
  and the human-readable scan line advance `402 → 404`. Mobile's own client-scan
  counts are UNCHANGED — the migration only swaps two path templates for two
  query templates (the `normalizePath` gate strips the query before matching), so
  `PER_MODULE_COVERAGE['src/api/MusicManager.ts']` stays honestly at **7**; the
  scan re-measured **171 request sites / 167 distinct tuples across 19 modules,
  all tuple-exact** against the vendored 404-route manifest. Mobile carries no
  md5 pin (the fixture md5 is its content identity, not an assertion).
- **Non-vacuity.** `MusicManager.test.ts` pins the exact new query URLs
  (`/music/artist?name=AC%2FDC`, `/music/album?name=The%20Dark%20Side%20of%20the%20Moon`);
  reverting the client to the legacy form turns those two assertions RED
  (verified). Jest baseline holds at this tip: **80 suites / 1 skipped /
  1181 passed**; lint 0 errors. Untagged wave — no dependency pin bump.

### Changed — cs42 currency re-pin (PURE provenance regen #29; 402 tuples unchanged; untagged) — 2026-09-12

- **cs#42 currency re-pin cascade (lane cs42).** Vendored
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from
  `@phlix/contracts` master (untagged regen #29 against the current
  phlix-server master tip; purity re-proven before regenerating — the server
  span since the previous pin is four commits of SyncPlay bridge/worker/room
  and WebSocket plumbing work, a catalog-pin bump and an AGENTS.md theming
  paragraph, with an empty diff on the two route-bearing guard-constant
  files, so the stripped route-content digest measures equal old-vs-new and
  only the provenance sha + generatedAt bytes move). 402 `[method, path]`
  tuples unchanged. Gate pins advance in the same commit — it-title cite and
  the full provenance sha — while mobile's own client-scan counts (request
  sites and distinct tuples derived from this repo's code) stay exactly as
  pinned. Mobile carries no md5 pin. Untagged wave: the dependency tag pin
  stays put. Jest baseline holds at this tip: 80 suites / 1 skipped /
  1181 passed.

### Changed — S11-tail dash_url reconciliation: local transcode types mirror the wire truth again (contracts pin #v0.4.5 → #v0.4.6) — 2026-09-12

- **Premise inversion (lane s11tail).** phlix-server S59 restored `dash_url`
  on every transcode payload and `@phlix/contracts` re-declared it REQUIRED
  (`string | null`, key ALWAYS present — signed `/dash/{job}/manifest.mpd` when
  the job published a manifest, null for an mpegts job or pre-S60 jobs) at
  v0.4.4 (S325 fold-in). The local v0.4.0-era mirror in `src/types/playback.ts`
  still asserted the opposite ("deliberately NO dash_url — do not re-add"),
  falsifying the wire. `TranscodeJob`/`TranscodeStatus` now carry
  `dash_url: string | null`; the absence pin in
  `src/types/__tests__/playback.test.ts` is flipped to a presence pin
  (key-present + null-admittance + anti-optional Exact gates + Rendition
  counterweight), typed fixtures model both wire arms, and the stale "no
  dash_url" prose is corrected in AGENTS.md, CLAUDE.md,
  `.claude/rules/api-managers.md`, `.claude/rules/testing.md`,
  `TranscodeManager.ts` and `TranscodeManager.test.ts`. Contracts pin advances
  `#v0.4.5` → `#v0.4.6` (lock resolved-sha
  `97bcda069efa2bba3591f1143a000aec8fefae15`). Verification:
  `tsc --noEmit` green; red-green proven both ways (optionalising the key
  turns the pin RED, removing it turns pin AND fixtures RED); jest baseline
  holds: 80 suites / 1 skipped / 1181 passed.

### Changed — cs41 currency re-pin (PURE provenance regen #28; 402 tuples unchanged; untagged) — 2026-09-12

- **cs#41 currency re-pin cascade (lane cs41).** Vendored
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from
  `@phlix/contracts` master (untagged regen #28 against the current
  phlix-server master tip; purity re-proven before regenerating — the server
  span since the previous pin is one merge confined to the
  parallel-suite junit-merge tooling, two new guard tests and
  changelog/release-journal prose, with an empty diff under the
  route-surface directories, so the stripped route-content digest
  measures equal old-vs-new and only the provenance sha + generatedAt bytes
  move). 402 `[method, path]` tuples unchanged. Gate pins advance in the same
  commit — it-title cite and the full provenance sha — while mobile's own
  client-scan counts (request sites and distinct tuples derived from this
  repo's code) stay exactly as pinned. Mobile carries no md5 pin. Untagged
  wave: the dependency tag pin stays put. Jest baseline holds: 80 suites /
  1 skipped / 1181 passed.

### Changed — cs40 currency re-pin (PURE provenance regen #27; 402 tuples unchanged; untagged) — 2026-09-12

- **cs#40 currency re-pin cascade (lane cs40).** Vendored
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from
  `@phlix/contracts` master (untagged regen #27 against the current
  phlix-server master tip; purity re-proven before regenerating — the server
  span since the previous pin is three merges confined to parallel-harness
  suite-runner plumbing, an ignore-rule tidy and changelog/release-journal
  prose, with an empty diff under the
  route-surface directories, so the stripped route-content digest
  measures equal old-vs-new and only the provenance sha + generatedAt bytes
  move). 402 `[method, path]` tuples unchanged. Gate pins advance in the same
  commit — it-title cite and the full provenance sha — while mobile's own
  client-scan counts (request sites and distinct tuples derived from this
  repo's code) stay exactly as pinned. Mobile carries no md5 pin. Untagged
  wave: the dependency tag pin stays put. Jest baseline holds: 80 suites /
  1 skipped / 1181 passed.

### Changed — cs39 currency re-pin (PURE provenance regen #26; 402 tuples unchanged; untagged) — 2026-09-11

- **cs#39 currency re-pin cascade (lane cs39).** Vendored
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from
  `@phlix/contracts` master (untagged regen #26 against the current
  phlix-server master tip; purity re-proven before regenerating — the server
  span since the previous pin is one packaging-and-installation merge
  confined to the install script, release-process and changelog journals,
  and one third-party clone pin-guard test, with an empty diff under the
  route-surface directories, so the stripped route-content digest
  measures equal old-vs-new and only the provenance sha + generatedAt bytes
  move). 402 `[method, path]` tuples unchanged. Gate pins advance in the same
  commit — it-title cite and the full provenance sha — while mobile's own
  client-scan counts (request sites and distinct tuples derived from this
  repo's code) stay exactly as pinned. Mobile carries no md5 pin. Untagged
  wave: the dependency tag pin stays put. Jest baseline holds: 80 suites /
  1 skipped / 1181 passed.

### Changed — cs38 currency re-pin (PURE provenance regen #25; 402 tuples unchanged; untagged) — 2026-09-11

- **cs#38 currency re-pin cascade (lane cs38).** Vendored
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from
  `@phlix/contracts` master (untagged regen #25 against the current
  phlix-server master tip; purity re-proven before regenerating — the server
  span since the previous pin is two commits confined to CI workflow
  definitions, docker example files, helm chart value files, support test
  files and changelog prose, with an empty diff under the route-surface
  directories, so the stripped route-content digest
  measures equal old-vs-new and only the provenance sha + generatedAt bytes
  move). 402 `[method, path]` tuples unchanged. Gate pins advance in the same
  commit — it-title cite and the full provenance sha — while mobile's own
  client-scan counts (request sites and distinct tuples derived from this
  repo's code) stay exactly as pinned. Mobile carries no md5 pin. Untagged
  wave: the dependency tag pin stays put.

### Changed — cs37 currency re-pin (PURE provenance regen #24; 402 tuples unchanged; untagged) — 2026-09-11

- **cs#37 currency re-pin cascade (lane cs37).** Vendored
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from
  `@phlix/contracts` master (untagged regen #24 against the current
  phlix-server master tip; purity re-proven before regenerating — the server
  route-relevant span is test-and-CI-only, so the stripped route-content digest
  measures equal old-vs-new and only the provenance sha + generatedAt bytes
  move). 402 `[method, path]` tuples unchanged. Gate pins advance in the same
  commit — it-title cite and the full provenance sha — while mobile's own
  client-scan counts (request sites and distinct tuples derived from this
  repo's code) stay exactly as pinned. Mobile carries no md5 pin. Untagged
  wave: the dependency tag pin stays put.

### Changed — cs36 currency re-pin (PURE provenance regen #23; 402 tuples unchanged; untagged) — 2026-09-11

- **cs#36 currency re-pin cascade (lane cs36).** Vendored
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from
  `@phlix/contracts` master (untagged regen #23 against the current
  phlix-server master tip; purity re-proven before regenerating — the server
  route-relevant span is test-only, so the stripped route-content digest
  measures equal old-vs-new and only the provenance sha + generatedAt bytes
  move). 402 `[method, path]` tuples unchanged. Gate pins advance in the same
  commit — it-title cite and the full provenance sha — while mobile's own
  client-scan counts (request sites and distinct tuples derived from this
  repo's code) stay exactly as pinned. Mobile carries no md5 pin. Untagged
  wave: the dependency tag pin stays put.

### Changed — cs35 currency regen (manifest full regen 401 → 402 tuples; untagged) — 2026-09-11

- **cs#35 currency re-pin cascade (lane cs35).** Vendored
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from
  `@phlix/contracts` master (untagged regen against the current phlix-server
  master tip). Genuine full regen, not provenance-only: the server gained one
  WebPortal route, so the manifest moves 401 → 402 `[method, path]` tuples
  (Application source count holds, WebPortal source count rises by one, shared
  overlap unchanged). Gate pins advance in the same commit — it-title cite, full
  provenance sha, and the provenance.total / routes-length tuple-count
  assertions — while mobile's own client-scan counts (request sites and distinct
  tuples derived from this repo's code) stay exactly as pinned because no Mobile
  request site calls the new server route: the manifest simply becomes a
  superset. Mobile carries no md5 pin. Untagged wave: the dependency tag pin
  stays put.

### Prior era snapshot — cs34 currency re-pin (PURE provenance → server 8ba7789c)

### Changed — cs34 currency re-pin (manifest provenance → current server tip; untagged regen #21) — 2026-09-10

- PURE provenance re-pin, zero route bytes: vendored
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from
  `@phlix/contracts` master (untagged regen #21 against the current
  phlix-server master tip; purity re-proven before regenerating — the server
  route-relevant span is empty and both generator-input guard blobs hash
  identically). 401 `[method, path]` tuples unchanged, the provenance-stripped
  route-content md5 and the sorted-tuple fence digest measure equal
  old-vs-new; only serverSha + generatedAt move. Gate pins (it-title cite +
  full provenance sha) advance in the same commit; mobile carries no md5 pin.
  Untagged wave: the dependency tag pin stays put.

### Changed — cs33 currency re-pin (manifest provenance → current server tip; untagged regen #20) — 2026-09-10

- PURE provenance re-pin, zero route bytes: vendored
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from
  `@phlix/contracts` master (untagged regen #20 against the current
  phlix-server master tip; purity re-proven before regenerating — the server
  route-relevant span is empty and both generator-input guard blobs hash
  identically). 401 `[method, path]` tuples unchanged, the provenance-stripped
  route-content md5 and the sorted-tuple fence digest measure equal
  old-vs-new; only serverSha + generatedAt move. Gate pins (it-title cite +
  full provenance sha) advance in the same commit; mobile carries no md5 pin.
  Untagged wave: the dependency tag pin stays put.

### Changed — cs32 currency re-pin (manifest provenance → current server tip; untagged regen #19) — 2026-09-10

- PURE provenance re-pin, zero route bytes: vendored
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from
  `@phlix/contracts` master (untagged regen #19 against the current
  phlix-server master tip; purity re-proven before regenerating — the server
  route-relevant span is empty and both generator-input guard blobs hash
  identically). 401 `[method, path]` tuples unchanged, the provenance-stripped
  route-content md5 measures equal old-vs-new; only serverSha + generatedAt
  move. Gate pins (it-title cite + full provenance sha) advance in the same
  commit; mobile carries no md5 pin. Untagged wave: the dependency tag pin
  stays put.

### Changed — cs31 currency re-pin (manifest provenance → current server tip; untagged regen #18) — 2026-09-10

- PURE provenance re-pin, zero route bytes: vendored
  `src/api/test/server-route-manifest.json` re-vendored byte-identical from
  `@phlix/contracts` master (untagged regen #18 against the current
  phlix-server master tip; purity re-proven before regenerating — the server
  route-relevant span is empty and both generator-input guard blobs hash
  identically). 401 `[method, path]` tuples unchanged, the provenance-stripped
  route-content md5 measures equal old-vs-new; only serverSha + generatedAt
  move. Gate pins (it-title cite + full provenance sha) advance in the same
  commit; mobile carries no md5 pin. Untagged wave: the dependency tag pin
  stays put.

### Changed — cs30 era-2 currency re-pin (manifest provenance → server 5986b61d) — 2026-09-09

- Server moved mid-wave (`32183f5b` → `5986b61d`, S210 #749 — docker boot-gate bounds only,
  route-zero re-proven: Router/Application/guard blobs and Routes/+FastPath/ trees byte-identical).
  Vendored `server-route-manifest.json` re-vendored byte-identical from `@phlix/contracts` master
  `57a8528a` (era-2 regen; full-file md5 `cb53d53f` → `045c0984`, blob identity `dd0cbaca` verified
  against the contracts dist artifact; stripped route-content md5 `508a…` holds — 401 tuples).
  Gate pins advance in the same commit; counts unchanged.

### Changed — cs30 currency re-pin (manifest provenance → server 32183f5b) — 2026-09-09

- cs#30 — route-manifest PURE provenance re-pin to contracts `767146a8` (server `e15d9543` → `32183f5b`; span re-proven route-zero at the contracts leg — S266 #747 + S171 #748, guard tests/`Router.php`/`Routes/`+`FastPath/` blobs/trees identical, `WebPortalRouter.php` comment-only); 401 tuples unchanged, stripped route-content md5 `508a6415` old = new — only provenance moves; gate test-title cite + full serverSha pin `e15d9543` → `32183f5b` follow, vendored copy `git hash-object` = contracts dist blob `9068173e` (blob identity); client coverage pins (171 sites / 19 modules) unchanged, no-md5 posture retained (bytes verified against full-file md5 `cb53d53f`, none pinned).

### Changed — cs29 currency re-pin (manifest provenance → server e15d9543) — 2026-09-09

- cs#29 — route-manifest PURE provenance re-pin to contracts `8697c099` (server `a5cde27e` → `e15d9543`; span re-proven route-zero at the contracts leg — S211 #745 + S114 #746, route-authority blobs/trees identical); 401 tuples unchanged, stripped route-content md5 `508a6415` old = new — only provenance moves; gate test-title cite + full serverSha pin `a5cde27e` → `e15d9543` follow, vendored copy `git hash-object` = contracts dist blob `73b945aa` (blob identity); client coverage pins (171 sites / 19 modules) unchanged, no-md5 posture retained (bytes verified against full-file md5 `27834ef4`, none pinned).

### Changed — cs28 currency re-pin (manifest provenance → server a5cde27e) — 2026-09-09

- cs28 — route-manifest PURE provenance re-pin to contracts `a1ca39d8` (server `afe54c7c` → `a5cde27e`, route-zero); 401 tuples unchanged, stripped route-content md5 `508a6415` old = new — only provenance moves; gate test-title cite + full serverSha pin `afe54c7c` → `a5cde27e` follow, vendored copy `git hash-object` = contracts dist blob `a6048724` (blob identity); client coverage pins (171 sites / 19 modules) unchanged, no-md5 posture retained (bytes verified against full-file md5 `0331a2d8`, none pinned).

### Changed — cs27 currency re-pin (manifest provenance → server afe54c7c) — 2026-09-09

- cs27 — route-manifest PURE provenance re-pin to contracts `28000fa4` (server `afe54c7c`); seven route-zero server merges since `1e14b539` — all 401 tuples byte-identical (stripped route-set md5 `508a6415` old = new), only provenance moves; gate test-title cite + full serverSha pin `1e14b539` → `afe54c7c` follow, vendored copy `git hash-object` = contracts dist blob `81c56ea9` (blob identity); client coverage pins (171 sites / 19 modules) unchanged, no-md5 posture retained (bytes verified against full-file md5 `5c06306c`, none pinned).

### Changed — cs26 currency re-pin (manifest provenance → server 1e14b539) — 2026-09-08

- cs26 — route-manifest currency re-pin to contracts `97c87f27` (server `1e14b539`); NON-pure: 400→401 tuples, exactly one added (`POST /api/v1/admin/updates/check`, from S273), nothing removed — gate serverSha/total/length pins follow, client coverage pins (171 sites / 19 modules) unchanged, no-md5 posture retained.

### Changed — cs25 currency re-pin (manifest provenance → server 2746677e) — 2026-09-08

- cs25 — route-manifest currency re-pin to contracts `e837e31c` (server `2746677e`); 400-tuple SET byte-identical (stripped-md5 `0a4a642c`), gate serverSha pin follows, no-md5 posture retained.

### Changed — cs24 currency re-pin (manifest provenance → server df6aa8e5) — 2026-09-07

- cs24 — route-manifest currency re-pin to contracts `59fd9` (server `df6aa`).

### Changed — cs23 currency re-pin (manifest provenance → server bab33ff2) — 2026-09-06

- cs23 — route-manifest currency re-pin to contracts `bcd27` (server `bab33`).

### Changed — cs22 currency re-pin (manifest provenance → server e4853f0f) — 2026-09-06

- cs22 — route-manifest currency re-pin to contracts `876d0` (server `e485`).

### Changed — cs21 currency re-pin (manifest provenance → server e729d48a) — 2026-09-06

- cs21 — route-manifest currency re-pin to contracts `341fc` (server `e729d`).

### Fixed — S441 relay inbound ms→s conversion at the protocol boundary (finish-S293)

- **Inbound SyncPlay positions no longer land 1000× down the timeline.** S293 moved both SEND
  boundaries to wire milliseconds, but the receive legs kept consuming the raw ms as seconds:
  a host's 42 500 ms seek threw the native player to 42 500 s. The decode now happens ONCE at
  the protocol boundary — new `src/syncplay/wireUnits.ts` `wireMsToSeconds()` applied in
  `SyncPlayService`'s group-state/play/pause/seek handlers, in the optimistic store writes of
  `sendPlay/sendPause/sendSeek` (the store's field is SECONDS), and in
  `SyncPlayManager.mapPlaybackState()` (REST join). `PlayerScreen`'s seek arm and the internal
  clock stay seconds-native with no unit math of their own. Inbound fixtures rewritten
  1000×-sensitive both ways (identity and double-decode each turn five named tests red);
  send-side S293 pins untouched.

### Changed — W34 (cs20retag) currency re-pin (manifest provenance → server f35a5742) — 2026-09-05

- **cs#20 currency leg of the combined re-tag wave.** `src/api/test/server-route-manifest.json`
  re-vendored verbatim from `@phlix/contracts` master `f2e284b3` (regen against server master
  `f35a5742` — the web-ui `@phlix/ui` v0.99.1 re-pin commit: zero PHP, zero route hunks; previous
  provenance `2250def2`/`3a253991`). The 400-tuple SET is byte-identical — only provenance moved.
  The gate's serverSha pin follows to `f35a5742` in `src/api/test/routeManifest.gate.test.ts`
  (it-title + full-sha assertion); this gate keeps its no-md5 posture. All count pins (400/400,
  generator string) and coverage pins untouched. No version or install-pin moves in this repo.

### Changed — W33 (cs19) currency re-pin (manifest provenance → server 3a253991) — 2026-09-05

- **cs#19 currency cascade.** `src/api/test/server-route-manifest.json`
  re-vendored verbatim from `@phlix/contracts` master `2250def2` (regen
  against server master `3a253991`; previous provenance `e74cdc88` — S431
  executable census, one commit, no route hunks). The 400-tuple SET is
  byte-identical — only provenance moved. The gate's serverSha pin follows to
  `3a253991` in `src/api/test/routeManifest.gate.test.ts` (it-title + full-sha
  assertion); this gate keeps its no-md5 posture. All count pins (400/400,
  generator string) and coverage pins untouched. Untagged wave: no install-pin
  or version moves.

### Changed — W31 (cs18) currency re-pin (manifest provenance → server e74cdc88) — 2026-09-05

- **cs#18 currency cascade.** `src/api/test/server-route-manifest.json`
  re-vendored verbatim from `@phlix/contracts` master `51ed6cd3` (regen
  against server master `e74cdc88`; previous provenance `4b620f59`). The
  400-tuple SET is byte-identical — only provenance moved. The gate's
  serverSha pin follows to `e74cdc88` in `src/api/test/routeManifest.gate.test.ts`
  (this gate pins provenance sha, not md5). No coverage-pin move was needed.

### Changed — W29 (cs17) currency re-pin (manifest provenance → server 4b620f59) — 2026-09-04

- **cs#17 currency cascade.** `src/api/test/server-route-manifest.json`
  re-vendored verbatim from `@phlix/contracts` master `55311c68` (regen
  against server master `4b620f59`; previous provenance `888a42b2`). The
  400-tuple SET is byte-identical — only provenance moved. The gate's
  serverSha pin follows to `4b620f59` in `src/api/test/routeManifest.gate.test.ts`
  (this gate pins provenance sha, not md5). No coverage-pin move was needed
  (171 sites / 167 tuples / 19 modules unchanged).

### Changed — W22 currency re-pin (manifest provenance → server 01340633)

- **`src/api/test/server-route-manifest.json`** re-vendored from the merged
  `@phlix/contracts` master export (regen `068d5e86`, shipped untagged): the
  400-tuple SET is byte-identical — only provenance moved (server master is
  one CI-only commit above `8f72faec`). New vendored md5
  `6ea0eac92bfb0632d986b122608b9acc`; the gate's serverSha pin follows to
  `01340633`. No package.json pin move (gate reads the vendored copy); all
  coverage pins (171 sites / 167 tuples / 19 modules incl.
  `RecommendationsScreen.tsx: 1`) stayed green UNTOUCHED. jest 1151 baseline
  preserved.

### Added — S280 client route gate (mobile half)

- **`src/api/test/server-route-manifest.json`** — vendored byte-for-byte from
  `@phlix/contracts` `dist/server-route-manifest.json` (400 `[method, pathTemplate]`
  tuples derived from phlix-server `8f72faec`). No tag is consumed this wave;
  the copy is pinned by provenance sha inside.
- **`src/api/test/routeManifest.gate.test.ts`** — scans every request-issuing
  source and asserts each issued URL is tuple-exact against the vendored
  manifest (exact-segment compare, never substring — no sibling-wildcard
  absorption). Coverage is pinned per module: **171 request sites / 167
  distinct tuples / 19 modules**, hub-addressed + passthrough files excluded
  with enumerated reasons and negative pins. A planted unserved URL was
  demonstrated RED (and reverted to green). Tizen/console gates are the named
  W19 follow-up.

### Fixed — SyncPlay called four routes phlix-server never registered (S280)

- **`src/api/SyncPlayManager.ts`** called `GET|POST /api/v1/syncplay/rooms`,
  `POST /api/v1/syncplay/rooms/{id}/join` and `DELETE /api/v1/syncplay/rooms/{id}/leave`
  — none of which exists. The server's five SyncPlay rails are all under
  `/syncplay/groups` (and `leave` is **POST**, not DELETE). The same
  S264/S276/S279 defect class, now caught (and fixed) in mobile: the responses
  are the server's snake_case `{ groups }` / `{ success, group }` envelopes,
  mapped to the modal's existing view models by a deliberately minimal local
  mapper. No new behaviour shipped — the browse/create/join/leave flow simply
  stops 404ing at the wire. The WebSocket transport URL is unaffected (it is
  not an HTTP-router route; pinned out of the gate by design).

### Fixed — parental-controls creates 400'd on the wire shape (S234)

- **`@phlix/contracts` bumped to `v0.4.4`** (from `v0.4.3`) in `package.json` /
  `package-lock.json` (resolved SHA `981cac4c`, the v0.4.4 tag commit). The
  release declares the snake_case wire shapes (`tag_type`, `start_time`,
  `end_time`, `days_of_week`, `is_active`) and `profileId: string` (CHAR(36)).
- **`ParentalControlsManager`**: `addTag` now posts `{tag, tag_type}` and
  `createSchedule`/`updateSchedule` post `{name, start_time, end_time,
  days_of_week, is_active}` — the previous camelCase bodies (`tagType`,
  `startTime`, …) 400'd against the server. `profileId` is now `string`
  (CHAR(36) UUID) everywhere in the parental-controls surface.
- **`src/types/parental.ts`**: wire keys corrected to snake_case (mirroring
  contracts v0.4.4); GET read paths map the server's `profile_id` emission
  into the local `profileId` shape.
- **`ParentalControlsScreen`**: schedule read/display and the add-tag/create-
  schedule payloads use the snake_case keys; the active profile id now comes
  from `useProfileStore.activeProfileId` (the app's real profile model —
  `user.profileId` never existed on the auth `User` shape).

### Added — in-app stream quality picker (G3)

- **`@phlix/contracts` bumped to `v0.2.0`** (from `v0.1.1`) in `package.json` /
  `package-lock.json`, pulling in the `Rendition` / `RenditionId` /
  `QualitySelection` / `AUTO_QUALITY` types (step B1). Resolved SHA verified
  against `git ls-remote --tags` before landing.
- **New `QualityMenu`** (`src/components/player/QualityMenu.tsx`) — a
  bottom-sheet picker (matches the existing subtitle-picker Modal style/dark
  palette) letting the viewer choose **Auto** (native AVPlayer/ExoPlayer ABR on
  the multi-variant HLS master) or pin a specific resolution rung (that rung's
  own signed `media_v{id}.m3u8`, playable with **zero native code**). All the
  testable logic lives in the new pure helper module
  `src/components/player/quality.ts` (`buildQualityOptions`,
  `resolveQualityUrl`, `seedQualitySelection`, `activeQualityLabel`), which
  consumes the real `Rendition`/`variants` DTO from `@phlix/contracts` directly
  — no locally-reinvented shape (mirrors the `phlix-console-client` G5
  precedent).
- **The picker is gated on transcode playback.** The mobile player tries the
  signed direct-play `stream_url` first; a real, pinnable quality ladder only
  exists once a transcode job resolves (server A7 `variants[]`) — the mobile
  `MarkerManager.getPlaybackInfo` response carries markers only, no ladder. So
  the quality button/menu is **hidden entirely** whenever direct-play succeeds
  or the ladder has fewer than 2 usable options; it appears once a transcode
  fallback resolves ≥2 rungs. `TranscodeManager.prepare()` now surfaces
  `variants: Rendition[]` on its result (`[]` on a legacy/pre-ABR server).
- **`useSettingsStore.defaultQuality` is now genuinely wired.** This setting
  was persisted and user-settable from day one but never *read* by any
  playback code (a true orphan). `PlayerScreen` now seeds the initial pick
  from it via `seedQualitySelection` (falling back to `Auto` when the
  persisted rung isn't in the current job's ladder — the same failure class as
  the `phlix-roku-client` G4 `FindVariantUrl` bug, guarded here by a dedicated
  test) and persists a fresh pick back to it via `setDefaultQuality` whenever
  the viewer changes quality.
- **Fixed: mid-playback quality switches no longer restart from position 0.**
  Picking a different rung/Auto swaps the native `<PhlixPlayerView src>`, and
  AVPlayer/ExoPlayer reload from the `startPosition` prop on a `src` change.
  The initial implementation left `startPosition` bound to the screen's
  mount-time route param, so every switch jumped the viewer back to the
  beginning. Fixed with a live-position mirror: a `currentPositionRef`
  (updated from every `setCurrentTime` source — progress, seek, syncplay) is
  read at the moment of the switch and used to seed a new `playerStartPosition`
  state that actually drives the player prop, so Auto↔pin and pin↔pin switches
  resume near where the viewer left off, on both platforms. Covered by a
  dedicated mutation-tested case in `src/screens/__tests__/PlayerScreen.test.tsx`.
- **New tests**: `src/components/player/__tests__/quality.test.ts` (16 cases,
  the four pure helpers), `QualityMenu.test.tsx`, 3 new cases in
  `src/api/__tests__/TranscodeManager.test.ts` (variants default/from-start/
  from-poll), and a new `src/screens/__tests__/PlayerScreen.test.tsx` (6
  cases) exercising the screen wiring end-to-end via a renderer-free "hook
  host" technique (this repo intentionally has no React Native Testing
  Library / `react-test-renderer` — see `SkipButton.test.tsx`'s note on React
  19 instability under `@react-native/jest-preset`).

### Skipped — native `maxResolution` prop (flagged for a future native step)

A `maxResolution` prop on `PhlixPlayerView` (real ExoPlayer
`TrackSelectionParameters.maxVideoSize` / AVPlayer
`preferredMaximumResolution` track-selection code, on **both** iOS and
Android) was investigated and deliberately **not** added for this step. It is
not a limitation of the JS-side work above — it would be **redundant** with
the variant-URL pin this step ships: playing a rung's own media playlist
already hard-caps the decoded resolution to that rung with zero native
changes. A native cap would only add value on the **Auto/master** path (e.g.
capping the resolution ABR is allowed to pick) and would need genuine
cross-platform native code that is untestable in this CI environment (no
Xcode/Gradle device or simulator build). Flagged as a possible future
native-side enhancement, not a gap in this feature.

### Fixed — SyncPlay positions on the wire are now milliseconds (S293)

- **The SyncPlay send boundaries now convert the player's seconds to the
  wire's milliseconds unit (`phlix-syncplay/SPEC.md:91`).** `PlayerScreen`'s
  `currentTime` is seconds; the wire unit is milliseconds per
  `phlix-syncplay/SPEC.md:91` — Roku was the only client already compliant.
  A new `toSyncPlayPositionMs()` helper converts at each send boundary
  (`sendPlay`/`sendPause` in `handlePlayPause`, `_handlePlay`,
  `_handlePause`), asserted with 1000×-sensitive values and
  mutation-proved. The receive side is untouched: inbound positions are
  consumed exactly as before, and the player's internal seconds state and
  the native player keep seconds. KNOWN LIMIT: `sendSeek` still has no
  production callsite — a host seek is applied locally and never broadcast
  — so no seek-position conversion ships. The server (stores the payload
  raw, unit-agnostic) and Roku (already compliant) are not touched.

### Added — hub-relay pending_command consumer (S298, mobile half)

- **The mobile app now consumes "Alexa, play X" (`pending_command` /
  `play_media` frames) from the hub's SyncPlay relay.** New
  `src/syncplay/hubRelay.ts` opens a real `:8804` socket at
  `ws(s)://<hub>:8804/syncplay/{server_id}` with the **bearer subprotocol
  carrier** (`Sec-WebSocket-Protocol: bearer, <token>` — S237/S355-proven
  against the real hub; the relay refuses query-string tokens by design).
  The open-whenever lifecycle boots the socket whenever hub auth exists —
  NOT gated on a SyncPlay room join — with a capped exponential reconnect
  ladder that re-reads the token on every attempt (relay tokens expire
  hourly). Frames are parsed at the boundary (parse-don't-validate); only
  `pending_command` / `play_media` is consumed, everything else is dropped.
- **`src/hub/RelayTokenProvider.ts`** mints the per-(user, server) client
  relay token over `POST /api/v1/me/servers/{id}/relay-token` (S2a) with the
  hub session JWT, caches it until just before `expires_at`, and returns
  `null` (never a stale credential) on any failure or after sign-out.
- **`src/syncplay/HubRelayConsumer.ts`** wires it at app boot (`App.tsx`):
  hub-auth-gated socket lifecycle + a command router that consumes each
  delivered frame once and navigates the player to the media id — the
  mobile load-a-new-title path (PlayerScreen's itemId-driven load resolves a
  signed stream and auto-plays).
- **`current_media_id` carry-through paired caller.** The wire value was
  already mapped into `SyncPlayGroup` (`?? null` in
  `SyncPlayService.handleGroupState`); `applyPendingPlayMedia` is the caller
  that writes the delivered media id into the live group via the new
  `setCurrentMediaId` store action — the field is produced at the wire
  boundary and consumed here, not dead wiring.
- **Tests** (`src/__tests__/syncplay/hubRelay.test.ts`,
  `HubRelayConsumer.test.ts`, `syncplayStore.test.ts`,
  `src/__tests__/hub/RelayTokenProvider.test.ts`): carrier shape, parse
  boundary, lifecycle/reconnect, router (deliver → navigate → consume,
  once per unique command), store consumer pair, mint/cache/re-mint. Real
  hub proof: handshake OPEN + delivered=1 + control delivered=0 (see the
  lane report). KNOWN LIMIT: no device/emulator on the build box — the
  frame's path through the consumer into the player load is proven at the
  component/store level; pixel playback is unobservable here.

### Fixed — S404 track-shape alignment (local mirror retired)

- **`src/types/playback.ts` re-declared `SubtitleTrack`/`AudioTrack` with a
  required `display_title` — a key phlix-server has NEVER emitted**
  (`StreamTrackShaper` is the wire authority, verified at server `01340633`;
  `display_title`: zero hits in server `src/`). The mirror is retired: the
  file now re-exports the corrected `@phlix/contracts` v0.4.5 playback.ts
  pair verbatim (audio: `id, index, stream_index, codec, language, channels,
  bitrate (always present, nullable), title (nullable), default`; subtitle:
  `id, index, stream_index, language, label, codec, source, hearing_impaired,
  url (nullable)`).
- **`PlayerScreen`'s transcode subtitle rows now carry the full honest wire
  shape** (the old hand-literal held `display_title: s.language`; the display
  string moves to `label` — same value, same rendering; ordinals positional,
  `source: 'transcode'` marks client provenance). Behavior unchanged.
- **`@phlix/contracts` pinned to v0.4.5** (lockfile resolves the tag to the
  merge squash; the vendored route manifest shipped in the bundle stays
  byte-identical, md5 `cca4660dda7876fba840f9d108ad7c18`).
- **Tests rewritten honestly (not deleted)**: the `src/types/__tests__/playback.test.ts`
  track fixtures now pin the nine-key wire shapes plus compile-time ABSENCE
  pins (`display_title`/`title`-on-subtitle must never come back — gated by
  `tsc`, the file's documented executing check); the `usePlayerStore` track
  fixtures carry full wire rows. `tsc --noEmit` clean, eslint clean (2
  pre-existing disable-comment warnings unchanged), jest 76 suites /
  1151 passed + 1 skipped, metro android bundle emitted.
- Out of scope by ruling: the DEAD `audioTrackList`/`subtitleTrackList`
  pickers (setters have zero call sites; components still type against the
  `Stream*` DB mirrors) — wiring is S407.
