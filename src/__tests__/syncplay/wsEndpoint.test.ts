/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/syncplay/wsEndpoint.test.ts
/**
 * Endpoint-builder law (audit H1/M7, carrier flip phlix-server 424c14d0):
 *
 * - direct lane  → `ws(s)://{host}:8097/...` location + `['bearer', <JWT>]`
 *   subprotocol (dual-carrier TARGET carrier — NEVER a query token; estate
 *   policy WEBSOCKET_URL_QUERY_REFUSED; port overridable via
 *   PHLIX_SYNCPLAY_WS_PORT);
 * - relay lane   → `ws(s)://{hubHost}:8804/syncplay/{server_id}` with the
 *   `['bearer', <relayToken>]` subprotocol and NEVER a query token (S237);
 * - no lane without its credential — the builders refuse, they do not dial
 *   tokenless sockets that both listeners reject pre-101 anyway;
 * - the direct lane never presents the SERVER JWT to a host the hub merely
 *   suggested — it dials only the host the token was MINTED for (vault-pinned
 *   at every issuance), and a mismatch/unpinned vault throws a typed refusal
 *   the service surfaces to the viewer (review mobile__exploiter M2).
 * - the relay lane keys its shared token-provider cache per hub USER and
 *   refuses to mint while no identity is bound — sign-out / account switch
 *   evicts every provider, so user B never dials :8804 with A's token
 *   (S-data-12 / phlix-mobile-data-002).
 * - S-mdata-008 (finding mobile-data-023): a ws:// return on EITHER arm
 *   carries a bearer credential in its subprotocol offer, so the resolver
 *   consults the shared MOB-31 per-process acceptance set BEFORE returning —
 *   an unconfirmed cleartext root throws a typed SyncPlayCleartextError and
 *   no endpoint (hence no socket, no JWT) is ever handed to the caller. The
 *   socket lane refuses rather than prompts; wss:// returns are untouched.
 * - S-mdata-029 (finding phlix-mobile-data-030): the relay provider cache is
 *   LRU-capped at RELAY_PROVIDER_MAP_CAP — cycling more (hub, server) keys
 *   than the cap keeps the map bounded, evicts the least-recently-used
 *   stale pairs (their cached relay tokens no longer survive every in-session
 *   server switch), and never drops the live key. The whole-map clear on
 *   identity change (S-data-12) is separate security law and stays.
 */

import Config from 'react-native-config';
import {
  buildDirectSyncPlayWsUrl,
  resolveSyncPlayWsEndpoint,
  syncPlayWsPort,
  wsScheme,
  SYNCPLAY_WS_DEFAULT_PORT,
  RELAY_PROVIDER_MAP_CAP,
  SyncPlayHostPinError,
  SyncPlayCleartextError,
  __resetRelayTokenProvidersForTests,
  __relayTokenProviderCountForTests,
  setHubRelayIdentity,
  type SyncPlayWsSource,
} from '../../syncplay/wsEndpoint';
import { secureStorage } from '../../services/SecureStorage';
import { createHubRelayTokenProvider } from '../../hub/RelayTokenProvider';
import * as hubRelayModule from '../../syncplay/hubRelay';
import {
  confirmCleartextCredentialTarget,
  setCleartextConfirmer,
  __resetCleartextConfirmForTests,
} from '../../hub/HubAuthService';
import {
  SYNCPLAY_CLEARNTEXT_REFUSED_CODE,
  SYNCPLAY_CLEARNTEXT_REFUSED_MESSAGE,
  SYNCPLAY_HOST_MISMATCH_CODE,
  SYNCPLAY_HOST_MISMATCH_MESSAGE,
  SYNCPLAY_HOST_UNPINNED_CODE,
  SYNCPLAY_HOST_UNPINNED_MESSAGE,
} from '../../syncplay/syncplayErrors';

jest.mock('../../services/SecureStorage', () => ({
  __esModule: true,
  default: { getAccessToken: jest.fn(), getIssuedHost: jest.fn() },
  secureStorage: { getAccessToken: jest.fn(), getIssuedHost: jest.fn() },
}));
jest.mock('../../hub/RelayTokenProvider', () => ({
  __esModule: true,
  createHubRelayTokenProvider: jest.fn(),
}));

