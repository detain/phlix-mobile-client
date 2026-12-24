/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/__tests__/TranscodeManager.test.ts
/* eslint-disable jest/valid-expect -- rejection expectation is intentionally
   created before flushing fake timers (to attach the handler) and awaited after */
import { transcodeManager } from '../TranscodeManager';
import apiClient from '../client';

jest.mock('../client', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
  setActiveSessionId: jest.fn(),
}));

// mobile-data-041: an observable fake AppState, same file-local law as
// src/__tests__/utils/useAppActiveInterval.test.ts — __emitAppState() mutates
// currentState and fires every captured 'change' listener, exactly like the
// platform. The global jest.setup.js react-native mock (requireActual) is
// deliberately replaced here, NOT extended: the ladder only ever touches
// AppState, and `../client` is mocked above, so nothing else in this file's
// module graph reads the RN surface.
type AppStateHandler = (status: string) => void;

interface FakeRn {
  AppState: {
    currentState: string;
    addEventListener: (
      type: string,
      handler: AppStateHandler,
    ) => { remove: () => void };
  };
  __listeners: Set<AppStateHandler>;
}

jest.mock('react-native', () => {
  const listeners = new Set<AppStateHandler>();
  const AppState = {
    currentState: 'active',
    addEventListener: (_type: string, handler: AppStateHandler) => {
      listeners.add(handler);
      return { remove: () => listeners.delete(handler) };
    },
  };
  return { AppState, __listeners: listeners };
});

const RN = jest.requireMock('react-native') as unknown as FakeRn;

/** Drive the platform transition: mutate currentState, fire every listener. */
function __emitAppState(status: string): void {
  RN.AppState.currentState = status;
  for (const handler of Array.from(RN.__listeners)) {
    handler(status);
  }
}

const mockedClient = apiClient as jest.Mocked<typeof apiClient>;

// NOTE: `dash_url` is `string | null` on the wire and ALWAYS present (server
// S59 restored what S11 removed; contracts v0.4.4+ requires the key) — the
// fixture bases below model the null arm (mpegts-era job), signed overrides
// model the populated arm. The type-level presence pin lives in
// `src/types/__tests__/playback.test.ts`; these fixtures are deliberately
// loosely typed, so they cannot enforce it themselves.
const makeJob = (over: Partial<Record<string, unknown>> = {}) => ({
  job_id: 'job-1',
  master_url: 'https://srv/hls/job-1/master.m3u8?sig=a',
  hls_url: 'https://srv/hls/job-1/master.m3u8?sig=a',
  dash_url: null,
  status: 'encoding',
  reused: false,
  subtitles: [],
  ...over,
});

const makeStatus = (over: Partial<Record<string, unknown>> = {}) => ({
  job_id: 'job-1',
  status: 'encoding',
  segments: 0,
  playlist_ready: false,
  progress: 0,
  master_url: 'https://srv/hls/job-1/master.m3u8?sig=a',
  dash_url: null,
  subtitles: [],
  ...over,
});

const makeVariant = (id: string, over: Partial<Record<string, unknown>> = {}) => ({
  id,
  label: id,
  width: 1280,
  height: 720,
  bitrate: 3_000_000,
  codecs: 'avc1.640029,mp4a.40.2',
  url: `https://srv/hls/job-1/media_v${id}.m3u8?sig=a`,
  is_original: false,
  is_copy: false,
  video_bitrate: 2_800_000,
  ...over,
});

