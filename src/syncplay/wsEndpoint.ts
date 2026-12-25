/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/syncplay/wsEndpoint.ts
/**
 * The single place that turns "where do we think the SyncPlay socket is" into
 * a concrete WebSocket endpoint — the H1/M7 wire-law fix.
 *
 * Two lanes exist and they are NOT interchangeable:
 *
 * - **Direct** — the server's dedicated SyncPlay WebSocket listener on
 *   `:8097` (`phlix-server/config/server.php`, `WebSocketServer`). The
 *   handshake (`onWebSocketConnect` → `SyncPlayAuthMiddleware`) rejects the
 *   upgrade pre-101 without a JWT; the HTTP API port has no WS upgrade at
 *   all, so the old `{apiHost}/api/v1/syncplay/ws` build never reached a
 *   listener. The worker does not inspect the path — only host, port, and
 *   credential matter — but the documented path is kept for readability.
 *   Carrier law (phlix-server 424c14d0, `docs/dev/WEBSOCKET_AUTH_CARRIERS.md`
 *   + `SyncPlayAuthMiddleware::resolveHandshakeToken()`): the server is in
 *   TRANSITIONAL DUAL-CARRIER state — priority 1 is the
 *   `Sec-WebSocket-Protocol: bearer, <jwt>` subprotocol (TARGET), priority 2
 *   the legacy `?token=` query (RETIRING). This client ships the TARGET: the
 *   token travels as the second `WebSocket` constructor value, NEVER in the
 *   URL (estate policy WEBSOCKET_URL_QUERY_REFUSED — keeping credentials off
 *   URLs also keeps them out of access/proxy logs and handshake diagnostics).
 *   The server echoes the `bearer` marker on the 101 (S355-style gate), so
 *   strict WHATWG-style clients complete the handshake. In-repo proof that
 *   RN's global WebSocket honours the 2-arg constructor:
 *   `hubRelay.ts connectHubRelaySocket()` dials `:8804` with `['bearer',
 *   token]` against the real hub today.
 * - **Relay** — the hub's `:8804/syncplay/{server_id}` relay
 *   (`SyncPlayRelayWorker`, S237): the token travels in the
 *   `Sec-WebSocket-Protocol: bearer, <token>` subprotocol and query-string
 *   tokens are refused BY DESIGN. `hubRelay.buildHubRelayUrl` is reused here
 *   rather than re-derived, so the URL law lives in exactly one module.
 *   STATUS (owner decision #14, phlix-hub cc1e128): the lane is LIVE. The hub
 *   relay now speaks the canonical `syncplay_*` catalog — it latches a
 *   connection's dialect on its first `syncplay_*` frame and answers in kind —
 *   so relay mode dials for real and this builder is the sole URL authority.
 *
 * Port: `PHLIX_SYNCPLAY_WS_PORT` (react-native-config env, same mechanism as
 * `PHLIX_BASE_URL`) overrides the `8097` default for deployments that remap
 * the listener.
 *
 * Identity pin (review mobile__exploiter M2): in DIRECT mode the dial target
 * `effectiveServerUrl` comes from the HUB's server list — a discovery trust
 * domain — while the bearer credential is the vault's SERVER JWT, minted by
 * whatever host the user actually authenticated to. The resolver therefore
 * refuses to hand that JWT to any host except the one recorded beside the
 * tokens at issuance (a mismatch or an unpinned pre-vault session throws a
 * typed `SyncPlayHostPinError` the service surfaces to the viewer — never a
 * silent fallback, never a downgrade). The hub-suggested host reaching a
 * socket at all is only ever through the RELAY lane, which presents a
 * hub-minted relay token to the hub itself: the server JWT stays home.
 */

