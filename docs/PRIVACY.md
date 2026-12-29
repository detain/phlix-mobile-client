<!-- S-mobile-once-31 (review phlix-mobile-once-026): draft source text for the
     privacy policy + Play Data-Safety record. STATUS: DRAFT — publication and
     the store-listing answers are the M34 owner-only decision (CHANGELOG
     "deferred-items lane" dispositions); every such decision is surfaced as an
     explicit OPEN QUESTION below, never fabricated. Machine-mapped rows live in
     docs/data-safety.md; the release-time duties are the docs/signing.md
     Release Checklist privacy rows. -->

# Phlix Mobile — Privacy Policy (draft source text)

**Status: DRAFT — not yet published.** This document is the authoritative
internal record of what the Phlix Mobile client collects, stores, and transmits.
Publishing it as a store-facing policy (and the store-listing URLs, contact,
and controller identity) is an owner decision — see "Open questions (M34)" at
the bottom. Do not link this file from a store listing until those questions
are answered.

## The short version

Phlix Mobile is a **client for a media server you (or your household) run**.
It has no Phlix-operated backend of its own for your media data: everything
the app sends goes to the **server URL you type in** (the login screen's
server field), and optionally through the **hub-relay domain
`relay.phlix.app`** only when you enable Hub remote access. The one
exception is the build-time fallback host `https://api.phlix.app`, which an
install with a BLANK server field dials in place of a configured server —
disclosed as item 3 of the next section (S-monce-035). The app contains
**no third-party analytics, advertising, or crash-reporting SDKs** — its
dependency list (`package.json`) is React Native, the navigation/storage/
keychain/notification primitives it uses directly, and the `@phlix/*` wire
contracts. Nothing about what you watch leaves your own infrastructure except
through the Hub relay you explicitly opted into.

## What the app stores on this device

| Data | Where | Why |
|---|---|---|
| Access + refresh tokens (JWTs) for your server session, and a separate pair for your Hub session | OS keychain / keystore via `src/services/SecureStorage.ts` | Stay signed in. Never stored in plaintext app storage; the vault refuses iCloud/Android backup and device migration (iOS class `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`; Android app-private storage + `allowBackup="false"`). |
| Which server/hub minted each token pair (hostname / origin URL) | `AsyncStorage` keys written by the same vault module | Integrity pin so a session's tokens are only ever carried back to the origin that issued them. Configuration, not a secret. |
| A device identifier: an app-generated **v4 UUID** (`phlix_device_id`) | `AsyncStorage` (plaintext, app sandbox), created by `src/api/deviceIdentity.ts` from the OS CSPRNG | Labels your sessions/devices in the server admin UI and backs the login device-binding. It is NOT a hardware serial, an advertising ID (AAID), or a fingerprint; it lives only in this install's storage (regenerated if cleared) and is transmitted to your server — never to any third party — as the request header described in the next section. |
| Your typed server URL, app preferences (quality, autoplay, notifications, biometric switch, theme), playback resume positions, download records | `AsyncStorage` / app-private storage | The settings surface works offline and survives relaunch. |
| Biometric gate marker | keychain slot under OS biometric access control (`SecureStorage.enableBiometric`) | When enabled, opening the app requires Face ID / fingerprint before the token vault is readable. The OS never shares the biometric itself with the app. |

The legacy AsyncStorage plaintext token keys (pre-vault builds) are migrated
into the keychain on first read and the plaintext copies deleted; a failed
migration never deletes the only copy.

## What the app sends over the network, and to whom

1. **To your Phlix server (the URL you configured):**
   - Login/register payloads: username, and for registration an email address,
     plus the login password itself (sent to answer that one login; the server
     retains only a one-way hash — see the release-checklist reconciliation
     note in `docs/signing.md`).
   - On every API request: the `Authorization` bearer token plus the device
     headers `X-Phlix-Device-ID`, `X-Phlix-Device-Name` (a fixed string like
     "Phlix Mobile (android)" — not your device's marketing name), and
     `X-Phlix-Device-Type`.
   - Playback interactions: positions, watch history, favorites, playlists,
     SyncPlay group state — what your server's API accepts. This is the
     "Product Interaction" data Apple's manifest declares (see
     `ios/PhlixMobile/PrivacyInfo.xcprivacy`).
   - Downloads stream media from your server into app-private storage; they
     are yours to delete in the Downloads screen.
2. **To the Hub relay (`relay.phlix.app`) — only if you sign in to a Phlix Hub
   and enable remote access:** the Hub's own JWT pair and relay commands so the
   Hub can route your remote sessions to your server. The relay domain is a
   supply-chain pin re-verified at every release (`docs/signing.md`).
3. **To the build-time fallback host (`https://api.phlix.app`) — only when you
   leave the server field blank:** this is the project's designated hosted
   demo/reviewer server (S-monce-035; README §Reviewer access), not a
   telemetry endpoint. Whatever the app would send to a configured server
   (item 1) goes to it instead, under the same retention rules as any other
   server instance. Its operational status is re-proven at every release by
   the `docs/signing.md` Release Checklist hosted-demo row.
4. **Nowhere else.** No analytics beacons, no ad IDs, no crash uploads, no
   telemetry endpoints in the code or the dependency graph.

## Transport security (honest statement)

- The app **prefers TLS**: scheme-less server input defaults to `https`, and
  every request seam reports its resolved URL's cleartext verdict into the
  connection-security ledger (`src/stores/useConnectionSecurityStore.ts`),
  which drives the `InsecureConnectionBanner` warning you see when a dial is
  plaintext.
