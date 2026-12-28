/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/client.ts
import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import Config from 'react-native-config';
import { Platform } from 'react-native';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useConnectionSecurityStore } from '../stores/useConnectionSecurityStore';
import { secureStorage } from '../services/SecureStorage';
import { hostOf } from '../utils/serverHost';
import { quarantineServerProse } from '../utils/quarantineProse';
import { SERVER_UNREACHABLE_STEM } from '../utils/serverUnreachableCopy';
import {
  buildPhlixHeaders,
  type DeviceType,
} from '../types/contracts';
import { confirmCleartextCredentialTarget } from '../hub/HubAuthService';
import { getCachedDeviceId, getDeviceName } from './deviceIdentity';

// Build-time default from react-native-config env var
// Self-hosted users can set PHLIX_BASE_URL in their .env file
const BUILD_TIME_BASE_URL = Config.PHLIX_BASE_URL || 'https://api.phlix.app';

// Every API route lives under `/api/v1` on the server. We append it to the
// resolved root so managers call bare paths (`/libraries`, `/media`, ...). The
// signed `stream_url` is an ABSOLUTE URL and bypasses axios `baseURL` entirely.
const API_PREFIX = '/api/v1';

/**
 * The LOGIN server ROOT (no `/api/v1` suffix) — the legacy priority chain:
 * 1. Runtime override from settings store (serverUrl)
 * 2. Build-time env var (PHLIX_BASE_URL from .env via react-native-config)
 * 3. Hardcoded default
 *
 * S-data-23: a hub-proxy or same-origin re-pointed dial resolves through
 * `resolveEffectiveRootForPath` instead; both arms keep reporting through
 * the M-MOBILE-51 seam below.
 */
const resolveLoginRoot = (): string => {
  const settingsUrl = useSettingsStore.getState().serverUrl;
  const root = settingsUrl && settingsUrl.trim() !== '' ? settingsUrl.trim() : BUILD_TIME_BASE_URL;
  // Normalize: strip trailing slash so prefix joins cleanly.
  return root.replace(/\/+$/, '');
};

/** M-MOBILE-51 (review mobile__secnet m3): every REST dial reports through
 * this seam — cleartext becomes the visible fact it should be (write-gated;
 * see the store's law header). */
const markRestRoot = (root: string): void => {
  useConnectionSecurityStore.getState().mark('rest', root);
};

/**
 * S-data-23: the SYNC door is LOGIN-PURE (review r1 MAJOR). The identity
 * plane rides the raw doors that cannot await (AuthManager legs, the
 * `/auth/logout` absolutize, the refresh literal's `${getBaseUrl()}`), and
 * the hub relay proxy structurally cannot answer an auth leg. Because the
 * relay arm survives restarts via the persisted hub session INDEPENDENTLY
 * of the vault, a relay-re-homed sync door would strand a vault-death
 * session in sign-in 403s with no in-app escape. Re-homing lives ONLY in
 * the awaited doors, which exempt the identity plane.
 */
const getServerRoot = (): string => {
  const root = resolveLoginRoot();
  markRestRoot(root);
  return root;
};

/** Effective axios base URL including the `/api/v1` prefix. */
const getBaseUrl = (): string => `${getServerRoot()}${API_PREFIX}`;

/** S-data-23: the async effective base the awaited lanes dial through.
 * M-MOBILE-51 law (review r1 MINOR-2): every per-dial resolution REPORTS
 * its effective root — the hub-proxy and roster-alias arms are exactly
 * where cleartext can newly appear, so the mark lives beside the await. */
const getEffectiveBaseUrlForPath = async (path: string | undefined): Promise<string> => {
  const root = await resolveEffectiveRootForPath(path);
  markRestRoot(root);
  return `${root}${API_PREFIX}`;
};

/**
 * Public helpers for callers that must issue a RAW (non-axios) request — e.g.
 * the Live TV stream-redirect resolve in `LiveTvManager.getChannelStreamUrl`,
 * which needs `fetch(absoluteUrl, { redirect: 'manual' })` to read the
 * `location` header (axios silently follows redirects). These ARE the axios
 * interceptor's laws behind one door (S-data-22): `buildRequestHeaders`
 * carries the per-origin token pin, `refreshAccessToken` carries the single-
 * flight refresh with the auth-invalidated rail, `absolutizeApiPath` carries
 * the signed-path join — raw lanes must not re-implement any of them.
 */

/** Absolute API base URL (server root + `/api/v1`). */
export const getApiBaseUrl = (): string => getBaseUrl();

/**
 * S407: Absolutize a server-relative wire path against the resolved server
 * root. The playback-info subtitle rows carry a SIGNED PATH
 * (`/api/v1/media/{id}/subtitles/{ordinal}?exp&sig` — StreamTrackShaper), but
 * the native players are handed a bare URI (no axios baseURL involved), so a
 * relative path would never resolve on-device. Rows that are already absolute
 * (the transcode-synth VTT URLs) pass through untouched. This is the single
 * choke point for that join — callers pass the raw wire `url`, never a
 * hand-joined literal.
 */
export const absolutizeApiPath = (pathOrUrl: string): string => {
  if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) {
    return pathOrUrl;
  }
  // Review mobile__secnet m4 (player-seam tightening): a server-supplied
  // string that LOOKS scheme-bearing but is not http(s) (`file://…`,
  // `content://…`, …) must never reach the native player as a URL. It is
  // demoted to a same-root path (loudly) — the join still resolves to a
  // harmless 404 instead of an arbitrary-scheme fetch primitive.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(pathOrUrl)) {
    console.warn(
      `absolutizeApiPath: refusing foreign scheme from server payload: '${pathOrUrl.slice(0, 80)}'`,
    );
    return `${getServerRoot()}/${pathOrUrl.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')}`;
  }
  return `${getServerRoot()}${pathOrUrl}`;
};

/**
 * S-data-23: await the effective-root join so a relay-mode signed path
 * (subtitles, playlist manifests) lands on the hub-proxy host that actually
 * served it. The sync door above is LOGIN-PURE (review r1 MAJOR): re-homing
 * lives ONLY in the awaited doors — `getServerRoot` never follows the relay
 * arm. `absolutizeApiPathAsync` is therefore the only correct helper for
 * callers holding a server-signed wire URL; the sync `absolutizeApiPath`
 * stays for callers that structurally cannot await.
 */