import Config from 'react-native-config';
import { buildHubRelayUrl, sweepHubRelayIdentity } from './hubRelay';
import { createHubRelayTokenProvider } from '../hub/RelayTokenProvider';
import { secureStorage } from '../services/SecureStorage';
import { hostOf, isHttpsBase } from '../utils/serverHost';
import { useConnectionSecurityStore } from '../stores/useConnectionSecurityStore';
import { hasConfirmedCleartextTarget } from '../hub/HubAuthService';
import {
  SYNCPLAY_CLEARNTEXT_REFUSED_CODE,
  SYNCPLAY_CLEARNTEXT_REFUSED_MESSAGE,
  SYNCPLAY_HOST_MISMATCH_CODE,
  SYNCPLAY_HOST_MISMATCH_MESSAGE,
  SYNCPLAY_HOST_UNPINNED_CODE,
  SYNCPLAY_HOST_UNPINNED_MESSAGE,
} from './syncplayErrors';

/** Server SyncPlay WS listener default port (config/server.php 'syncplay' => 'port'). */
export const SYNCPLAY_WS_DEFAULT_PORT = 8097;

/** A resolved WebSocket connect target: URL plus optional subprotocol offer. */
export interface SyncPlayWsEndpoint {
  url: string;
  /**
   * Second `WebSocket` constructor value — the `Sec-WebSocket-Protocol` offer
   * for the upgrade. BOTH lanes carry their credential here (`['bearer',
   * <jwt>]`): direct per phlix-server 424c14d0 dual-carrier TARGET law, relay
   * per hub S237. Absent only if a lane ever dials unauthenticated, which the
   * resolvers refuse.
   */
  protocols?: string[];
}

/** The hub-store slice the endpoint resolver needs (injectable for tests). */
export interface SyncPlayWsSource {
  connectionMode: 'direct' | 'relay';
  /** Direct-mode server root, e.g. `https://192.168.1.100:32400`. */
  effectiveServerUrl: string;
  /** Hub origin (relay mode), e.g. `https://hub.example.com`. */
  hubUrl: string | null;
  /** Active hub server id (relay mode — the `/syncplay/{server_id}` path). */
  activeServerId: string | null;
  /**
   * LIVE reader for the current hub session JWT (authorizes the relay-token
   * mint). A callback, not a snapshot: providers cache across reconnects and
   * the session token rotates on refresh — a frozen value would eventually
   * mint against an expired JWT.
   */
  getHubAccessToken: () => string | null;
}

/**
 * The SyncPlay WS port: `PHLIX_SYNCPLAY_WS_PORT` when it parses as a valid
 * TCP port, otherwise the server default 8097. A malformed env value must not
 * produce a nonsense endpoint — it falls back (the build should not crash over
 * a typo, and the socket failing closed on a wrong port is worse than the
 * documented default).
 */
export function syncPlayWsPort(): number {
  const raw = (Config as { PHLIX_SYNCPLAY_WS_PORT?: string | number } | undefined)
    ?.PHLIX_SYNCPLAY_WS_PORT;
  const port = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number.parseInt(raw, 10) : NaN;
  if (Number.isInteger(port) && port > 0 && port <= 65535) {
    return port;
  }
  return SYNCPLAY_WS_DEFAULT_PORT;
}

/**
 * `https://` → `wss`, everything else → `ws` (M-MOBILE-50: the predicate is
 * the shared STRICT `isHttpsBase` — a malformed look-alike like
 * `httpsfoo://x` is NOT TLS and must not be dialed as if it were).
 */
export function wsScheme(baseUrl: string): 'ws' | 'wss' {
  return isHttpsBase(baseUrl) ? 'wss' : 'ws';
}

/**
 * Direct-mode LOCATION: `ws(s)://{host}:{syncplayPort}/api/v1/syncplay/ws`.
 *
 * Deliberately carries NO credential. Since phlix-server 424c14d0 the `:8097`
 * handshake takes the JWT in the `bearer, <jwt>` subprotocol (priority-1
 * TARGET carrier of the transitional dual-carrier law; `?token=` is the
 * RETIRING legacy lane — see `docs/dev/WEBSOCKET_AUTH_CARRIERS.md` and
 * `SyncPlayAuthMiddleware::resolveHandshakeToken()`). The client ships the
 * target: this builder owns host/port/path, `resolveSyncPlayWsEndpoint`
 * attaches `protocols: ['bearer', <jwt>]`, and the estate policy
 * WEBSOCKET_URL_QUERY_REFUSED is satisfied — a credential never reaches a
 * URL, hence never a log line upstream of the app. Exported for tests.
 */
