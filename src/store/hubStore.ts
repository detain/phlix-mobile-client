/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/store/hubStore.ts
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  HubSession,
  HubServer,
  hubAuthService,
  hubSessionIsExpired,
  monotonicNowMs,
  normalizeHubUrl,
} from '../hub/HubAuthService';
import { apiErrorMessage, setRestBaseAuthority, type RestBaseAuthority } from '../api/client';
import { hostOf } from '../utils/serverHost';
import { secureStorage } from '../services/SecureStorage';
import { resetServerScopedState } from './serverScope';
// S-data-12: hubStore drives the relay-token provider identity from the ONE
// sanctioned direction (hubStore -> wsEndpoint; wsEndpoint never imports the
// store, keeping the graph acyclic per the serverScope dependency law).
import { setHubRelayIdentity } from '../syncplay/wsEndpoint';

export type ConnectionMode = 'direct' | 'relay';

interface HubState {
  // Hub connection
  hubUrl: string | null;
  session: HubSession | null;
  servers: HubServer[];
  activeServerId: string | null;

  // Connection mode
  connectionMode: ConnectionMode;
  effectiveServerUrl: string;

  /**
   * Monotonic counter bumped ONLY when the active server identity actually
   * moves (M-MOBILE-18, review mobile__gameux M-G). It is the invalidation
   * channel `useFocusRefetch` subscribes to — mounted screens learn the data
   * they show just became another server's truth — and the generation stamp
   * `PlaybackProgressReporter` binds sessions with, so a queued progress
   * write can never land on a server that never hosted its session.
   */
  serverGeneration: number;

  // UI state
  isLoading: boolean;
  error: string | null;
  /**
   * S-mdata-039 (finding mobile-data-043): the cold-boot hydration lane's
   * observability slot. The fail-soft availability choice of data-020
   * stands — a roster fetch that dies keeps the committed session and
   * leaves `servers` empty — but the silence ends: the failure populates
   * this slot and the next successful hydration clears it. The
   * non-blocking banner that consumes the slot is the ui lane's belt
   * (registered there, not implemented here).
   */
  lastHydrationError: string | null;

  // Actions
  signInToHub: (
    hubUrl: string,
    username: string,
    password: string
  ) => Promise<void>;
  signOutOfHub: () => Promise<void>;
  refreshHubSession: () => Promise<void>;
  fetchServers: () => Promise<void>;
  setActiveServer: (serverId: string) => Promise<void>;
  setConnectionMode: (mode: ConnectionMode) => Promise<void>;
  clearError: () => void;
  loadPersistedState: () => Promise<void>;
}

const HUB_STORAGE_KEY = 'phlix_hub_session';

/**
 * S-mdata-004 (finding phlix-mobile-data-010): the persisted count of
 * deferred hub-vault-migration failures. M-MOBILE-12 (4) left the plaintext
 * blob resident for an unbounded "the next read will finish the move" — but
 * a device whose keychain is permanently broken never finishes it, and
 * CLAUDE.md's "Auth JWTs never live in AsyncStorage" was silently dead from
 * the first failure on. The deferral is now BUDGETED: every failure bumps
 * this counter (persisted, so the budget spans boots — the second boot
 * still seeing the migration pending is failure #2 and therefore the last
 * one), with an in-process backstop for the device where even the counter
 * write fails. Non-secret operational metadata, so AsyncStorage
 * is its correct home (the vault is often the thing that is failing).
 */
const HUB_MIGRATION_FAILURE_KEY = 'phlix_hub_migration_failures';

/** Counted deferrals a plaintext hub pair may survive. */
const MIGRATION_FAILURE_BUDGET = 2;

/**
 * S-mdata-004: the in-process leg of the budget. The persisted counter is
 * what makes the second BOOT count (the acceptance case: a keychain that
 * stays broken across a restart); this is the backstop for the device where
 * the counter write itself is what fails — an uncountable retry must not
 * become indefinite custody either, so the same budget is charged against
 * the process. Reset with the hydration memo by the test seam.
 */
let migrationDeferralsThisProcess = 0;

/**
 * Hydration idempotency memo (MW-099). loadPersistedState now runs at app
 * bootstrap (App.tsx) AND still as a belt on Settings-screen mount; the
 * restore — blob read, roster fetch, identity switch, migration sweep — must
 * execute AT MOST ONCE per process. A second caller receives the SAME
 * promise: no duplicate listServers round-trip, no second sweep racing the
 * first, no double switchServerIdentity wake-up.
 *
 * A restore that ends in the swallowed-error branch RE-ARMS the memo: the
 * vault-deferral law (M-MOBILE-12 case 4) demands the next read complete the
 * migration, and the error branch is exactly that deferral. S-mdata-004
 * budgets the retry: each deferral is counted on disk, and the Nth one (or
 * an uncountable one) ABANDONS the migration — sanitized rewrite, vault
 * sweep, forced re-auth — instead of re-arming. A clean restore — including
 * a "nothing to restore" one — is final for the process.
 */
let hubHydration: Promise<void> | null = null;

/**
 * Test seam (precedent: wsEndpoint's __resetRelayTokenProvidersForTests):
 * the memo is process-lifetime by design, so a battery that drives cold-boot
 * hydration repeatedly must be able to re-arm it between cases. The
 * S-mdata-004 in-process budget leg is process-lifetime for the same reason
 * and rides the same seam.
 */
export function __resetHubHydrationForTests(): void {
  hubHydration = null;
  migrationDeferralsThisProcess = 0;
}

/**
 * The ONE sanctioned shape of the `phlix_hub_session` blob: the JWT pair NEVER
 * lives inside it. Both writers — `persistSession` at issuance and
 * `loadPersistedState`'s migration/crash-residue sweep — serialize through this
 * builder so a sanitizing write can never drift into a token-bearing shape.
 * The retained fields are exactly the server lane's non-secret classification
 * (see SecureStorage's ISSUED_HOST_KEY docblock: endpoints and ids are
 * configuration, the minted JWTs are the secrets): connection metadata plus
 * the expiresAt/userId/displayName envelope the UI reads without the vault
 * (MW-025: `displayName` is the hub account's own username/email — the same
 * classification as `userId`, and the Settings row needs it on cold start).
 */
function buildSanitizedHubBlob(
  hubUrl: string,
  session: { expiresAt: number; userId: string; displayName?: string },
  activeServerId: string | null,
  connectionMode: ConnectionMode
): string {
  return JSON.stringify({
    hubUrl,
    session: {
      expiresAt: session.expiresAt,
      userId: session.userId,
      ...(typeof session.displayName === 'string' &&
        session.displayName !== '' && { displayName: session.displayName }),
    },
    activeServerId,
    connectionMode,
  });
}

/**
 * S-mdata-004 (finding phlix-mobile-data-010): the visible disclosure the
 * store carries when the migration budget is spent and the hub pair is
 * discarded. It rides the S-mdata-039 hydration slot (`lastHydrationError`),
 * the sanctioned cold-boot banner channel: the store itself stays
 * signed-out, so the demand to re-authenticate is both honest and seen.
 */
const HUB_MIGRATION_ABANDONED_COPY =
  'Your hub sign-in could not be moved into secure storage, so it was discarded. Please sign in to your Hub again.';