const mockSecureStorage = secureStorage as jest.MockedObject<typeof secureStorage>;
const mockCreateProvider = createHubRelayTokenProvider as jest.Mock;

const directSource = (overrides: Partial<SyncPlayWsSource> = {}): SyncPlayWsSource => ({
  connectionMode: 'direct',
  effectiveServerUrl: 'https://192.168.1.100:32400',
  hubUrl: null,
  activeServerId: null,
  getHubAccessToken: () => null,
  ...overrides,
});

const relaySource = (overrides: Partial<SyncPlayWsSource> = {}): SyncPlayWsSource => ({
  connectionMode: 'relay',
  effectiveServerUrl: 'https://192.168.1.100:32400',
  hubUrl: 'https://hub.example.com',
  activeServerId: 'srv-9',
  getHubAccessToken: () => 'hub-jwt',
  ...overrides,
});

describe('buildDirectSyncPlayWsUrl — direct transport law', () => {
  it('builds the :8097 listener location, dropping the API port', () => {
    expect(buildDirectSyncPlayWsUrl('https://home.lan:32400'))
      .toBe('wss://home.lan:8097/api/v1/syncplay/ws');
    expect(buildDirectSyncPlayWsUrl('http://192.168.1.7:8096'))
      .toBe('ws://192.168.1.7:8097/api/v1/syncplay/ws');
  });

  // M-MOBILE-50 — one STRICT predicate for both WS lanes: only the exact
  // `https://` prefix dials wss. The old `startsWith('https')` counted
  // `httpsfoo://` (and a bare `https.example.com`) as TLS on this lane
  // while the relay lane required the full prefix — drift unified on the
  // security-relevant strict side, shared via utils/serverHost.isHttpsBase.
  it('maps only the exact https:// prefix to wss (shared strict predicate)', () => {
    expect(wsScheme('https://home.lan')).toBe('wss');
    expect(wsScheme('http://home.lan')).toBe('ws');
    expect(wsScheme('httpsfoo://home.lan')).toBe('ws');
    expect(wsScheme('https.home.lan')).toBe('ws');
  });

  it('carries NO credential in the URL (bearer-subprotocol flip, 424c14d0)', () => {
    // The builder's signature no longer even accepts a token — the pin is
    // that nothing query-shaped survives in the output, so a regression that
    // re-introduces `?token=` (in any encoding) reddens here.
    const url = buildDirectSyncPlayWsUrl('https://home.lan');
    expect(url).toBe('wss://home.lan:8097/api/v1/syncplay/ws');
    expect(url).not.toContain('token=');
    expect(url).not.toContain('?');
  });

  it('honours PHLIX_SYNCPLAY_WS_PORT and rejects malformed overrides', () => {
    const config = Config as { PHLIX_SYNCPLAY_WS_PORT?: string | number };
    try {
      config.PHLIX_SYNCPLAY_WS_PORT = '9123';
      expect(syncPlayWsPort()).toBe(9123);
      expect(buildDirectSyncPlayWsUrl('https://home.lan'))
        .toBe('wss://home.lan:9123/api/v1/syncplay/ws');

      config.PHLIX_SYNCPLAY_WS_PORT = 'not-a-port';
      expect(syncPlayWsPort()).toBe(SYNCPLAY_WS_DEFAULT_PORT);
      config.PHLIX_SYNCPLAY_WS_PORT = 70000;
      expect(syncPlayWsPort()).toBe(SYNCPLAY_WS_DEFAULT_PORT);
      config.PHLIX_SYNCPLAY_WS_PORT = 0;
      expect(syncPlayWsPort()).toBe(SYNCPLAY_WS_DEFAULT_PORT);
    } finally {
      delete config.PHLIX_SYNCPLAY_WS_PORT;
    }
  });
});

