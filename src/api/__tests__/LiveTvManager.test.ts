/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/__tests__/LiveTvManager.test.ts
//
// The global jest.setup.js axios mock does not provide `isAxiosError`, so this
// suite supplies its own axios mock that recognises errors carrying an
// `isAxiosError` flag (mirroring real axios) — needed for `isNotConfiguredError`.
jest.mock('axios', () => ({
  __esModule: true,
  default: {
    isAxiosError: (e: unknown): boolean =>
      typeof e === 'object' && e !== null && (e as { isAxiosError?: boolean }).isAxiosError === true,
  },
}));

import {
  liveTvManager,
  isNotConfiguredError,
  LiveTvEnvelopeError,
} from '../LiveTvManager';
import apiClient, {
  getApiBaseUrl,
  buildRequestHeaders,
  absolutizeApiPath,
  refreshAccessToken,
} from '../client';
import { useConnectionSecurityStore } from '../../stores/useConnectionSecurityStore';
import type { Channel, Program, Recording, SeriesRule } from '../../types/livetv';

jest.mock('../client', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
  getApiBaseUrl: jest.fn(() => 'https://srv.example/api/v1'),
  buildRequestHeaders: jest.fn(async () => ({ Authorization: 'Bearer tok' })),
  // S-data-22: the stream lane joins against the server root through the
  // shared choke point (mock stands in for getServerRoot()+path) and takes its
  // 401-refresh door through the shared seam (never re-implements it).
  absolutizeApiPath: jest.fn((v: string) =>
    v.startsWith('http') ? v : 'https://srv.example' + v,
  ),
  refreshAccessToken: jest.fn(async () => 'fresh-tok'),
}));

const mockedClient = apiClient as jest.Mocked<typeof apiClient>;
const mockedGetApiBaseUrl = getApiBaseUrl as jest.MockedFunction<typeof getApiBaseUrl>;
const mockedBuildHeaders = buildRequestHeaders as jest.MockedFunction<
  typeof buildRequestHeaders
>;
const mockedAbsolutize = absolutizeApiPath as jest.MockedFunction<
  typeof absolutizeApiPath
>;
const mockedRefresh = refreshAccessToken as jest.MockedFunction<
  typeof refreshAccessToken
>;

const sampleChannel: Channel = {
  id: 'c1',
  name: 'BBC One',
  number: 101,
  type: 'tv',
  visibility: 'visible',
};

const sampleProgram: Program = {
  id: 'p1',
  channel_id: 'c1',
  title: 'News',
  start_time: 1000,
  end_time: 2000,
};

const sampleRecording: Recording = {
  id: 'r1',
  channel_id: 'c1',
  title: 'News',
  start_time: 1000,
  end_time: 2000,
  status: 'pending',
};

const sampleRule: SeriesRule = {
  id: 'sr1',
  title: 'Doctor Who',
};

/** Build an axios-like error (flagged + response.status) for notConfigured tests. */
const axiosErrorWithStatus = (status: number): unknown => ({
  isAxiosError: true,
  message: 'boom',
  response: { status },
});

