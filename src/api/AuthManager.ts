/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/AuthManager.ts
import apiClient, { getApiBaseUrl, absolutizeApiPath } from './client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { secureStorage } from '../services/SecureStorage';
import { getDeviceId } from './deviceIdentity';
import { confirmCleartextCredentialTarget } from '../hub/HubAuthService';

export interface User {
  id: string;
  username: string;
  email?: string;
  display_name?: string;
  avatar_url?: string;
  is_admin?: boolean;
}

/**
 * Token envelope returned by `/api/v1/auth/login|register|refresh`.
 * There is NO `server` field — the connection target (serverUrl) is an INPUT,
 * stored separately in settings/auth state, never read from the response.
 */
export interface LoginResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  user: User;
}

/** `/api/v1/auth/register` may return the token envelope OR a pending status. */
export interface RegisterPending {
  status: 'pending';
  message: string;
}

export type RegisterResponse = LoginResponse | RegisterPending;

/**
 * S-mobile-once-33: the server's pairing state enum (QuickConnectPair),
 * spelled exactly as the wire carries it — no client-side invention.
 */
export type QuickConnectState = 'pending' | 'approved' | 'denied' | 'expired';

export interface QuickConnectStatus {
  state: QuickConnectState;
}

/**
 * S-mdata-013 (finding phlix-mobile-data-008): the pairing-code shape gate
 * both quick-connect legs run BEFORE the fetch. Deliberately broader than
 * the TV's six-letter alphabet (the ui belt in QuickConnectScreen stays
 * tighter, and the server owns the exact alphabet): this gate's job is the
 * WIRE. An unvalidated QR string carrying '/', '#', '?' or '@' could
 * otherwise rewrite the effective same-origin path or forge an
 * authority-looking segment. Alphanumeric, 4-12 chars — nothing left for
 * any encoder to turn back into structure.
 */
export const PAIRING_CODE_SHAPE = /^[A-Za-z0-9]{4,12}$/;

/**
 * A wrongly-shaped pairing code refused locally, before any request leaves.
 * Same typed-refusal shape as WebAuthnRpIdError so UI + logs name the law
 * that fired instead of guessing from prose.
 */
export class QuickConnectCodeError extends Error {
  readonly refusalCode: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'QuickConnectCodeError';
    this.refusalCode = code;
  }
}

function assertPairingCode(code: string): void {
  if (!PAIRING_CODE_SHAPE.test(code)) {
    throw new QuickConnectCodeError(
      'invalid_pairing_code_shape',
      'Invalid pairing code.'
    );
  }
}

/**
 * S-mdata-015 (finding mobile-data-039): the authenticated-boot marker is the
 * commit point that S-data-11's crash-residue sweep and S-data-26's snapshot
 * gate both trust, so it carries the `phlix_` prefix every other AsyncStorage
 * key in this client owns. The bare `'user'` key was the last un-prefixed
 * write in src/api: a name any other module — or any foreign writer in the
 * same sandbox — could squat on and thereby masquerade as that marker.
 */
export const AUTH_USER_KEY = 'phlix_auth_user';
/**
 * The pre-namespace name of {@link AUTH_USER_KEY}. Read exactly once per
 * process by {@link migrateLegacyUserMarker} and deleted on the spot, so a
 * session created by an older build survives the rename and the bare key is
 * never looked at twice.
 */
export const LEGACY_AUTH_USER_KEY = 'user';

/**
 * Commit-marker epoch (migrateSlot's guard, SecureStorage.ts): bumped by
 * every marker commit point — `saveCredentials`' write and `logout`'s wipe —
 * as the op is issued. A legacy migration captures the epoch at its read; if
 * it has moved by the time the migration's write leg runs, the bumping op
 * owns the marker under both names (each sweeps the bare key itself), and
 * landing the stale move would only stomp a fresher session.
 */
let markerCommitEpoch = 0;