export const absolutizeApiPathAsync = async (pathOrUrl: string): Promise<string> => {
  if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) {
    return pathOrUrl;
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(pathOrUrl)) {
    console.warn(
      `absolutizeApiPathAsync: refusing foreign scheme from server payload: '${pathOrUrl.slice(0, 80)}'`,
    );
    // Mirror the sync door exactly: the demotion target is the effective
    // root (relay arm included), not a second policy.
    const root = getServerRoot();
    return `${root}/${pathOrUrl.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')}`;
  }
  const root = await resolveEffectiveRootForPath(pathOrUrl);
  markRestRoot(root);
  return `${root}${pathOrUrl}`;
};

/**
 * S-data-22 (finding phlix-mobile-data-013): per-origin token binding for the
 * RAW fetch lanes. The axios request interceptor only let a vault token ride
 * to the host that minted it (review mobile__exploiter M1); this helper used
 * to attach `getAccessToken()` UNCONDITIONALLY, so the one raw-fetch caller
 * (the Live TV stream probe) could carry a host-A bearer to a URL on host B —
 * exactly the credential-ride the interceptor refuses on every other call.
 * The pin now lives HERE, so every door — axios interceptor and manual
 * fetch — shares one law: the bearer attaches ONLY when the vault's minted-
 * host pin is present and matches the host of `targetUrl` (default: the
 * resolved API base). A pre-pin (migrated) session has no origin the vault
 * can vouch for and fails CLOSED: device headers still ride (non-credential),
 * Authorization does not.
 *
 * S-data-23 (findings phlix-mobile-data-009/027): the resolved API base can
 * now re-point to the hub-active server (relay proxy, or the same-origin
 * roster alias). This pin is armed for the host ACTUALLY DIALLED — a vault
 * token still refuses to ride to any host that did not mint it, whichever
 * base won the resolution race.
 *
 * S-mdata-009 (finding phlix-mobile-data-025): this door carries NO ambient
 * proxy stamp. The hub-proxy credential swap lives exclusively in the
 * awaited axios door (`effectiveHeaders`), which hands its decision to the
 * request interceptor as a REQUEST-SCOPED stamp on the config. There is no
 * module-global root/token to inherit any more, so a raw-lane call issued
 * between two proxy dials — or after a logout — can never attach a hub
 * session bearer it did not itself decide to use (the old INFO-2 window
 * disclosure is closed by construction, not by disclosure).
 */
export const buildRequestHeaders = async (
  targetUrl?: string,
): Promise<Record<string, string>> => {
  const token = await secureStorage.getAccessToken();
  let ridingToken: string | undefined;
  if (token) {
    const issuedHost = await secureStorage.getIssuedHost();
    if (
      issuedHost !== null &&
      issuedHost !== '' &&
      issuedHost === hostOf(targetUrl ?? getBaseUrl())
    ) {
      ridingToken = token;
    }
  }
  return buildPhlixHeaders({
    deviceId: getCachedDeviceId(),
    deviceName: getDeviceName(),
    deviceType: DEVICE_TYPE,
    sessionId: activeSessionId,
    token: ridingToken,
  });
};

// `X-Phlix-Device-Type` value — server maps android|ios → mobile-high profile.
const DEVICE_TYPE: DeviceType = Platform.OS === 'ios' ? 'ios' : 'android';

// Active session id (set after the player opens a session). Sent as
// `X-Phlix-Session-ID` for forward-compat; absence is fine.
let activeSessionId: string | undefined;

/** Set (or clear) the active session id used for the `X-Phlix-Session-ID` header. */
export const setActiveSessionId = (id: string | null | undefined): void => {
  activeSessionId = id ?? undefined;
};

// ── S-data-23 (findings phlix-mobile-data-009/027) — the single effective
// REST base ────────────────────────────────────────────────────────────────
//
// Before this seam the REST surface was hard-wired to `settings.serverUrl` —
// the LOGIN server — while the syncplay WS lane (syncplay/wsEndpoint.ts) and
// the hub store dial the HUB-ACTIVE server. A watch party whose host chose a
// different server through the Hub split its lanes: session create/progress/
// complete and the catalog ride the login server while the group's frames
// ride the active one, ids mis-resolve on the wrong host, and server-signed
// subtitle/playlist paths HMAC-verify against a host that never issued them
// (finding phlix-mobile-data-009). The dead phantom that was supposed to fix
// it (api/hubAwareClient.ts — bare global-axios statics, no timeout, outside
// every interceptor law, zero production callers) is deleted by this step
// (finding phlix-mobile-data-027).
//
// The estate has exactly one lawful way to REACH a foreign hub-active server
// — the hub's relay proxy (phlix-hub src/Application.php registers
// /servers/{id}/proxy/{path} behind its AuthMiddleware; server side the
// RelayConsumer stamps the trusted identity from the tunnel). The vault
// SERVER JWT never rides to another host (review mobile__exploiter M1, the
// S-data-22 pin, the WS lane's SyncPlayHostPinError law) — and the hub-proxy
// route STRIPS client Authorization at the trust boundary anyway, so there is
// nothing to leak and nothing to gain. This seam is that law for REST:
//
//   1. RELAY mode signed-in with a selected server → every AWAITED, DATA-
//      PLANE path call dials `{hubUrl}/api/v1/servers/{id}/proxy` + its
//      path, carrying the HUB SESSION bearer (the proxy's auth) plus the
//      device headers. Scope refusals come back as the hub's own
//      `proxy.scope_denied` envelope and render through apiErrorMessage —
//      honest, visible. (Playback session CREATE/PROGRESS are not yet in the
//      hub's relay write scope: hub-repo policy row, banked with this step.)
//      The IDENTITY PLANE — every `/auth/...` leg, webauthn and quick-
//      connect included — is EXEMPT at both doors (review r1 MAJOR): the
//      proxy structurally cannot answer auth verbs (it strips client
//      Authorization at the tunnel trust boundary and stamps identity from
//      the hub side), and a persisted relay state must never strand
//      sign-in on a route that 403s it forever.
//   2. DIRECT mode, or a relay arm mid-construction, where the HUB-ACTIVE
//      ROOT resolves to the SAME ORIGIN as the vault's minted host → the
//      hub's roster hostname is simply another address for the server that
//      already vouches for this session: the awaited base re-points to it
//      and the vault token keeps riding under the SAME per-origin pin.
//      (Sync/async door shape in these configs — review r1 INFO-3: raw
//      sync doors dial the login root while awaited doors dial the roster
//      alias; outcome-equivalent, because adoption REQUIRES the two
//      origins to match. The refresh leg is exempt by shape: it keeps the
//      S280-pinned login-root literal.)
//   3. Everything else — no hub, no selected server, a foreign direct host,
//      any identity-plane path, any sync-door caller — keeps the login base
//      and today's pin, fail-closed, untouched.
//
// No import cycle by construction: client.ts NEVER imports the hub store.
// store/hubStore.ts (which already imports this module) installs an
// authority object at module load; its methods read live hub state per dial,
// so sign-in, server switches, mode flips and sign-out are reflected on the
// next request with zero wiring here. `setRestBaseAuthority(null)` restores
// pure legacy addressing (the default when no hub store has loaded).