/**
 * S-mdata-005 (findings mobile-data-018 + mobile-data-046): the restore-gate
 * parser for the blob's hubUrl. The persisted marker is tamperable plaintext
 * written before this cure (and by any hand), so the boot read runs the same
 * belt as the sign-in boundary: a foreign-scheme value (`ftp://…`,
 * `javascript:…`) is REFUSED — null falls the whole restore through the
 * existing refuse-and-sweep path; a scheme-less legacy value SELF-HEALS to
 * `https://host`, and an upper-case `HTTP://` variant is lower-cased to a
 * scheme the M-MOBILE-51 ledger can actually see. Everything downstream of
 * this call (vault pin, refresh leg, sanitized rewrites, the committed
 * state) therefore only ever holds a normalized http(s) origin.
 */
function restoredHubUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value === '') {
    return null;
  }
  const scheme = value.trim().match(/^([a-z][a-z0-9+.-]*):\/\//i);
  if (
    scheme !== null &&
    scheme[1].toLowerCase() !== 'http' &&
    scheme[1].toLowerCase() !== 'https'
  ) {
    return null;
  }
  return normalizeHubUrl(value);
}

/**
 * S-mdata-004: count one deferred-migration failure. Returns TRUE when the
 * retry budget is spent — the Nth counted failure on disk (the persisted
 * leg spans reboots, so the second boot still seeing the migration pending
 * is failure #2 and the last one) or the Nth in-process failure when the
 * counter itself cannot be recorded.
 */
async function countMigrationDeferral(): Promise<boolean> {
  migrationDeferralsThisProcess += 1;
  let persistedBudgetSpent = false;
  try {
    const raw = await AsyncStorage.getItem(HUB_MIGRATION_FAILURE_KEY);
    // A foreign value under this key is not a count: start the episode at
    // this failure rather than trusting tamperable plaintext arithmetic.
    const prior = raw !== null && /^[0-9]+$/.test(raw) ? parseInt(raw, 10) : 0;
    const failures = prior + 1;
    await AsyncStorage.setItem(HUB_MIGRATION_FAILURE_KEY, String(failures));
    persistedBudgetSpent = failures >= MIGRATION_FAILURE_BUDGET;
  } catch {
    // The counter is unwritable — the persisted budget cannot be trusted
    // this boot, so only the in-process leg above carries it.
  }
  return persistedBudgetSpent || migrationDeferralsThisProcess >= MIGRATION_FAILURE_BUDGET;
}

/**
 * S-mdata-004: retire the failure count once a migration episode ends —
 * completed (the next deferral gets a fresh budget) or abandoned (the
 * custody it counted is gone). Best-effort: a stale counter only shortens
 * the NEXT episode's budget, which is the safe direction.
 */
async function clearMigrationDeferral(): Promise<void> {
  migrationDeferralsThisProcess = 0;
  try {
    await AsyncStorage.removeItem(HUB_MIGRATION_FAILURE_KEY);
  } catch {
    // Nothing to do about a storage layer that cannot erase; the next
    // deferral re-runs the same verdict against whatever count survived.
  }
}

/**
 * S-mdata-004: the budget is spent — end plaintext custody of the hub pair
 * NOW. The sanitized rewrite is the primary arm (buildSanitizedHubBlob
 * carries no token field by construction, and the non-secret envelope
 * metadata rides along — a custody cut, not a data purge); when the very
 * write being retried is what keeps failing, the blob is REMOVED instead.
 * Blob FIRST, vault SECOND: this is custody destruction, and leaving a
 * plaintext corpse to attest a wiped vault would let the next boot
 * re-migrate the pair it was supposed to destroy — an orphaned vault pair
 * without its marker is the crash-residue shape S-data-11 already sweeps.
 * Every leg is individually fail-soft: the in-memory law — this session is
 * never hydrated — holds even when the disk cannot be made to agree this
 * instant.
 */
async function abandonVaultMigration(
  hubUrl: string,
  session: { expiresAt: number; userId: string; displayName?: string },
  activeServerId: string | null,
  connectionMode: ConnectionMode
): Promise<void> {
  try {
    await AsyncStorage.setItem(
      HUB_STORAGE_KEY,
      buildSanitizedHubBlob(hubUrl, session, activeServerId, connectionMode)
    );
  } catch {
    try {
      await AsyncStorage.removeItem(HUB_STORAGE_KEY);
    } catch {
      // Fully dead storage: the caller still refuses to hydrate, and the
      // next boot reaches this same verdict through the same budget.
    }
  }
  try {
    await secureStorage.clearHubTokens();
  } catch {
    // Vault already empty or unwritable — the re-auth demand stands.
  }
  await clearMigrationDeferral();
}

/**
 * S-data-08 (finding phlix-mobile-data-004): refresh-death taxonomy for the
 * HUB credential pair, a deliberate TWIN of the server lane's private
 * `refreshProvesDeath` (S-data-20, src/api/client.ts). The two refresh paths
 * protect different credentials and must never share a catch, so the shape is
 * duplicated here rather than exported from client.ts. A 4xx answer from
 * /auth/refresh proves the rotation was refused (expired/revoked refresh
 * token) — the pair is dead and must be disposed. A transport-class failure
 * (no HTTP answer at all: down network, timeout) proves NOTHING about the
 * credential — the pair may still be valid, so it is kept and a later attempt
 * can succeed. Anything with neither shape (a local throw) fails closed as
 * death, preserving the pinned legacy behavior.
 */
const HUB_TRANSPORT_ERROR_CODES = new Set(['ERR_NETWORK', 'ETIMEDOUT', 'ECONNABORTED']);

/**
 * S-mdata-010 (finding phlix-mobile-data-013): the hub twin of
 * `provesSlowDown` (src/api/client.ts). Same law, same deliberate
 * duplication: a 429 — or a 408 that names a `Retry-After` window — from
 * `/auth/refresh` is the hub asking for a slower cadence, NOT a verdict on
 * the refresh token. The hub rate-limits harder than the server (it fronts
 * every relayed device), so a concurrent heal burst is the common case, and
 * the blanket 4xx rule was signing devices out over a throttle. Kept here
 * rather than imported for the same reason as the classifier itself.
 */