/**
 * One-shot legacy-marker read (downloadStore's v1→v2 sweep is the exemplar,
 * SecureStorage's migrateSlot the latch shape). On a hit the namespaced write
 * LANDS FIRST and the bare delete follows: a crash between the two leaves the
 * marker present under its new name over a live vault pair, never absent —
 * the absent-marker arm would otherwise sweep a valid session. The move never
 * overwrites a marker already resident under the new name (migrateSlot's
 * pre-write check): a value at the bare key AFTER a namespaced write is a
 * foreign squat, not a legacy session, and it must not bury the real marker.
 * The check spans awaits, so it carries migrateSlot's epoch guard too: a
 * login or logout that commits between our read and our write ABORTS the
 * stale move rather than burying the fresh state it raced.
 *
 * The latch caches the FACT of the look, never the value — migratedOnce's
 * shape, which is why it is a `Promise<void>`: after that one look a foreign
 * write to bare `'user'` is inert bytes, AND every marker read goes back to
 * storage, so a logout's wipe can never be answered from a cached
 * pre-logout blob. A rejection un-latches so the next read retries the
 * still-outstanding move and propagates to the caller, the same honest
 * answer SecureStorage gives rather than reporting a live session as absent.
 */
let legacyMarkerRead: Promise<void> | null = null;

function migrateLegacyUserMarker(): Promise<void> {
  if (!legacyMarkerRead) {
    legacyMarkerRead = (async () => {
      const epochAtRead = markerCommitEpoch;
      const legacy = await AsyncStorage.getItem(LEGACY_AUTH_USER_KEY);
      if (legacy === null) {
        return;
      }
      const current = await AsyncStorage.getItem(AUTH_USER_KEY);
      if (epochAtRead !== markerCommitEpoch) {
        // Stale snapshot: a commit point landed while we were reading. It
        // owns the marker under the namespaced key and swept (or is about
        // to sweep) the bare one itself — writing, or even removing, here
        // would only stomp it.
        return;
      }
      if (current === null) {
        await AsyncStorage.setItem(AUTH_USER_KEY, legacy);
      }
      // The namespaced side is settled (pre-existing marker or fresh move) —
      // the bare key is redundant either way, and stays gone.
      await AsyncStorage.removeItem(LEGACY_AUTH_USER_KEY);
      console.warn(
        `[AuthManager] Swept legacy '${LEGACY_AUTH_USER_KEY}' marker; the auth marker now lives at '${AUTH_USER_KEY}'.`
      );
    })().then(
      () => undefined,
      (error: unknown) => {
        legacyMarkerRead = null; // allow a retry on the next read
        throw error;
      }
    );
  }
  return legacyMarkerRead;
}

/**
 * Storage-boundary gate for the cached profile blob (S-data-26, finding
 * phlix-mobile-data-031), and since S-mdata-016 (finding mobile-data-045)
 * the WRITE-boundary gate too: the same narrowing runs BEFORE the blob is
 * persisted (see {@link requireUser}), so a junk envelope never reaches disk
 * and the read side can only ever meet what this gate itself wrote. The
 * AsyncStorage marker value is UNTRUSTED bytes:
 * hand-edited on a rooted device, half-written when the process died inside
 * setItem, or written by an older build with a different shape. Whatever
 * parses must narrow to the declared `User` — or become null. Off-contract
 * keys are dropped (the interface is the contract; checkAuth forces
 * is_admin false on top of this), and anything whose required fields are not
 * strings yields null, so no reader downstream ever re-judges the blob.
 */
function userSnapshot(value: unknown): User | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || typeof raw.username !== 'string') {
    return null;
  }
  const user: User = { id: raw.id, username: raw.username };
  if (typeof raw.email === 'string') {
    user.email = raw.email;
  }
  if (typeof raw.display_name === 'string') {
    user.display_name = raw.display_name;
  }
  if (typeof raw.avatar_url === 'string') {
    user.avatar_url = raw.avatar_url;
  }
  if (typeof raw.is_admin === 'boolean') {
    user.is_admin = raw.is_admin;
  }
  return user;
}

