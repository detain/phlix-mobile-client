<!-- S-mobile-once-31 (review phlix-mobile-once-026): Play Data-Safety /
     App Store privacy-label worksheet. Every row traces to a code cite for
     the four collection sites named in the finding; the owner-call answers
     that were marked OPEN are RATIFIED (owner ruling S-monce-036,
     2026-12-29) and closed in place below, enumerated as Q1..Q7 in
     docs/PRIVACY.md "Owner decisions (M34)" — never fabricated here. The
     literal Console control labels still need store access to file; that is
     the owner-only act, not a worksheet OPEN marker. Companion:
     docs/PRIVACY.md (policy source text), docs/signing.md
     (Release Checklist rows that re-run this worksheet per release). -->

# Play Data-Safety worksheet (working record)

Scope: the four collection sites cited by finding phlix-mobile-once-026, plus
the transport lane the finding names. "Apple label" columns point at the
shipped `ios/PhlixMobile/PrivacyInfo.xcprivacy` declarations, which the release
checklist's manifest row (S-mobile-once-06) reconciles against App Store
Connect. Play form areas are category-level; the exact per-type checkbox
subtree is selected with store access (Q3).

## Row 1 — Token vault (`src/services/SecureStorage.ts`)

| Field | Value |
|---|---|
| Data held | Server access + refresh JWTs, Hub access + refresh JWTs (separate keychain slots), and non-secret minting-origin pins (`phlix.access_issued_host` / `_origin`, `phlix.hub_issued_host` in AsyncStorage); biometric-gate marker slot. |
| When created | Login / register / passkey ceremony / refresh — the server mints them and the app RECEIVES them; store writes serialize so a wipe can never orphan a fresh pair (`afterVaultWrite` chain). |
| Leaves the device | Bearer tokens are transmitted back ONLY to the origin that minted them (`Authorization` header; the SyncPlay direct lane refuses any other host — the pin exists to enforce that). Not sent to any third party; no analytics/SDK sees them. |
| At rest | OS keychain/keystore, iOS class `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (no iCloud backup, no device migration); Android app-private + `allowBackup="false"` (manifest). Legacy pre-vault plaintext AsyncStorage keys migrated (read → secure-write → delete) with a never-orphan order. |
| Wipe | `clearTokens()` / `clearHubTokens()` on sign-out remove both slots + pins. |
| Play Data-Safety mapping | Credential material the app receives from the user's server. **CLOSED (Q3) — owner ruling S-monce-036, 2026-12-29:** declared **collected: Yes** (over-declaration; received from a server counts as collection under Play's definition), category *Passwords*/credential type, encrypted at rest **Yes — OS keystore/keychain**, shared with third parties **No**. Paired with password handling in Row 2a. |
| Apple label | Not a separate NSPrivacyCollectedDataType entry; covered by the User ID declaration (below) — documented posture, re-verified per release by the signing.md manifest row. |

## Row 2 — Device identity (`src/api/deviceIdentity.ts`)

| Field | Value |
|---|---|
| Data held | One **app-generated v4 UUID** (`AsyncStorage` key `phlix_device_id`), created once per install from the OS CSPRNG (`PhlixRandom` native module; documented Math.random fallback for Jest/pre-native windows only). Plus a FIXED, non-hardware name string: `Phlix Mobile (ios)` / `Phlix Mobile (android)`. |
| Leaves the device | YES — on EVERY API request to the configured server, as `X-Phlix-Device-ID`, `X-Phlix-Device-Name`, `X-Phlix-Device-Type` (built by `buildPhlixHeaders` from `@phlix/contracts` in `src/api/client.ts`), and as `X-Device-Id` on the login device-binding. The Hub lanes send their bearer session material and `X-Server-Id` only (`hubAwareClient.ts` `getHeaders`); the device-header family is exclusive to the configured server API. |
| At rest | AsyncStorage plaintext (app sandbox). NOT a hardware identifier, NOT an advertising ID, NOT derived from device characteristics; survives sign-out (it is per-install), removed by clearing app storage/reinstall. |
| Play Data-Safety mapping | **Device or other IDs** (app-generated ID) — collected, not shared with third parties beyond the user's own server/Hub; used for app functionality (device listing + login binding). Encryption in transit/at rest answers → **CLOSED (Q4) — owner ruling S-monce-036, 2026-12-29:** in transit **No** (the Android cleartext grant is global; the qualified sentence is ratified in docs/PRIVACY.md "Transport security"), same caveat as Row 4. |
| Apple label | `NSPrivacyCollectedDataTypeDeviceID` — linked to user, NOT tracking, purpose app-functionality (declared in `PrivacyInfo.xcprivacy`). |

## Row 2a — Account payload (login/register; context for Rows 1 and the labels)

| Field | Value |
|---|---|
| Data held/transmitted | Username; email (register only, `AuthManager.register` → `{username, email, password}`); the login password, sent to authenticate that one request; the JWTs received in return (Row 1). |
| Play Data-Safety mapping | **Email** (from register) and **User IDs** (account name / JWT subject the server hands back) — collected for account functionality, sent only to the user's server. **Password** type → **CLOSED (Q3) — owner ruling S-monce-036, 2026-12-29:** declared **collected: Yes** (category *Personal info → Passwords*), stored/encrypted at rest **No — the app never stores it**, shared **No** (it goes only to the server answering that login); transit carries the conditional Q4 answer. |
| Apple label | `NSPrivacyCollectedDataTypeEmailAddress` and `NSPrivacyCollectedDataTypeUserID` — linked, not tracking (declared). The password itself is NOT declared — the recorded rationale lives in the signing.md manifest row (S-mobile-once-06): it travels only to the service answering that request and is retained server-side as a one-way hash. |

## Row 3 — `POST_NOTIFICATIONS` (`android.permission.POST_NOTIFICATIONS` `<uses-permission>` in `android/app/src/main/AndroidManifest.xml`)

| Field | Value |
|---|---|
| What it is used for | Displaying notifications the app builds **on-device**: download-complete and ongoing playback status (`src/services/NotificationService.ts`, notifee channels `phlix-general` / `phlix-playback`). |
| Data collection | NONE. There is no remote push: zero Firebase/FCM/APNs usage in the app (grep of `src/`), no push token is minted, transmitted, or stored. The permission prompt is deferred to the first download wanting to notify and the Settings toggle (M-MOBILE-72). The declaration is test-pinned by `src/__tests__/androidPermissions.gate.test.ts`. |
| Play Data-Safety mapping | No collected data type. The Play Console *sensitive-permissions* disclosure answers: notifications — used solely for the app's own download/playback status shown on-device. |
| Apple label | Not applicable (iOS does not gate local notifications behind a declared data type). |

## Row 4 — Cleartext lane (`android:usesCleartextTraffic="true"` on the `<application>` element of `android/app/src/main/AndroidManifest.xml`)

| Field | Value |
|---|---|
| What it is | A transport POLICY, not a data type: Android may open plain `http://` connections to the user-typed server. Retained by explicit documented ruling (2026-12-02 note in the manifest; original grant M-MOBILE-12) because self-hosted servers live at arbitrary private addresses no static domain list enumerates; iOS is narrower (`NSAllowsLocalNetworking` only). |
| Privacy consequence | If a user configures an `http://` server, everything in Rows 1–2a (including the login password) crosses that network unencrypted. |
| Mitigations on disk | Scheme-less input defaults to https (LoginScreen, audit M6); every dial seam (`api/client.ts`, `api/hubAwareClient.ts`, `hub/HubAuthService.ts`, `hub/RelayTokenProvider.ts`, `syncplay/wsEndpoint.ts`, `syncplay/hubRelay.ts`) reports its cleartext verdict into `src/stores/useConnectionSecurityStore.ts`, driving `InsecureConnectionBanner`. |
| Play Data-Safety mapping | Doesn't add a collected type; it conditions the **"data encrypted in transit"** answers for every collected type above → **CLOSED (Q4) — owner ruling S-monce-036, 2026-12-29:** the ratified form answer is **No** per type for server-bound data, with the qualified sentence (HTTPS by default, scheme-less input dialed over https, in-app warning on every cleartext dial, iOS refuses non-local plaintext, Android permits plaintext by design) filed in the explanation field and published verbatim in docs/PRIVACY.md "Transport security". The vault credentials alone may be answered Yes with the same caveat. |
| Apple label | No effect on NSPrivacyCollectedDataTypes; ATS posture is in `Info.plist`, not the manifest. |