describe('resolveSyncPlayWsEndpoint', () => {
  // STATUS (re-stamped by the S-data-31 doc-currency sweep): the interim
  // relay-refusal guard in openSocket is REMOVED — owner decision #14 +
  // phlix-hub cc1e128 made the :8804 relay latch this client's canonical
  // syncplay_* dialect, so relay mode dials for real (RELAY POSTURE law,
  // SyncPlayService.ts). The relay cases below pin the live BUILDER law the
  // service now exercises; service-level relay behavior is pinned in
  // SyncPlayService.test.ts.
  beforeEach(() => {
    jest.clearAllMocks();
    __resetRelayTokenProvidersForTests();
    __resetCleartextConfirmForTests();
    setHubRelayIdentity('user-A');
  });

  it('direct: reads the server JWT from the vault and returns :8097 + bearer carrier', async () => {
    mockSecureStorage.getAccessToken.mockResolvedValue('vault-jwt');
    // The hub-listed host equals the minted host — the pin passes and the
    // dial law is unchanged (same-host pass-through).
    mockSecureStorage.getIssuedHost.mockResolvedValue('192.168.1.100');

    const endpoint = await resolveSyncPlayWsEndpoint(directSource());

    // Dual-carrier TARGET law (phlix-server 424c14d0): exact two-entry offer,
    // credential out of the URL entirely.
    expect(endpoint).toEqual({
      url: 'wss://192.168.1.100:8097/api/v1/syncplay/ws',
      protocols: ['bearer', 'vault-jwt'],
    });
  });

  it('direct: refuses when the vault holds no token (no tokenless dial)', async () => {
    mockSecureStorage.getAccessToken.mockResolvedValue(null);

    await expect(resolveSyncPlayWsEndpoint(directSource())).resolves.toBeNull();
  });

  it('direct: refuses with no server root', async () => {
    mockSecureStorage.getAccessToken.mockResolvedValue('vault-jwt');

    await expect(
      resolveSyncPlayWsEndpoint(directSource({ effectiveServerUrl: '' }))
    ).resolves.toBeNull();
  });

  // ── Minted-host pin (review mobile__exploiter M2) ───────────────────────
  // The direct lane must never ride the server JWT to a host the hub merely
  // SUGGESTED. `effectiveServerUrl` comes from the hub's /me/servers payload
  // (a discovery trust domain); the vault JWT belongs to the server-auth
  // domain. The dial is legal only when both agree on the host.

  it('direct: refuses to ride the JWT to a hub-suggested host (mismatch throws, never dials)', async () => {
    mockSecureStorage.getAccessToken.mockResolvedValue('victim-jwt');
    mockSecureStorage.getIssuedHost.mockResolvedValue('home.lan');

    const attempt = resolveSyncPlayWsEndpoint(
      directSource({ effectiveServerUrl: 'https://attacker.example:32400' })
    );

    await expect(attempt).rejects.toBeInstanceOf(SyncPlayHostPinError);
    await expect(attempt).rejects.toMatchObject({
      refusalCode: SYNCPLAY_HOST_MISMATCH_CODE,
      message: SYNCPLAY_HOST_MISMATCH_MESSAGE,
    });
  });

  it('direct: refuses an unpinned vault session instead of trusting any host', async () => {
    mockSecureStorage.getAccessToken.mockResolvedValue('legacy-jwt');
    mockSecureStorage.getIssuedHost.mockResolvedValue(null);

    await expect(resolveSyncPlayWsEndpoint(directSource())).rejects.toMatchObject({
      refusalCode: SYNCPLAY_HOST_UNPINNED_CODE,
      message: SYNCPLAY_HOST_UNPINNED_MESSAGE,
    });
  });

  it('direct: pins the host, not the port or case — same host on another port passes', async () => {
    mockSecureStorage.getAccessToken.mockResolvedValue('vault-jwt');
    mockSecureStorage.getIssuedHost.mockResolvedValue('login.example');

    const endpoint = await resolveSyncPlayWsEndpoint(
      directSource({ effectiveServerUrl: 'https://Login.Example:32400' })
    );

    // The direct lane deliberately port-hops to :8097, so the anchor is the
    // hostname alone; case folds because BOTH sides normalize identically.
    expect(endpoint).toEqual({
      url: 'wss://login.example:8097/api/v1/syncplay/ws',
      protocols: ['bearer', 'vault-jwt'],
    });
  });

  it('direct: refuses before any endpoint value exists — the token never reaches a return path', async () => {
    mockSecureStorage.getAccessToken.mockResolvedValue('vault-jwt');
    mockSecureStorage.getIssuedHost.mockResolvedValue('home.lan');

    await expect(
      resolveSyncPlayWsEndpoint(directSource({ effectiveServerUrl: 'http://evil.test:8096' }))
    ).rejects.toMatchObject({ refusalCode: SYNCPLAY_HOST_MISMATCH_CODE });
  });

  it('relay: the pin is a DIRECT-lane law — the hub channel rides the hub token untouched', async () => {
    // Deliberately mismatched minted host: relay mode dials the HUB with a
    // hub-minted relay token, so the server JWT's origin is irrelevant here.
    mockSecureStorage.getIssuedHost.mockResolvedValue('some.other.host');
    mockCreateProvider.mockImplementation(() => async () => 'relay-token-1');

    const endpoint = await resolveSyncPlayWsEndpoint(relaySource());

    expect(endpoint).toEqual({
      url: 'wss://hub.example.com:8804/syncplay/srv-9',
      protocols: ['bearer', 'relay-token-1'],
    });
  });

  it('relay: delegates URL to hubRelay.buildHubRelayUrl and carries the bearer subprotocol', async () => {
    mockCreateProvider.mockImplementation(
      () => async () => 'relay-token-1'
    );

    const endpoint = await resolveSyncPlayWsEndpoint(relaySource());

    expect(endpoint).toEqual({
      url: 'wss://hub.example.com:8804/syncplay/srv-9',
      protocols: ['bearer', 'relay-token-1'],
    });
    expect(endpoint!.url).not.toContain('token='); // S237: query refused by the relay
    expect(mockCreateProvider).toHaveBeenCalledWith({
      hubUrl: 'https://hub.example.com',
      getAccessToken: expect.any(Function),
      serverId: 'srv-9',
      getUserId: expect.any(Function),
    });
  });

  it('relay: reuses ONE cached token provider per (hub, server, user) across resolves', async () => {
    mockCreateProvider.mockImplementation(() => async () => 'relay-token-1');

    await resolveSyncPlayWsEndpoint(relaySource());
    await resolveSyncPlayWsEndpoint(relaySource());

    expect(mockCreateProvider).toHaveBeenCalledTimes(1);
  });

  it('relay: refuses without hubUrl/serverId or a live hub session', async () => {
    mockCreateProvider.mockImplementation(() => async () => 'relay-token-1');

    await expect(
      resolveSyncPlayWsEndpoint(relaySource({ hubUrl: null }))
    ).resolves.toBeNull();
    await expect(
      resolveSyncPlayWsEndpoint(relaySource({ activeServerId: null }))
    ).resolves.toBeNull();
    await expect(
      resolveSyncPlayWsEndpoint(relaySource({ getHubAccessToken: () => null }))
    ).resolves.toBeNull();
    // Unsigned-out hub: the mint must not even be attempted.
    expect(mockCreateProvider).not.toHaveBeenCalled();
  });

  it('relay: refuses when the token mint itself returns null', async () => {
    mockCreateProvider.mockImplementation(() => async () => null);

    await expect(resolveSyncPlayWsEndpoint(relaySource())).resolves.toBeNull();
  });

  it('relay: refuses while no hub identity is bound (no provider, no mint)', async () => {
    mockCreateProvider.mockImplementation(() => async () => 'relay-token-1');
    setHubRelayIdentity(null);

    await expect(resolveSyncPlayWsEndpoint(relaySource())).resolves.toBeNull();
    // The identity gate sits BEFORE the provider is built — nothing minted.
    expect(mockCreateProvider).not.toHaveBeenCalled();
  });

  it('relay: keys providers per (hub, server, user) — B never reuses A provider', async () => {
    mockCreateProvider.mockImplementation(() => async () => 'relay-token-1');

    await resolveSyncPlayWsEndpoint(relaySource());
    setHubRelayIdentity('user-B');
    await resolveSyncPlayWsEndpoint(relaySource());

    expect(mockCreateProvider).toHaveBeenCalledTimes(2);
  });

  it('relay: sign-out evicts the cached provider — re-sign-in re-creates it', async () => {
    mockCreateProvider.mockImplementation(() => async () => 'relay-token-1');

    await resolveSyncPlayWsEndpoint(relaySource());
    setHubRelayIdentity(null); // hubStore at sign-out…
    setHubRelayIdentity('user-A'); // …and a fresh sign-in of the SAME user
    await resolveSyncPlayWsEndpoint(relaySource());

    expect(mockCreateProvider).toHaveBeenCalledTimes(2);
  });

  it('relay: S-data-12 behavior — B after A sign-out never dials with A token', async () => {
    mockCreateProvider.mockImplementation(
      (options: { getUserId: () => string | null }) => async () =>
        `relay-token-for-${options.getUserId()}`
    );

    const first = await resolveSyncPlayWsEndpoint(relaySource());
    expect(first).toEqual({
      url: 'wss://hub.example.com:8804/syncplay/srv-9',
      protocols: ['bearer', 'relay-token-for-user-A'],
    });

    setHubRelayIdentity(null); // A signs out…
    setHubRelayIdentity('user-B'); // …B signs in to the SAME hub + server
    const second = await resolveSyncPlayWsEndpoint(relaySource());
    expect(second).toEqual({
      url: 'wss://hub.example.com:8804/syncplay/srv-9',
      protocols: ['bearer', 'relay-token-for-user-B'],
    });
    expect(second!.protocols).not.toContain('relay-token-for-user-A');
  });

  // S-mdata-027 (finding mobile-data-015): the sweep is BOTH halves now —
  // evicting only the provider cache left the live pending-command socket
  // authenticated with the leaving account's bearer. The cache law is pinned
  // above; this pins the socket-sweep wiring (the sweep's own semantics are
  // pinned in hubRelay.test.ts).
  it('relay: an identity CHANGE sweeps the live socket alongside the cache; same-value calls do not', () => {
    // beforeEach bound 'user-A'; the spy must not miss the change it guards.
    const sweepSpy = jest
      .spyOn(hubRelayModule, 'sweepHubRelayIdentity')
      .mockImplementation(() => undefined);
    try {
      setHubRelayIdentity('user-A'); // same-value: no cache drop, no socket sweep
      expect(sweepSpy).not.toHaveBeenCalled();

      setHubRelayIdentity('user-B'); // a change sweeps BOTH halves
      expect(sweepSpy).toHaveBeenCalledTimes(1);
      expect(sweepSpy).toHaveBeenCalledWith('user-B');
      expect(__relayTokenProviderCountForTests()).toBe(0);

      setHubRelayIdentity(null); // sign-out sweeps too
      expect(sweepSpy).toHaveBeenCalledTimes(2);
      expect(sweepSpy).toHaveBeenCalledWith(null);
    } finally {
      sweepSpy.mockRestore();
      setHubRelayIdentity('user-A'); // leave the module as beforeEach found it
    }
  });
});