/**
 * S-mdata-016 (finding mobile-data-045): typed client-side refusal for a
 * server envelope whose user blob cannot survive {@link userSnapshot}. Same
 * refusal shape as QuickConnectCodeError — UI + logs name the law that
 * fired instead of guessing from prose.
 */
export class AuthEnvelopeError extends Error {
  readonly refusalCode: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AuthEnvelopeError';
    this.refusalCode = code;
  }
}

/**
 * S-mdata-016: the write-side arm of the snapshot gate. Every user blob
 * this client persists or hands back from getMe() passes through here —
 * the read side has narrowed since S-data-26, but the write side stored
 * `JSON.stringify(res.user)` raw, so undefined/'undefined'/'junk-with-keys'
 * envelopes reached disk (and 'undefined' even parses back as a throw the
 * read gate swallows into null). Narrow first; refuse loudly otherwise.
 */
function requireUser(value: unknown): User {
  const user = userSnapshot(value);
  if (user === null) {
    throw new AuthEnvelopeError(
      'invalid_user_envelope',
      'The server returned a user profile this client cannot read; nothing was saved.'
    );
  }
  return user;
}

class AuthManager {
  // Server discovery is not yet implemented (would need a native UDP module).
  async discoverServers(): Promise<never[]> {
    return [];
  }

  /**
   * S-data-25 (finding phlix-mobile-data-019, MOB-31 parity): every credential
   * POST here rides the base the apiClient re-resolves at dispatch — exactly
   * what {@link getApiBaseUrl} reports (saveCredentials pins the minting
   * origin from the same source). When that base is http://, the shared
   * MOB-31 gate runs BEFORE the leg: the user's acceptance is remembered per
   * server root for the process, declining throws with nothing sent, and with
   * no confirmer installed the lane FAILS CLOSED instead of shipping the
   * secret in cleartext. https:// bases pass through untouched. The `/api/v1`
   * prefix is stripped so the prompt names the server root and login,
   * register and refresh over the same server share ONE acceptance.
   *
   * S-mdata-008 (finding mobile-data-009) closes the census this docblock
   * used to overstate: the profile PIN legs (`ProfileManager.setPin` /
   * `verifyPin`) POST the PIN to the SAME server root and now run the SAME
   * gate with the SAME root key — an acceptance minted at sign-in covers them
   * without a second prompt, and a fresh process refuses them exactly like a
   * fresh login. "Every credential POST rides the gate" is true repo-wide
   * from this commit.
   */
  private async gateCleartextCredentials(subject: string): Promise<void> {
    const base = getApiBaseUrl();
    const root = typeof base === 'string' ? base.replace(/\/api\/v1\/?$/, '') : '';
    await confirmCleartextCredentialTarget(root, subject, 'server');
  }

  // Login with username/password → POST /api/v1/auth/login
  // serverUrl is the connection target; the caller persists it in settings.
  async login(_serverUrl: string, username: string, password: string): Promise<LoginResponse> {
    await this.gateCleartextCredentials('Sign-in');
    const deviceId = await getDeviceId();
    const response = await apiClient.post<LoginResponse>(
      '/auth/login',
      { username, password },
      { headers: { 'X-Device-Id': deviceId } }
    );

    await this.saveCredentials(response);
    return response;
  }

  // Register a new account → POST /api/v1/auth/register
  async register(
    _serverUrl: string,
    username: string,
    email: string,
    password: string
  ): Promise<RegisterResponse> {
    await this.gateCleartextCredentials('Registration');
    const deviceId = await getDeviceId();
    const response = await apiClient.post<RegisterResponse>(
      '/auth/register',
      { username, email, password },
      { headers: { 'X-Device-Id': deviceId } }
    );

    if (this.isTokenResponse(response)) {
      await this.saveCredentials(response);
    }
    return response;
  }

  // Persist a passwordless (passkey) login envelope through the SAME credential
  // store path password login uses (E10e). The WebAuthn login/verify endpoint
  // returns { access_token, refresh_token, user } (no token_type/expires_in),
  // which is the subset saveCredentials persists — so a passkey login leaves the
  // app in the identical authenticated state. Returns the User for the caller to
  // hand to the auth store.
  async savePasskeyLogin(result: {
    access_token: string;
    refresh_token: string;
    user: User;
  }): Promise<User> {
    await this.saveCredentials(result as LoginResponse);
    return result.user;
  }

