<!-- S-mobile-once-31 (review phlix-mobile-once-026): Play Data-Safety /
     App Store privacy-label worksheet. Every row traces to a code cite for
     the four collection sites named in the finding; store-form final answers
     that need store access or the owner's call are marked OPEN and enumerated
     as Q1..Q7 in docs/PRIVACY.md "Open questions (M34)" — never fabricated
     here. Companion: docs/PRIVACY.md (policy source text), docs/signing.md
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
| Play Data-Safety mapping | Credential material the app receives from the user's server. Candidate treatment: "Auth/credential data, stored locally, not shared with third parties"; whether it must be declared as *collected* (received from a server counts as collection under Play's definition) → **OPEN (Q3)**, paired with password handling in Row 2a. |
| Apple label | Not a separate NSPrivacyCollectedDataType entry; covered by the User ID declaration (below) — documented posture, re-verified per release by the signing.md manifest row. |

## Row 2 — Device identity (`src/api/deviceIdentity.ts`)

| Field | Value |
|---|---|
| Data held | One **app-generated v4 UUID** (`AsyncStorage` key `phlix_device_id`), created once per install from the OS CSPRNG (`PhlixRandom` native module; documented Math.random fallback for Jest/pre-native windows only). Plus a FIXED, non-hardware name string: `Phlix Mobile (ios)` / `Phlix Mobile (android)`. |
| Leaves the device | YES — on EVERY API request to the configured server, as `X-Phlix-Device-ID`, `X-Phlix-Device-Name`, `X-Phlix-Device-Type` (built by `buildPhlixHeaders` from `@phlix/contracts` in `src/api/client.ts`), and as `X-Device-Id` on the login device-binding. The Hub lanes send their bearer session material and `X-Server-Id` only (`hubAwareClient.ts` `getHeaders`); the device-header family is exclusive to the configured server API. |
| At rest | AsyncStorage plaintext (app sandbox). NOT a hardware identifier, NOT an advertising ID, NOT derived from device characteristics; survives sign-out (it is per-install), removed by clearing app storage/reinstall. |
| Play Data-Safety mapping | **Device or other IDs** (app-generated ID) — collected, not shared with third parties beyond the user's own server/Hub; used for app functionality (device listing + login binding). Encryption in transit/at rest answers → **OPEN (Q4)**, same caveat as Row 4. |
| Apple label | `NSPrivacyCollectedDataTypeDeviceID` — linked to user, NOT tracking, purpose app-functionality (declared in `PrivacyInfo.xcprivacy`). |

## Row 2a — Account payload (login/register; context for Rows 1 and the labels)

| Field | Value |
|---|---|
| Data held/transmitted | Username; email (register only, `AuthManager.register` → `{username, email, password}`); the login password, sent to authenticate that one request; the JWTs received in return (Row 1). |
| Play Data-Safety mapping | **Email** (from register) and **User IDs** (account name / JWT subject the server hands back) — collected for account functionality, sent only to the user's server. Whether the **Password** type is declared (sent-but-not-stored, hashed at rest server-side) → **OPEN (Q3)**. |
| Apple label | `NSPrivacyCollectedDataTypeEmailAddress` and `NSPrivacyCollectedDataTypeUserID` — linked, not tracking (declared). The password itself is NOT declared — the recorded rationale lives in the signing.md manifest row (S-mobile-once-06): it travels only to the service answering that request and is retained server-side as a one-way hash. |

## Row 3 — `POST_NOTIFICATIONS` (`android/app/src/main/AndroidManifest.xml:11`)

| Field | Value |
|---|---|
| What it is used for | Displaying notifications the app builds **on-device**: download-complete and ongoing playback status (`src/services/NotificationService.ts`, notifee channels `phlix-general` / `phlix-playback`). |
| Data collection | NONE. There is no remote push: zero Firebase/FCM/APNs usage in the app (grep of `src/`), no push token is minted, transmitted, or stored. The permission prompt is deferred to the first download wanting to notify and the Settings toggle (M-MOBILE-72). The declaration is test-pinned by `src/__tests__/androidPermissions.gate.test.ts`. |
| Play Data-Safety mapping | No collected data type. The Play Console *sensitive-permissions* disclosure answers: notifications — used solely for the app's own download/playback status shown on-device. |
| Apple label | Not applicable (iOS does not gate local notifications behind a declared data type). |

## Row 4 — Cleartext lane (`android/app/src/main/AndroidManifest.xml:65`, `usesCleartextTraffic="true"`)

| Field | Value |
|---|---|
| What it is | A transport POLICY, not a data type: Android may open plain `http://` connections to the user-typed server. Retained by explicit documented ruling (2026-12-02 note in the manifest; original grant M-MOBILE-12) because self-hosted servers live at arbitrary private addresses no static domain list enumerates; iOS is narrower (`NSAllowsLocalNetworking` only). |
| Privacy consequence | If a user configures an `http://` server, everything in Rows 1–2a (including the login password) crosses that network unencrypted. |
| Mitigations on disk | Scheme-less input defaults to https (LoginScreen, audit M6); every dial seam (`api/client.ts`, `api/hubAwareClient.ts`, `hub/HubAuthService.ts`, `hub/RelayTokenProvider.ts`, `syncplay/wsEndpoint.ts`, `syncplay/hubRelay.ts`) reports its cleartext verdict into `src/stores/useConnectionSecurityStore.ts`, driving `InsecureConnectionBanner`. |
| Play Data-Safety mapping | Doesn't add a collected type; it conditions the **"data encrypted in transit"** answers for every collected type above → **OPEN (Q4)**: the honest form answer is "encrypted in transit when the user's server is reached over TLS; the app warns in UI whenever a dial is cleartext". Confirm acceptable Play wording with store access. |
| Apple label | No effect on NSPrivacyCollectedDataTypes; ATS posture is in `Info.plist`, not the manifest. |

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
- **Deletion:** export path for store forms → server-admin side is **OPEN
  (Q2/Q5)**; on-device deletion is clearing storage (documented in
  docs/PRIVACY.md).

## Maintenance law

The four rows above must keep tracing to their code cites. Whoever changes
`SecureStorage.ts`, `deviceIdentity.ts`/`client.ts` headers,
`NotificationService.ts`/the manifest permission, or the cleartext lane
updates this worksheet, `docs/PRIVACY.md`, and (for iOS)
`ios/PhlixMobile/PrivacyInfo.xcprivacy` in the same change; the release gate is
the docs/signing.md Release Checklist privacy rows.