function hubRetryAfterValue(response: { headers?: unknown }): string | undefined {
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

function hubProvesSlowDown(response: { status?: number; headers?: unknown }): boolean {
  if (response.status === 429) {
    return true;
  }
  return response.status === 408 && hubRetryAfterValue(response) !== undefined;
}

function hubRefreshProvesDeath(refreshError: unknown): boolean {
  const shaped = refreshError as {
    response?: { status?: number; headers?: unknown };
    code?: string;
  };
  if (shaped.response) {
    // S-mdata-010: a slow-down answer says nothing about the pair.
    if (hubProvesSlowDown(shaped.response)) {
      return false;
    }
    const status = shaped.response.status;
    return typeof status === 'number' && status >= 400 && status < 500;
  }
  if (typeof shaped.code === 'string' && HUB_TRANSPORT_ERROR_CODES.has(shaped.code)) {
    return false;
  }
  return true;
}

/**
 * S-data-08: the one wire signal that arms the roster heal — the hub answered
 * 401, i.e. it rejected the access token we presented mid-life.
 */
function hubApiProvesUnauthorized(err: unknown): boolean {
  const status = (err as { response?: { status?: number } }).response?.status;
  return status === 401;
}

/**
 * S-data-08: single-flight memo for `refreshHubSession`. Three heal triggers
 * (roster 401, relay-mint lapse, foreground re-arm) can fire inside the same
 * tick, and every uncoalesced heal POSTs /auth/refresh with the SAME rotating
 * refresh token: a hub that rotates accepts the first leg and refuses the
 * replayed second — a 4xx, which `hubRefreshProvesDeath` reads as death —
 * signing the device out although the first heal just succeeded. In-repo
 * precedents: `ApiClient.refreshPromise` (server lane) and S-data-13
 * `inFlightMint` (relay lane).
 */
let hubRefreshInFlight: Promise<void> | null = null;

export const useHubStore = create<HubState>((set, get) => {
  /**
   * The M-MOBILE-18 switch law in one place: when the active-server identity
   * MOVES (in either direction, including to/from "none"), the previous
   * server's cached rows can no longer be addressed here and must vanish in
   * the SAME frame, and generation watchers must wake. Call BEFORE the
   * `set()` that commits the new identity — the bump notifies subscribers
   * synchronously, so any screen refetching must never be able to observe a
   * row of the server it just left. Returns the new generation, or `null`
   * when nothing moved (same-id re-select: no cascade, no wake-up stampede).
   */
  const switchServerIdentity = (nextActiveServerId: string | null): number | null => {
    if (get().activeServerId === nextActiveServerId) {
      return null;
    }
    resetServerScopedState();
    return get().serverGeneration + 1;
  };

  /**
   * S-mdata-003 (findings phlix-mobile-data-003 + phlix-mobile-data-049): the
   * ONE persist-commit seam. Every hub flip that must survive a process kill
   * runs through here, and it is the only place a store action may call
   * `persistSession`.
   *
   * The ORDER is the cure. The sanitized AsyncStorage row is the COMMIT
   * MARKER for the vault pair (S-data-11), so the durable write LEADS and the
   * memory patch TRAILS: a rejected write leaves memory exactly where it was
   * — the previous serverId, the previous session, the previous mode — which
   * is the S-data-04 end state ("memory and disk agree") reached with no
   * restoring code to run, and with no window in which a screen could
   * subscribe to a session the disk never attested. Two of the three sites
   * had it backwards: `setActiveServer` committed the flip and then FLUNG
   * `persistSession()` un-awaited, so a vault rejection was an unhandled
   * rejection sitting on a half-commit (memory on the new server, disk on the
   * old), and `setConnectionMode` never persisted at all, so a direct↔relay
   * choice died with the process and the next boot silently re-dialed the
   * other lane. `signInToHub` committed before it wrote for the same reason
   * it now does not.
   *
   * The helper fills the `error` slot from its own catch and RETURNS the
   * verdict instead of rejecting: its callers are tap handlers that own no
   * recovery path (S-data-09's honest-signature law, the S-data-04 settings
   * precedent), while `signInToHub` — whose contract has always rejected —
   * rethrows what it gets back. A successful write retires a stale
   * persist-failure notice, again per S-data-04.
   *
   * `refreshHubSession` is deliberately NOT routed here: a persist failure on
   * the refresh leg is a credential-taxonomy event, and its existing catch
   * classifies the throw through `hubRefreshProvesDeath` and disposes the pair
   * through `signOutOfHub` — the same memory/disk agreement, owned by the arm
   * that holds the credential.
   */
  const persistCommit = async (
    persist: () => Promise<void>,
    commit: () => void,
    failureCopy: string
  ): Promise<{ ok: true } | { ok: false; error: unknown }> => {
    try {
      await persist();
    } catch (err) {
      console.error('hubStore: hub session write failed:', err);
      set({ error: apiErrorMessage(err, failureCopy) });
      return { ok: false, error: err };
    }
    if (get().error !== null) {
      // S-data-04: disk and memory agree again — retire the stale notice.
      set({ error: null });
    }
    commit();
    return { ok: true };
  };

  /**
   * S-mdata-004 (finding phlix-mobile-data-010): the migration budget is
   * spent — end plaintext custody NOW, on disk AND in memory. The disk legs
   * are the module-level `abandonVaultMigration` (sanitized rewrite, vault
   * sweep, counter retirement); the memory legs here mirror `signOutOfHub`'s
   * teardown minus its disk and wire halves: the relay-identity cache is
   * evicted first, the M-MOBILE-18 switch law runs for the identity move to
   * "none" (cold boot: no move, no bump, no stampede), and the store lands
   * signed-out carrying the disclosure in the S-mdata-039 hydration slot.
   * The memory discharge is what makes "forces hub re-auth" true in THIS
   * process: loadPersistedState runs at bootstrap AND as the Settings-mount
   * belt, so the boot that spends the budget can be the second read of a
   * process whose first read already hydrated the plaintext pair — leaving
   * that session standing would serve credentials whose vault copy was just
   * destroyed and whose refresh leg can never succeed again.
   */
  const discardPlaintextCustody = async (
    hubUrl: string,
    session: { expiresAt: number; userId: string; displayName?: string },
    activeServerId: string | null,
    connectionMode: ConnectionMode
  ): Promise<void> => {
    await abandonVaultMigration(hubUrl, session, activeServerId, connectionMode);
    setHubRelayIdentity(null);
    const nextGeneration = switchServerIdentity(null);
    const patch: Partial<HubState> = {
      hubUrl: null,
      session: null,
      servers: [],
      activeServerId: null,
      effectiveServerUrl: '',
      error: null,
      lastHydrationError: HUB_MIGRATION_ABANDONED_COPY,
    };
    if (nextGeneration !== null) {
      patch.serverGeneration = nextGeneration;
    }
    set(patch);
  };

  return {
  hubUrl: null,
  session: null,
  servers: [],
  activeServerId: null,
  connectionMode: 'direct',
  effectiveServerUrl: '',
  serverGeneration: 0,
  isLoading: false,
  error: null,
  lastHydrationError: null,

  signInToHub: async (
    hubUrl: string,
    username: string,
    password: string
  ) => {
    set({ isLoading: true, error: null });
    // S-mdata-005 (findings mobile-data-018 + mobile-data-046): parse at the
    // store boundary with the ONE shared belt (HubAuthService's exported
    // normalizeHubUrl). Pre-cure the raw typed string was what the state and
    // the persisted marker held, so a scheme-less input came back next boot
    // as a malformed baseURL and `HTTP://host` became the garbage
    // `https://HTTP://host`. Every leg below — sign-in, roster, the vault
    // pin, the marker, the committed state — runs against the NORMALIZED
    // origin, which is what hubRestAuthority.hubProxyRoot() then joins into
    // config.baseURL (client.ts) as a valid http(s) root.
    const normalizedHubUrl = normalizeHubUrl(hubUrl);
    try {
      const session = await hubAuthService.signIn(normalizedHubUrl, username, password);
      const servers = await hubAuthService.listServers(normalizedHubUrl, session);

      const activeServerId = servers.length > 0 ? servers[0].serverId : null;
      const connectionMode = get().connectionMode;
      const effectiveServerUrl = resolveEffectiveUrl(
        servers.find((s) => s.serverId === activeServerId) ?? null,
        connectionMode
      );

      // S-mdata-003: the write leads the commit, so the marker and the vault
      // pair are settled before any screen can observe this session (the
      // order exemplar is useAuthStore.login, which awaits its credential
      // save before the store `set()`). A rejected write throws out of here
      // with memory untouched — the hub answer simply never became the app's
      // session, which is what "failed to sign in" is supposed to mean.
      const outcome = await persistCommit(
        () => persistSession(normalizedHubUrl, session, activeServerId, connectionMode),
        () => {
          // A sign-in that lands the user on a different active server than
          // the app last knew (cold case: null → first server) moves the
          // server identity — same atomic cascade + wake-up law as
          // setActiveServer.
          const nextGeneration = switchServerIdentity(activeServerId);
          const patch: Partial<HubState> = {
            hubUrl: normalizedHubUrl,
            session,
            servers,
            activeServerId,
            effectiveServerUrl,
            isLoading: false,
          };
          if (nextGeneration !== null) {
            patch.serverGeneration = nextGeneration;
          }
          set(patch);

          // S-data-12: bind the relay-token cache to the signed-in hub user; a
          // different account than the last holder evicts the previous
          // identity's providers before any resolve can serve them.
          setHubRelayIdentity(session.userId);
        },
        'Failed to sign in to Hub.'
      );
      if (!outcome.ok) {
        throw outcome.error;
      }
    } catch (err) {
      set({
        // M-MOBILE-34: hub failures ride the same `{ error, code }` contract —
        // parse it code-first instead of surfacing transport prose raw.
        error: apiErrorMessage(err, 'Failed to sign in to Hub.'),
        isLoading: false,
      });
      throw err;
    }
  },

  signOutOfHub: async () => {
    // S-data-12: evict the relay-token provider cache in the FIRST frame —
    // no token minted under this hub identity outlives the sign-out.
    setHubRelayIdentity(null);
    // S-data-09 (review mobile__data-010): LOCAL-FIRST teardown. The old
    // order awaited the hub revoke BEFORE the wipe, so a slow-but-alive
    // hub (30s axios timeout) froze the app signed-in — M-MOBILE-53d only
    // swallowed outright failures, not latency. The leaving lineage is
    // captured synchronously (cheap) and revoked AFTER the teardown below.
    const { hubUrl: leavingHubUrl, session: leavingSession } = get();
    // "No active server" is itself a server-identity move: every cached row
    // was addressed by the server we just left.
    const nextGeneration = switchServerIdentity(null);
    const patch: Partial<HubState> = {
      hubUrl: null,
      session: null,
      servers: [],
      activeServerId: null,
      effectiveServerUrl: '',
      error: null,
    };
    if (nextGeneration !== null) {
      patch.serverGeneration = nextGeneration;
    }
    set(patch);
    // The JWT half of the session lives in the vault — sign-out must
    // wipe it too, not just the metadata blob (M-MOBILE-05).
    // S-data-11 (finding phlix-mobile-data-024): the blob is the COMMIT
    // MARKER, so the teardown must drop the vault FIRST and remove the
    // marker LAST. A crash between the two awaits leaves marker-present /
    // vault-empty — the boot read's no-credentials arm sweeps it. The old
    // marker-first order could instead strand an orphaned vault pair that
    // no read path used to touch (the blob-absent sweep added in this
    // commit is the backstop, not the plan).
    await secureStorage.clearHubTokens();
    await AsyncStorage.removeItem(HUB_STORAGE_KEY);
    // Best-effort hub-side lineage cut (M-MOBILE-53d): HubAuthService.signOut
    // swallows every failure by design, so this last await can neither strand
    // the already-committed teardown nor reject sign-out.
    if (leavingHubUrl !== null && leavingSession !== null) {
      await hubAuthService.signOut(leavingHubUrl, leavingSession);
    }
  },

  refreshHubSession: async () => {
    // S-data-08: concurrent heals ride ONE leg (see hubRefreshInFlight).
    const inFlight = hubRefreshInFlight;
    if (inFlight !== null) {
      return inFlight;
    }
    const flight = (async () => {
      const { hubUrl, session } = get();
      if (!hubUrl || !session) {
        throw new Error('Not signed in to Hub.');
      }

      try {
        const newSession = await hubAuthService.refresh(hubUrl, session.refreshToken);
        // MW-025: the current hub answers refresh through the SAME
        // createAuthResponse leg, so the display name rides along natively. If
        // an older hub's envelope omits the user row, keep the label the device
        // already knew — the identity behind these tokens has not moved.
        const merged: HubSession =
          newSession.displayName === undefined && session.displayName !== undefined
            ? { ...newSession, displayName: session.displayName }
            : newSession;
        set({ session: merged });
        // S-data-12: same user → idempotent no-op (rotation must not drop the
        // cache); a hub answer naming a different user is an identity move.
        setHubRelayIdentity(merged.userId);
        await persistSession(
          hubUrl,
          merged,
          get().activeServerId,
          get().connectionMode
        );
      } catch (err) {
        // S-data-08 (finding phlix-mobile-data-004): classify BEFORE disposing.
        // A 4xx (or a shapeless local throw, fail-closed) proves the pair is
        // dead — sign out. A transport-class failure proves nothing about the
        // credential: the session STANDS (the next dial may mint through) and
        // only the error propagates to the trigger that healed.
        if (hubRefreshProvesDeath(err)) {
          // Refresh token expired — sign out. S-data-09: the old arm flung
          // sign-out's promise (the interface lied about `void`, so floating
          // was invisible). It is awaited now, with the teardown failure
          // swallowed — the original refresh error must stay the reason the
          // caller sees.
          await get().signOutOfHub().catch(() => undefined);
        }
        throw err;
      }
    })();
    hubRefreshInFlight = flight;
    // S-data-08: mirrors the ApiClient.refreshPromise shape — the flight is
    // awaited (so a rejection is always consumed by a rider, never floating)
    // and the memo clears in `finally` for every outcome.
    try {
      return await flight;
    } finally {
      if (hubRefreshInFlight === flight) {
        hubRefreshInFlight = null;
      }
    }
  },

  fetchServers: async () => {
    const { hubUrl, session } = get();
    if (!hubUrl || !session) {
      throw new Error('Not signed in to Hub.');
    }

    set({ isLoading: true, error: null });
    try {
      let servers: HubServer[];
      try {
        servers = await hubAuthService.listServers(hubUrl, session);
      } catch (err) {
        // S-data-08 (finding phlix-mobile-data-004): the roster-401 heal
        // trigger. The hub rejected the access token we presented (mid-life
        // expiry, revoked session, hub restart) — refresh once and replay the
        // roster with the revived pair. Any other error falls through to the
        // display arm unchanged.
        if (!hubApiProvesUnauthorized(err)) {
          throw err;
        }
        await get().refreshHubSession();
        const current = get().session;
        if (current === null) {
          // The heal disposed the pair (death-class sign-out) — surface the
          // original 401; the store already reads signed-out and the UI
          // routes on `session`, not on this error.
          throw err;
        }
        servers = await hubAuthService.listServers(hubUrl, current);
      }
      set({ servers, isLoading: false });
    } catch (err) {
      set({
        // MW-022 (review mobile__exploiter #5): hub failures ride the same
        // `{ error, code }` contract as every other lane — route through the
        // code-first `apiErrorMessage` choke point (what signInToHub already
        // does) instead of surfacing raw axios protocol prose.
        error: apiErrorMessage(err, 'Failed to fetch servers.'),
        isLoading: false,
      });
      throw err;
    }
  },

  setActiveServer: async (serverId: string) => {
    const { servers, connectionMode, hubUrl, session } = get();
    const server = servers.find((s) => s.serverId === serverId);
    if (!server) {
      return;
    }
    if (get().activeServerId === serverId) {
      // Re-selecting the active server: its caches are still the truth on
      // the wire we already speak. Waking every mounted screen to refetch
      // identical rows would be a stampede, not a cure — and S-mdata-003 adds
      // the other half: the disk already names this server, so there is no
      // write to make either (no persist churn).
      return;
    }

    const effectiveServerUrl = resolveEffectiveUrl(server, connectionMode);
    const commitSwitch = () => {
      const { session: liveSession } = get();
      if (liveSession !== session) {
        // The session moved under the write (a sign-out, a heal that
        // disposed the pair, another restore). The marker just committed
        // belongs to a lineage this store no longer speaks — dropping the
        // late flip is the same freshness arm `loadPersistedState` runs on its
        // roster leg; reviving it would put a dead hub's server back on screen.
        return;
      }
      // Order law (see switchServerIdentity): caches drop BEFORE the
      // generation bumps, so the synchronous subscriber wake-up can never
      // read a row of the server being left.
      const nextGeneration = switchServerIdentity(serverId);
      const patch: Partial<HubState> = { activeServerId: serverId, effectiveServerUrl };
      if (nextGeneration !== null) {
        patch.serverGeneration = nextGeneration;
      }
      set(patch);
    };

    if (hubUrl === null || session === null) {
      // Nothing signed in: there is no marker on disk to attest the move, so
      // memory cannot disagree with it. The flip is in-memory only.
      commitSwitch();
      return;
    }
    await persistCommit(
      () => persistSession(hubUrl, session, serverId, connectionMode),
      commitSwitch,
      'Failed to switch server.'
    );
  },

  setConnectionMode: async (mode: ConnectionMode) => {
    const { activeServerId, connectionMode, hubUrl, session } = get();
    if (connectionMode === mode) {
      // Same lane: nothing to flip in memory and no marker to rewrite — the
      // disk already names this mode (S-mdata-003, mirroring the
      // re-select-no-op law of setActiveServer).
      return;
    }

    const commitMode = () => {
      if (get().session !== session) {
        // Freshness arm, same law as setActiveServer's commit: a marker
        // written for a session the store no longer holds must not flip the
        // lane of whatever session replaced it.
        return;
      }
      // The active server is read LIVE, not captured: a switch that landed
      // during the write resolves its URL against the mode we are committing.
      const liveServer =
        get().servers.find((s) => s.serverId === get().activeServerId) ?? null;
      set({
        connectionMode: mode,
        effectiveServerUrl: resolveEffectiveUrl(liveServer, mode),
      });
    };

    if (hubUrl === null || session === null) {
      commitMode();
      return;
    }
    // S-mdata-003 (finding phlix-mobile-data-049): the mode rides the SAME
    // marker as the session, so a direct↔relay choice now survives a process
    // kill — `loadPersistedState` reads it back off the blob. The write names
    // the NEW mode (persistSession takes it as a parameter precisely because
    // this call trails nothing: the store still holds the old one).
    await persistCommit(
      () => persistSession(hubUrl, session, activeServerId, mode),
      commitMode,
      'Failed to change the connection mode.'
    );
  },

  clearError: () => set({ error: null }),

  loadPersistedState: () => {
    if (hubHydration === null) {
      hubHydration = (async () => {
    // MW-099 x M-MOBILE-12: "final" means NOTHING was deferred. Any swallowed
    // error — the outer catch or one of the vault-deferral arms below —
    // re-arms the memo so the next read completes the migration.
    let deferred = false;
    try {
      const data = await AsyncStorage.getItem(HUB_STORAGE_KEY);
      if (data) {
        // S-data-11 (finding phlix-mobile-data-029): corrupt bytes used to be
        // a silent no-restore, never a cleanup. A malformed-JSON blob threw
        // to the outer catch — which RE-ARMS the memo — so every later read
        // re-parsed the same corpse; a non-object blob returned with it still
        // resident. Both shapes are dead markers now: the blob is the commit
        // marker (persistSession writes vault FIRST, blob LAST), so a corpse
        // vouches for nothing and neither it nor the pair it once attested
        // may survive the call.
        let parsed: unknown;
        try {
          parsed = JSON.parse(data);
        } catch {
          await AsyncStorage.removeItem(HUB_STORAGE_KEY);
          await secureStorage.clearHubTokens();
          return;
        }
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          // M-MOBILE-31 — a non-object blob is corruption/tampering: nothing
          // below this line may run against it. S-data-11: and it is swept,
          // not just refused (finding phlix-mobile-data-029).
          await AsyncStorage.removeItem(HUB_STORAGE_KEY);
          await secureStorage.clearHubTokens();
          return;
        }
        const { hubUrl: rawHubUrl, session, activeServerId } = parsed as Record<string, unknown>;
        const rawMode = (parsed as Record<string, unknown>).connectionMode;
        const connectionMode: ConnectionMode =
          rawMode === 'direct' || rawMode === 'relay' ? rawMode : 'direct';
        // S-mdata-005: the hub origin is parsed through the restore-gate
        // helper BEFORE the envelope gate — a foreign-scheme or empty/
        // non-string value lands as null and fails the gate below exactly
        // like the M-MOBILE-31 refusals; a scheme-less legacy value arrives
        // already self-healed to an https origin.
        const hubUrl = restoredHubUrl(rawHubUrl);
        // Shape-validate the whole restored envelope before use (review
        // M-MOBILE-31): the old truthiness-only gate let a non-string hubUrl
        // reach fetch() and a garbage `session` reach the hydrated HubSession.
        if (
          hubUrl !== null &&
          // S-data-10 (finding phlix-mobile-data-012): `activeServerId=null`
          // is the LEGITIMATE zero-server shape — signInToHub persists null
          // when the hub hosts no servers, and buildSanitizedHubBlob accepts
          // `string | null`. Requiring a non-empty string here conflated
          // "malformed blob" with "validly roster-less": every cold boot
          // silently dropped the WHOLE restore and forced re-auth until the
          // roster filled. Truly malformed values (empty string, foreign
          // type, missing key) are still refused by this gate.
          (activeServerId === null ||
            (typeof activeServerId === 'string' && activeServerId !== '')) &&
          typeof session === 'object' &&
          session !== null &&
          typeof (session as Record<string, unknown>).expiresAt === 'number' &&
          Number.isFinite((session as Record<string, unknown>).expiresAt) &&
          typeof (session as Record<string, unknown>).userId === 'string'
        ) {
          const envelope = session as {
            expiresAt: number;
            userId: string;
            displayName?: unknown;
            accessToken?: unknown;
            refreshToken?: unknown;
          };
          // MW-025: the identity slice narrowed for the blob builder (the
          // restored JSON is `unknown` material — read, never re-cast).
          const blobIdentity = {
            expiresAt: envelope.expiresAt,
            userId: envelope.userId,
            displayName: typeof envelope.displayName === 'string' ? envelope.displayName : undefined,
          };
          // MOB-52: an expired access envelope used to be DISCARDED here,
          // sight-unseen (it rode a dead session to the hub). S-data-08 moved
          // the check BELOW the MOB-8 pin gate: the revive arm under the
          // `hydrated` construction refreshes before discarding, and the pin
          // must screen the blob before any refresh token rides to a hub.
          // Resolve the JWT pair: vault first. A pre-vault blob carries
          // them in plaintext inside `session` — migrate on first read
          // (secure-write BEFORE the sanitized blob replaces it, the
          // same never-orphan order as SecureStorage.migrateSlot). If
          // the keychain itself fails, keep using the plaintext pair
          // in memory and leave the blob in place for a retry; an
          // existing session is never orphaned.
          let accessToken: string | null = await secureStorage.getHubAccessToken();
          let refreshToken: string | null = await secureStorage.getHubRefreshToken();
          const legacyPair: { accessToken: string; refreshToken: string } | null =
            typeof envelope.accessToken === 'string' &&
            typeof envelope.refreshToken === 'string'
              ? { accessToken: envelope.accessToken, refreshToken: envelope.refreshToken }
              : null;
          if (!accessToken || !refreshToken) {
            if (legacyPair) {
              accessToken = legacyPair.accessToken;
              refreshToken = legacyPair.refreshToken;
              try {
                await secureStorage.storeHubTokens(
                  legacyPair.accessToken,
                  legacyPair.refreshToken,
                  hubUrl
                );
                await AsyncStorage.setItem(
                  HUB_STORAGE_KEY,
                  buildSanitizedHubBlob(hubUrl, blobIdentity, activeServerId, connectionMode)
                );
                // S-mdata-004: the move completed — the next episode gets a
                // fresh budget.
                await clearMigrationDeferral();
              } catch {
                // S-mdata-004 (finding phlix-mobile-data-010): the retry is
                // now BUDGETED. M-MOBILE-12 (4) left the plaintext pair
                // resident for an unbounded "next read will finish it" — a
                // permanently broken keychain never finishes it, and the
                // "Auth JWTs never live in AsyncStorage" rule was silently
                // dead from failure #1 on. The first failures keep the
                // honest degradation (plaintext stays, session stays usable,
                // memo re-arms); the Nth ends the custody instead.
                if (await countMigrationDeferral()) {
                  await discardPlaintextCustody(
                    hubUrl,
                    blobIdentity,
                    activeServerId,
                    connectionMode
                  );
                  return;
                }
                // Vault write failed — plaintext copy stays for retry.
                deferred = true;
              }
            }
          } else if (legacyPair) {
            // Crash residue (M-MOBILE-20): an earlier pass committed the vault
            // pair but died before the sanitizing rewrite — BOTH copies now
            // exist. The vault wins (we hydrate from its pair above), and the
            // plaintext half is redundant either way: sweep it, the same
            // never-orphan order law as SecureStorage.migrateSlot's
            // unconditional legacy removeItem once the secure side settled.
            // A throwing rewrite is fail-soft: the blob stays for the next
            // load to retry, and the session in memory carries the vault pair
            // regardless — the sweep is hygiene, never the credential source.
            try {
              await AsyncStorage.setItem(
                HUB_STORAGE_KEY,
                buildSanitizedHubBlob(hubUrl, blobIdentity, activeServerId, connectionMode)
              );
              // S-mdata-004: the residue is swept and the move is complete —
              // the next episode gets a fresh budget.
              await clearMigrationDeferral();
            } catch {
              // S-mdata-004: the sweep retry is budgeted exactly like the
              // migration leg above — the residue blob is the same
              // plaintext custody. The first failure keeps the M-MOBILE-20
              // fail-soft law (hydrate from the vault, next load retries);
              // the Nth ends the custody.
              if (await countMigrationDeferral()) {
                await discardPlaintextCustody(
                  hubUrl,
                  blobIdentity,
                  activeServerId,
                  connectionMode
                );
                return;
              }
              // Next load retries the sweep; the vault holds the pair.
              deferred = true;
            }
          }
          if (!accessToken || !refreshToken) {
            // No credential on either side (e.g. the OS wiped the
            // keychain under a sanitized blob): the session is not
            // usable — wsEndpoint law says "do not open the socket",
            // never "open without a credential". Sweep the corpse.
            await AsyncStorage.removeItem(HUB_STORAGE_KEY);
            await secureStorage.clearHubTokens();
            return;
          }
          // MOB-8: the minted-origin pin. A vault pair rides ONLY to the hub
          // that minted it; the blob's hubUrl is tamperable plaintext, so a
          // mismatch (or a pre-pin pair with no pin) FAILS CLOSED — sweep,
          // the user re-authenticates once. A just-migrated legacy pair was
          // pinned to this very hubUrl above (deferred write: in-memory only).
          if (!deferred) {
            const hubPin = await secureStorage.getHubIssuedHost();
            if (hubPin === null || hubPin !== hostOf(hubUrl)) {
              await AsyncStorage.removeItem(HUB_STORAGE_KEY);
              await secureStorage.clearHubTokens();
              return;
            }
          }
          // S-mdata-006 (finding mobile-data-032): the boot re-anchor. A
          // persisted `monoIssuedMs` could never be reused anyway — the
          // monotonic clock is PROCESS uptime, so the blob deliberately
          // carries no anchor at all (buildSanitizedHubBlob). Here a fresh
          // pair is stamped: `issuedAt` = the wall clock at boot,
          // `monoIssuedMs` = the monotonic clock in the same frame. The
          // session's remaining life at boot is whatever its wall-clock
          // deadline still claims (`expiresAt - issuedAt`), and from this
          // instant on that remainder is measured on the monotonic clock —
          // so a clock change after boot can neither expire a live session
          // early nor stretch a dead one. At this first frame the elapsed
          // span is 0, so `hubSessionIsExpired(hydrated)` below agrees with
          // the pre-cure wall-clock check exactly; the divergence starts the
          // moment the device clock moves.
          const bootWallSeconds = Math.floor(Date.now() / 1000);
          let hydrated: HubSession = {
            accessToken,
            refreshToken,
            expiresAt: envelope.expiresAt,
            issuedAt: bootWallSeconds,
            monoIssuedMs: monotonicNowMs(),
            userId: envelope.userId,
            ...(typeof envelope.displayName === 'string' &&
              envelope.displayName !== '' && { displayName: envelope.displayName }),
          };
          // S-data-08 (finding phlix-mobile-data-004): MOB-52 REFRESH-BEFORE-
          // DISCARD. The old arm above swept an expired envelope on the spot,
          // so a device that merely slept past `expiresAt` — while its refresh
          // token stayed valid — had to re-authenticate every cold boot. This
          // arm runs only after the MOB-8 pin gate above has passed: the pin
          // precedes the wire, so a foreign-host blob is swept with NO refresh
          // leg and the pair can only ever ride to the hub that minted it. On
          // success the vault pair is rewritten FIRST and the sanitized marker
          // LAST (S-data-11 order law) using the LOCAL `connectionMode` — the
          // store has not committed yet, so `persistSession()` would stamp it
          // with the pre-boot mode. Death-class failure keeps the legacy
          // sweep; transport-class failure DEFERS: nothing swept, nothing
          // committed, and the memo is re-armed explicitly (the early return
          // skips the `deferred` tail below — same law as the outer catch) so
          // the next read retries the revive.
          if (hubSessionIsExpired(hydrated)) {
            try {
              const fresh = await hubAuthService.refresh(hubUrl, hydrated.refreshToken);
              hydrated =
                fresh.displayName === undefined && hydrated.displayName !== undefined
                  ? { ...fresh, displayName: hydrated.displayName }
                  : fresh;
              await secureStorage.storeHubTokens(
                hydrated.accessToken,
                hydrated.refreshToken,
                hubUrl
              );
              await AsyncStorage.setItem(
                HUB_STORAGE_KEY,
                buildSanitizedHubBlob(hubUrl, hydrated, activeServerId, connectionMode)
              );
            } catch (reviveError) {
              if (hubRefreshProvesDeath(reviveError)) {
                await AsyncStorage.removeItem(HUB_STORAGE_KEY);
                await secureStorage.clearHubTokens();
                return;
              }
              hubHydration = null;
              return;
            }
          }
          // S-data-10 (finding phlix-mobile-data-020): the roster fetch used
          // to sit inside the outer try BEFORE the only set() — an offline
          // cold boot threw with hubUrl/session/tokens fully validated on
          // disk, the outer catch RE-ARMED the memo, and NOTHING committed:
          // the user was silently hub-signed-out. The commit now splits: the
          // local session lands FIRST (roster empty, URL unresolved), the
          // roster leg is a separately-caught enhancement. The switch law
          // acts on the first frame — an identity move (null → restored id,
          // or hydration under warm caches) cascades on the session commit,
          // not on roster arrival; with no roster row yet, the URL can only
          // be '' which consumers already read as "no hub server selected"
          // (M-MOBILE-49 law).
          const nextGeneration = switchServerIdentity(activeServerId);
          const patch: Partial<HubState> = {
            hubUrl,
            session: hydrated,
            servers: [],
            activeServerId,
            connectionMode,
            effectiveServerUrl: '',
          };
          if (nextGeneration !== null) {
            patch.serverGeneration = nextGeneration;
          }
          set(patch);
          // S-data-12: a cold-start restore re-binds the relay-token cache to
          // the hydrated hub user.
          setHubRelayIdentity(hydrated.userId);
          try {
            const servers = await hubAuthService.listServers(hubUrl, hydrated);
            // Freshness guard: if the store moved on during the fetch
            // (sign-out, or a different restore replaced this session), the
            // roster rows belong to an abandoned restore — drop them.
            // (No `return` here: the deferred re-arm law below must still
            // run when the migration was deferred.)
            if (get().session === hydrated) {
              const server =
                servers.find((s) => s.serverId === get().activeServerId) ??
                null;
              // Roster-only fill: the identity has not moved, so waking the
              // switch law again would be a stampede. The mode/active-id are
              // read LIVE so a mid-flight toggle or select stays coherent.
              // S-mdata-039: this leg is also "the next successful load" for
              // the hydration slot — a notice an earlier dead roster left
              // behind retires here.
              set({
                servers,
                effectiveServerUrl: resolveEffectiveUrl(
                  server,
                  get().connectionMode
                ),
                lastHydrationError: null,
              });
            }
          } catch (err) {
            // Roster failure is fail-soft BY DESIGN (data-020): the committed
            // session stands, servers hydrate empty, and fetchServers (or the
            // next cold boot) refreshes later. It must NOT reach the outer
            // catch — that arm re-arms the memo for the vault-deferral
            // migration law (M-MOBILE-12 case 4), and a dead network is not a
            // deferred migration. Fail-soft is not silent, though
            // (S-mdata-039 / finding mobile-data-043): the verdict lands in
            // the hydration slot for the ui lane's banner. The same
            // freshness guard that drops an abandoned restore's roster rows
            // keeps it from stamping its failure onto a session that has
            // since moved on.
            if (get().session === hydrated) {
              set({
                lastHydrationError: apiErrorMessage(
                  err,
                  'Failed to load your hub server list at boot.'
                ),
              });
            }
          }
        }
      } else {
        // S-data-11 (finding phlix-mobile-data-024): every crash-residue sweep
        // used to live INSIDE the `if (data)` branch — but a hub boot with NO
        // marker is exactly the orphan case. persistSession writes the vault
        // first and the blob LAST, so a vault pair with no marker is only ever
        // crash residue from an interrupted save (or the pre-S-data-11
        // sign-out order, inverted in this commit): the boot read now clears
        // it. No await guards the boot order — MW-099 deliberately fires
        // hydration without awaiting it (source-pinned in App.tsx) — and the
        // race against a concurrent sign-in is degenerate by construction:
        // the store session cannot be read before this memo resolves, the
        // Settings-screen belt shares this same once-per-process promise,
        // and persistSession trails its marker — so the only losing
        // interleaving strands the harmless marker-present/pair-empty shape,
        // which the no-credentials arm above sweeps on the next boot.
        await secureStorage.clearHubTokens();
      }
    } catch {
      // Ignore errors loading persisted state — BUT re-arm the memo: a
      // swallowed failure (the vault-deferred migration of M-MOBILE-12 (4))
      // must complete on the NEXT read, so only a clean restore is
      // once-per-process.
      hubHydration = null;
    }
    if (deferred) {
      hubHydration = null;
    }
      })();
    }
    return hubHydration;
  },
  };
});

