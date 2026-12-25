/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/hub/RelayTokenProvider.test.ts
/**
 * S298 — hub-relay pending-command consumer (mobile half): relay token mint +
 * cache (S2a surface).
 *
 * The `:8804` socket authenticates with a client relay token, NOT the hub
 * session JWT; the provider mints per (user, server) and caches until just
 * before `expires_at` so a long-lived socket re-presents a valid token on
 * every reconnect.
 */
import { createHubRelayTokenProvider } from '../../hub/RelayTokenProvider';
import {
  setCleartextConfirmer,
  __resetCleartextConfirmForTests,
} from '../../hub/HubAuthService';

describe('createHubRelayTokenProvider', () => {
  const HUB_URL = 'http://127.0.0.1:8800';
  const SERVER_ID = 'srv-abc';
  const ACCESS_TOKEN = 'hub-session-jwt';

  // S-mdata-001 (finding mobile-data-001): the mint is a credential-bearing
  // POST (Bearer hub JWT) and now runs the shared MOB-31 gate before
  // dispatching. HUB_URL here is http://, so every pre-existing mint pin
  // needs the target pre-accepted: install an auto-approve confirmer and
  // clear the process-wide accept memo before each test (the gate legs below
  // re-install their own). The dedicated pins below prove the refusal arms.
  beforeEach(() => {
    __resetCleartextConfirmForTests();
    setCleartextConfirmer(async () => true);
  });
  afterAll(() => {
    __resetCleartextConfirmForTests();
  });

  const mintResponse = (over: Partial<{ token: string; expires_at: number }> = {}) => ({
    token: 'relay-token-1',
    expires_at: 2_000_000_000,
    ...over,
  });

  const makeFetch = (responses: unknown[]): { fetchImpl: typeof fetch; calls: Array<{ url: string; init?: RequestInit }> } => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = ((url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      const next = responses.shift();
      if (next instanceof Error) {
        return Promise.reject(next);
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(next),
      } as Response);
    }) as typeof fetch;
    return { fetchImpl, calls };
  };

  it('mints via POST /api/v1/me/servers/{id}/relay-token with the session JWT', async () => {
    let nowSec = 1_900_000_000;
    const { fetchImpl, calls } = makeFetch([mintResponse()]);
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => ACCESS_TOKEN,
      fetchImpl,
      now: () => nowSec,
    });

    const token = await provider();
    expect(token).toBe('relay-token-1');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('http://127.0.0.1:8800/api/v1/me/servers/srv-abc/relay-token');
    expect(calls[0]!.init?.method).toBe('POST');
    expect((calls[0]!.init?.headers as Record<string, string>)?.Authorization).toBe(
      'Bearer hub-session-jwt'
    );
  });

  it('serves the cached token without re-minting while fresh', async () => {
    let nowSec = 1_900_000_000;
    const { fetchImpl, calls } = makeFetch([mintResponse({ expires_at: 1_900_003_600 })]);
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => ACCESS_TOKEN,
      fetchImpl,
      now: () => nowSec,
    });

    await provider();
    nowSec = 1_900_003_500; // still 10s+ of lead time before expiry
    expect(await provider()).toBe('relay-token-1');
    expect(calls).toHaveLength(1);
  });

  it('re-mints when the cached token is within the re-mint lead of expiry', async () => {
    let nowSec = 1_900_000_000;
    const { fetchImpl, calls } = makeFetch([
      mintResponse({ token: 'relay-token-1', expires_at: 1_950_000_000 }),
      mintResponse({ token: 'relay-token-2', expires_at: 2_050_000_000 }),
    ]);
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => ACCESS_TOKEN,
      fetchImpl,
      now: () => nowSec,
    });

    expect(await provider()).toBe('relay-token-1');
    nowSec = 1_950_000_000 - 30; // 30s before expiry < 60s lead
    expect(await provider()).toBe('relay-token-2');
    expect(calls).toHaveLength(2);
  });

  it('re-mints after expiry', async () => {
    let nowSec = 1_900_000_000;
    const { fetchImpl, calls } = makeFetch([
      mintResponse({ token: 'relay-token-1', expires_at: 1_940_000_000 }),
      mintResponse({ token: 'relay-token-2', expires_at: 2_040_000_000 }),
    ]);
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => ACCESS_TOKEN,
      fetchImpl,
      now: () => nowSec,
    });

    await provider();
    nowSec = 1_950_000_000; // past expiry
    expect(await provider()).toBe('relay-token-2');
    expect(calls).toHaveLength(2);
  });

  it('returns null and clears the cache when there is no session access token', async () => {
    let hasAccess = true;
    const { fetchImpl, calls } = makeFetch([mintResponse()]);
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => (hasAccess ? ACCESS_TOKEN : null),
      fetchImpl,
      now: () => 1_900_000_000,
    });

    expect(await provider()).toBe('relay-token-1');
    hasAccess = false;
    expect(await provider()).toBeNull();
    // The stale cache was cleared — a later access re-mints rather than
    // re-serving the token minted under the old session.
    hasAccess = true;
    await provider();
    expect(calls).toHaveLength(2);
  });

  it('returns null on an HTTP failure without throwing', async () => {
    const fetchImpl = (() =>
      Promise.resolve({ ok: false, status: 403 } as Response)) as typeof fetch;
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => ACCESS_TOKEN,
      fetchImpl,
      now: () => 1_900_000_000,
    });

    await expect(provider()).resolves.toBeNull();
  });

  it('returns null when the mint response is malformed', async () => {
    const { fetchImpl } = makeFetch([{ token: '' }, { not_a_token: true }]);
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => ACCESS_TOKEN,
      fetchImpl,
      now: () => 1_900_000_000,
    });

    expect(await provider()).toBeNull();
    expect(await provider()).toBeNull();
  });

  it('returns null when the mint request throws (network failure)', async () => {
    const { fetchImpl } = makeFetch([new Error('network down')]);
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => ACCESS_TOKEN,
      fetchImpl,
      now: () => 1_900_000_000,
    });

    await expect(provider()).resolves.toBeNull();
  });

  it('S-mdata-007: a missing expires_at takes the short fallback, not the silent hour', async () => {
    let nowSec = 1_900_000_000;
    const { fetchImpl, calls } = makeFetch([{ token: 'relay-token-1' }]);
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => ACCESS_TOKEN,
      fetchImpl,
      now: () => nowSec,
    });

    expect(await provider()).toBe('relay-token-1');
    // FALLBACK_TTL_SECONDS = 300, RE_MINT_LEAD_SECONDS = 60 → fresh below
    // now + 240. The cache still absorbs the reconnect-ladder burst…
    nowSec = 1_900_000_000 + 239;
    expect(await provider()).toBe('relay-token-1');
    expect(calls).toHaveLength(1);
    // …but the unstated lifetime is re-probed in minutes, not the old silent hour.
    nowSec = 1_900_000_000 + 240;
    await provider();
    expect(calls).toHaveLength(2);
  });

  it('MOB-8: fails closed (no fetch) when the hub pin does not match or is absent', async () => {
    for (const pin of ['evil.example.net', null]) {
      const { fetchImpl, calls } = makeFetch([mintResponse()]);
      const provider = createHubRelayTokenProvider({
        hubUrl: HUB_URL,
        getIssuedHubHost: async () => pin,
        serverId: SERVER_ID,
        getAccessToken: () => ACCESS_TOKEN,
        fetchImpl,
        now: () => 1_900_000_000,
      });
      expect(await provider()).toBeNull();
      expect(calls).toHaveLength(0);
    }
  });

  // ── S-mdata-001 (finding mobile-data-001): the MOB-31 cleartext gate ──────
  //
  // The mint carries `Authorization: Bearer <hub JWT>` on a raw fetch BEYOND
  // the axios lanes — pre-cure an explicit http:// hubUrl was merely made
  // VISIBLE by the banner (review mobile__exploiter M6) and the bearer still
  // rode cleartext with zero prompt. It now runs the shared
  // confirmCleartextCredentialTarget gate before dispatching, riding mint()'s
  // never-throws arm: every refusal resolves null (consumer keeps the socket
  // closed) with ZERO fetch dispatches.
  describe('cleartext mint gate (S-mdata-001)', () => {
    it('declined prompt: resolves null with ZERO fetch dispatches', async () => {
      const confirm = jest.fn().mockResolvedValue(false);
      setCleartextConfirmer(confirm);
      const { fetchImpl, calls } = makeFetch([mintResponse()]);
      const provider = createHubRelayTokenProvider({
        hubUrl: HUB_URL,
        getIssuedHubHost: async () => '127.0.0.1',
        serverId: SERVER_ID,
        getAccessToken: () => ACCESS_TOKEN,
        fetchImpl,
        now: () => 1_900_000_000,
      });

      await expect(provider()).resolves.toBeNull();
      expect(confirm).toHaveBeenCalledWith('http://127.0.0.1:8800');
      expect(calls).toHaveLength(0);
    });

    it('no confirmer installed: fails closed — null with ZERO fetch dispatches', async () => {
      setCleartextConfirmer(null);
      const { fetchImpl, calls } = makeFetch([mintResponse()]);
      const provider = createHubRelayTokenProvider({
        hubUrl: HUB_URL,
        getIssuedHubHost: async () => '127.0.0.1',
        serverId: SERVER_ID,
        getAccessToken: () => ACCESS_TOKEN,
        fetchImpl,
        now: () => 1_900_000_000,
      });

      await expect(provider()).resolves.toBeNull();
      expect(calls).toHaveLength(0);
    });

    it('https hub never prompts and the mint rides through', async () => {
      const confirm = jest.fn().mockResolvedValue(false);
      setCleartextConfirmer(confirm);
      const { fetchImpl, calls } = makeFetch([mintResponse()]);
      const provider = createHubRelayTokenProvider({
        hubUrl: 'https://hub.example.com',
        getIssuedHubHost: async () => 'hub.example.com',
        serverId: SERVER_ID,
        getAccessToken: () => ACCESS_TOKEN,
        fetchImpl,
        now: () => 1_900_000_000,
      });

      expect(await provider()).toBe('relay-token-1');
      expect(confirm).not.toHaveBeenCalled();
      expect(calls).toHaveLength(1);
    });

    it('ordering teeth: the MOB-8 pin refusal precedes the gate — a foreign host never reaches a prompt', async () => {
      const confirm = jest.fn().mockResolvedValue(true);
      setCleartextConfirmer(confirm);
      const { fetchImpl, calls } = makeFetch([mintResponse()]);
      const provider = createHubRelayTokenProvider({
        hubUrl: HUB_URL,
        getIssuedHubHost: async () => 'evil.example.net',
        serverId: SERVER_ID,
        getAccessToken: () => ACCESS_TOKEN,
        fetchImpl,
        now: () => 1_900_000_000,
      });

      expect(await provider()).toBeNull();
      expect(confirm).not.toHaveBeenCalled();
      expect(calls).toHaveLength(0);
    });

    it('an accepted http target stays accepted: no second prompt across mints', async () => {
      const confirm = jest.fn().mockResolvedValue(true);
      setCleartextConfirmer(confirm);
      let nowSec = 1_900_000_000;
      const { fetchImpl, calls } = makeFetch([
        mintResponse({ token: 'relay-token-1', expires_at: 1_940_000_000 }),
        mintResponse({ token: 'relay-token-2', expires_at: 2_040_000_000 }),
      ]);
      const provider = createHubRelayTokenProvider({
        hubUrl: HUB_URL,
        getIssuedHubHost: async () => '127.0.0.1',
        serverId: SERVER_ID,
        getAccessToken: () => ACCESS_TOKEN,
        fetchImpl,
        now: () => nowSec,
      });

      expect(await provider()).toBe('relay-token-1');
      nowSec = 1_950_000_000; // past expiry — second mint, same target
      expect(await provider()).toBe('relay-token-2');
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(calls).toHaveLength(2);
    });
  });

  it('S-data-12: identity switch drops the cached token and re-mints for B', async () => {
    let identity: string | null = 'user-A';
    const { fetchImpl, calls } = makeFetch([
      mintResponse({ token: 'relay-token-A', expires_at: 2_000_000_000 }),
      mintResponse({ token: 'relay-token-B', expires_at: 2_000_000_000 }),
    ]);
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => ACCESS_TOKEN,
      getUserId: () => identity,
      fetchImpl,
      now: () => 1_900_000_000,
    });

    expect(await provider()).toBe('relay-token-A');
    expect(await provider()).toBe('relay-token-A'); // cached for the same identity
    expect(calls).toHaveLength(1);

    identity = 'user-B';
    expect(await provider()).toBe('relay-token-B');
    expect(calls).toHaveLength(2);
  });

  it('S-data-12: null identity fails closed and clears the cache', async () => {
    let identity: string | null = 'user-A';
    const { fetchImpl, calls } = makeFetch([
      mintResponse({ token: 'relay-token-1' }),
      mintResponse({ token: 'relay-token-2' }),
    ]);
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => ACCESS_TOKEN,
      getUserId: () => identity,
      fetchImpl,
      now: () => 1_900_000_000,
    });

    expect(await provider()).toBe('relay-token-1');
    identity = null; // signed out of the hub
    expect(await provider()).toBeNull();
    expect(calls).toHaveLength(1);
    identity = 'user-A'; // a fresh sign-in must NOT resurrect the old token
    expect(await provider()).toBe('relay-token-2');
    expect(calls).toHaveLength(2);
  });

  it('S-data-12: same identity with a rotated access token keeps serving the cache', async () => {
    let accessToken = 'hub-session-jwt-1';
    const { fetchImpl, calls } = makeFetch([mintResponse({ expires_at: 2_000_000_000 })]);
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => accessToken,
      getUserId: () => 'user-A',
      fetchImpl,
      now: () => 1_900_000_000,
    });

    expect(await provider()).toBe('relay-token-1');
    accessToken = 'hub-session-jwt-2'; // refresh inside one identity: no re-mint
    expect(await provider()).toBe('relay-token-1');
    expect(calls).toHaveLength(1);
  });

  it('S-data-13: N concurrent consumers past cache expiry share ONE mint POST', async () => {
    let nowSec = 1_900_000_000;
    const { fetchImpl, calls } = makeFetch([
      mintResponse({ token: 'relay-token-1', expires_at: 1_940_000_000 }),
      mintResponse({ token: 'relay-token-2', expires_at: 2_040_000_000 }),
    ]);
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => ACCESS_TOKEN,
      fetchImpl,
      now: () => nowSec,
    });

    expect(await provider()).toBe('relay-token-1'); // warm the cache (mint #1)
    nowSec = 1_950_000_000; // past expiry — every consumer now needs a mint

    // Promise.all enters all five synchronously up to their first await, so
    // each passes the fresh-cache check before any mint completes: exactly
    // ONE re-mint POST (mint #2) is shared by every consumer.
    const tokens = await Promise.all([
      provider(),
      provider(),
      provider(),
      provider(),
      provider(),
    ]);
    expect(calls).toHaveLength(2);
    expect(tokens).toEqual([
      'relay-token-2',
      'relay-token-2',
      'relay-token-2',
      'relay-token-2',
      'relay-token-2',
    ]);
  });

  it('S-data-13: concurrent consumers on an empty cache share ONE cold mint POST', async () => {
    const { fetchImpl, calls } = makeFetch([mintResponse({ expires_at: 2_000_000_000 })]);
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => ACCESS_TOKEN,
      fetchImpl,
      now: () => 1_900_000_000,
    });

    const tokens = await Promise.all([provider(), provider(), provider()]);
    expect(calls).toHaveLength(1);
    expect(tokens).toEqual(['relay-token-1', 'relay-token-1', 'relay-token-1']);
  });

  it('S-data-13: a failed shared mint answers null to every joiner and is not memoized', async () => {
    const { fetchImpl, calls } = makeFetch([
      new Error('network down'),
      mintResponse({ expires_at: 2_000_000_000 }),
    ]);
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => ACCESS_TOKEN,
      fetchImpl,
      now: () => 1_900_000_000,
    });

    const batch = await Promise.all([provider(), provider(), provider()]);
    expect(batch).toEqual([null, null, null]);
    expect(calls).toHaveLength(1); // the joiners never stampeded the hub

    // The failed promise was RELEASED, not cached: the next caller re-mints.
    expect(await provider()).toBe('relay-token-1');
    expect(calls).toHaveLength(2);
  });

  it('S-data-13: an in-flight mint is shared only within its identity', async () => {
    let identity: string | null = 'user-A';
    const { fetchImpl, calls } = makeFetch([
      mintResponse({ token: 'relay-token-A', expires_at: 2_000_000_000 }),
      mintResponse({ token: 'relay-token-B', expires_at: 2_000_000_000 }),
    ]);
    const provider = createHubRelayTokenProvider({
      hubUrl: HUB_URL,
      getIssuedHubHost: async () => '127.0.0.1',
      serverId: SERVER_ID,
      getAccessToken: () => ACCESS_TOKEN,
      getUserId: () => identity,
      fetchImpl,
      now: () => 1_900_000_000,
    });

    const mintForA = provider(); // starts A's mint and suspends at its first await
    identity = 'user-B'; // identity switches WHILE A's mint is still open
    const mintForB = provider();

    // B must NOT join A's mint: a token minted for A can never be served to B.
    expect(await mintForA).toBe('relay-token-A');
    expect(await mintForB).toBe('relay-token-B');
    expect(calls).toHaveLength(2);

    // Both bindings landed; a same-identity consumer is served from cache.
    expect(await provider()).toBe('relay-token-B');
    expect(calls).toHaveLength(2);
  });

  // ── S-mdata-007 (finding phlix-mobile-data-007): clamp hub-supplied expires_at ──
  //
  // Pre-cure the cache wrote `body.expires_at` through verbatim: a far-future
  // stamp (misconfigured or hostile hub) parked a revocable token for years,
  // while 0/negative/missing values made the fresh-cache check fail on EVERY
  // resolve — a mint POST per reconnect attempt on the hot path. The cache
  // write now accepts the claim only when finite AND > now + RE_MINT_LEAD,
  // clamped to now + MAX_TTL_SECONDS; anything else takes the short fallback.
  describe('expires_at clamp (S-mdata-007)', () => {
    const makeClampProvider = (
      expiresAt: unknown,
      clock: { nowSec: number }
    ) => {
      const responses: unknown[] = [
        { token: 'relay-token-1', expires_at: expiresAt },
        { token: 'relay-token-2', expires_at: expiresAt },
      ];
      const { fetchImpl, calls } = makeFetch(responses);
      const provider = createHubRelayTokenProvider({
        hubUrl: HUB_URL,
        getIssuedHubHost: async () => '127.0.0.1',
        serverId: SERVER_ID,
        getAccessToken: () => ACCESS_TOKEN,
        fetchImpl,
        now: () => clock.nowSec,
      });
      return { provider, calls };
    };

    it('far-future expires_at is clamped to now + MAX_TTL — a revocable token cannot outlive one default lifetime', async () => {
      const clock = { nowSec: 1_900_000_000 };
      const { provider, calls } = makeClampProvider(9_999_999_999, clock);

      expect(await provider()).toBe('relay-token-1');
      // Clamped expiry = now + 3600; fresh below now + 3600 - 60.
      clock.nowSec = 1_900_000_000 + 3539;
      expect(await provider()).toBe('relay-token-1');
      expect(calls).toHaveLength(1);
      // One second past the lead window the clamp forces a re-mint — the
      // year-long claim never survives past MAX_TTL.
      clock.nowSec = 1_900_000_000 + 3540;
      expect(await provider()).toBe('relay-token-2');
      expect(calls).toHaveLength(2);
    });

    it.each([
      ['0', 0],
      ['negative', -5_000],
      ['NaN', Number.NaN],
      ['Infinity', Number.POSITIVE_INFINITY],
      ['a string', '2000000000'],
      ['inside the re-mint lead', 1_900_000_060],
    ])('untrusted expires_at (%s) takes the short fallback and never spins per-resolve mints', async (_label, expiresAt) => {
      const clock = { nowSec: 1_900_000_000 };
      const { provider, calls } = makeClampProvider(expiresAt, clock);

      expect(await provider()).toBe('relay-token-1');
      // Pre-cure: 0/negative made the fresh-cache check fail instantly, so
      // EVERY reconnect resolve POSTed a mint. Now the fallback TTL absorbs
      // the ladder.
      expect(await provider()).toBe('relay-token-1');
      expect(await provider()).toBe('relay-token-1');
      expect(calls).toHaveLength(1);
      // Fallback is short: re-probed at now + 300 - 60.
      clock.nowSec = 1_900_000_000 + 240;
      expect(await provider()).toBe('relay-token-2');
      expect(calls).toHaveLength(2);
    });

    it('a short honest server TTL is accepted verbatim and re-mints cleanly instead of surfacing WS dial errors', async () => {
      const clock = { nowSec: 1_900_000_000 };
      const { provider, calls } = makeClampProvider(1_900_000_120, clock);

      expect(await provider()).toBe('relay-token-1');
      // 120s TTL > 60s lead: trusted, not clamped, cache serves inside the lead.
      clock.nowSec = 1_900_000_059;
      expect(await provider()).toBe('relay-token-1');
      expect(calls).toHaveLength(1);
      // Past the lead the provider re-mints and serves the fresh token —
      // the socket lane keeps a valid credential rather than dial-failing.
      clock.nowSec = 1_900_000_060;
      expect(await provider()).toBe('relay-token-2');
      expect(calls).toHaveLength(2);
    });
  });

  // ── S-data-30: stalled mint → abort (MINT_TIMEOUT_MS anti-hang leg) ────────
  //
  // The mint is a raw fetch carrying the hub session JWT on a socket-lane
  // consumer path; src/hub/RelayTokenProvider.ts arms an AbortController +
  // setTimeout(MINT_TIMEOUT_MS = 15_000) AROUND the dial (registered only
  // after the getIssuedHubHost pin resolves — flush microtasks before
  // probing the timer). A hub that accepts the TCP connection and then never
  // answers must burn the 15s ceiling and resolve NULL (every failure path in
  // mint() resolves null — the never-hangs promise the relay socket relies
  // on), and the released memo must let the next consumer re-mint. These
  // pins drive the stall with fake timers + an abort-aware fetch that only
  // ever rejects via the signal listener, i.e. a dial with no other outcome.
  describe('mint stall → abort (MINT_TIMEOUT_MS)', () => {
    // Microtask pump: the pin await (and the response .json chain) advance
    // without faking time; the watchdog timer itself stays armed.
    const flush = async () => {
      for (let i = 0; i < 6; i++) await Promise.resolve();
    };

    afterEach(() => {
      jest.useRealTimers();
    });

    it('a stalled mint dial carries the watchdog signal and resolves null at the ceiling — never hangs, never throws', async () => {
      jest.useFakeTimers();
      const calls: Array<{ url: string }> = [];
      let dialSignal: AbortSignal | null | undefined;
      const stallFetch = ((url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          calls.push({ url: String(url) });
          dialSignal = init?.signal;
          if (dialSignal) {
            if (dialSignal.aborted) {
              reject(new Error('AbortError: relay token mint stalled'));
              return;
            }
            dialSignal.addEventListener(
              'abort',
              () => reject(new Error('AbortError: relay token mint stalled')),
              { once: true }
            );
          }
          // No other settle path: the ONLY way out is the watchdog abort.
        })) as typeof fetch;

      const provider = createHubRelayTokenProvider({
        hubUrl: HUB_URL,
        getIssuedHubHost: async () => '127.0.0.1',
        serverId: SERVER_ID,
        getAccessToken: () => ACCESS_TOKEN,
        fetchImpl: stallFetch,
        now: () => 1_900_000_000,
      });

      let state: 'pending' | 'settled' = 'pending';
      const mint = provider();
      // Subscribe at creation (LiveTvManager.test.ts law): a settlement that
      // lands during the timer pump must not surface as an unhandled rejection.
      mint.then(() => {
        state = 'settled';
      });

      await flush();
      expect(calls).toHaveLength(1);
      expect(dialSignal).toBeInstanceOf(AbortSignal);
      expect(dialSignal!.aborted).toBe(false);
      expect(jest.getTimerCount()).toBe(1); // the watchdog is armed around the dial
      expect(state).toBe('pending'); // the hub is silent; nothing has settled

      await jest.advanceTimersByTimeAsync(15_000);
      expect(state).toBe('settled');
      // The consumer contract: the stall resolves to null (caller degrades to
      // 'no relay token'), the signal reads aborted, exactly one dial happened.
      await expect(mint).resolves.toBeNull();
      expect(dialSignal!.aborted).toBe(true);
      expect(calls).toHaveLength(1);
    });

    it('the boundary holds: at 14_999ms the dial is still open, at 15_000ms it aborts', async () => {
      jest.useFakeTimers();
      let dialSignal: AbortSignal | null | undefined;
      let dials = 0;
      const stallFetch = ((_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          dials += 1;
          dialSignal = init?.signal;
          dialSignal?.addEventListener(
            'abort',
            () => reject(new Error('AbortError: relay token mint stalled')),
            { once: true }
          );
        })) as typeof fetch;

      const provider = createHubRelayTokenProvider({
        hubUrl: HUB_URL,
        getIssuedHubHost: async () => '127.0.0.1',
        serverId: SERVER_ID,
        getAccessToken: () => ACCESS_TOKEN,
        fetchImpl: stallFetch,
        now: () => 1_900_000_000,
      });

      let state: 'pending' | 'settled' = 'pending';
      const mint = provider();
      mint.then(() => {
        state = 'settled';
      });

      await flush();
      await jest.advanceTimersByTimeAsync(14_999);
      expect(state).toBe('pending');
      expect(dialSignal?.aborted).toBe(false);

      await jest.advanceTimersByTimeAsync(1);
      expect(state).toBe('settled');
      await expect(mint).resolves.toBeNull();
      expect(dialSignal?.aborted).toBe(true);
      expect(dials).toBe(1);
    });

    it('the released memo lets the NEXT consumer mint fresh after a stalled one', async () => {
      jest.useFakeTimers();
      const calls: Array<{ url: string }> = [];
      let dials = 0;
      let dialSignal: AbortSignal | null | undefined;
      const mixedFetch = ((url: unknown, init?: RequestInit) => {
        calls.push({ url: String(url) });
        dials += 1;
        if (dials === 1) {
          return new Promise<Response>((_resolve, reject) => {
            dialSignal = init?.signal;
            dialSignal?.addEventListener(
              'abort',
              () => reject(new Error('AbortError: relay token mint stalled')),
              { once: true }
            );
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(mintResponse()),
        } as Response);
      }) as typeof fetch;

      const provider = createHubRelayTokenProvider({
        hubUrl: HUB_URL,
        getIssuedHubHost: async () => '127.0.0.1',
        serverId: SERVER_ID,
        getAccessToken: () => ACCESS_TOKEN,
        fetchImpl: mixedFetch,
        now: () => 1_900_000_000,
      });

      const first = provider();
      await flush();
      await jest.advanceTimersByTimeAsync(15_000);
      expect(await first).toBeNull();
      expect(dialSignal?.aborted).toBe(true);

      // S-data-13's finally-released memo means the stalled mint was NEVER
      // cached — the retry reaches the hub again and the token lands.
      expect(await provider()).toBe('relay-token-1');
      expect(calls).toHaveLength(2);
    });

    it('a fast mint clears its watchdog timer — no 15s timer leaks past resolution', async () => {
      jest.useFakeTimers();
      const { fetchImpl, calls } = makeFetch([mintResponse()]);
      const provider = createHubRelayTokenProvider({
        hubUrl: HUB_URL,
        getIssuedHubHost: async () => '127.0.0.1',
        serverId: SERVER_ID,
        getAccessToken: () => ACCESS_TOKEN,
        fetchImpl,
        now: () => 1_900_000_000,
      });

      expect(await provider()).toBe('relay-token-1');
      expect(calls).toHaveLength(1);
      // The clearTimeout in mint()'s finally is load-bearing: a leaked armed
      // timer here would fire into a settled provider.
      expect(jest.getTimerCount()).toBe(0);
    });
  });
});