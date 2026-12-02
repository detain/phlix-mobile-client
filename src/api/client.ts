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
 * Gets the effective server ROOT (no `/api/v1` suffix).
 * Priority:
 * 1. Runtime override from settings store (serverUrl)
 * 2. Build-time env var (PHLIX_BASE_URL from .env via react-native-config)
 * 3. Hardcoded default
 */
const getServerRoot = (): string => {
  const settingsUrl = useSettingsStore.getState().serverUrl;
  const root = settingsUrl && settingsUrl.trim() !== '' ? settingsUrl.trim() : BUILD_TIME_BASE_URL;
  // M-MOBILE-51 (review mobile__secnet m3): every REST dial derives from
  // here, so this is the lane's honest REPORT seam — cleartext becomes the
  // visible fact it should be (write-gated; see the store's law header).
  useConnectionSecurityStore.getState().mark('rest', root);
  // Normalize: strip trailing slash so prefix joins cleanly.
  return root.replace(/\/+$/, '');
};

/** Effective axios base URL including the `/api/v1` prefix. */
const getBaseUrl = (): string => `${getServerRoot()}${API_PREFIX}`;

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
 */
const refreshProvesDeath = (refreshError: unknown): boolean => {
  const response = (refreshError as AxiosError | undefined)?.response;
  if (response) {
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
        // Re-resolve base URL so a runtime server change takes effect.
        config.baseURL = getBaseUrl();

        // S-data-22: the per-origin token-binding law (review
        // mobile__exploiter M1 — a vault token rides ONLY to the host that
        // minted it; a pre-pin session fails CLOSED) now lives inside
        // buildRequestHeaders, so this axios door and the raw-fetch door
        // share one implementation instead of one copy and one bug. MW-106
        // memo semantics are untouched: the same SecureStorage read-through
        // facades run per pass, so a session snapshot still costs exactly one
        // physical keychain decrypt (the MW-106 pins below keep proving it).
        const deviceHeaders = await buildRequestHeaders(config.baseURL);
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