/**
 * Resolve the effective server URL based on the active server and connection mode.
 *
 * M-MOBILE-49: the hub's roster strings are HUB-PROVIDED, so they are
 * parsed here rather than trusted verbatim — only `https://` and `http://`
 * (the ratified LAN lane, made VISIBLE by the insecure banner that
 * client.ts's rest-lane report drives) may reach the axios base. A
 * scheme-less or foreign-scheme hostname is refused with a loud drop to
 * `''`, which consumers already read as "no hub server selected" — the
 * worst silence before was a malformed string surfacing later as an axios
 * Invalid URL on every call.
 */
function resolveEffectiveUrl(
  server: HubServer | null,
  mode: ConnectionMode
): string {
  if (!server) {
    return '';
  }

  const candidate =
    mode === 'relay'
      ? // Review mobile__secnet m8: the relay lane interpolates a HUB-SUPPLIED
        // id into the path — encode it exactly like the live WS lane
        // (hubRelay.ts) and the mint (RelayTokenProvider) already do. The
        // relay.phlix.app domain itself is an estate supply-chain pin: its
        // ownership must be re-verified at each release (see FIXLOG note).
        // MW-022: this URL is BUILT, never roster-supplied — the hub's
        // /me/servers payload carries no relay hostname, so the retired
        // `relayHostname` field (always `undefined` against a real hub)
        // could only ever fall through to exactly this line.
        `https://relay.phlix.app/relay/${encodeURIComponent(server.serverId)}`
      : server.hostname;

  if (candidate.startsWith('https://') || candidate.startsWith('http://')) {
    return candidate;
  }

  console.warn(
    `hubStore: refusing non-http(s) server URL '${candidate}' from the hub roster ` +
      `(server ${server.serverId}) — falling back to the direct lane`
  );
  return '';
}