  // Refresh access token → POST /api/v1/auth/refresh
  async refresh(refreshToken: string): Promise<LoginResponse> {
    await this.gateCleartextCredentials('Token refresh');
    const response = await apiClient.post<LoginResponse>('/auth/refresh', {
      refresh_token: refreshToken,
    });
    await this.saveCredentials(response);
    return response;
  }

  // Current user → GET /api/v1/auth/me → { user }
  async getMe(): Promise<User> {
    const res = await apiClient.get<{ user: User }>('/auth/me');
    // S-mdata-016 (finding mobile-data-045): narrow BEFORE persisting — the
    // old body stringified res.user raw, so a junk envelope became the on-disk
    // marker and every cold-boot reader answered off it. requireUser throws
    // the typed refusal and NOTHING is written; refreshMe's catch keeps the
    // cached user, so the refusal is honest at the seam.
    const user = requireUser(res.user);
    await AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
    return user;
  }

  /**
   * S-mobile-once-33 (finding phlix-mobile-once-033): Quick-Connect APPROVER
   * leg — the phone half of the TV pairing the server has always spoken.
   * `GET /api/v1/auth/quick-connect/{code}/status` is PUBLIC (no secret ever
   * rides this leg; an unknown or wrongly-shaped code answers the same 404
   * `pairing_not_found` envelope — anti-oracle by contract). The wire shape
   * is the server's state enum verbatim; read it as delivered, exactly as
   * getMe() above trusts its envelope.
   *
   * S-mdata-013 (finding phlix-mobile-data-008): the code is QR-scanned
   * input — UNTRUSTED. Shape-gate first (typed refusal, nothing sent), then
   * encodeURIComponent, so a hostile string can never mutate the effective
   * same-origin path.
   */
  async getQuickConnectStatus(code: string): Promise<QuickConnectStatus> {
    assertPairingCode(code);
    return apiClient.get<QuickConnectStatus>(
      `/auth/quick-connect/${encodeURIComponent(code)}/status`
    );
  }

  /**
   * S-mobile-once-33: approve a pending pairing with the secret the TV put
   * in its QR. This is the ONLY quick-connect route behind AuthMiddleware —
   * the SESSION is the approval authority (server takes the approving user
   * id from the session, never the body), so the leg rides the same bearer
   * every other call here sends, and a stale access token is revived by the
   * client's refresh-and-replay interceptor rather than a special path. The
   * body carries nothing but `{ secret }`; every refusal (invalid_secret,
   * pairing_not_pending, pairing_not_found, invalid_request) is the
   * server's existing envelope mapped through apiErrorMessage at the view.
   * No cleartext-credential gate here: the pairing secret is not an account
   * credential — the TV already printed it in the open, and the server's
   * own limiter bounds any abuse of it over http.
   *
   * S-mdata-013: same QR-input law as the status leg — shape-gate before
   * fetch (typed refusal), encode the code on the wire.
   */
  async approveQuickConnect(
    code: string,
    secret: string
  ): Promise<QuickConnectState> {
    assertPairingCode(code);
    const res = await apiClient.post<{ state: QuickConnectState }>(
      `/auth/quick-connect/${encodeURIComponent(code)}/approve`,
      { secret }
    );
    return res.state;
  }

  private isTokenResponse(res: RegisterResponse): res is LoginResponse {
    return (res as LoginResponse).access_token !== undefined;
  }

