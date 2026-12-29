<!-- S-mobile-once-31 (review phlix-mobile-once-026): source text for the
     privacy policy + Play Data-Safety record. STATUS: PUBLISHED — the M34
     owner-only decisions (CHANGELOG "deferred-items lane" dispositions) were
     RATIFIED by the owner on 2026-12-29 (owner ruling S-monce-036) as
     recommended and are recorded, dated, as the ANSWERED Q1–Q6 entries below;
     nothing here goes beyond that ratified text. Machine-mapped rows live in
     docs/data-safety.md; the release-time duties are the docs/signing.md
     Release Checklist privacy rows. -->

# Phlix Mobile — Privacy Policy

**Status: PUBLISHED — owner-ratified 2026-12-29.** This document is the
authoritative record of what the Phlix Mobile client collects, stores, and
transmits, and the canonical source text of the published privacy policy. The
six publication decisions that gated it (Q1–Q6) were answered by the owner on
2026-12-29, as recommended, and are recorded dated under "Owner decisions
(M34)" at the bottom. The canonical policy URL is
**`https://detain.github.io/phlix-mobile-client/privacy/`** (Q1) — a page
generated from this file and never hand-edited, and the same string in both
store consoles. Standing that page up (and the store-console filings) are
owner acts the `docs/signing.md` privacy rows keep as release duties; this
file records the decisions, not the deployment.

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

## Who is the controller (ratified Q2 — owner, 2026-12-29)

Phlix Mobile is distributed by an individual maintainer; there is no company or
other legal entity behind the app. For the app itself, the maintainer is the
data controller and the privacy contact — **Joe Huss, detain@interserver.net**.
The app operates no backend of its own: the data it transmits goes to the Phlix
server you (or your household) configure, and, only if you enable it, to the
Phlix Hub you sign in to. **For any data held on a Phlix server or a Phlix Hub
instance, the controller is whoever operates that instance** — for a self-hosted
server or Hub, that is you or whoever gave you access, not the app's maintainer.
Requests about data on the maintainer-operated Hub (if and while the project
operates one) go to the same contact.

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
- **Store answer (ratified Q4 — owner, 2026-12-29):** "encrypted in transit"
  is answered **No** per data type for every type that travels to a
  user-configured server (password, email, user IDs, device ID, product
  interaction), because the Android cleartext grant above is global, and the
  qualified sentence — the honest, complete claim — goes in the form's
  explanation field and stands here:

  > Phlix Mobile uses HTTPS by default: a server address typed without a
  > scheme is dialed over `https`. If you point the app at an `http://`
  > address, that traffic — including your login password — crosses your
  > network unencrypted, and the app warns you on screen for every such
  > connection. On iOS the operating system additionally refuses non-local
  > plaintext. On Android the app permits plaintext by design, because
  > self-hosted servers live at private addresses no fixed domain list can
  > enumerate.

  For the vault credentials alone, transit can be answered **Yes with the same
  caveat**, since they are only ever carried back to their minting origin — but
  the origin's scheme is the user's choice, so the caveat is not optional.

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
  project unless you also host on infrastructure they run. The ratified
  split is below (Q5, owner, 2026-12-29).