describe('LiveTvManager', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedGetApiBaseUrl.mockReturnValue('https://srv.example/api/v1');
    mockedBuildHeaders.mockResolvedValue({ Authorization: 'Bearer tok' });
    mockedAbsolutize.mockImplementation((v: string) =>
      v.startsWith('http') ? v : 'https://srv.example' + v,
    );
    mockedRefresh.mockResolvedValue('fresh-tok');
  });

  // ── Channels ──
  it('getChannels GETs /admin/livetv/channels and unwraps .channels', async () => {
    mockedClient.get.mockResolvedValue({ success: true, channels: [sampleChannel] });
    const result = await liveTvManager.getChannels();
    expect(mockedClient.get).toHaveBeenCalledWith('/admin/livetv/channels');
    expect(result).toEqual([sampleChannel]);
  });

  // S-mdata-034 (finding mobile-data-014): the blind unwrap used to ship
  // undefined/200-junk to the store, where it died in a downstream .map
  // TypeError. The guard refuses at the boundary with a typed error.
  it('getChannels throws LiveTvEnvelopeError when the channels key is missing', async () => {
    mockedClient.get.mockResolvedValue({ success: true } as never);
    await expect(liveTvManager.getChannels()).rejects.toBeInstanceOf(
      LiveTvEnvelopeError,
    );
    await expect(liveTvManager.getChannels()).rejects.toThrow(
      /cannot read/,
    );
  });

  it('getChannels throws LiveTvEnvelopeError on a success:false envelope', async () => {
    mockedClient.get.mockResolvedValue({
      success: false,
      channels: [sampleChannel],
    } as never);
    await expect(liveTvManager.getChannels()).rejects.toMatchObject({
      refusalCode: 'invalid_channels_envelope',
    });
  });

  it('getChannels throws LiveTvEnvelopeError on 200-junk (channels not an array)', async () => {
    mockedClient.get.mockResolvedValue({
      success: true,
      channels: 'not-a-list',
    } as never);
    await expect(liveTvManager.getChannels()).rejects.toBeInstanceOf(
      LiveTvEnvelopeError,
    );
  });

  it('getChannel GETs /admin/livetv/channels/{id} and unwraps .channel', async () => {
    mockedClient.get.mockResolvedValue({ success: true, channel: sampleChannel });
    const result = await liveTvManager.getChannel('c1');
    expect(mockedClient.get).toHaveBeenCalledWith('/admin/livetv/channels/c1');
    expect(result).toEqual(sampleChannel);
  });

  it('updateChannel PUTs name+enabled and unwraps .channel', async () => {
    mockedClient.put.mockResolvedValue({ success: true, channel: sampleChannel });
    const result = await liveTvManager.updateChannel('c1', { name: 'X', enabled: false });
    expect(mockedClient.put).toHaveBeenCalledWith('/admin/livetv/channels/c1', {
      name: 'X',
      enabled: false,
    });
    expect(result).toEqual(sampleChannel);
  });

  // ── Guide ──
  it('getGuide GETs /admin/livetv/guide with snake_case channel_id/from/to', async () => {
    mockedClient.get.mockResolvedValue({ success: true, programs: [sampleProgram] });
    const result = await liveTvManager.getGuide({ channelId: 'c1', from: 100, to: 200 });
    expect(mockedClient.get).toHaveBeenCalledWith('/admin/livetv/guide', {
      channel_id: 'c1',
      from: 100,
      to: 200,
    });
    expect(result).toEqual([sampleProgram]);
  });

  it('getGuide with no args sends an empty params object', async () => {
    mockedClient.get.mockResolvedValue({ success: true, programs: [] });
    await liveTvManager.getGuide();
    expect(mockedClient.get).toHaveBeenCalledWith('/admin/livetv/guide', {});
  });

  it('getProgram GETs /admin/livetv/guide/programs/{id} and unwraps .program', async () => {
    mockedClient.get.mockResolvedValue({ success: true, program: sampleProgram });
    const result = await liveTvManager.getProgram('p1');
    expect(mockedClient.get).toHaveBeenCalledWith('/admin/livetv/guide/programs/p1');
    expect(result).toEqual(sampleProgram);
  });

  it('refreshGuide POSTs /admin/livetv/guide/refresh', async () => {
    mockedClient.post.mockResolvedValue({ success: true });
    await liveTvManager.refreshGuide();
    expect(mockedClient.post).toHaveBeenCalledWith('/admin/livetv/guide/refresh');
  });

  // ── Recordings ──
  it('getRecordings GETs /admin/livetv/recordings with status filter', async () => {
    mockedClient.get.mockResolvedValue({ success: true, recordings: [sampleRecording] });
    const result = await liveTvManager.getRecordings('pending');
    expect(mockedClient.get).toHaveBeenCalledWith('/admin/livetv/recordings', {
      status: 'pending',
    });
    expect(result).toEqual([sampleRecording]);
  });

  it('getRecordings without status omits the params', async () => {
    mockedClient.get.mockResolvedValue({ success: true, recordings: [] });
    await liveTvManager.getRecordings();
    expect(mockedClient.get).toHaveBeenCalledWith('/admin/livetv/recordings', undefined);
  });

  it('getUpcomingRecordings GETs /admin/livetv/recordings/upcoming', async () => {
    mockedClient.get.mockResolvedValue({ success: true, recordings: [sampleRecording] });
    const result = await liveTvManager.getUpcomingRecordings();
    expect(mockedClient.get).toHaveBeenCalledWith('/admin/livetv/recordings/upcoming');
    expect(result).toEqual([sampleRecording]);
  });

  it('getRecording GETs /admin/livetv/recordings/{id} and unwraps .recording', async () => {
    mockedClient.get.mockResolvedValue({ success: true, recording: sampleRecording });
    const result = await liveTvManager.getRecording('r1');
    expect(mockedClient.get).toHaveBeenCalledWith('/admin/livetv/recordings/r1');
    expect(result).toEqual(sampleRecording);
  });

  it('createRecording POSTs the body and unwraps .recording', async () => {
    mockedClient.post.mockResolvedValue({ success: true, recording: sampleRecording });
    const body = {
      channel_id: 'c1',
      title: 'News',
      start_time: 1000,
      end_time: 2000,
      program_id: 'p1',
    };
    const result = await liveTvManager.createRecording(body);
    expect(mockedClient.post).toHaveBeenCalledWith('/admin/livetv/recordings', body);
    expect(result).toEqual(sampleRecording);
  });

  it('deleteRecording DELETEs /admin/livetv/recordings/{id}', async () => {
    mockedClient.delete.mockResolvedValue({ success: true });
    await liveTvManager.deleteRecording('r1');
    expect(mockedClient.delete).toHaveBeenCalledWith('/admin/livetv/recordings/r1');
  });

  // ── Series rules ──
  it('getSeriesRules GETs /admin/livetv/series-rules and unwraps .rules', async () => {
    mockedClient.get.mockResolvedValue({ success: true, rules: [sampleRule] });
    const result = await liveTvManager.getSeriesRules();
    expect(mockedClient.get).toHaveBeenCalledWith('/admin/livetv/series-rules');
    expect(result).toEqual([sampleRule]);
  });

  // ── getChannelStreamUrl (manual fetch redirect resolve) ──
  // S-data-22 (findings phlix-mobile-data-008/013): the Location is
  // ABSOLUTIZED + scheme-allow-listed before the player sees it; the probe's
  // bearer rides through the pinned buildRequestHeaders door (endpoint as pin
  // target); a 401 goes through the shared refresh seam and retries once —
  // every other outcome fails HONESTLY instead of relaying the admin-gated
  // endpoint URL as if it were playable.
  //
  // COVERAGE DISCLOSURE (S-mdata-036 / finding mobile-data-016): every leg in
  // this block drives `global.fetch` with the double below, whose 302-plus-
  // Location answer is INSTRUCTED, not observed. So the block certifies the
  // MANAGER'S HANDLING of a reply — never that RN's native fetch (OkHttp on
  // Android, NSURLSession on iOS) honors the probe's per-request
  // `redirect: 'manual'` well enough for that reply to ever arrive. The
  // platform half of the claim is OWED hardware evidence and rides in
  // docs/device-verification.md, row DV-001: where the engine auto-follows,
  // the probe sees no Location and every play attempt lands on the honest
  // 'no readable redirect' throw — a dead feature, which no amount of green
  // here can detect. Read "passes" below as "the mock behaved as told".
  describe('getChannelStreamUrl', () => {
    const endpoint = 'https://srv.example/api/v1/admin/livetv/channels/c1/stream';

    /**
     * Fake fetch replies (RN-style headers: get() answers by lowercase key).
     * NOTE (S-mdata-016): this is the mock, not the platform — the status and
     * the Location it reports are chosen by each leg.
     */
    const reply = (init: { status?: number; location?: string | null }) => ({
      status: init.status ?? 302,
      headers: {
        get: (k: string) =>
          k.toLowerCase() === 'location' ? init.location ?? null : null,
      },
    });

    beforeEach(() => {
      useConnectionSecurityStore.getState().resetLanes();
    });

    afterEach(() => {
      // @ts-expect-error -- cleanup the test-injected global
      delete global.fetch;
    });

    it('resolves an absolute http Location VERBATIM and passes the endpoint as the bearer pin target', async () => {
      global.fetch = jest.fn(async () => reply({ location: 'https://tuner.local/hls/c1.m3u8' })) as unknown as typeof fetch;

      const url = await liveTvManager.getChannelStreamUrl('c1');

      expect(global.fetch).toHaveBeenCalledWith(
        endpoint,
        expect.objectContaining({ method: 'GET', redirect: 'manual' })
      );
      // data-013 leg: the raw lane asks for headers BOUND to the endpoint it
      // is dialling (the pin check lives inside buildRequestHeaders now).
      expect(mockedBuildHeaders).toHaveBeenCalledWith(endpoint);
      expect(url).toBe('https://tuner.local/hls/c1.m3u8');
    });

    it('absolutizes a server-relative Location through the shared S407 join', async () => {
      global.fetch = jest.fn(async () => reply({ location: '/livetv/ch/c1/stream.m3u8' })) as unknown as typeof fetch;

      const url = await liveTvManager.getChannelStreamUrl('c1');

      expect(mockedAbsolutize).toHaveBeenCalledWith('/livetv/ch/c1/stream.m3u8');
      expect(url).toBe('https://srv.example/livetv/ch/c1/stream.m3u8');
    });

    it('joins a protocol-relative Location with the server scheme', async () => {
      global.fetch = jest.fn(async () => reply({ location: '//tuner.local/x' })) as unknown as typeof fetch;

      const url = await liveTvManager.getChannelStreamUrl('c1');

      expect(url).toBe('https://tuner.local/x');
    });

    it('refuses a foreign-scheme Location honestly (never demotes to a 404 stream)', async () => {
      global.fetch = jest.fn(async () =>
        reply({ location: 'file:///etc/passwd' }),
      ) as unknown as typeof fetch;

      await expect(liveTvManager.getChannelStreamUrl('c1')).rejects.toThrow(
        /refused scheme/,
      );
    });

    it('rejects an opaque redirect (no readable Location) — the endpoint URL is NEVER handed to the player', async () => {
      global.fetch = jest.fn(async () => reply({ location: null })) as unknown as typeof fetch;

      await expect(liveTvManager.getChannelStreamUrl('c1')).rejects.toThrow(
        /no readable redirect/,
      );
    });

    // S-mdata-034 (finding mobile-data-031): the null-location throw branches
    // on response.status — permission and rate-limit faults stop masquerading
    // as a redirect defect. One pin per branch.
    it('names a 403 as a permission fault, not a redirect defect', async () => {
      global.fetch = jest.fn(async () =>
        reply({ status: 403, location: null }),
      ) as unknown as typeof fetch;

      await expect(liveTvManager.getChannelStreamUrl('c1')).rejects.toThrow(
        /not permitted to watch this channel \(403\)/,
      );
    });

    it('names a 429 as a busy tuner', async () => {
      global.fetch = jest.fn(async () =>
        reply({ status: 429, location: null }),
      ) as unknown as typeof fetch;

      await expect(liveTvManager.getChannelStreamUrl('c1')).rejects.toThrow(
        /tuner is busy \(429 rate limit\)/,
      );
    });

    it('names a 5xx as a tuner/server fault', async () => {
      global.fetch = jest.fn(async () =>
        reply({ status: 503, location: null }),
      ) as unknown as typeof fetch;

      await expect(liveTvManager.getChannelStreamUrl('c1')).rejects.toThrow(
        /tuner\/server reported a fault \(503\)/,
      );
    });

    it('rejects a transport failure (network or stall) honestly', async () => {
      global.fetch = jest.fn(async () => {
        throw new Error('network down');
      }) as unknown as typeof fetch;

      await expect(liveTvManager.getChannelStreamUrl('c1')).rejects.toThrow(
        /could not be reached/,
      );
    });

    // S-mdata-035 (finding mobile-data-042): the leg below used to prove only
    // that a retry DIAL HAPPENS — buildRequestHeaders was mocked to one
    // constant header object, so a manager that cached the first headers and
    // re-flung them at the retry would have passed with zero reds. The mock
    // now yields a stale-then-fresh pair (mockResolvedValueOnce), and the
    // assertions pin WHAT each dial carried: the retry must re-ask the pinned
    // seam per origin (LiveTvManager.ts issue(), the fresh-header law of
    // S-data-22). Mutation note: hoisting `await buildRequestHeaders(...)` out
    // of issue() to reuse across dials reddens BOTH the toHaveBeenCalledTimes
    // (2) here and the 'Bearer fresh' nth-call header — never silently green.
    it('routes a probe 401 through the refresh seam and retries with FRESH headers', async () => {
      mockedBuildHeaders
        .mockResolvedValueOnce({ Authorization: 'Bearer stale' })
        .mockResolvedValueOnce({ Authorization: 'Bearer fresh' });
      const first = jest.fn(async () => reply({ status: 401, location: null }));
      const second = jest.fn(async () =>
        reply({ status: 302, location: 'https://tuner.local/hls/c1.m3u8' }),
      );
      let dial = 0;
      global.fetch = jest.fn(async () => (dial++ === 0 ? first() : second())) as unknown as typeof fetch;

      const url = await liveTvManager.getChannelStreamUrl('c1');

      expect(mockedRefresh).toHaveBeenCalledTimes(1);
      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(1);
      // One header build per dial — the pin is per-origin AND per-dial.
      expect(mockedBuildHeaders).toHaveBeenCalledTimes(2);
      expect(global.fetch).toHaveBeenCalledTimes(2);
      expect(global.fetch).toHaveBeenNthCalledWith(
        1,
        endpoint,
        expect.objectContaining({ headers: { Authorization: 'Bearer stale' } }),
      );
      expect(global.fetch).toHaveBeenNthCalledWith(
        2,
        endpoint,
        expect.objectContaining({ headers: { Authorization: 'Bearer fresh' } }),
      );
      expect(url).toBe('https://tuner.local/hls/c1.m3u8');
    });

    it('rejects when the 401 refresh itself fails — endpoint never relayed, no second dial', async () => {
      global.fetch = jest.fn(async () => reply({ status: 401, location: null })) as unknown as typeof fetch;
      mockedRefresh.mockRejectedValueOnce(new Error('refresh refused'));

      await expect(liveTvManager.getChannelStreamUrl('c1')).rejects.toThrow(
        /refreshing it failed/,
      );
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('rejects honestly on a SECOND 401 after the refresh (no silent loop, no fallback)', async () => {
      global.fetch = jest.fn(async () => reply({ status: 401, location: null })) as unknown as typeof fetch;

      await expect(liveTvManager.getChannelStreamUrl('c1')).rejects.toThrow(
        /still rejected/,
      );
      expect(mockedRefresh).toHaveBeenCalledTimes(1);
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    it('marks the sanitized URL on the liveTv connection-security lane (M-MOBILE-51)', async () => {
      global.fetch = jest.fn(async () =>
        reply({ location: 'http://tuner.lan/hls/c1.m3u8' }),
      ) as unknown as typeof fetch;

      await liveTvManager.getChannelStreamUrl('c1');

      expect(useConnectionSecurityStore.getState().cleartext.liveTv).toBe(true);
    });
  });

  // ── Stall → abort (S-data-30 / phlix-mobile-data-026) ──
  // STREAM_PROBE_TIMEOUT_MS is the probe's only defence against a tuner host
  // that accepts the socket and then never answers. Before this suite, every
  // stall arm of the probe was only pinned as a THROWS-ON-REJECT path; a
  // regression that dropped the setTimeout/abort wiring would have left the
  // player hanging forever with zero reds. Fake timers make the 15s honest
  // failure a millisecond-scale fact.
  describe('probe stall → abort (STREAM_PROBE_TIMEOUT_MS)', () => {
    let dialInit: { signal?: AbortSignal | null } | null = null;
    let dials = 0;

    /** Flush the microtask turns the mock-header await + probe entry need. */
    const flush = async () => {
      for (let i = 0; i < 6; i++) {
        await Promise.resolve();
      }
    };

    /** A fetch that never answers, but dies when the probe aborts it. */
    const stallingFetch = (_url: unknown, init?: { signal?: AbortSignal | null }) => {
      dials += 1;
      dialInit = init ?? null;
      return new Promise((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) {
          return; // no signal = hangs forever — the timers-advance assertion below catches that
        }
        if (signal.aborted) {
          reject(new Error('AbortError'));
        } else {
          signal.addEventListener('abort', () => reject(new Error('AbortError')), { once: true });
        }
      });
    };

    const http401 = () =>
      Promise.resolve({ status: 401, headers: { get: () => null } });

    beforeEach(() => {
      jest.useFakeTimers();
      dialInit = null;
      dials = 0;
      global.fetch = stallingFetch as unknown as typeof fetch;
      useConnectionSecurityStore.getState().resetLanes();
    });

    afterEach(() => {
      jest.useRealTimers();
      // @ts-expect-error -- cleanup the test-injected global
      delete global.fetch;
    });

    it('carries an AbortSignal on the dial and registers exactly one watchdog timer', async () => {
      const pending = liveTvManager.getChannelStreamUrl('c1');
      void pending.catch(() => undefined); // the honest rejection is asserted in later tests

      await flush();
      expect(dials).toBe(1);
      expect(dialInit?.signal).toBeInstanceOf(AbortSignal);
      expect(dialInit?.signal?.aborted).toBe(false);
      expect(jest.getTimerCount()).toBe(1); // the 15s watchdog is armed
    });

    it('a silent endpoint is failed at exactly the 15s cap — not a second earlier, never later', async () => {
      const pending = liveTvManager.getChannelStreamUrl('c1');
      let settled = 'pending';
      void pending.then(
        () => (settled = 'resolved'),
        () => (settled = 'rejected'),
      );

      await flush();
      await jest.advanceTimersByTimeAsync(14_999);
      expect(settled).toBe('pending'); // the deadline has not fired yet
      expect(dialInit?.signal?.aborted).toBe(false);

      await jest.advanceTimersByTimeAsync(1); // the 15_000th ms
      await expect(pending).rejects.toThrow(/could not be reached \(network or stall\)/);
      expect(settled).toBe('rejected');
      expect(dialInit?.signal?.aborted).toBe(true);
      expect(dials).toBe(1); // one dial, one honest death — no retry-theater
    });

    it('an answered probe disarms the watchdog: no stray timer left to abort a later stream', async () => {
      global.fetch = jest.fn(async () => ({
        status: 302,
        headers: { get: (k: string) => (k.toLowerCase() === 'location' ? 'https://tuner.local/hls/c1.m3u8' : null) },
      })) as unknown as typeof fetch;

      const url = await liveTvManager.getChannelStreamUrl('c1');

      expect(url).toBe('https://tuner.local/hls/c1.m3u8');
      expect(jest.getTimerCount()).toBe(0); // the finally clearTimeout ran
    });

    it('401 then a STALLED retry probe reports the retry-specific honest failure', async () => {
      global.fetch = jest.fn((url, init) => {
        if (dials === 0) {
          dials += 1;
          return http401();
        }
        return stallingFetch(url, init);
      }) as unknown as typeof fetch;

      const pending = liveTvManager.getChannelStreamUrl('c1');
      // Subscribe NOW: the abort-rejection lands during the timer advance
      // below, before the final matcher would attach — an unobserved
      // rejection gets billed to this test as its failure.
      const outcome = pending.then(
        () => 'resolved',
        (e: Error) => e.message,
      );
      await flush();
      expect(mockedRefresh).toHaveBeenCalledTimes(1); // first 401 took the refresh door
      expect(jest.getTimerCount()).toBe(1); // retry dial is under a fresh watchdog

      await jest.advanceTimersByTimeAsync(15_000);
      await expect(outcome).resolves.toMatch(/could not be reached after refreshing the sign-in/);
      await expect(pending).rejects.toThrow(/could not be reached after refreshing the sign-in/);
    });
  });

  // ── isNotConfiguredError ──
  describe('isNotConfiguredError', () => {
    it('is true for a 404 axios error', () => {
      expect(isNotConfiguredError(axiosErrorWithStatus(404))).toBe(true);
    });

    // S-mdata-034 (finding mobile-data-031): 500 left the not-configured
    // family — a genuine server fault must surface retryable, not hide
    // behind "Live TV is not set up".
    it('is false for a 500 axios error (genuine fault, retryable)', () => {
      expect(isNotConfiguredError(axiosErrorWithStatus(500))).toBe(false);
    });

    it('is false for a 401 axios error', () => {
      expect(isNotConfiguredError(axiosErrorWithStatus(401))).toBe(false);
    });

    it('is false for a non-axios error', () => {
      expect(isNotConfiguredError(new Error('plain'))).toBe(false);
    });
  });
});