export function buildDirectSyncPlayWsUrl(
  serverRoot: string,
  port: number = syncPlayWsPort()
): string {
  const scheme = wsScheme(serverRoot);
  return `${scheme}://${hostOf(serverRoot)}:${port}/api/v1/syncplay/ws`;
}

// One relay-token provider per (hub, server, hub-user) — each provider caches
// its minted token and re-mints before expiry, exactly as the pending-command
// consumer does. Re-creating it per connect would throw away the cache every
// reconnect-attempt boundary.
//
// S-mdata-029 (finding phlix-mobile-data-030): the map is LRU-capped at
// {@link RELAY_PROVIDER_MAP_CAP}. Nothing here tracks socket teardown, so an
// in-session server switch used to leave every stale (hub, server) provider —
// cached relay token and all — alive forever. Insertion order is the recency
// order (touch on hit, evict from the head on overflow), so the LIVE key
// always survives and the oldest idle pair is the one dropped. The whole-map
// clear on identity change ({@link setHubRelayIdentity}) is a SECURITY law,
// not a memory law, and stays exactly as it was.
const relayTokenProviders = new Map<string, () => Promise<string | null>>();

/**
 * S-mdata-029: hard ceiling on {@link relayTokenProviders}. A hub user with
 * more than this many servers switches back to an evicted pair and simply
 * re-mints — a fresh provider costs one minted token, an unbounded cache
 * costs every credential the session ever touched. Exported for tests.
 */
export const RELAY_PROVIDER_MAP_CAP = 8;

// S-data-12 (finding phlix-mobile-data-002): the hub user the shared provider
// cache is currently keyed for. hubStore PUSHES every identity move here —
// this module must not import hubStore (that would close a dependency cycle),
// so the store drives the setter instead of the resolver reading the store.
let hubUserIdentity: string | null = null;

/**
 * Bind the shared relay-token provider cache to the active hub user
 * (S-data-12). hubStore calls this on every identity move: sign-in, session
 * hydration, refresh, and with `null` at sign-out. A CHANGE evicts every
 * cached provider — each holds a token minted by the identity being left, and
 * user B signing into the same (hub, server) must never be served user A's
 * unexpired token. Same-value calls are a no-op, so a token rotation inside
 * one session never drops the cache.
 *
 * S-mdata-027 (finding mobile-data-015): a CHANGE now sweeps BOTH halves of
 * the relay identity — the provider cache AND the live pending-command
 * socket ({@link sweepHubRelayIdentity}). Evicting only the cache left the
 * already-open socket authenticated with the leaving account's bearer, so a
 * hub-user swap on the same (hub, server) kept delivering user A's commands
 * on user B's session until something else happened to close the lane. The
 * consumer re-opens with the new identity's config on the store write that
 * follows every identity move.
 */
export function setHubRelayIdentity(userId: string | null): void {
  if (userId === hubUserIdentity) {
    return;
  }
  hubUserIdentity = userId;
  relayTokenProviders.clear();
  sweepHubRelayIdentity(userId);
}

/**
 * A TYPED refusal from the direct lane's minted-host pin: the vault's server
 * JWT may not be carried to `effectiveServerUrl`'s host. `refusalCode` is a
 * client-local stable code (never a wire value — the contracts registry owns
 * those) and `message` is the catalog sentence from `syncplayErrors.ts`, safe
 * to show the viewer. Throwing rather than returning null is deliberate: a
 * null means "nothing to dial, stay quiet"; this is "someone tried to ride
 * your credential somewhere — SAY SO" (estate fail-loud law).
 */
export class SyncPlayHostPinError extends Error {
  readonly refusalCode: string;

  constructor(refusalCode: string, message: string) {
    super(message);
    this.name = 'SyncPlayHostPinError';
    this.refusalCode = refusalCode;
  }
}