## Row 5 — Foreground service: `FOREGROUND_SERVICE_DATA_SYNC`, type `dataSync`<!-- S-monce-037 (finding mobile-once-038) -->

| Field | Value |
|---|---|
| What it is | An Android 14+ (targetSdk 36) foreground-service TYPE permission — a declaration, not a collected data type. The platform refuses the foreground transition unless the type is granted both as a permission and on the service component that calls `startForeground()`. The app declares exactly one FGS type. |
| Permission cite | `android/app/src/main/AndroidManifest.xml:24` — `android.permission.FOREGROUND_SERVICE_DATA_SYNC` (S-native-13 / phlix-mobile-native-012). It is the only `FOREGROUND_SERVICE*` permission in any committed manifest (grep-verified: one hit in `android/app/src/main/AndroidManifest.xml`, no other source-set manifest carries it) — no location, camera, microphone, media-projection or health FGS. |
| Service cite (the merge) | The app registers NO service class of its own: the only foreground service is WorkManager's `androidx.work.impl.foreground.SystemForegroundService`, whose class entry arrives through the androidx.work library's manifest merge. `android/app/src/main/AndroidManifest.xml:123-126` adds `android:foregroundServiceType="dataSync"` to that same library entry via a `tools:node="merge"` element — the documented WorkManager recipe, no re-registration, no merger collision. The merged manifest under the app's build intermediates (the single `SystemForegroundService` entry carrying the type attribute) is the acceptance evidence. |
| Purpose (the Play justification) | User-initiated resumable downloads, nothing else: the download lane enqueues through `WorkManager.enqueueUniqueWork` (`android/app/src/main/java/com/phlixmobile/download/PhlixDownloaderModule.kt:111`, unique-per-taskId series, `ExistingWorkPolicy.REPLACE`) and `PhlixDownloadWorker` promotes the running download to foreground with `setForegroundAsync(buildForegroundInfo())` (`PhlixDownloadWorker.kt:228`) so it survives backgrounding. The promotion is bounded at 2 s (`FOREGROUND_PROMOTION_TIMEOUT_SECONDS = 2L`, `PhlixDownloadWorker.kt:117`, fs-pinned by `src/__tests__/sMnative033ForegroundBound.gate.test.ts`) and fail-soft — on refusal the download simply proceeds without the FGS (`PhlixDownloadWorker.kt:236`). The `getForegroundInfo()` override (`PhlixDownloadWorker.kt:255`) re-presents the identical ongoing frame on the SystemForegroundService restore path. |
| Notification | The FGS frame is built on-device on the app's own `phlix-downloads` channel (`PhlixDownloadWorker.kt:111`, stable `NOTIFICATION_ID` 513 at `:110`, LOW importance, ongoing) — no data leaves the device through it and no third party sees it. |
| Play Data-Safety mapping | No collected data type. This is a **foreground-services / sensitive-permissions disclosure** item: the honest Console answer is type `dataSync`, purpose = the resumable-download lane recorded above. |
| Console state | **NOT VERIFIABLE FROM THIS REPO.** Google Play's foreground-services policy requires the type and justification to be declared in the Play Console per release; whether that Console-side declaration exists for the live listing cannot be read from the checkout. The FGS row of the docs/signing.md Release Checklist is the tick that reconciles Console state with this record; until a human with Console access ticks it, the Console declaration is OPEN — never assumed filed here. |
| Apple label | Not applicable — the FGS type declaration is a Google Play instrument with no App Store analogue; nothing here adds an `NSPrivacyCollectedDataType` entry. |

