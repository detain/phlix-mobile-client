# Device-verification register

Opened by finding **mobile-data-016** (step `phlix-mobile-client__data::S-mdata-036`).

## What this file is

The standing list of claims this repo makes about **real-device behavior that CI
cannot exercise**. Every row here is a promise the Jest suite cannot keep on its
own: `jest.setup.js` mocks the native modules and the suites run on node, so a
green lane certifies the JavaScript law **and the behavior of the mock** — never
what OkHttp or NSURLSession actually do with a request. Where a feature's happy
path depends on a platform fact, that fact gets a row in this register instead of
a confident sentence in a docblock.

A row is **OWED** until each of its arms carries a dated result from hardware,
and **CLOSED** only then. A failing arm does not become a footnote: the row
records what the client does about it, because a fail-safe that refuses loudly is
a degraded feature, while a fail-safe that quietly plays a junk URL is a bug.

## How to fill an arm in

| Field | What to record |
|-------|----------------|
| Date | the day the arm ran |
| Device / OS | model and OS version (e.g. `Pixel 8 / Android 15`, `iPhone 14 / iOS 18.2`) |
| Build | the git sha of the app on the device, or `v<version>` if it came from a release |
| Observed | exactly what the client saw — for DV-001, the status the probe finished on and whether a readable `Location` arrived |
| Verdict | `MATCHES` (the client's assumption holds) or `DOES NOT` (the row's failure path is the shipped behavior) |

Write results into the arm's row; never rewrite the claim under test to match
what turned up. A `DOES NOT` verdict is the trigger to open a review finding —
this register is the evidence, not the cure. New rows follow DV-001's shape: the
claim, why CI cannot certify it, what each outcome means, one arm per
platform-and-condition pair the claim can fail differently on.

## Register

### DV-001 — `fetch(redirect: 'manual')` on the Live TV stream probe — STATUS: OWED

- **Finding cured:** mobile-data-016 · **Step:** `phlix-mobile-client__data::S-mdata-036`
- **The claim under test:** `probeStreamEndpoint()` in `src/api/LiveTvManager.ts`
  dials the admin-Bearer-gated stream endpoint with
  `fetch(url, { redirect: 'manual' })` and reads
  `response.headers.get('location')` to recover the tuner URL the server 302s to.
  The claim is that React Native's fetch — the whatwg polyfill over **OkHttp**
  (Android) and **NSURLSession** (iOS) — honors a *per-request*
  `redirect: 'manual'` on **both** platforms, leaving the 302 unfollowed with
  its `Location` header readable.
- **Why CI cannot certify it:** `src/api/__tests__/LiveTvManager.test.ts`
  replaces `global.fetch` with a double whose `reply()` answers `302` plus a
  `Location` on request. Every leg of that block therefore proves the manager's
  **handling of the reply it is handed**; the reply itself is the mock's. The
  block says so at its own head, and the register row is where the owed half
  lives. Nothing in this estate can execute the real redirect stack from a node
  process.
- **What each outcome means:**
  - **The probe sees the 302 and a readable `Location`** → the resolve lane
    works as designed: the header is sanitized by `toPlayableStreamUrl()`
    (scheme-allow-listed, joined through `absolutizeApiPath`) and only that
    absolute http(s) URL reaches the native player.
  - **The engine auto-follows the redirect** → the probe finishes on the
    followed response with an empty header set, so `location` is null and
    `getChannelStreamUrl()` throws `… carried no readable redirect …`. That is
    **not** a degraded path: **the feature is dead** on that platform — every
    play attempt of every channel lands on the same throw. An auto-followed GET
    makes the server do real stream work on each attempt too, so the failure is
    not even free.
  - **The engine follows into a cleartext LAN tuner that the OS then blocks** →
    the attempt can surface as a transport failure instead, which the client
    names `could not be reached (network or stall)`.