/**
 * S-mdata-008 (finding mobile-data-023): a TYPED refusal of a CLEARNTEXT WS
 * dial the user never confirmed. The direct/relay arms below used to treat
 * `ws://` as a visibility-only concern (M-MOBILE-51's reporting seam) while
 * the offer carried a bearer credential — the same credential class the
 * MOB-31 POST gate refuses unconfirmed. The socket lane REFUSES rather than
 * prompts: a reconnect ladder that prompted would spam modals, so it reads
 * the per-process acceptance set {@link hasConfirmedCleartextTarget} the POST
 * legs write, and throws this before any ws:// endpoint is returned. Same
 * typed-throw channel as {@link SyncPlayHostPinError}.
 */
export class SyncPlayCleartextError extends Error {
  readonly refusalCode: string;

  constructor(refusalCode: string, message: string) {
    super(message);
    this.name = 'SyncPlayCleartextError';
    this.refusalCode = refusalCode;
  }
}

/**
 * Resolve the SyncPlay WS endpoint for the current connection mode.
 *
 * Returns `null` when the lane is not usable (no server root, no stored
 * server JWT, no hub session, no bound hub identity (S-data-12), or a relay
 * token that will not mint) — callers
 * must treat null as "do not open the socket", never as "open without a
 * credential": both listeners reject unauthenticated upgrades, and a tokenless
 * attempt only burns a reconnect slot.
 *
 * THROWS `SyncPlayHostPinError` when the DIRECT lane's host pin refuses: the
 * hub-suggested host is not the host that minted the vault pair, or the pair
 * predates the pin and carries no recorded origin. That is not "nothing to
 * dial" — it is an attempted credential ride, and the service surfaces it.
 */