/**
 * Persist hub session.
 *
 * The two JWTs go to the keychain vault (dedicated hub slots mirroring
 * the server ACCESS/REFRESH pair); only the non-secret session envelope
 * (expiresAt/userId/displayName) plus connection metadata stays in
 * AsyncStorage.
 * This closes the hub lane of audit M1's plaintext-storage class — the
 * vault module's docblock claims every auth JWT, and hub sign-in mints
 * its own access+refresh pair (`HubAuthService.HubSession`), which the
 * old whole-session serialization leaked in the app sandbox.
 *
 * WRITE ORDER IS LAW (S-data-11, finding phlix-mobile-data-024): the vault
 * write leads and the blob write TRAILS — the AsyncStorage marker is the
 * commit point that attests the pair. A reader that finds a vault pair with
 * no marker (blob-absent or corrupt boot) treats it as crash residue and
 * sweeps it; signOutOfHub tears down in the same direction (vault first,
 * marker last). Same shape as AuthManager.saveCredentials server-side.
 *
 * S-mdata-003: the connection mode is a PARAMETER, not a live store read.
 * Every caller now runs this write BEFORE its memory commit, so a live read
 * would stamp the blob with the mode the flip is trying to leave behind — the
 * exact fiction `loadPersistedState`'s revive arm already avoids by writing
 * the local mode (see the note there). The store action names what it is
 * attesting.
 */