- **The arms** — the claim is per platform **and** per tuner-host scheme:
  Android's cleartext policy and iOS's App Transport Security can each turn a
  redirect the other platform follows, so two arms would hide a scheme-specific
  failure. Four arms, all OWED.

| Arm | Platform / engine | Tuner host | Expected if the claim holds | Result | Verdict |
|-----|-------------------|------------|-----------------------------|--------|---------|
| DV-001-A | Android / OkHttp | `http://` LAN tuner | 302 stays unfollowed, `Location` readable; the sanitized `http://` tuner URL reaches the player | _OWED_ | _OWED_ |
| DV-001-B | Android / OkHttp | `https://` tuner host | as above, with the `https://` URL | _OWED_ | _OWED_ |
| DV-001-C | iOS / NSURLSession | `http://` LAN tuner | as above — ATS must permit the cleartext tuner for this arm to mean anything | _OWED_ | _OWED_ |
| DV-001-D | iOS / NSURLSession | `https://` tuner host | as above, with the `https://` URL | _OWED_ | _OWED_ |

  Run each arm against a server whose Live TV module actually has a tuner: the
  whole route group is admin-gated and answers 404 (`isNotConfiguredError`) on a
  server without one, which would read as a pass for the wrong reason. Sign in
  as an admin and read the client's own error sentence — the null-`Location`
  throw branches per status (403 permission, 429 busy tuner, 5xx tuner/server
  fault, anything else the redirect defect) since S-mdata-034, so the four
  failure shapes are distinguishable on screen without a debugger.

- **The cure that is not client-side:** if any arm comes back `DOES NOT`, the
  probe cannot be repaired in JavaScript — no client code makes a native engine
  stop following a redirect. The cure is the one the CAVEAT docblock at
  `src/api/LiveTvManager.ts` has been asking upstream for: the server exposes a
  JSON `GET /api/v1/admin/livetv/channels/{id}/stream-url` route (or a signed
  tuner URL) and the client reads the address out of a **body** instead of a
  header, at which point `probeStreamEndpoint()`, its manual-redirect leg and
  that CAVEAT all leave together. That route lives in **phlix-server**, and
  adding it is an **owner decision** — an upstream API call. This row records
  the request; it does not grant it.
- **Client posture while the row is OWED:** the probe stays exactly as it is,
  with its fail-safe — a resolve that cannot see a redirect **throws**, and the
  raw admin-gated endpoint URL is never handed to the player. Live TV works on a
  platform only if that platform's arms pass, and is **visibly** broken where
  they do not.

### DV-002 — the account-erasure sweep against a real server — STATUS: OWED

- **Finding cured:** mobile-once-003 · **Step:** `phlix-mobile-client__once::S-monce-004`
- **The claim under test:** `runAccountErasure()` in `src/utils/accountErasure.ts`
  erases a member's account data by dialing seven served legs (history, avatar,
  favorites + their ratings, passkeys, profiles, collections, other sessions)
  with the **member's own bearer** — and the sweep's disclosed laws hold
  against the real server: every leg answers 2xx for a non-admin token, the
  session row the server flags `current` really is the dialing device (so the
  sweep never signs the user out mid-erase), and the favorites paging walk
  terminates on a real shrinking list.
- **Why CI cannot certify it:** `src/utils/__tests__/accountErasure.test.ts`
  drives the sweep over **injected fakes** — it certifies the orchestration
  (best-effort, ordering, the `current` skip, collect-then-delete), never what
  a live phlix-server answers to a member DELETE on any of the seven rails.
  `jest.setup.js` mocks the native modules and the suites run on node, so the
  transport, the auth middleware and the server-side cascade are all outside
  what a green lane can see.