/** The installable base authority — see the seam docblock. */
export interface RestBaseAuthority {
  /** Fully-built hub relay-proxy ROOT
   * (`{hubUrl}/api/v1/servers/{id}/proxy`) for this dial, or null when not
   * in the relay arm. */
  hubProxyRoot(): string | null;
  /** The hub-active server ROOT for this dial (direct mode: the roster
   * URL; relay mode: the relay origin the WS lane would dial), or null
   * when no server is selected. */
  activeServerRoot(): string | null;
  /** The hub session bearer for proxy dials, or null. */
  hubAccessToken(): string | null;
  /** Rotate the hub session; resolves with the fresh bearer, or null when
   * rotation failed (sign-out included). The CALLER keeps the old token. */
  refreshHubToken(): Promise<string | null>;
  /** True while the vault token genuinely belongs to the hub-active host
   * (same origin as the login server the vault was minted by). */
  vaultMatchesActiveHost(): Promise<boolean>;
}

let restBaseAuthority: RestBaseAuthority | null = null;

/** Install (or clear with null) the hub REST-base authority. */
export const setRestBaseAuthority = (authority: RestBaseAuthority | null): void => {
  restBaseAuthority = authority;
};

const originsMatch = (a: string, b: string): boolean =>
  a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase();

/**
 * S-mdata-009 (findings phlix-mobile-data-025/026): the REQUEST-SCOPED dial
 * stamp. The credential decision — 'proxy' (hub relay dial, carrying the
 * proxy root and hub bearer CAPTURED AT DECISION TIME) or 'vault' (the
 * per-origin pinned vault token) — is made once by `effectiveHeaders` inside
 * the request interceptor and recorded on the config itself. Two ambient
 * paths die with it:
 *  - `buildRequestHeaders` no longer reads a module-global proxy stamp, so a
 *    raw-lane call issued between two awaited proxy dials — or after a
 *    logout — can never attach a hub session bearer it did not itself
 *    decide to use (the old INFO-2 window, closed by construction);
 *  - the 401 response handler branches on THIS stamp instead of
 *    re-evaluating `restBaseAuthority` at response time, so a hub-mode or
 *    active-server flip mid-flight cannot mis-route a vault 401 into the
 *    hub rotation, nor burn the hub rotation on a proxy leg.
 */
export type PhlixDialStamp =
  | { dial: 'proxy'; root: string; token: string }
  | { dial: 'vault' };

declare module 'axios' {
  export interface AxiosRequestConfig {
    /** S-mdata-009: set by this module's request interceptor at credential
     * decision time; read ONLY by the 401 response branch. */
    __phlixDial?: PhlixDialStamp;
  }
}

/**
 * S-data-23 arms layered over the login-root resolver. Returns the effective
 * root for a PATH call (the axios interceptor and the async absolutize door
 * — server-relative wire paths ride the SAME lane they were fetched on, so
 * signed URLs always match the dialled host):
 *
 *  - relay arm — the authority hands us the hub proxy root, go;
 *  - same-origin arm — the active root equals the vault's minted origin,
 *    re-point at it (a roster alias of the login server);
 *  - fallback — the login root unchanged (fail-closed default).
 */
/** S-data-23 fix1 (review r1 MAJOR): the identity plane — `/auth/...`
 * login/register/refresh/me, webauthn ceremonies, quick-connect status and
 * approval — is EXEMPT from both re-homing arms of the awaited doors. The
 * hub proxy never admits auth verbs, and the vault credentials belong to
 * the login server that minted them; the per-origin pin would refuse them
 * mid-lane on any other host anyway. */
const isIdentityPlanePath = (path: string | undefined): boolean =>
  path !== undefined && path.toLowerCase().startsWith('/auth/');

const resolveEffectiveRootForPath = async (path: string | undefined): Promise<string> => {
  const loginRoot = resolveLoginRoot();
  const authority = restBaseAuthority;
  if (
    authority === null ||
    path === undefined ||
    !path.startsWith('/') ||
    path.includes('://') ||
    isIdentityPlanePath(path)
  ) {
    return loginRoot;
  }
  const proxyRoot = authority.hubProxyRoot();
  if (proxyRoot !== null && proxyRoot !== '') {
    return proxyRoot.replace(/\/+$/, '');
  }
  const active = authority.activeServerRoot();
  if (active !== null && active !== '' && !originsMatch(active, loginRoot)) {
    if (await authority.vaultMatchesActiveHost()) {
      return active.replace(/\/+$/, '');
    }
  }
  return loginRoot;
};

/** The header arm: a hub-proxy dial carries the HUB session bearer; any
 * other target keeps the vault token under the per-origin pin. Awaited by
 * the axios interceptor door, which stamps the returned decision on the
 * request config (S-mdata-009). Raw fetch callers share the VAULT arm only,
 * through `buildRequestHeaders` directly — the hub bearer is never an
 * ambient fact outside this decision point. */