- **Hub-relay retention and deletion (ratified Q5 — owner, 2026-12-29).**
  - **The Hub relay.** The relay lane carries only what a remote play command
    needs: a short-lived bearer token and, inbound, a `pending_command` frame
    naming the server, the media item, its title, a dispatch timestamp and the
    command's origin (`src/syncplay/hubRelay.ts:88-101`). It carries no
    playback history, no ratings, and no media bytes. Relay tokens are minted
    per (user, server) and expire — one hour by default
    (`src/hub/RelayTokenProvider.ts:15-17`, `:264-281`); the client refuses to
    act on a command older than 15 minutes (`src/syncplay/hubRelay.ts:200`).
  - **Where the project operates the Hub**, session records are pruned on the
    shipped defaults: closed relay-session rows after a keep-90-day window
    (`phlix-hub/src/Hub/RelaySessionManager.php:106`,
    `phlix-hub/config/server.php:194`) and minted relay tokens once expired
    past a day or revoked. That window is an operator knob
    (`HUB_RELAY_SESSION_RETENTION_DAYS`), so a deployment can shorten it; it
    cannot be silently lengthened past the shipped clamp.
  - **Where anyone else operates a Hub**, that operator's own setting is the
    retention policy and that operator is the controller — the app cannot
    speak for it, and this policy does not.
  - **Deletion.** The app's Delete-account surface runs the full member-scope
    erasure the API serves today — history, avatar, favorites and their
    ratings, passkeys, profiles, collections, and every other session
    (`src/utils/accountErasure.ts:46-54`) — and says plainly that the account
    *record* is deleted by the server administrator, because no member-scope
    DELETE endpoint exists yet (`src/utils/accountErasure.ts:11-18`,
    `src/screens/DeleteAccountScreen.tsx:13-22`). Deletion from a Hub the
    project operates is honored by the Q2 contact.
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
client shows what its configured server exposes.

**Ratified audience (Q6 — owner, 2026-12-29):** the app is **not directed at
children**. Both stores are answered adults / 13+, not primarily children, with
no Designed-for-Families opt-in, and the content question answered as *content
is supplied by the operator of the media server the user connects to, and is
not curated or rated by the app developer*. The listing carries one sentence:

> "Phlix Mobile is for people who run a Phlix media server, or who have been
> given access to one. What a server contains is decided by whoever runs it;
> parental controls and profile restrictions are enforced by the server and
> shown as the server exposes them."

## Owner decisions (M34 — Q1–Q6 ANSWERED by the owner 2026-12-29; Q7 resolved by disclosure)

- **Q1 — publication: ANSWERED (owner, 2026-12-29).** This text is published
  verbatim as the single canonical policy at a stable, version-free URL on the
  project's GitHub Pages site:
  **`https://detain.github.io/phlix-mobile-client/privacy/`**. The published
  page is generated from this file and never hand-edited, so the repo stays
  the source of truth. That exact string goes into **both** the Play Console
  `PRIVACY_POLICY_URL` field and App Store Connect's privacy-policy URL — one
  URL, two consoles. No per-instance policy pages are published from user
  servers: the client's data handling is identical for every server, and
  per-instance pages would fork the text with no fork control.
- **Q2 — data controller / contact: ANSWERED (owner, 2026-12-29).** Split
  controller, published verbatim as the "Who is the controller" section above
  and mirrored into both consoles: Joe Huss / detain@interserver.net is the
  data controller and privacy contact for the app itself, and each server/Hub
  operator is the controller for the data on their instance.
- **Q3 — Play Data-Safety form: ANSWERED (owner, 2026-12-29).** Over-declare,
  and keep the sharing answer clean: the login **password** is declared
  collected (category *Personal info → Passwords*) and never stored; the vault
  **JWTs** are declared collected, encrypted at rest **Yes** (OS
  keystore/keychain), not shared; the app-generated device **UUID** is
  declared collected, not shared, purpose app functionality. Email / User IDs
  / Product Interaction are collected and sent only to the user's own server,
  matching the four shipped Apple labels. The reconciled worksheet rows are
  `docs/data-safety.md` Rows 1, 2 and 2a.
- **Q4 — in-transit/at-rest encryption answers: ANSWERED (owner, 2026-12-29).**
  **No** per data type for server-bound types, with the qualified sentence
  recorded under "Transport security" above; the vault credentials may be
  answered Yes with the same caveat.
- **Q5 — retention commitments: ANSWERED (owner, 2026-12-29).** Both, split by
  who operates what, published as the Hub-relay block under "Retention and
  deletion" above: where the project operates the Hub, records are pruned on
  the shipped defaults; where anyone else operates a Hub, that operator owns
  the policy; deletion is device-local until a member-scope DELETE ships.
- **Q6 — age rating / children: ANSWERED (owner, 2026-12-29).** Not
  child-directed: adults / 13+ in both stores, no Families program, content
  operator-supplied — the one listing sentence is recorded under "Children /
  responsible use" above.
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