  private async saveCredentials(data: LoginResponse): Promise<void> {
    // S-mdata-016 (finding mobile-data-045): the user blob is narrowed BEFORE
    // anything persists. The old body ran `JSON.stringify(data.user)` raw, so
    // a server (or a middlebox) answering without a readable `user` wrote
    // undefined/'undefined'/'junk-with-keys' to disk as the commit marker.
    // requireUser throws the typed refusal at the TOP of this method: no
    // vault pair, no marker, no epoch bump — a junk envelope can never leave
    // the app half-signed-in on a blob it cannot read back.
    const user = requireUser(data.user);
    // Tokens go to the vault (keychain); only the non-secret user profile
    // stays in AsyncStorage. (audit M1 — the old code wrote both JWTs as
    // plaintext AsyncStorage keys.) The pair is pinned to the base URL every
    // auth leg here POSTs through (the request interceptor re-resolves
    // config.baseURL = getBaseUrl() at dispatch): that host MINTED these
    // tokens, and the direct SyncPlay lane may only ever carry them back
    // there (review mobile__exploiter M2).
    await secureStorage.storeTokens(
      data.access_token,
      data.refresh_token,
      getApiBaseUrl()
    );
    // WRITE ORDER IS LAW (S-data-11, finding phlix-mobile-data-024): the vault
    // leads and the profile blob TRAILS — the marker is the commit point that
    // attests the pair, and a marker-less pair is crash residue that
    // getCurrentUser sweeps. Mirrors hubStore.persistSession.
    // S-mdata-015 (finding mobile-data-039): the marker rides the namespaced
    // key, and the write ALSO sweeps the bare one — SecureStorage.storeTokens'
    // legacy-sweep law: a stale plaintext copy can never resurrect over a
    // fresh login, and every commit point closes the legacy door. The epoch
    // bump is issued with the write, so a legacy migration still mid-read
    // sees a moved epoch and aborts its stale move instead of burying this
    // fresh marker (migrateSlot's guard).
    markerCommitEpoch += 1;
    await AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
    await AsyncStorage.removeItem(LEGACY_AUTH_USER_KEY);
  }

  /**
   * Logout (review M-MOBILE-53): clear local credentials, but not before a
   * best-effort server-side revocation. `/auth/logout` is a ROOT-level route
   * (outside the `/api/v1` prefix — hence the absolutized URL, which axios
   * uses as-is) and performs the real revocation — refresh-token deny entry
   * + session kill — whenever a bearer token is attached. Its answer is a
   * browser redirect, not JSON: we fire it for the side effect and MUST NOT
   * gate the local wipe on success (offline or an old server build must not
   * strand the user signed-in).
   *
   * MW-108 (review mobile__secnet #2): the leg targets the MINTING origin the
   * vault pinned at login (saveCredentials hands the live API base), NOT the
   * current server setting — change-server-then-logout used to POST the
   * revoke at the new host, a no-op for the old one, while the pair stayed
   * valid where it was minted. Without a pinned absolute origin (bare-host
   * or pre-MW-108 pair) the current-settings join remains the best known
   * answer. The bearer rides as an EXPLICIT header read before the wipe:
   * the host-binding interceptor refuses cross-host token rides, which is
   * exactly the drift case this leg must survive.
   */
  async logout(): Promise<void> {
    const [token, issuedOrigin] = await Promise.all([
      secureStorage.getAccessToken(),
      secureStorage.getIssuedOrigin(),
    ]);
    const revokeUrl =
      issuedOrigin !== null
        ? `${issuedOrigin.replace(/\/api\/v1\/?$/, '').replace(/\/+$/, '')}/auth/logout`
        : absolutizeApiPath('/auth/logout');
    const bearer =
      token !== null && token !== ''
        ? { headers: { Authorization: `Bearer ${token}` } }
        : undefined;
    try {
      await apiClient.post(revokeUrl, {}, bearer);
    } catch {
      // Best-effort — the local teardown below always proceeds.
    }
    await secureStorage.clearTokens();
    // Teardown order follows the commit-marker law (S-data-11): vault first,
    // marker LAST — a crash between the two awaits strands marker-present /
    // vault-empty (harmless: the read gate rejects it for lack of
    // credentials), never the orphan pair the marker-less state used to hide.
    // S-mdata-015: the sweep covers the pre-namespace bare key too, so a
    // logout can never leave a ghost marker for the one-shot legacy read to
    // migrate back over the fresh signed-out state. The epoch bump disarms a
    // migration already in flight, and the one-shot latch caches the FACT of
    // the look — never the value — so nothing survives this wipe in memory
    // either: the next getCurrentUser reads the absent marker and runs the
    // S-data-11 vault sweep.
    markerCommitEpoch += 1;
    await AsyncStorage.multiRemove([AUTH_USER_KEY, LEGACY_AUTH_USER_KEY]);
  }