const effectiveHeaders = async (
  targetUrl: string,
  path?: string,
): Promise<{ headers: Record<string, string>; stamp: PhlixDialStamp }> => {
  const authority = restBaseAuthority;
  if (
    authority !== null &&
    path !== undefined &&
    path.startsWith('/') &&
    !path.includes('://') &&
    !isIdentityPlanePath(path)
  ) {
    const proxyRoot = authority.hubProxyRoot();
    if (
      proxyRoot !== null &&
      proxyRoot !== '' &&
      targetUrl.startsWith(proxyRoot.replace(/\/+$/, ''))
    ) {
      const token = authority.hubAccessToken();
      if (token !== null) {
        const root = proxyRoot.replace(/\/+$/, '');
        return {
          headers: buildPhlixHeaders({
            deviceId: getCachedDeviceId(),
            deviceName: getDeviceName(),
            deviceType: DEVICE_TYPE,
            sessionId: activeSessionId,
            token,
          }),
          // Request-scoped: the proxy root + bearer this dial actually used.
          stamp: { dial: 'proxy', root, token },
        };
      }
    }
  }
  return { headers: await buildRequestHeaders(targetUrl), stamp: { dial: 'vault' } };
};

// ── Auth-failure plumbing (audit M2/M3, M-MOBILE-34/52) ────────────────────

/**
 * App-owned copy for the stable wire codes the auth/session REST surface can
 * carry. Keys are the machine codes in the contracts registry
 * (`@phlix/contracts` error-codes.json — the wire SSOT; clients localize by
 * code, server message text is debug fallback — that file's own doctrine).
 *
 * Rationale (review M-MOBILE-34, M-MOBILE-52): a malicious or misconfigured
 * server could previously print arbitrary sentences — including URLs and
 * "re-enter your password at…" phishing prose — straight into the login
 * banner, indistinguishable from app copy. The syncplay lane already solved
 * the same problem code-first (`describeSyncPlayError`); the REST lane now
 * follows the same precedence: catalog hit for the code → quarantined server
 * text → generic fallback.
 *
 * Growth law (review mobile-once-032, S-monce-031): the catalog is ordered by
 * OBSERVED wire frequency, not by domain. The block above is the auth/session
 * surface it started as; the sections below add the codes the server and hub
 * emit on the wire TODAY that a phone screen can actually receive, then the
 * status-named codes the finding measured as the bulk of un-catalogued
 * traffic. A key is cheap and inert — an unmatched key never renders — so
 * mirroring copy ahead of an emitter is the intended posture, exactly as
 * `not_found` above did for the hub C1 leg: the code-first lane is live the
 * day the emit lands. Entries marked RESERVED are NOT in the contracts
 * registry yet; when one is minted its wire string must match the key here,
 * or the entry silently becomes dead copy.
 */
const REST_ERROR_USER_MESSAGES: Readonly<Record<string, string>> = {
  'auth.invalid_credentials': 'Invalid username or password.',
  'auth.user_not_found': 'No account with that username exists on this server.',
  'auth.account_pending': 'This account is waiting for an administrator to approve it.',
  'auth.account_disabled': 'This account has been disabled on the server.',
  'auth.password_change_required': 'This account must change its password before signing in.',
  'auth.signups_disabled': 'This server is not accepting new accounts.',
  'auth.missing_credentials': 'Enter both a username and a password.',
  'auth.invalid_token': 'Your sign-in token is no longer valid. Sign in again.',
  'auth.required': 'Sign in to continue.',
  'auth.unauthenticated': 'Sign in to continue.',
  'auth.not_admin': 'This action needs a server administrator account.',
  'auth.server_mismatch': 'This sign-in belongs to a different server.',
  'auth.enrollment_expired': 'That enrollment has expired. Sign in again.',
  'unauthorized': 'Sign in to continue.',
  // contracts v0.5.5 minted `common.not_found` (wire string `not_found`,
  // RESERVED until the hub's two prose-only 404 fallbacks flip onto it — the
  // hub C1 leg). Mirroring the copy now means the code-first lane is live the
  // day the emitters land, the same posture the queue-limit row took in the
  // v0.5.3 era (catalog shipped before srv 7baa398a switched the emit).
  'not_found': 'That item could not be found on this server.',
  'hub.jwt_invalid': 'The Hub rejected your session. Sign in to Hub again.',
  'hub.token_required': 'Sign in to Hub first.',
  'hub.not_enrolled': 'This Hub account is not enrolled for that operation.',
  'hub.protocol_unsupported': 'This Hub version does not support that operation.',
  // S-mobile-once-09: the server's profile PIN gate emits these two codes on
  // POST /profiles/{id}/pin/verify (both live in the contracts registry).
  // Without a catalog entry the user would see the quarantined server prose
  // instead of owned copy — 'That PIN was not accepted.' is the honest shape.
  'profile.pin_mismatch': 'That PIN is not correct.',
  'profile.no_pin': 'This profile has no PIN set on the server.',

  // ── S-monce-031 (finding mobile-once-032): the tail the phone actually
  // receives. Keys below are grouped by the HTTP status family they ride, in
  // observed-frequency order (server + hub `error()` call-site census at the
  // contracts v0.5.9 pin). Copy is viewer-facing: it names what happened and,
  // where the viewer can act, what to do — never a URL, never a credential ask.

  // Throttle and limits — the highest-frequency un-catalogued codes on the
  // REST lane (server Response::rateLimited + StreamLimitMiddleware, hub 429/409).
  'rate_limited': 'Too many requests in a row. Wait a moment and try again.',
  'stream.limit_exceeded': 'You have reached the number of streams this server allows at once. Stop one and try again.',
  'stream.limit': 'You have reached the number of streams this server allows at once.',
  'quota.exceeded': 'This server has used up its allowance for that. Try again later.',

  // Sign-in and permission — 401/403 surface beyond the auth block above.
  // `forbidden` is the generic 403 sentence the finding counted; it is NOT in
  // the contracts registry yet (the emitters name their domain code instead —
  // auth.not_admin, access.scheduled, …), so it rides as RESERVED copy.
  'forbidden': 'You do not have permission to do that on this server.',
  'admin_required': 'This action needs a server administrator account.',
  'master_only': 'Only the primary Hub can carry out that action.',
  'proxy.scope_denied': 'Your Hub session is not allowed to reach that server.',
  'not_server_owner': 'You do not own that server on your Hub account.',
  'csrf.invalid_origin': 'That request came from an address this server does not trust. Sign in again.',
  'access.scheduled': 'This profile is only allowed to sign in during its permitted hours.',
  'consent_required': 'That action needs your consent. Confirm it and try again.',

  // Not found — 404 family. Bare `not_found` above already carries the generic.
  'server.not_found': 'That server is not registered with your Hub account.',
  'profile.not_found': 'That profile no longer exists on this server.',
  'user.not_found': 'No account with that name exists on this server.',
  'identity.not_found': 'That sign-in method is no longer linked to your account.',
  'pairing_not_found': 'That pairing has expired. Start it again from the other device.',
  'request_not_found': 'That request is no longer on the server.',
  'peer_not_found': 'That connected server is no longer paired with this one.',

  // Bad request and validation — 400/422 family. `validation_error` and
  // `conflict` are RESERVED: the registry names the domain code
  // (validation_failed, invalid_body, …) and the emitters use it; these two
  // cover the generic status sentence the finding measured, live the day a
  // mint lands with this exact wire string.
  'validation_error': 'Some of the details you entered are not valid. Check them and try again.',
  'validation_failed': 'Some of the details you entered are not valid. Check them and try again.',
  'conflict': 'That change clashes with something already on the server.',
  'invalid_request': 'The server did not understand that request. Try again.',
  'invalid_body': 'The server could not read what was sent. Try again.',
  'invalid_payload': 'That upload was not accepted — it may be too large for the server.',

  // Upload size — 413. RESERVED: today's hub 413 rides `invalid_payload`
  // (above); this key catches the day the status gets its own registered code.
  'payload_too_large': 'That file is too large for the server to accept.',

  // Server-side state the viewer cannot fix — 5xx and relay/tunnel family.
  'storage_unavailable': 'The server cannot reach its storage right now. Try again later.',
  'provider_unavailable': 'The service that answers that lookup is not reachable from the server right now.',
  'hub.internal_error': 'The Hub hit an internal error. Try again in a moment.',
  'gateway.timeout': 'The Hub took too long to reach that server. Try again.',
  'server.offline': 'That server is offline right now.',
  'server.relay_unavailable': 'The relay to that server is not available right now.',
  'server.no_tunnel': 'That server has no open tunnel to the Hub. Start it and try again.',
  'server.key_invalid': "That server's Hub key is no longer valid. Re-enroll it.",

  // Profile and identity switches — 409 family the server emits live.
  'profile.use_switch': 'Switch to that profile first.',
  'identity.last_sign_in_method': 'That is the only sign-in method left on your account, so it cannot be removed.',
  'identity.already_linked': 'That sign-in method is already linked to a different account.',

  // Account administration — 409 family the hub emits live.
  'cannot_delete_self': 'You cannot delete the account you are signed in with.',
  'cannot_demote_self': 'You cannot remove your own administrator rights.',
  'last_admin': 'That is the last administrator account, so it cannot be changed.',
  'invalid_quota': 'That quota value is not valid.',
  'invalid_throttle': 'That throttle value is not valid.',
};