## Cross-row summary for the forms

- **Collected and shared with the user's own infrastructure:** email, user
  IDs, device ID (app-generated), product interaction (playback positions/
  history — the API rails; Apple label `NSPrivacyCollectedDataTypeProductInteraction`,
  linked, not tracking).
- **Collected and kept on-device:** the token vault (Row 1, keychain; form
  treatment OPEN per Q3).
- **Not collected:** location, contacts, calendar, photos, camera,
  microphone, messages, call logs, hardware identifiers, advertising IDs.
  No third-party analytics/ads/crash SDKs exist in `package.json`.
- **Tracking:** none — `NSPrivacyTracking` is `false` and the tracking-domain
  array is empty in `PrivacyInfo.xcprivacy`; nothing is matched to third-party
  identifiers for ads.
- **Deletion:** export path for store forms → server-admin side is **CLOSED
  (Q2/Q5) — owner ruling S-monce-036, 2026-12-29:** split controller — Joe
  Huss / detain@interserver.net for the app + contact, each server/Hub
  operator for data on their instance; the project-Hub retention/deletion
  block is ratified in docs/PRIVACY.md "Retention and deletion". On-device
  deletion is clearing storage (documented in docs/PRIVACY.md).

## Maintenance law

The rows above must keep tracing to their code cites. Whoever changes
`SecureStorage.ts`, `deviceIdentity.ts`/`client.ts` headers,
`NotificationService.ts`/the manifest permission, the cleartext lane, or the
foreground-service lane (Row 5: the `FOREGROUND_SERVICE_DATA_SYNC` permission,
the `SystemForegroundService` merge entry, or the `PhlixDownloadWorker`/
`PhlixDownloaderModule` promotion path) updates this worksheet,
`docs/PRIVACY.md`, and (for iOS) `ios/PhlixMobile/PrivacyInfo.xcprivacy` in the
same change; the release gate is the docs/signing.md Release Checklist privacy
rows.