export async function resolveSyncPlayWsEndpoint(source: SyncPlayWsSource): Promise<SyncPlayWsEndpoint | null> {
  if (source.connectionMode === 'relay') {
    const { hubUrl, activeServerId } = source;
    if (!hubUrl || !activeServerId) {
      return null;
    }
    if (!source.getHubAccessToken()) {
      return null; // signed out of the hub — the mint would only fail
    }
    // S-data-12: no bound hub identity means we cannot prove WHO a minted
    // token belongs to — refuse before a provider is even created (a live
    // access token with an unbound identity is an inconsistent state; the
    // resolver fails closed rather than guessing).
    const hubUserId = hubUserIdentity;
    if (hubUserId === null) {
      return null;
    }
    const providerKey = `${hubUrl}|${activeServerId}|${hubUserId}`;
    let provider = relayTokenProviders.get(providerKey);
    if (provider) {
      // S-mdata-029: a hit is a touch — delete+re-set moves the key to the
      // young end, so Map iteration order is least-recently-used first.
      relayTokenProviders.delete(providerKey);
      relayTokenProviders.set(providerKey, provider);
    } else {
      provider = createHubRelayTokenProvider({
        hubUrl,
        getAccessToken: source.getHubAccessToken,
        serverId: activeServerId,
        // Second identity belt inside the provider: if the bound user moves
        // while this provider sits cached, it drops its own token too.
        getUserId: () => hubUserIdentity,
      });
      relayTokenProviders.set(providerKey, provider);
      // S-mdata-029 (finding phlix-mobile-data-030): the map is bounded. A
      // server switch mid-session used to leave the pair just left cached
      // forever — stale relay tokens and host pins surviving every switch.
      // The head of iteration order is the least-recently-used entry; the
      // key we just touched can never be it.
      while (relayTokenProviders.size > RELAY_PROVIDER_MAP_CAP) {
        const lruKey = relayTokenProviders.keys().next().value as string;
        relayTokenProviders.delete(lruKey);
      }
    }
    const relayToken = await provider();
    if (!relayToken) {
      return null;
    }
    // S237 law: bearer subprotocol carrier, never a query token.
    const relayUrl = buildHubRelayUrl(hubUrl, activeServerId);
    // S-mdata-008 (finding mobile-data-023): a ws:// relay dial carries the
    // minted relay token in its bearer offer, so it is a cleartext credential
    // leg like any other — REFUSED unless this exact hub origin sits in the
    // per-process acceptance set the MOB-31 POST gate writes (the mint above
    // runs that gate on every fresh provider; this check also covers a cached
    // provider whose acceptance was revoked by a process reset). wss:// relay
    // URLs skip it entirely.
    if (relayUrl.startsWith('ws://') && !hasConfirmedCleartextTarget(hubUrl)) {
      throw new SyncPlayCleartextError(
        SYNCPLAY_CLEARNTEXT_REFUSED_CODE,
        SYNCPLAY_CLEARNTEXT_REFUSED_MESSAGE
      );
    }
    // M-MOBILE-51: the relay branch rides the same cleartext visibility law
    // as the direct return below.
    useConnectionSecurityStore.getState().mark('syncplayWs', relayUrl);
    return {
      url: relayUrl,
      protocols: ['bearer', relayToken],
    };
  }

  if (!source.effectiveServerUrl) {
    return null;
  }
  const serverJwt = await secureStorage.getAccessToken();
  if (!serverJwt) {
    return null;
  }

  // Minted-host pin (review mobile__exploiter M2). The direct bearer is the
  // vault's SERVER JWT — a credential that authenticates to exactly the host
  // that minted it. `effectiveServerUrl` is hub-supplied discovery data, so
  // the two must be shown to agree BEFORE the JWT is placed on the offer.
  const mintedHost = await secureStorage.getIssuedHost();
  if (mintedHost === null) {
    // A pre-pin migrated session: no recorded origin, so no host can be
    // proven safe. Fail closed; the viewer is asked to re-authenticate (which
    // mints a pinned pair). Never "dial anyway" over an unknown origin.
    throw new SyncPlayHostPinError(
      SYNCPLAY_HOST_UNPINNED_CODE,
      SYNCPLAY_HOST_UNPINNED_MESSAGE
    );
  }
  if (hostOf(source.effectiveServerUrl) !== mintedHost) {
    // The hub pointed at a different machine than the one the user signed in
    // to. Presenting the server JWT here is exactly the cross-domain ride the
    // review demonstrated — refuse loudly.
    throw new SyncPlayHostPinError(
      SYNCPLAY_HOST_MISMATCH_CODE,
      SYNCPLAY_HOST_MISMATCH_MESSAGE
    );
  }

  // Dual-carrier TARGET law (phlix-server 424c14d0): bearer subprotocol
  // carrier, never a query token — same offer shape the relay lane above and
  // `hubRelay.ts connectHubRelaySocket()` already ship.
  const url = buildDirectSyncPlayWsUrl(source.effectiveServerUrl);
  // S-mdata-008 (finding mobile-data-023): the M-MOBILE-51 mark below is a
  // REPORTING seam, and reporting alone no longer carries a ws:// dial whose
  // offer holds the vault JWT — that is the same cleartext credential class
  // the MOB-31 POST gate refuses. Consult the per-process acceptance set
  // BEFORE returning: an `http://` server root the user already confirmed for
  // a credential POST (sign-in, PIN leg) dials on; an unconfirmed one throws
  // a typed refusal here, and the socket is never offered the JWT. wss://
  // roots skip the check entirely (https paths untouched).
  if (url.startsWith('ws://')) {
    const serverRoot = source.effectiveServerUrl.replace(/\/+$/, '');
    if (!hasConfirmedCleartextTarget(serverRoot)) {
      throw new SyncPlayCleartextError(
        SYNCPLAY_CLEARNTEXT_REFUSED_CODE,
        SYNCPLAY_CLEARNTEXT_REFUSED_MESSAGE
      );
    }
  }
  // M-MOBILE-51 (review mobile__secnet m3): the scheme here is purely
  // baseUrl-derived (m1/m2) — when it lands on plain `ws://`, the bearer JWT
  // is on-path readable, and the user deserves the visible signal. Reporting
  // seam only; the DIAL itself is untouched law.
  useConnectionSecurityStore.getState().mark('syncplayWs', url);
  return {
    url,
    protocols: ['bearer', serverJwt],
  };
}

/** Test seam: drop the cached relay-token providers (module-level cache). */
export function __resetRelayTokenProvidersForTests(): void {
  relayTokenProviders.clear();
}

/**
 * Test seam: current size of the provider map — the S-mdata-029 bound is
 * observable without exporting the cache itself.
 */
export function __relayTokenProviderCountForTests(): number {
  return relayTokenProviders.size;
}