// ── S-mdata-008 (finding mobile-data-023): the ws:// cleartext gate ─────────
// Both arms return a bearer-subprotocol offer carrying a credential (the
// vault JWT on direct, the minted relay token on relay). M-MOBILE-51's mark()
// only made a ws:// dial VISIBLE; this law makes an UNCONFIRMED ws:// dial
// REFUSED — the resolver consults the shared MOB-31 per-process acceptance set
// the POST legs write, and throws a typed SyncPlayCleartextError before any
// endpoint (and therefore any credential) reaches the caller. wss:// returns
// never consult it; an acceptance-set hit dials without a prompt.
describe('resolveSyncPlayWsEndpoint — cleartext ws:// gate', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    __resetRelayTokenProvidersForTests();
    __resetCleartextConfirmForTests();
    setHubRelayIdentity('user-A');
  });
  afterEach(() => {
    __resetCleartextConfirmForTests();
  });

  it('direct: an UNCONFIRMED http:// root throws before the JWT is returned', async () => {
    mockSecureStorage.getAccessToken.mockResolvedValue('vault-jwt');
    // Host pin passes (minted host == dial host) so the ONLY thing that can
    // stop this dial is the cleartext gate.
    mockSecureStorage.getIssuedHost.mockResolvedValue('192.168.1.100');

    const attempt = resolveSyncPlayWsEndpoint(
      directSource({ effectiveServerUrl: 'http://192.168.1.100:32400' })
    );

    await expect(attempt).rejects.toBeInstanceOf(SyncPlayCleartextError);
    await expect(
      resolveSyncPlayWsEndpoint(directSource({ effectiveServerUrl: 'http://192.168.1.100:32400' }))
    ).rejects.toMatchObject({
      refusalCode: SYNCPLAY_CLEARNTEXT_REFUSED_CODE,
      message: SYNCPLAY_CLEARNTEXT_REFUSED_MESSAGE,
    });
  });

  it('direct: an acceptance-set hit dials ws:// with NO prompt installed', async () => {
    mockSecureStorage.getAccessToken.mockResolvedValue('vault-jwt');
    mockSecureStorage.getIssuedHost.mockResolvedValue('192.168.1.100');
    // A credential POST earlier in the process cleared this exact root…
    setCleartextConfirmer(async () => true);
    await confirmCleartextCredentialTarget('http://192.168.1.100:32400', 'Sign-in', 'server');
    // …then remove the prompt entirely: the gate reads the set, hits, and
    // returns without ever touching a confirmer.
    setCleartextConfirmer(null);

    const endpoint = await resolveSyncPlayWsEndpoint(
      directSource({ effectiveServerUrl: 'http://192.168.1.100:32400' })
    );

    expect(endpoint).toEqual({
      url: 'ws://192.168.1.100:8097/api/v1/syncplay/ws',
      protocols: ['bearer', 'vault-jwt'],
    });
  });

  it('direct: a wss:// root is untouched — no set read, no prompt needed', async () => {
    mockSecureStorage.getAccessToken.mockResolvedValue('vault-jwt');
    mockSecureStorage.getIssuedHost.mockResolvedValue('192.168.1.100');
    // No confirmer, nothing in the set — https must still dial.
    setCleartextConfirmer(null);

    const endpoint = await resolveSyncPlayWsEndpoint(
      directSource({ effectiveServerUrl: 'https://192.168.1.100:32400' })
    );

    expect(endpoint).toEqual({
      url: 'wss://192.168.1.100:8097/api/v1/syncplay/ws',
      protocols: ['bearer', 'vault-jwt'],
    });
  });

  it('relay: an UNCONFIRMED http:// hub throws before the relay token is returned', async () => {
    mockCreateProvider.mockImplementation(() => async () => 'relay-token-1');

    const attempt = resolveSyncPlayWsEndpoint(
      relaySource({ hubUrl: 'http://hub.example.com' })
    );

    await expect(attempt).rejects.toBeInstanceOf(SyncPlayCleartextError);
    await expect(
      resolveSyncPlayWsEndpoint(relaySource({ hubUrl: 'http://hub.example.com' }))
    ).rejects.toMatchObject({ refusalCode: SYNCPLAY_CLEARNTEXT_REFUSED_CODE });
  });

  it('relay: an acceptance-set hit dials ws:// with NO prompt installed', async () => {
    mockCreateProvider.mockImplementation(() => async () => 'relay-token-1');
    setCleartextConfirmer(async () => true);
    await confirmCleartextCredentialTarget('http://hub.example.com', 'Sign-in', 'hub');
    setCleartextConfirmer(null);

    const endpoint = await resolveSyncPlayWsEndpoint(
      relaySource({ hubUrl: 'http://hub.example.com' })
    );

    expect(endpoint).toEqual({
      url: 'ws://hub.example.com:8804/syncplay/srv-9',
      protocols: ['bearer', 'relay-token-1'],
    });
  });

  it('relay: a wss:// hub is untouched by the gate', async () => {
    mockCreateProvider.mockImplementation(() => async () => 'relay-token-1');
    setCleartextConfirmer(null);

    const endpoint = await resolveSyncPlayWsEndpoint(
      relaySource({ hubUrl: 'https://hub.example.com' })
    );

    expect(endpoint).toEqual({
      url: 'wss://hub.example.com:8804/syncplay/srv-9',
      protocols: ['bearer', 'relay-token-1'],
    });
  });
});