/** Wire-code shape: dotted lowercase snake tokens (plus legacy SCREAMING
 * twins). Anything else never reaches the user — it may itself be injected. */
const MACHINE_CODE_SHAPE = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;

/**
 * M-MOBILE-02 (review mobile__casualgamer #2): axios labels a request that
 * never got ANY HTTP response with one of these codes. It is not server
 * input — the dial timed out or the host never answered — so the app owns
 * the copy outright, instead of printing the raw "Network Error" string.
 */
const TRANSPORT_ERROR_CODES = new Set(['ERR_NETWORK', 'ETIMEDOUT', 'ECONNABORTED']);

/** Transport-failure guidance, including the explicit http:// LAN path:
 * scheme-less input defaults to https (audit-M6 law), and home servers on
 * :8096 usually have no TLS — the hint untwists the most common first-
 * evening mistake. The stem is single-sourced (MOB-35) in
 * `utils/serverUnreachableCopy.ts`; only this remedy tail is lane-owned. */
export const SERVER_UNREACHABLE_MESSAGE =
  `${SERVER_UNREACHABLE_STEM} ` +
  'For a local server use the full address, e.g. http://192.168.1.100:8096.';

/**
 * M-MOBILE-34/52 quarantine lifted to `utils/quarantineProse.ts` (review
 * mobile__exploiter M7): the SyncPlay WS error lane renders the SAME class of
 * untrusted server prose and must not drag axios + the vault + the settings
 * store into its module graph to share it. Re-exported here so every existing
 * `from './client'` importer and pin keeps working through this door.
 */
export { quarantineServerProse };

/** First candidate that is actually a non-empty string (boundary read). */
function firstWireString(...candidates: unknown[]): string | undefined {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate !== '') {
      return candidate;
    }
  }
  return undefined;
}

/**
 * Contract-error bodies: both the server (`AuthController`) and the hub
 * (`Response::error`) answer failures with `{ error: <human message>, code:
 * <stable machine code> }` (the syncplay rails spell the code `error_code`).
 * axios only ever surfaces "Request failed with status code 4xx", so the body
 * must be parsed at this boundary (audit M2) — but the body is server input,
 * so it no longer renders verbatim (M-MOBILE-34/52). Precedence:
 * catalog copy for a known code → `Server says:`-attributed quarantined
 * server text (code appended when it is a well-formed machine code) →
 * transport-class guidance for response-less network failures (M-MOBILE-02) →
 * the thrown message (also quarantined) → caller fallback.
 */
export const apiErrorMessage = (error: unknown, fallback: string): string => {
  const body = (
    error as
      | AxiosError<{ error?: unknown; code?: unknown; error_code?: unknown; message?: unknown }>
      | undefined
  )?.response?.data;
  const code = firstWireString(body?.error_code, body?.code);
  if (code !== undefined && MACHINE_CODE_SHAPE.test(code)) {
    const catalogCopy = REST_ERROR_USER_MESSAGES[code];
    if (catalogCopy !== undefined) {
      return catalogCopy;
    }
  }
  const serverText = firstWireString(body?.error, body?.message);
  if (serverText !== undefined) {
    const quarantined = quarantineServerProse(serverText);
    if (quarantined !== '') {
      const codeSuffix = code !== undefined && MACHINE_CODE_SHAPE.test(code) ? ` (${code})` : '';
      return `Server says: ${quarantined}${codeSuffix}`;
    }
  }
  // M-MOBILE-02: transport class — no response exists at all, so this can
  // never be server-injected prose; the app's checklist copy wins over the
  // bare axios string that users used to read after the 30 s timeout.
  const axiosError = error as AxiosError | undefined;
  if (
    axiosError?.response === undefined &&
    typeof axiosError?.code === 'string' &&
    TRANSPORT_ERROR_CODES.has(axiosError.code)
  ) {
    return SERVER_UNREACHABLE_MESSAGE;
  }
  // Axios errors are `instanceof Error`, but re-thrown JSON (RN fetch paths)
  // arrives as a plain `{ message }` object — accept either shape. The
  // message may originate from server parsing upstream, so it is quarantined
  // too; an empty result (pure control junk) falls through to `fallback`.
  const thrown = (error as { message?: unknown } | undefined)?.message;
  if (typeof thrown === 'string' && thrown !== '') {
    return quarantineServerProse(thrown) !== '' ? quarantineServerProse(thrown) : fallback;
  }
  return fallback;
};