async function persistSession(
  hubUrl: string,
  session: HubSession,
  activeServerId: string | null,
  connectionMode: ConnectionMode
): Promise<void> {
  await secureStorage.storeHubTokens(session.accessToken, session.refreshToken, hubUrl);
  await AsyncStorage.setItem(
    HUB_STORAGE_KEY,
    buildSanitizedHubBlob(hubUrl, session, activeServerId, connectionMode)
  );
}

/**
 * S-data-08 (finding phlix-mobile-data-004): the ONE predicate every
 * automated heal trigger asks before spending a refresh leg. It exists
 * because the relay `RelayTokenProvider` is deliberately status-transparent
 * (it never throws and hides the HTTP status — a null mint is equally a dead
 * JWT or a transient blip): pairing the null with the store's own expiry stamp
 * tells them apart for free. Lapsed stamp → the dead-credential case the
 * dial ladder can never heal on its own; fresh stamp → a blip, and the
 * capped retry legs already own the recovery.
 *
 * S-mdata-006 (finding phlix-mobile-data-032): the verdict is the shared
 * {@link hubSessionIsExpired} — elapsed MONOTONIC time against the session's
 * TTL when the anchor pair is present, so a device-clock jump can neither
 * force this heal early nor extend trust past the real server expiry.
 */