// ── S-mdata-029 (finding phlix-mobile-data-030): the provider map is bounded ─
// Every (hub, server, user) triple ever dialed used to keep its provider —
// cached relay token included — for the life of the process, so an in-session
// server switch left stale pairs surviving indefinitely. The map is now
// LRU-capped: a hit touches its key to the young end, an insert past
// RELAY_PROVIDER_MAP_CAP drops the least-recently-used entry. The live key is
// by definition just touched, so it always survives; a fully idle pair falls
// out and simply re-mints when dialed again. The whole-map clear on identity
// change (S-data-12) is untouched law — pinned again here so a future
// "cleanup" of the eviction path cannot weaken it.
describe('relay provider cache — S-mdata-029 LRU bound', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    __resetRelayTokenProvidersForTests();
    __resetCleartextConfirmForTests();
    setHubRelayIdentity('user-A');
  });

  // Each provider mints a token tagged with its serverId, so "which provider
  // answered" is observable through the returned bearer offer.
  const taggedProviders = () =>
    mockCreateProvider.mockImplementation(
      (options: { serverId: string }) => async () => `tok-${options.serverId}`
    );

  const dial = (serverId: string) =>
    resolveSyncPlayWsEndpoint(relaySource({ activeServerId: serverId }));

  it('cycles N>cap keys: the map never exceeds the cap', async () => {
    taggedProviders();
    const cycles = RELAY_PROVIDER_MAP_CAP * 3;
    for (let i = 0; i < cycles; i += 1) {
      await dial(`srv-${i}`);
    }
    expect(__relayTokenProviderCountForTests()).toBe(RELAY_PROVIDER_MAP_CAP);
  });

  it('the live key survives the cycle — re-dial reuses its provider, no re-mint', async () => {
    taggedProviders();
    for (let i = 0; i < RELAY_PROVIDER_MAP_CAP + 2; i += 1) {
      await dial(`srv-${i}`);
    }
    const creates = mockCreateProvider.mock.calls.length;

    // The LAST dialed server is the live one: its provider must still be
    // cached (same token, no new provider).
    const live = await dial(`srv-${RELAY_PROVIDER_MAP_CAP + 1}`);
    expect(live).toEqual({
      url: `wss://hub.example.com:8804/syncplay/srv-${RELAY_PROVIDER_MAP_CAP + 1}`,
      protocols: ['bearer', `tok-srv-${RELAY_PROVIDER_MAP_CAP + 1}`],
    });
    expect(mockCreateProvider.mock.calls.length).toBe(creates);
    expect(__relayTokenProviderCountForTests()).toBe(RELAY_PROVIDER_MAP_CAP);
  });

  it('eviction is LRU, not FIFO — a touched stale key outlives an untouched one', async () => {
    taggedProviders();
    // Fill to exactly the cap: srv-0 … srv-(cap-1), oldest first.
    for (let i = 0; i < RELAY_PROVIDER_MAP_CAP; i += 1) {
      await dial(`srv-${i}`);
    }
    // Touch srv-0 — it moves to the young end, srv-1 becomes least-recently-used.
    await dial('srv-0');
    // Overflow insert: the head (srv-1) must be the one dropped, NOT srv-0.
    await dial('srv-new');

    const creates = mockCreateProvider.mock.calls.length;
    // srv-0 survived: re-dial reuses it.
    const survivor = await dial('srv-0');
    expect(survivor!.protocols).toEqual(['bearer', 'tok-srv-0']);
    expect(mockCreateProvider.mock.calls.length).toBe(creates);

    // srv-1 was evicted: re-dial re-creates its provider.
    const evicted = await dial('srv-1');
    expect(evicted!.protocols).toEqual(['bearer', 'tok-srv-1']);
    expect(mockCreateProvider.mock.calls.length).toBe(creates + 1);
  });

  it('identity change still clears the WHOLE map (S-data-12 law untouched by the cap)', async () => {
    taggedProviders();
    for (let i = 0; i < RELAY_PROVIDER_MAP_CAP; i += 1) {
      await dial(`srv-${i}`);
    }
    expect(__relayTokenProviderCountForTests()).toBe(RELAY_PROVIDER_MAP_CAP);

    setHubRelayIdentity('user-B');
    expect(__relayTokenProviderCountForTests()).toBe(0);
  });
});