type AuthInvalidatedListener = () => void;
const authInvalidatedListeners = new Set<AuthInvalidatedListener>();

/**
 * Register a listener fired when the refresh flow proves the session dead
 * (refresh call failed → tokens cleared). The auth store subscribes so the
 * Zustand state drops to signed-out together with the credential wipe —
 * clearing tokens while `isAuthenticated` stayed true was audit M3. Returns an
 * unsubscribe function.
 */
export const onAuthInvalidated = (listener: AuthInvalidatedListener): (() => void) => {
  authInvalidatedListeners.add(listener);
  return () => authInvalidatedListeners.delete(listener);
};

const notifyAuthInvalidated = (): void => {
  for (const listener of [...authInvalidatedListeners]) {
    try {
      listener();
    } catch (error) {
      console.error('ApiClient: auth-invalidated listener threw', error);
    }
  }
};

/**
 * S-data-20 (finding phlix-mobile-data-005): classify a refresh-leg failure
 * for the 401 interceptor — offline is NOT proof of death.
 *
 * The old rule wiped the vault on EVERY refresh rejection, so an airplane-
 * mode walk through a token-expiry window logged the user out and replaced
 * the request's own 401 with the refresh leg's transport error. The
 * classification the law pins in client.test.ts enforce:
 *   - a 4xx ANSWER on the refresh leg proves the server refuses the refresh
 *     token → death;
 *   - a 5xx answer is a server fault, silent about the pair's validity →
 *     keep;
 *   - a transport-class rejection with no response (ERR_NETWORK / ETIMEDOUT /
 *     ECONNABORTED — the same app-owned class `apiErrorMessage` recognizes
 *     per M-MOBILE-02) never reached a server → keep;
 *   - a LOCAL throw with no HTTP answer at all (the vault-host refusal of
 *     review mobile__exploiter M1, the S-data-25 cleartext-gate refusal, the
 *     MW-022 garbage envelope) stays on the audit-M3 fail-closed leg → death,
 *     with the refresh error re-presented to the caller exactly as before.
 *
 * S-mdata-010 (finding phlix-mobile-data-013) narrows the 4xx leg: a 429 (and
 * a 408 carrying `Retry-After`) is a SLOW-DOWN, not a revocation — see
 * `provesSlowDown` — and joins the keep class.
 */

/**
 * S-mdata-010 (finding phlix-mobile-data-013): read a `Retry-After` header off
 * a refresh-leg response. Axios hands an `AxiosHeaders` (case-insensitive
 * `.get`); a test/mock envelope is a plain object — accept either shape, and
 * count only a non-empty value as "the server named a window".
 */
function retryAfterValue(response: { headers?: unknown }): string | undefined {
  const headers = response.headers;
  if (headers === null || typeof headers !== 'object') {
    return undefined;
  }
  const getter = (headers as { get?: unknown }).get;
  if (typeof getter === 'function') {
    const value = (getter as (name: string) => unknown).call(headers, 'retry-after');
    if ((typeof value === 'string' && value.trim() !== '') || typeof value === 'number') {
      return String(value);
    }
  }
  const record = headers as Record<string, unknown>;
  const raw = record['Retry-After'] ?? record['retry-after'];
  if ((typeof raw === 'string' && raw.trim() !== '') || typeof raw === 'number') {
    return String(raw);
  }
  return undefined;
}

/**
 * S-mdata-010 (finding phlix-mobile-data-013): is this refresh-leg ANSWER a
 * rate-limit slow-down rather than a verdict on the credential?
 *
 * A refresh STORM earns exactly this: every queued 401 dials its own heal, the
 * server throttles the leg, and the blanket `400..499` rule read that throttle
 * as a revocation — wiping a live vault and dumping the viewer mid-playback
 * because the server was busy. 429 is the canonical answer; a 408 that names a
 * `Retry-After` window is the same "come back later" sentence from a server
 * that gave up waiting before it ever judged the token. Neither says anything
 * about the pair's validity, so both ride the 5xx/transport keep leg: the
 * vault and the store stand, the caller rejects with its ORIGINAL 401, and the
 * next dial retries the refresh naturally. A bare 408 with no window stays on
 * the 4xx death leg — nothing proves the server meant a slow-down.
 */
function provesSlowDown(response: { status?: number; headers?: unknown }): boolean {
  if (response.status === 429) {
    return true;
  }
  return response.status === 408 && retryAfterValue(response) !== undefined;
}

const refreshProvesDeath = (refreshError: unknown): boolean => {
  const response = (refreshError as AxiosError | undefined)?.response;
  if (response) {
    // S-mdata-010: 429 / Retry-After-bearing 408 are slow-downs, not death.
    if (provesSlowDown(response)) {
      return false;
    }
    return response.status >= 400 && response.status < 500;
  }
  const code = (refreshError as AxiosError | undefined)?.code;
  if (typeof code === 'string' && TRANSPORT_ERROR_CODES.has(code)) {
    return false;
  }
  return true;
};

class ApiClient {
  private client: AxiosInstance;
  private refreshPromise: Promise<string> | null = null;
  /** S-data-23: single-flight hub-session rotation for proxy dials. */
  private hubRefreshPromise: Promise<string> | null = null;