export function hubSessionAccessLapsed(): boolean {
  const session = useHubStore.getState().session;
  return session !== null && hubSessionIsExpired(session);
}

/**
 * S-data-08: fire-and-forget heal entry point for the non-error callers
 * (relay-mint lapse, foreground re-arm). NEVER throws: after a death-class
 * failure the pair is already disposed through `signOutOfHub` and after a
 * transport blip the session stands for the next dial/ladder rung to retry,
 * so both read `false` to the trigger — which owns no recovery path of its
 * own. `true` means a revived pair just committed through the store, and the
 * hub-store subscriptions (relay re-sync, screens) fire on their own.
 */
export function healLapsedHubSession(): Promise<boolean> {
  if (!hubSessionAccessLapsed()) {
    return Promise.resolve(false);
  }
  return useHubStore
    .getState()
    .refreshHubSession()
    .then(() => true)
    .catch(() => false);
}

// Re-export for convenience
export type { HubSession, HubServer };

// ── S-data-23 (findings phlix-mobile-data-009/027): install the REST base
// authority. The object is installed ONCE at module load; every method reads
// LIVE store state on each dial, so sign-in, server switches, mode flips and
// sign-out are reflected on the very next request — no subscription wiring,
// no import cycle (this module already imports api/client; client.ts never
// imports this one). Semantics mirror the WS lane's law in
// syncplay/wsEndpoint.ts: relay mode reaches the hub, direct mode reaches the
// roster URL, and the vault's SERVER JWT only ever rides to the host that
// minted it (the same-origin check lives client-side, behind
// vaultMatchesActiveHost).

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