- **What each outcome means:**
  - **Every leg answers 2xx for a member token** → the sweep does what the
    screen promises: the account's enumerable data is gone and the per-leg
    results render all-clear.
  - **A leg 403s for a member (admin-only in practice)** → that data class
    silently survives every deletion the user confirms; the per-leg result
    says "could not be deleted", which is honest but means the store-
    compliance story is incomplete and a finding must open here.
  - **The server flags the WRONG row `current`** → the sweep revokes its own
    token mid-flight and the remaining legs land on 401s — the deletion
    stalls half-done. The screen's results list would disclose that, but the
    flow would be broken in a way only hardware against a live server shows.
- **The arms** — the claim can fail per platform transport **and** per
  account condition, so four arms, all OWED:

| Arm | Platform / transport | Account condition | Expected if the claim holds | Result | Verdict |
|-----|----------------------|-------------------|-----------------------------|--------|---------|
| DV-002-A | Android / OkHttp, direct `https://` server | populated (history, favorites incl. rated items, 2 passkeys, 2 profiles, 2 collections, a second live session) | all seven legs 2xx; the second session is revoked; this device's row is skipped and the app stays signed in until the final tap | _OWED_ | _OWED_ |
| DV-002-B | iOS / NSURLSession, direct `https://` server | as above | as above | _OWED_ | _OWED_ |
| DV-002-C | either platform | **empty** account (zero rows in every list) | every leg reports `done` with nothing dialed past the list reads — no phantom failures, no stuck button | _OWED_ | _OWED_ |
| DV-002-D | either platform, **hub-relay** mode | populated | the seven legs ride the relay proxy unchanged and answer as in A/B — the relay must not rewrite or drop a member DELETE | _OWED_ | _OWED_ |

  Run each arm against a real phlix-server (never this repo's CI) with a test
  account whose data you are willing to lose, and read the screen's own
  per-leg results as the observation: a ✓ row means the server confirmed that
  leg, a ✗ row names what it refused.

- **The cure that is not client-side:** the account RECORD itself is still
  not deletable from the app — the server exposes **no member-scope account
  DELETE** (verified against the vendored 436-tuple manifest; the only
  user-delete is admin-gated `/api/v1/admin/users/{id}`). Adding it to
  **phlix-server** (re-auth gated, cascades per the PRIVACY Q5 retention
  answers), mirroring it on the **hub**, and carrying the tuple through the
  **contracts** train is an **owner decision** — an upstream API call. The
  screen's copy discloses the admin path in plain words while that is the
  state, and `src/__tests__/sMonce004AccountDeletionSurface.gate.test.ts`
  pins the absence so the endpoint's arrival reddens the client instead of
  being silently ignored.
- **Client posture while the row is OWED:** the sweep ships as described —
  best-effort, per-leg disclosed, the calling session intact — with the
  account-record limit stated on the surface itself. Store submission stays
  blocked until the estate endpoint lands (finding mobile-once-003).

### DV-003 — the media-session surface: lock-screen card, remote transport, notification distinctness, backgrounding posture — STATUS: OWED

- **Finding cured:** mobile-once-005 (seat `phlix-mobile-client__once::S-monce-008`) ·
  **Code shipped by:** `phlix-mobile-client__native::S-mnative-015` (c167fa6)
- **The claims under test:**
  - **iOS** — `PhlixNowPlaying` in `ios/LocalPods/PhlixPlayer/PhlixPlayerView.swift`
    feeds `MPNowPlayingInfoCenter` from the player's state/position edges and
    arms `MPRemoteCommandCenter` play/pause/toggle/next/previous: the
    lock-screen/Control-Center card shows the JS-resolved title and artwork,
    the transport buttons drive the real player, and skip buttons appear only
    while the queue has somewhere to go. The `.playback` `AVAudioSession` +
    `UIBackgroundModes = [audio]` is the background bed: playback survives
    backgrounding.
  - **Android** — `PhlixMediaSessionService.kt` (media3 `MediaSessionService`,
    registered under media3's own action string with
    `foregroundServiceType="mediaPlayback"`) exposes whatever player is live;
    the JS title overlays the container metadata, skips arrive as
    `skipNext`/`skipPrevious` REQUESTS JS owns, and media3 promotes its own
    MediaStyle notification. The three notification lanes are separable:
    media3's session notification, the notifee `phlix-playback` banner
    (`src/services/NotificationService.ts`) and the WorkManager
    `phlix-downloads` progress notification
    (`android/.../download/PhlixDownloadWorker.kt`). Backgrounding
    **pauses** — the shipped M14 law in `PhlixPlayerView.kt onHostPause`; see
    the owner-blocked half below.
- **Why CI cannot certify them:** `sMnative015MediaSession.gate.test.ts` is a
  SOURCE-SHAPE battery — it pins the action string, the builder flags, the
  publish/withdraw order and the payload-key contract. The behavior itself
  lives in SystemUI, the media framework and `AVAudioSession`, and no device,
  emulator or Xcode build runs in this venue (E3-native law).
- **What each outcome means:**
  - **iOS card + transport live** → the seat's lock-screen bullet holds on
    that platform.
  - **iOS card never appears** → the claim/relinquish identity law or the
    `.playback` activation is broken on hardware; the player then runs blind
    and the remote buttons are dead.
  - **Android session never bound** → the action string is a near-miss
    (media3's constant names the platform's lookup — a session that exists
    and is never found); the lock screen shows nothing.
  - **The lanes collapse onto one channel** → two features share one banner
    identity and the user cannot silence one without the other: exactly the
    distinctness the acceptance names.
  - **The backgrounding legs** record what the shipped code DOES: Android
    stops, iOS continues.
- **The owner-blocked half (recorded, not ground against):** the seat's
  acceptance line "Android playback survives backgrounding" cannot land in
  this lane. Lifting the M14 `onHostPause` hard pause is reserved to the
  owner, verbatim, in three places on disk — the S-mnative-015 commit body
  ("its revisit remains a separate owner call"), the `PhlixPlayerView.kt`
  init comment ("a foreground-service + battery posture the owner has not
  ruled on"), and README ("lifting it … is an owner posture call, not a
  configuration oversight") — and `sMnative015MediaSession.gate.test.ts` leg
  (10) pins the pause as unchanged law. This row records the shipped posture
  and its device verification; a lift needs its own owner ruling, and when it
  lands DV-003-F's expectation changes with it.
- **Client posture while the row is OWED:** the session surface ships exactly
  as built; the cross-platform backgrounding difference stays disclosed as the
  law it is (README, DEVELOPER.md), and the notification lanes are not merged
  anywhere in client code.

| Arm | Platform / surface | Condition | Expected if the claims hold | Result | Verdict |
|-----|--------------------|-----------|-----------------------------|--------|---------|
| DV-003-A | iOS / lock screen + Control Center | video or music playing, JS title resolved | card carries the title + artwork, position ticks, play/pause state mirrors the player | _OWED_ | _OWED_ |
| DV-003-B | iOS / remote transport | same, queue mid-album | play/pause/toggle drive the player; next/previous move the JS queue via the `skipNext`/`skipPrevious` seam; skip buttons hidden when the queue has no move | _OWED_ | _OWED_ |
| DV-003-C | iOS / background | app backgrounded mid-play | playback **continues** (the `.playback` session + `UIBackgroundModes=[audio]` bed) and the card stays live | _OWED_ | _OWED_ |
| DV-003-D | Android / media3 session | playing item, session bound | the session notification + lock screen carry the JS-overlay title, play/pause drives the player, skip buttons appear ONLY while the queue has somewhere to go | _OWED_ | _OWED_ |
| DV-003-E | Android / notification lanes | playing item + a download running | media3's session notification, the notifee `phlix-playback` banner and the WorkManager `phlix-downloads` notification are three separable surfaces — each dismissible/silenceable without the others | _OWED_ | _OWED_ |
| DV-003-F | Android / background | app backgrounded mid-play, no PiP window | playback **pauses** — the shipped M14 law; a leg that plays on means the pause regressed (or the owner lifted it and this row was not updated) | _OWED_ | _OWED_ |

  Run each arm on hardware against a real server (a populated music queue is
  the interesting case for the skip-button gating, M-MOBILE-33: a control that
  changes nothing is the theater this estate deletes on sight).

### DV-004 — "Nearby servers": real LAN multicast reception and the iOS local-network gate — STATUS: OWED

- **Finding cured:** mobile-once-028 · **Step:** `phlix-mobile-client__once::S-monce-027`
- **The claims under test:**
  - **Reception** — the native pump (`PhlixDiscoveryModule.kt` on Android,
    `PhlixDiscovery.swift` on iOS) binds one ephemeral UDP socket PER protocol
    arm, joins that arm's multicast group (`239.255.255.250:1900` /
    `224.0.0.251:5353`), sends the JS-built M-SEARCH and mDNS PTR query, and
    collects each arm's inbound datagrams within that arm's OWN slice of the
    window, delivering them back to JS, where the pure parsers turn them into
    server rows. (Round-1 defect, cured in code: both pumps computed ONE
    deadline for the whole probe and ran the arms sequentially, so the SSDP
    collect consumed the entire window and the mDNS query was sent only AFTER
    it closed — the arm could never round-trip. Each arm now gets
    `start + timeout·(i+1)/n`; Android additionally gained the `joinGroup` its
    header claimed. The arm is still UNVERIFIED on hardware — this row owes
    that.) The claim is that a live phlix-server's shipped advertisement — the
    DLNA `SsdpSearchResponder` echoing
    `ST: urn:schemas-upnp-org:device:MediaServer:1` and the
    `DiscoveryManager`'s `_phlix._tcp` mDNS publication — is actually received
    and lands in the list on each platform.
  - **The iOS local-network gate** — the first multicast send raises the
    "allow access to local network" prompt (declared half:
    `NSLocalNetworkUsageDescription`, pre-existing in
    `ios/PhlixMobile/Info.plist`); a DENIAL must surface as the probe's
    `E_DISCOVERY_PERM` branch, print the hint, and leave the manual-URL path
    fully usable.
  - **Tap-fills-field** — tapping a discovered row writes the advertised
    origin verbatim into the Server field (an `http://` LAN address is not
    silently https-upgraded); nothing dials until the user presses Sign In.
- **Why CI cannot certify them:** the suites in
  `src/services/discovery/__tests__/` feed **captured fixtures** — byte-framed
  from the server's own composers — to the parsers, and `jest.setup.js` mocks
  the native module, so a green lane certifies the protocol logic and the
  orchestration (dedupe, timeout, the never-throws law), never that a socket
  on real hardware joins a group, crosses the OS privacy gate, or sees a
  unicast answer on an ephemeral port. No iOS/Android device exists in this
  venue (E3-native law).
- **What each outcome means:**
  - **Reception fails on one platform** → discovery is dead there but the
    screen degrades honestly: the button answers "No Phlix servers found on
    this network" and the manual field is unchanged — a degraded feature, not
    a broken login.
  - **The mDNS arm answers nothing on either platform** → suspect the PUMP's
    window sequencing first, NOT the query builder: the round-1 review proved
    `buildPhlixPtrQuery()`'s QU bit (QCLASS 0x8001) correct and pinned
    (`src/services/discovery/__tests__/mdns.test.ts`), while both native arms
    shipped a one-deadline-for-all-arms sequencing bug that sent the mDNS
    query only after the window closed. That sequencing is cured in code — if
    the arm still answers nothing on hardware, the remaining suspects are a
    responder that ignores QCLASS-unicast or an mDNS reflector that eats it.
    The SSDP arm still carries the feature, and the row records which half
    died.
  - **The denial arm lands on a silent empty list** instead of the permission
    hint → the `E_DISCOVERY_PERM` signature in the iOS arm is wrong (the
    denial presents differently than a send failure) and the hint code needs
    the real failure shape.
- **Arming the server first:** DLNA ships **disabled by default**
  (`dlna.cds_enabled` is FALSE in phlix-server, `DlnaServicesProvider.php:69`
  docblock) — an arm run against a stock server finds nothing for the wrong
  reason. Enable DLNA (or run a server with the Discovery stack announcing)
  before reading any reception arm, and note the server's state in the row.
  The server also gates its REPLY by source: `handleSearch()` requires
  `respondToSearches` AND the datagram's remote IP to pass
  `DlnaAllowlistMiddleware->isAllowed()` (`src/Dlna/SsdpAdvertiser.php:480-491`)
  — a QA device on a non-permitted CIDR gets no answer for a reason that is
  neither the multicast path nor the client. Confirm the device's subnet is in
  the server's allowlist before reading any reception arm as a failure.
- **QR server-side pairing is NOT in this row's scope:** the seat tables it as
  the follow-on (the approver half already ships behind the auth gate; the
  Quick-Connect park affordance in LoginScreen is the existing seam). Nothing
  here claims QR behavior.
- **Client posture while the row is OWED:** the section renders only where the
  native module is linked, the probe never throws and never auto-dials, and
  the manual-URL path is the shipped fallback for every outcome — so the
  feature is additive-safe on hardware it has never touched.

| Arm | Platform / surface | Condition | Expected if the claims hold | Result | Verdict |
|-----|--------------------|-----------|-----------------------------|--------|---------|
| DV-004-A | Android / `MulticastSocket` pump | DLNA enabled on a LAN server, sign-in mode, tap "Find servers on my network" | the SSDP 200 OK arrives unicast on the ephemeral port; the server appears as a row within the 3.5 s window | _OWED_ | _OWED_ |
| DV-004-B | iOS / POSIX UDP pump | as above | as above (after DV-004-C grants the gate) | _OWED_ | _OWED_ |
| DV-004-C | iOS / local-network privacy | first probe on a fresh install | the OS prompt appears once, carrying the `NSLocalNetworkUsageDescription` copy; Allow → reception proceeds | _OWED_ | _OWED_ |
| DV-004-D | iOS / local-network privacy | first probe, answer **Deny** | the probe resolves with the permission hint on screen (not a silent empty list, not a crash), and manual URL entry still logs in | _OWED_ | _OWED_ |
| DV-004-E | either platform / mDNS | server with the Discovery stack announcing `_phlix._tcp` | the QU PTR query is actually SENT within the mDNS arm's own window slice (the pump, not the builder — see the diagnosis above) and draws a unicast answer; the SRV+A+TXT glue yields the row named by `friendlyName=` | _OWED_ | _OWED_ |
| DV-004-F | either platform / tap-fills-field | one server in the list, field currently empty or stale | tap writes the advertised `http://host:port` verbatim into the Server field (visible, still editable); no request is dialed by the tap itself | _OWED_ | _OWED_ |

  Run the reception arms against a real phlix-server on the same subnet as the
  device (a VLAN or client-isolation between them eats multicast silently and
  would read as a protocol failure — verify the server's own advertisement
  first, e.g. `curl -m3 http://<server>:8096/dlna/description.xml` answers).

## Device obligations recorded elsewhere today

This register exists to absorb them, so they are listed with their current home
rather than left scattered:

- **Passkey ceremonies** — `DEVELOPER.md` ("Passkey ceremonies cannot be
  exercised in a simulator/emulator or CI — they need a real device. Verify a
  passkey register/login flow on hardware after touching the WebAuthn
  modules."). Its gate battery, `src/__tests__/sMnative028IsSupportedLaws.gate.test.ts`,
  carries the same disclosure: the native lane rides as source-shape pins
  because no device runs in this venue.
- **Native player rendering legs** — `docs/pip.md` `NOTE(E3-native)`: the
  floating-window behavior itself is device-verified only; no Xcode/simulator
  build runs here.