  constructor() {
    this.client = axios.create({
      baseURL: getBaseUrl(),
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    this.setupInterceptors();
  }

  private setupInterceptors() {
    // Request interceptor - keep baseURL in sync with settings + attach the
    // Phlix device headers and the bearer token on every request.
    //
    // MW-106 (review mobile__crossfe #13): this leg runs on the hot path of
    // EVERY api call, so the two vault reads below are served through the
    // SecureStorage read-through memo — one physical keychain decrypt per
    // session snapshot with write-side invalidation — instead of a fresh
    // decrypt per request. Semantics (host-binding, fail-closed pre-pin)
    // are unchanged; the law pins live in client.test.ts.
    this.client.interceptors.request.use(
      async (config) => {
        // S-data-23: re-resolve the base per dial — login lane unchanged,
        // plus the hub-proxy arm (relay mode) and the same-origin roster
        // re-pin (direct mode) from the installed authority.
        config.baseURL = await getEffectiveBaseUrlForPath(config.url);

        // S-data-22: the per-origin token-binding law (review
        // mobile__exploiter M1 — a vault token rides ONLY to the host that
        // minted it; a pre-pin session fails CLOSED) now lives inside
        // buildRequestHeaders, so this axios door and the raw-fetch door
        // share one implementation instead of one copy and one bug. MW-106
        // memo semantics are untouched: the same SecureStorage read-through
        // facades run per pass, so a session snapshot still costs exactly one
        // physical keychain decrypt (the MW-106 pins below keep proving it).
        // S-data-23 layered the hub-proxy credential swap onto the same door.
        const { headers: deviceHeaders, stamp } = await effectiveHeaders(
          config.baseURL,
          config.url,
        );
        // S-mdata-009 (findings mobile-data-025/026): record the credential
        // decision ON THE REQUEST — 'proxy' carries the proxy root and hub
        // bearer as explicit request-scoped values; the 401 branch below
        // reads only this stamp, never restBaseAuthority state at response
        // time (the old TOCTOU mis-route). Raw lanes never see it.
        config.__phlixDial = stamp;
        // Merge device + auth headers without clobbering per-call headers
        // (e.g. Content-Type). buildPhlixHeaders sets Authorization when a token
        // is present, so we do not set it separately.
        config.headers.set(deviceHeaders);
        return config;
      },
      (error) => Promise.reject(error)
    );

    // Response interceptor - handle token refresh
    this.client.interceptors.response.use(
      (response) => response,
      async (error: AxiosError) => {
        const originalRequest = error.config as
          | (InternalAxiosRequestConfig & { _retry?: boolean })
          | undefined;

        // Refresh + replay ONCE per request: a persistent 401 on the replay must
        // not re-enter the interceptor and loop refreshing forever.
        if (error.response?.status === 401 && originalRequest && !originalRequest._retry) {
          originalRequest._retry = true;
          // S-data-23: a hub-proxy 401 means the HUB session lapsed — the
          // vault refresh leg cannot answer for it (its per-origin pin
          // refuses the proxy URL, and the hub strips client Authorization
          // at the trust boundary anyway). Rotate the hub session through
          // the authority; the replay simply omits the stale bearer and the
          // request interceptor re-arms the fresh one. The vault stays
          // untouched — this lane is not its business.
          //
          // S-mdata-009 (finding mobile-data-026): branch on the stamp the
          // REQUEST CARRIED from its own dial decision — not on
          // restBaseAuthority state at response time. A hub-mode or
          // active-server flip between dial and 401 can no longer send a
          // vault 401 down the hub arm (skipping clearTokens) or a proxy 401
          // down the vault arm (burning the refresh pair).
          if (originalRequest.__phlixDial?.dial === 'proxy') {
            try {
              await this.refreshHubToken();
              if (originalRequest.headers && typeof originalRequest.headers.delete === 'function') {
                originalRequest.headers.delete('Authorization');
              } else {
                delete originalRequest.headers.Authorization;
              }
              return this.client(originalRequest);
            } catch {
              return Promise.reject(error);
            }
          }
          try {
            const newToken = await this.refreshToken();
            originalRequest.headers.Authorization = `Bearer ${newToken}`;
            return this.client(originalRequest);
          } catch (refreshError) {
            if (refreshProvesDeath(refreshError)) {
              // Proof of death — a revoking 4xx from the refresh leg, or a
              // local security/envelope refusal (fail-closed): wipe the vault
              // and tell the auth store so `isAuthenticated` drops with the
              // credentials (audit M3 — clearing tokens while the store
              // stayed logged-in left the UI in a phantom-authenticated
              // state).
              await secureStorage.clearTokens();
              notifyAuthInvalidated();
              return Promise.reject(refreshError);
            }
            // S-data-20: offline ≠ proof of death. The refresh never reached
            // a server (transport class, no response) or the server itself
            // faulted (5xx) — neither verdict touches the rotated pair. The
            // vault stays intact, the store stays signed in, and the caller
            // re-presents the ORIGINAL 401 so its code-first error copy acts
            // on the request it actually made; the next dial retries the
            // refresh naturally.
            return Promise.reject(error);
          }
        }

        return Promise.reject(error);
      }
    );
  }

  private async refreshToken(): Promise<string> {
    // Prevent multiple simultaneous refresh requests
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      const refreshToken = await secureStorage.getRefreshToken();
      if (!refreshToken) {
        throw new Error('No refresh token available');
      }

      // Per-origin binding on the refresh leg (review mobile__exploiter M1):
      // a refresh token minted by host A must never be POSTed to host B's
      // `/auth/refresh`. If the dial target and the vault's issued-host pin
      // disagree, refuse BEFORE any network write — throwing here routes the
      // 401 handler to `clearTokens()` + `notifyAuthInvalidated()`, which is
      // the honest outcome: the old session is not extendable on a foreign
      // host, and the victim is dropped to signed-in on the host that owns
      // the vault rather than silently issuing attacker-controlled tokens.
      const vaultHost = await secureStorage.getIssuedHost();
      if (
        vaultHost === null ||
        vaultHost === '' ||
        vaultHost !== hostOf(getBaseUrl())
      ) {
        throw new Error('Refresh target host does not match the vault');
      }

      // S-data-25 (finding phlix-mobile-data-019) r1: THIS is the LIVE direct-
      // lane refresh dial — the 401 response interceptor calls refreshToken()
      // (src/api/client.ts:363) and it POSTs the refresh_token at `${getBaseUrl()}/auth/refresh`
      // below. Gating only AuthManager.refresh (a method production never
      // reaches) left this leg shipping the cleartext refresh_token silently
      // after a cold boot against an http:// server. Run the SAME shared MOB-31
      // gate here, keyed by server root, before the dial: a declined prompt (or
      // no confirmer installed) throws with ZERO POSTs and routes to the honest
      // clearTokens + signed-out failure leg below, exactly like login/register
      // fail closed. It runs AFTER the per-origin vault refusal above (a
      // mismatched host is a hard security reject — it must never reach a
      // prompt) and BEFORE the `const dialedBase = getBaseUrl()` snapshot
      // (the S280 same-tick pin: the gate adds no await between the snapshot
      // and the axios call). https:// roots return from the gate untouched.
      await confirmCleartextCredentialTarget(getServerRoot(), 'Token refresh', 'server');

      // Hit the real `/api/v1/auth/refresh` route (getBaseUrl includes /api/v1).
      // The S280 gate pins the axios call to keep its literal
      // `${getBaseUrl()}` URL form, so the pin snapshot is taken in the SAME
      // synchronous tick as the dial — JS evaluates both calls with no await
      // between them, making `dialedBase` exactly the base being dialled: the
      // host that serves this issuance is what re-pins the rotated pair
      // (review mobile__exploiter M2).
      //
      // Review mobile__asphp M13: this leg is the ONE place that must not
      // ride the bare global axios — it runs while HOLDING the single-flight
      // `refreshPromise`, and every concurrent 401 awaits that promise. RN's
      // global axios has no default timeout, so one stalled refresh pinned
      // the promise forever: the entire REST surface froze with no path to
      // clearTokens(). The per-call timeout makes a stalled refresh REJECT,
      // `finally` releases the promise, and the failure routes to the honest
      // signed-out leg.
      const dialedBase = getBaseUrl();
      const response = await axios.post(
        `${getBaseUrl()}/auth/refresh`,
        { refresh_token: refreshToken },
        { timeout: 30_000 },
      );

      // MW-022 (review mobile__exploiter #6 names this path): phlix-server's
      // `buildAuthResponse()` @return docblock (src/Auth/AuthManager.php)
      // guarantees a string `access_token` and a string `refresh_token` on a
      // 200 — so a body without them is a broken/impersonating responder.
      // Fail loud into the SAME refresh-failure route (vault wipe +
      // signed-out store) rather than persisting `Bearer undefined`. The
      // rotated-pair law holds: a present string refresh_token rotates,
      // anything else re-presents the current one (the belt stays).
      const { access_token, refresh_token: newRefreshToken } = (response.data ?? {}) as {
        access_token?: unknown;
        refresh_token?: unknown;
      };
      if (typeof access_token !== 'string' || access_token === '') {
        throw new Error('Server refresh response carried no usable `access_token`');
      }

      // The vault holds the pair atomically; a rotation that omits a new
      // refresh token re-presents the current one rather than dropping it.
      await secureStorage.storeTokens(
        access_token,
        typeof newRefreshToken === 'string' && newRefreshToken !== ''
          ? newRefreshToken
          : refreshToken,
        dialedBase
      );

      return access_token;
    })();

    try {
      return await this.refreshPromise;
    } finally {
      this.refreshPromise = null;
    }
  }