const hubRestAuthority: RestBaseAuthority = {
  hubProxyRoot(): string | null {
    const s = useHubStore.getState();
    if (s.connectionMode !== 'relay' || s.session === null || s.activeServerId === null || s.hubUrl === null) {
      return null;
    }
    // phlix-hub src/Application.php: /servers/{id}/proxy/{path} under the
    // /api/v1 group behind AuthMiddleware — hub session bearer is the auth.
    return trimTrailingSlash(s.hubUrl) + '/api/v1/servers/' + encodeURIComponent(s.activeServerId) + '/proxy';
  },
  activeServerRoot(): string | null {
    const s = useHubStore.getState();
    if (s.session === null || s.activeServerId === null) {
      return null;
    }
    // resolveEffectiveUrl: relay → hub relay origin (NOT an HTTP root — the
    // proxy arm above owns relay); direct → the roster server root.
    if (s.connectionMode === 'relay') {
      return null;
    }
    return s.effectiveServerUrl !== '' ? s.effectiveServerUrl : null;
  },
  hubAccessToken(): string | null {
    const s = useHubStore.getState();
    return s.session?.accessToken ?? null;
  },
  async refreshHubToken(): Promise<string | null> {
    const s = useHubStore.getState();
    if (s.session === null) {
      return null;
    }
    try {
      await s.refreshHubSession();
      return useHubStore.getState().session?.accessToken ?? null;
    } catch (err) {
      // S-data-08 taxonomy: a proven session death (or the sign-out that
      // follows it) means there is no hub bearer anymore — null, and the
      // caller rejects the replay honestly. A TRANSIENT refusal (429/5xx/
      // transport) leaves the session intact, so THROW: the caller's replay
      // is rejected with the truth instead of a false 'session lapsed'.
      if (hubRefreshProvesDeath(err)) {
        return null;
      }
      throw err;
    }
  },
  async vaultMatchesActiveHost(): Promise<boolean> {
    const s = useHubStore.getState();
    if (s.session === null || s.activeServerId === null || s.connectionMode === 'relay') {
      return false;
    }
    const vaultHost = await secureStorage.getIssuedHost();
    if (vaultHost === null || vaultHost === '') {
      return false;
    }
    return hostOf(s.effectiveServerUrl) === vaultHost;
  },
};

setRestBaseAuthority(hubRestAuthority);