- **Android:** the app retains the `usesCleartextTraffic="true"` manifest
  grant **by documented decision** (ruling 2026-12-02 in
  `android/app/src/main/AndroidManifest.xml`) because the app dials
  user-typed self-hosted servers at arbitrary private addresses that no static
  domain list can enumerate. If you point the app at an `http://` address,
  that traffic — including your password at login — travels unencrypted on
  your local network, and the app will have warned you in-app.
- **iOS:** narrower by platform design — App Transport Security with
  `NSAllowsLocalNetworking` only (`ios/PhlixMobile/Info.plist`), so
  non-local cleartext is refused at the OS layer.

## Permissions the app asks for

- `INTERNET`, `ACCESS_NETWORK_STATE` (Android): to reach your server.
- `POST_NOTIFICATIONS` (Android 13+): **only to display notifications the app
  generates on this device** — download-complete and playback status
  (`src/services/NotificationService.ts`). There is no push channel: no
  Firebase/FCM/APNs registration, no push token is minted or sent anywhere.
  The prompt is deferred to the first download that wants to notify and the
  Settings toggle — never at cold launch.
- iOS local-network permission (`NSLocalNetworkUsageDescription`): to reach a
  server on your LAN.
- The app never requests contacts, camera, microphone, photos, or location.
  The media permissions the RN template shipped are retired and
  permission-absence is test-pinned (`src/__tests__/androidPermissions.gate.test.ts`).

## Retention and deletion

- **On the device:** clearing the app's storage (Android "Clear storage", or
  reinstall) removes the device UUID, settings, resume positions, and download
  records; signing out wipes the token vault (both server and Hub slots and
  their minting pins). Data written to your server (history, favorites) is
  under **your server's** administration, like every other file on it.
- **On your server/Hub:** retention is controlled by whoever runs that
  instance (self-hosted admin), not by this client and not by the Phlix
  project unless you also host on infrastructure they run. See open question
  Q5.
- **Account deletion (S-monce-004, finding mobile-once-003):** the app
  carries a "Delete account" surface (Settings → Account) that runs the
  full member-scope erasure the API serves today — watch history, avatar,
  favorites and their ratings, passkeys, profiles, collections, and every
  other signed-in session. The account RECORD itself cannot be deleted from
  the app because the server exposes no member-scope DELETE for it (the
  only user-delete is admin-gated); the surface discloses that in plain
  words and names the admin path that finishes the job. When the estate
  ships the re-auth-gated endpoint, this screen gains the final leg. Store
  submission (Apple 5.1.1(v), Play's account-deletion policy) stays blocked
  until that lands.

## Children / responsible use

Phlix servers can host restricted catalogs and carry parental controls; the
client shows what its configured server exposes. Store age-rating declarations
are an open question (Q6), not a claim made here.

## Open questions (M34 — owner-only decisions, surfaced not fabricated)

- **Q1 — publication:** Is this text published verbatim (and where — a URL on
  the project site? per-instance pages on user servers?) and what canonical
  `PRIVACY_POLICY_URL` goes into the Play Console and App Store Connect
  listings?
- **Q2 — data controller / contact:** Who is named as the privacy contact and
  data controller for store forms, given there is no company entity behind the
  app and each server instance is administered independently?
- **Q3 — Play Data-Safety form:** The final form selections for the vault
  credentials and the login password (collection yes/no; the "Passwords" and
  "Device or other IDs" categories) are per-row `OPEN` calls in
  `docs/data-safety.md` and must be made with store access, since the
  candidate readings are defensible both ways (see rows 1 and 2 there).
- **Q4 — in-transit/at-rest encryption answers:** Play asks per data type;
  the honest answer is conditional on the user's server (see Transport
  security) — confirm the wording the form accepts for "encrypted in transit"
  where a LAN `http://` dial is possible by design.
- **Q5 — retention commitments:** Does the project publish any retention
  statement for `relay.phlix.app` hub-relay traffic (it proxies commands
  carrying session material), or does each Hub admin own that disclosure?
- **Q6 — age rating / children:** Play's target-audience and families
  declarations for an app whose catalog is operator-defined.
- **Q7 — RESOLVED by disclosure (S-monce-035, 2026-12-28):** the
  `https://api.phlix.app` build-time fallback in `src/api/client.ts`'s
  base-URL resolution is the designated hosted demo/reviewer server (README
  §Reviewer access), and the policy now discloses it as such in "What the
  app sends over the network" item 3. The residual half of the question —
  whether the host is actually operated — is no longer an open drafting
  question but a release-gating fact: the `docs/signing.md` Release
  Checklist hosted-demo row must tick (host live, seeded library, reviewer
  credentials current, clean-install login proven) before any store
  submission. Honest state at resolution: the domain did not resolve on
  2026-12-28, so the row stands UNtickable until owner infra stands the
  demo up; the default may then stay, or move, by the same checklist.

## Maintenance

The mapping that must not drift is mechanical: `docs/data-safety.md` (worksheet
rows → the four cited collection sites) and this document are re-checked at
every release by the `docs/signing.md` Release Checklist privacy rows, and the
iOS collected-data labels are reconciled with
`ios/PhlixMobile/PrivacyInfo.xcprivacy` by the checklist's manifest row
(S-mobile-once-06). Whoever changes `SecureStorage.ts`,
`deviceIdentity.ts`, the notification surface, or the cleartext lane updates
these two files in the same change.