  /**
   * S-data-22 (finding phlix-mobile-data-008): the raw-fetch lanes' door to
   * the SAME single-flight token refresh the 401 axios interceptor drives.
   * `LiveTvManager.getChannelStreamUrl` probes with a bare `fetch` (it needs
   * `redirect: 'manual'` to read the Location header), which never passes
   * through the response interceptor — a lapsed bearer meant a silent 401 and
   * the old endpoint-URL fallback. Raw callers now route their 401 HERE:
   * vault + cleartext gate + rotated-pair persistence + the auth-invalidated
   * rail all live in `refreshToken()`, so there is exactly one refresh
   * protocol in the app and the lanes cannot drift.
   *
   * Honest failures only: a revoking 4xx / local security refusal reaches the
   * audit-M3 rail (vault wiped, store signed out) and rejects; an offline- or
   * 5xx-class rejection re-surfaces the refresh leg's error untouched, so the
   * caller can tell "cannot verify" from "server refused" — never a silent
   * success path.
   */
  async refreshAccessToken(): Promise<string> {
    return this.refreshToken();
  }

  /** S-data-23: single-flight hub-session rotation for proxy dials. */
  private async refreshHubToken(): Promise<string> {
    const authority = restBaseAuthority;
    if (authority === null) {
      throw new Error('No hub authority installed');
    }
    if (this.hubRefreshPromise) {
      return this.hubRefreshPromise;
    }
    this.hubRefreshPromise = (async () => {
      const fresh = await authority.refreshHubToken();
      if (fresh === null || fresh === '') {
        throw new Error('Hub session rotation refused');
      }
      return fresh;
    })();
    try {
      return await this.hubRefreshPromise;
    } finally {
      this.hubRefreshPromise = null;
    }
  }

  // Generic HTTP methods
  async get<T>(url: string, params?: object): Promise<T> {
    const response = await this.client.get(url, { params });
    return response.data;
  }

  async post<T>(
    url: string,
    data?: object,
    config?: { headers?: Record<string, string>; params?: object },
  ): Promise<T> {
    const response = await this.client.post(url, data, config);
    return response.data;
  }

  async put<T>(url: string, data?: object): Promise<T> {
    const response = await this.client.put(url, data);
    return response.data;
  }

  // `config` lets a caller send a request BODY on a DELETE (the documented axios
  // form: `client.delete(url, { data })`). Used by AdminManager.removeCatalogSource
  // where the server expects `DELETE /admin/plugins/catalog/sources` body `{url}`.
  async delete<T>(
    url: string,
    config?: { data?: object; params?: object; headers?: Record<string, string> },
  ): Promise<T> {
    const response = await this.client.delete(url, config);
    return response.data;
  }
}

export const apiClient = new ApiClient();
export default apiClient;

/**
 * S-data-22 (finding phlix-mobile-data-008): module-level handle on the raw
 * lanes' refresh door (see `ApiClient.refreshAccessToken`). The raw-fetch
 * caller imports plain functions (`getApiBaseUrl`, `buildRequestHeaders`), so
 * the seam is exported in the same shape — the module, not the class, is the
 * public surface of this door.
 */
export const refreshAccessToken = (): Promise<string> =>
  apiClient.refreshAccessToken();