  // Check if user is authenticated. VAULT-ONLY BY LAW: the presence of a
  // token is the credential truth, pinned by AuthManager.test.ts ("follows
  // the vault across logout") with no marker resident. A pair stranded
  // without its commit marker (crash-residue case, S-data-11) is swept by
  // the getCurrentUser read below, which every boot path issues.
  async isAuthenticated(): Promise<boolean> {
    const token = await secureStorage.getAccessToken();
    return !!token;
  }

  // Get current user from local cache. UNVERIFIED snapshot (MOB-26): never
  // gate admin UI on it — use getMe() (GET /auth/me) via useAuthStore.refreshMe.
  // S-data-26 (finding phlix-mobile-data-031): the old body was a bare
  // `JSON.parse(userData) as User` — a corrupt blob THREW out of this call
  // (its live production victim: checkAuth's snapshot arm caught it as an
  // auth failure), and any well-formed JSON shape masqueraded as a User.
  // Both now read as null: absent, corrupt, or non-User are the same honest
  // answer to a cold-start reader, and the never-throw law pinned by
  // AuthManager.test.ts governs every MARKER-PRESENT read. The one named
  // exception is the S-data-11 orphan sweep on the absent-marker arm below:
  // if that clearTokens rejects, this read REJECTS with it — deliberately NOT
  // best-effort, because answering null without proof the residue is gone
  // would lie about the vault. A rejection routes to the caller's
  // vault-untrusted handling (checkAuth's S-data-26 catch lands an honest
  // signed-out + error slot); a caller needing the soft contract must pass
  // through the same handling, not a silent null.
  async getCurrentUser(): Promise<User | null> {
    // S-mdata-015 (finding mobile-data-039): the one-shot look at the
    // pre-namespace bare key runs on EVERY first read of the process (the
    // downloadStore v1→v2 sweep is the exemplar), not only the miss arm — so
    // a bare-key squat is swept even where a namespaced marker is already
    // resident. The latch caches the FACT of that look, never the value: the
    // marker read below always goes back to storage, so a post-look foreign
    // 'user' write is inert bytes AND a logout's wipe can never resurrect a
    // signed-out session from memory.
    await migrateLegacyUserMarker();
    const userData = await AsyncStorage.getItem(AUTH_USER_KEY);
    if (userData === null) {
      // S-data-11 (finding phlix-mobile-data-024, server lane): the profile
      // blob is the commit marker for the vault pair (saveCredentials writes
      // vault-first, marker-last). A pair with no marker is only ever crash
      // residue from an interrupted save — this boot read is where the server
      // lane can tell residue from a live session, so it sweeps (and the
      // sweep's rejection is the docblock's named exception). A PRESENT
      // but unreadable marker deliberately does NOT sweep: S-data-26's law
      // keeps valid tokens alive across a corrupt snapshot (refreshMe
      // rewrites it from GET /auth/me).
      await secureStorage.clearTokens();
      return null;
    }
    try {
      return userSnapshot(JSON.parse(userData) as unknown);
    } catch {
      // corrupt snapshot — answers null like the absent arm, but WITHOUT the
      // sweep: marker-present keeps S-data-26's token-retention law.
      return null;
    }
  }

  /**
   * Test seam mirroring SecureStorage.__resetMigrationLatchForTests: re-arms
   * the one-shot legacy-marker read so a suite can drive the fresh-boot and
   * legacy-boot paths as separate processes would.
   */
  __resetLegacyMarkerLatchForTests(): void {
    legacyMarkerRead = null;
  }
}

export const authManager = new AuthManager();
export default authManager;