describe('TranscodeManager', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    RN.AppState.currentState = 'active';
    RN.__listeners.clear();
  });

  it('startTranscode POSTs /media/{id}/transcode with NO body and no profile param', async () => {
    mockedClient.post.mockResolvedValue(makeJob());

    await transcodeManager.startTranscode('m1');

    expect(mockedClient.post).toHaveBeenCalledWith(
      '/media/m1/transcode',
      undefined,
      undefined,
    );
  });

  it('startTranscode appends ?profile= when provided', async () => {
    mockedClient.post.mockResolvedValue(makeJob());

    await transcodeManager.startTranscode('m1', 'tv-4k');

    expect(mockedClient.post).toHaveBeenCalledWith(
      '/media/m1/transcode',
      undefined,
      { params: { profile: 'tv-4k' } },
    );
  });

  it('getStatus GETs /transcode/{jobId}/status', async () => {
    mockedClient.get.mockResolvedValue(makeStatus());

    const res = await transcodeManager.getStatus('job-1');

    expect(mockedClient.get).toHaveBeenCalledWith('/transcode/job-1/status');
    expect(res.job_id).toBe('job-1');
  });

  describe('prepare', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it('resolves immediately when the job is already ready (reused)', async () => {
      mockedClient.post.mockResolvedValue(
        makeJob({
          status: 'ready',
          reused: true,
          subtitles: [{ language: 'en', url: 'https://srv/sub/en.vtt?sig=z' }],
        }),
      );

      const { promise } = transcodeManager.prepare('m1');
      await jest.runOnlyPendingTimersAsync();
      const result = await promise;

      expect(result.masterUrl).toBe('https://srv/hls/job-1/master.m3u8?sig=a');
      expect(result.subtitles).toEqual([
        { language: 'en', url: 'https://srv/sub/en.vtt?sig=z' },
      ]);
      expect(mockedClient.get).not.toHaveBeenCalled();
    });

    // data-041: the start arm must thread the optional `playlist_ready` from
    // the job-creation response into the readiness check instead of hardcoding
    // false — a ready-before-complete server begins playback with no poll.
    it('begins immediately when the start response reports playlist_ready (no forced first poll)', async () => {
      mockedClient.post.mockResolvedValue(
        makeJob({ status: 'encoding', playlist_ready: true }),
      );

      const { promise } = transcodeManager.prepare('m1', { pollIntervalMs: 1000 });
      await jest.runOnlyPendingTimersAsync();
      const result = await promise;

      expect(result.masterUrl).toBe('https://srv/hls/job-1/master.m3u8?sig=a');
      expect(mockedClient.get).not.toHaveBeenCalled();
    });

    it('keeps the poll path when the start response omits playlist_ready (current servers)', async () => {
      // `makeJob` carries no `playlist_ready` key — exactly what the live
      // phlix-server start response sends today; the absent field must NOT
      // short-circuit, and the first status poll still drives readiness.
      mockedClient.post.mockResolvedValue(makeJob({ status: 'encoding' }));
      mockedClient.get.mockResolvedValueOnce(
        makeStatus({ status: 'ready', playlist_ready: true }),
      );

      const { promise } = transcodeManager.prepare('m1', { pollIntervalMs: 1000 });
      await jest.runOnlyPendingTimersAsync();
      const result = await promise;

      expect(mockedClient.get).toHaveBeenCalledTimes(1);
      expect(result.masterUrl).toBe('https://srv/hls/job-1/master.m3u8?sig=a');
    });

    it('polls status until playlist_ready, then resolves with master + subtitles', async () => {
      mockedClient.post.mockResolvedValue(makeJob({ status: 'encoding' }));
      mockedClient.get
        .mockResolvedValueOnce(makeStatus({ status: 'encoding', progress: 40 }))
        .mockResolvedValueOnce(
          makeStatus({
            status: 'encoding',
            playlist_ready: true,
            progress: 100,
            subtitles: [{ language: 'fr', url: 'https://srv/sub/fr.vtt?sig=z' }],
          }),
        );

      const onProgress = jest.fn();
      const { promise } = transcodeManager.prepare('m1', {
        onProgress,
        pollIntervalMs: 1000,
      });

      // Let the start POST + first poll resolve, then advance the timer.
      await jest.runOnlyPendingTimersAsync();
      await jest.advanceTimersByTimeAsync(1000);

      const result = await promise;
      expect(result.masterUrl).toBe('https://srv/hls/job-1/master.m3u8?sig=a');
      expect(result.subtitles[0].language).toBe('fr');
      expect(onProgress).toHaveBeenCalledWith(40);
      expect(onProgress).toHaveBeenCalledWith(100);
    });

    it('rejects when the job status is failed', async () => {
      mockedClient.post.mockResolvedValue(makeJob({ status: 'failed' }));

      const { promise } = transcodeManager.prepare('m1');
      // Attach the rejection handler BEFORE flushing timers — otherwise the
      // promise rejects with no handler during the flush (unhandled rejection).
      const expectation = expect(promise).rejects.toThrow('Transcode failed');
      await jest.runOnlyPendingTimersAsync();
      await expectation;
    });

    it('rejects when a polled status is failed', async () => {
      mockedClient.post.mockResolvedValue(makeJob({ status: 'encoding' }));
      mockedClient.get.mockResolvedValue(makeStatus({ status: 'failed' }));

      const { promise } = transcodeManager.prepare('m1', { pollIntervalMs: 1000 });
      const expectation = expect(promise).rejects.toThrow('Transcode failed');
      await jest.runOnlyPendingTimersAsync();
      await expectation;
    });

    it('rejects on timeout when never ready', async () => {
      mockedClient.post.mockResolvedValue(makeJob({ status: 'encoding' }));
      mockedClient.get.mockResolvedValue(makeStatus({ status: 'encoding' }));

      const { promise } = transcodeManager.prepare('m1', {
        pollIntervalMs: 1000,
        maxWaitMs: 2000,
      });
      const expectation = expect(promise).rejects.toThrow(/timed out/);

      await jest.runOnlyPendingTimersAsync();
      await jest.advanceTimersByTimeAsync(3000);

      await expectation;
    });

    // mobile-data-033: the closed TranscodeStatusValue union makes a renamed
    // server vocabulary a TYPE error here; at runtime the ladder gate rejects
    // at the FIRST unrecognized status and names it, instead of polling a
    // status it cannot interpret silently to the 120s deadline.
    it('rejects at the FIRST unrecognized status, naming it (fail-loud)', async () => {
      mockedClient.post.mockResolvedValue(makeJob({ status: 'encoding' }));
      // A server that renamed its in-flight status: unknown to the ladder.
      mockedClient.get.mockResolvedValue(makeStatus({ status: 'in_progress' }));

      const { promise } = transcodeManager.prepare('m1', {
        pollIntervalMs: 1000,
        maxWaitMs: 120_000,
      });
      const expectation = expect(promise).rejects.toThrow(/in_progress/);

      await jest.runOnlyPendingTimersAsync();
      await expectation;

      // Exactly ONE status leg: it died at the unrecognized status, not at
      // the deadline. (Under the old `| string` erasure this polled to 120s.)
      expect(mockedClient.get).toHaveBeenCalledTimes(1);
    });

    it('rejects an unrecognized status on the START response too, naming it', async () => {
      mockedClient.post.mockResolvedValue(makeJob({ status: 'weird_state' }));

      const { promise } = transcodeManager.prepare('m1');
      const expectation = expect(promise).rejects.toThrow(/weird_state/);
      await jest.runOnlyPendingTimersAsync();
      await expectation;

      expect(mockedClient.get).not.toHaveBeenCalled();
    });

    // mobile-data-041: a suspended iOS JS context freezes the timer chain
    // while the wall clock keeps running, so the raw deadline used to time
    // out a job the server had already completed. The ladder now owns the
    // lifecycle: 'background' tears the tick down, 'active' takes ONE
    // immediate status leg (deadline rebased by the suspended span) before
    // any further deadline math runs.
    it('AppState resume takes an immediate status leg — a completed job is accepted despite an advanced clock', async () => {
      mockedClient.post.mockResolvedValue(makeJob({ status: 'encoding' }));
      mockedClient.get
        .mockResolvedValueOnce(makeStatus({ status: 'encoding', progress: 10 }))
        .mockResolvedValueOnce(
          makeStatus({ status: 'ready', playlist_ready: true, progress: 100 }),
        );

      const { promise } = transcodeManager.prepare('m1', {
        pollIntervalMs: 1000,
        maxWaitMs: 2000,
      });

      // Start + the immediate first leg (microtask flush only — the ladder
      // is now parked on its 1s timer, which must NOT fire yet).
      await jest.advanceTimersByTimeAsync(0);
      expect(mockedClient.get).toHaveBeenCalledTimes(1);

      // iOS suspends the context. The wall clock runs FAR past the 2s budget.
      __emitAppState('background');
      await jest.advanceTimersByTimeAsync(200_000);
      // Suspended means torn down: no status legs were burned while asleep.
      expect(mockedClient.get).toHaveBeenCalledTimes(1);

      // Resume: ONE immediate leg (no timer advance) sees the completed job.
      __emitAppState('active');
      await jest.advanceTimersByTimeAsync(0);
      expect(mockedClient.get).toHaveBeenCalledTimes(2);

      const result = await promise;
      expect(result.masterUrl).toBe('https://srv/hls/job-1/master.m3u8?sig=a');
      // Settle removes the subscription — no leak across prepares.
      expect(RN.__listeners.size).toBe(0);
    });

    it('defaults variants to [] when the server sends none (legacy job)', async () => {
      mockedClient.post.mockResolvedValue(makeJob({ status: 'ready', reused: true }));

      const { promise } = transcodeManager.prepare('m1');
      await jest.runOnlyPendingTimersAsync();
      const result = await promise;

      expect(result.variants).toEqual([]);
    });

    it('surfaces variants[] from the start response (G3)', async () => {
      const variants = [makeVariant('1080p'), makeVariant('720p'), makeVariant('480p')];
      mockedClient.post.mockResolvedValue(
        makeJob({ status: 'ready', reused: true, variants }),
      );

      const { promise } = transcodeManager.prepare('m1');
      await jest.runOnlyPendingTimersAsync();
      const result = await promise;

      expect(result.variants).toEqual(variants);
    });

    it('surfaces variants[] discovered during a status poll (G3)', async () => {
      const variants = [makeVariant('720p'), makeVariant('480p')];
      mockedClient.post.mockResolvedValue(makeJob({ status: 'encoding' }));
      mockedClient.get
        .mockResolvedValueOnce(makeStatus({ status: 'encoding', progress: 40 }))
        .mockResolvedValueOnce(
          makeStatus({ status: 'encoding', playlist_ready: true, progress: 100, variants }),
        );

      const { promise } = transcodeManager.prepare('m1', { pollIntervalMs: 1000 });
      await jest.runOnlyPendingTimersAsync();
      await jest.advanceTimersByTimeAsync(1000);

      const result = await promise;
      expect(result.variants).toEqual(variants);
    });

    it('cancel() stops polling and rejects the pending promise', async () => {
      mockedClient.post.mockResolvedValue(makeJob({ status: 'encoding' }));
      mockedClient.get.mockResolvedValue(makeStatus({ status: 'encoding' }));

      const handle = transcodeManager.prepare('m1', { pollIntervalMs: 1000 });
      const expectation = expect(handle.promise).rejects.toThrow(/cancelled/);
      await jest.runOnlyPendingTimersAsync();
      handle.cancel();
      await expectation;
    });
  });
});
