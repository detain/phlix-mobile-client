/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/__tests__/DownloadService.batch.test.ts
//
// S-monce-025 (finding mobile-once-026): the season "Download all" batch
// queue. The acceptance names two laws this file owns:
//   * a 3-episode batch enqueue — every episode feeds the EXISTING queue and
//     the MAX_CONCURRENT_DOWNLOADS serializer is untouched (2 run, the third
//     stays queued, exactly like three single taps).
//   * per-item dedupe against already-downloaded rows — an episode with a
//     COMPLETED row is skipped outright (a re-tap after a partial season must
//     not re-fetch finished bytes), while an in-flight row is deduped by the
//     single-item door and rides back its existing id.
//
// The batch progress summary (services/batchProgress) is a pure grouping over
// the task list; its legs ride the same file since it is the Downloads-tab
// surface this step's batch feeds.
//
// Harness: the proven loadService isolation pattern from the sibling
// DownloadService.test.ts (fresh module copy under a controlled react-native
// mock, bound to the SAME store/settings singletons the test inspects).

import AsyncStorage from '@react-native-async-storage/async-storage';
import { MediaItem } from '../../types/media';
import { useDownloadStore, isTerminalDownloadStatus, type DownloadTask } from '../../store/downloadStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { batchProgressSummary } from '../batchProgress';

const mockGetStreamUrl = jest.fn();
jest.mock('../../api/PlaybackManager', () => ({
  playbackManager: {
    getStreamUrl: (id: string) => mockGetStreamUrl(id),
  },
}));

// Flush pending micro + macro tasks so the async beginDownload chains settle.
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function makeEpisode(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id: 'ep-1',
    name: 'Episode One',
    type: 'episode',
    overview: 'A test episode',
    poster_url: 'https://example.com/poster.jpg',
    year: 2024,
    runtime: 45,
    genres: [],
    ...overrides,
  };
}

interface NativeDownloaderMock {
  startDownload: jest.Mock;
  pauseDownload: jest.Mock;
  resumeDownload: jest.Mock;
  cancelDownload: jest.Mock;
  deleteFile: jest.Mock;
  acknowledgeTerminal: jest.Mock;
  fileExists: jest.Mock;
  documentsPath: string;
}

function loadService(opts: { withNative: boolean }): {
  service: typeof import('../DownloadService').downloadService;
  native: NativeDownloaderMock | null;
} {
  const native: NativeDownloaderMock | null = opts.withNative
    ? {
        startDownload: jest.fn(),
        pauseDownload: jest.fn(),
        resumeDownload: jest.fn(),
        cancelDownload: jest.fn(),
        deleteFile: jest.fn().mockResolvedValue(true),
        acknowledgeTerminal: jest.fn(),
        fileExists: jest.fn().mockResolvedValue(false),
        documentsPath: '/Documents',
      }
    : null;

  const emitter = {
    listeners: {} as Record<string, (payload: unknown) => void>,
    addListener: jest.fn((name: string, cb: (payload: unknown) => void) => {
      emitter.listeners[name] = cb;
      return { remove: jest.fn() };
    }),
  };

  let serviceMod!: typeof import('../DownloadService');
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({
      Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android },
      NativeModules: { PhlixDownloader: native ?? undefined },
      NativeEventEmitter: jest.fn().mockImplementation(() => emitter),
    }));
    jest.doMock('../../store/downloadStore', () => ({ useDownloadStore, isTerminalDownloadStatus }));
    jest.doMock('../../stores/useSettingsStore', () => ({ useSettingsStore }));
    jest.doMock('../NotificationService', () => ({
      notificationService: {
        showLocalNotification: jest.fn(),
        requestPermissions: jest.fn().mockResolvedValue(true),
      },
    }));
    serviceMod = require('../DownloadService');
  });

  return { service: serviceMod.downloadService, native };
}

function resetStore(): void {
  useDownloadStore.setState({
    tasks: {},
    isLoading: false,
    error: null,
    totalStorageUsed: 0,
  });
}

describe('DownloadService batch enqueue (S-monce-025)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    jest.resetModules();
    await AsyncStorage.clear();
    resetStore();
    mockGetStreamUrl.mockReset();
    mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
  });

  it('feeds a 3-episode batch into the existing queue, serializer untouched', async () => {
    // MAX_CONCURRENT_DOWNLOADS = 2 (the module constant, unchanged by this
    // step): three episodes enqueued together behave EXACTLY like three
    // single taps — two start, the third waits. The batch door never starts
    // a download itself; it only adds rows and lets the pump decide.
    const { service } = loadService({ withNative: true });
    const ids = await service.enqueueBatch(
      [
        makeEpisode({ id: 'ep-1' }),
        makeEpisode({ id: 'ep-2' }),
        makeEpisode({ id: 'ep-3' }),
      ],
      { batch: 'Season 1' },
    );
    await flush();

    expect(ids).toHaveLength(3);
    const tasks = Object.values(useDownloadStore.getState().tasks);
    expect(tasks).toHaveLength(3);
    const downloading = tasks.filter((t) => t.status === 'downloading');
    const queued = tasks.filter((t) => t.status === 'queued');
    expect(downloading).toHaveLength(2);
    expect(queued).toHaveLength(1);
    // Every row carries the batch label the gesture stamped.
    expect(new Set(tasks.map((t) => t.batch))).toEqual(new Set(['Season 1']));
  });

  it('skips a per-item dedupe against an already-downloaded (completed) row', async () => {
    // ep-2 finished in an earlier gesture; its COMPLETED row lives in the
    // store. "Download all" over all three must NOT re-fetch ep-2's bytes —
    // the batch door skips it outright (startDownload's own guard only
    // dedupes LIVE rows and deliberately lets completed rows through for a
    // fresh single add; a batch is not that gesture).
    const { service } = loadService({ withNative: true });
    const done = makeEpisode({ id: 'ep-2', name: 'Episode Two' });
    const completedRow: DownloadTask = {
      id: 'dl-ep-2-old',
      itemId: 'ep-2',
      item: done,
      status: 'completed',
      progress: 1,
      downloadedBytes: 100,
      totalBytes: 100,
      localPath: '/Documents/ep_2_Episode_Two.mp4',
      quality: 'original',
      createdAt: 1,
    };
    useDownloadStore.setState({ tasks: { 'dl-ep-2-old': completedRow } });

    const ids = await service.enqueueBatch(
      [
        makeEpisode({ id: 'ep-1' }),
        done,
        makeEpisode({ id: 'ep-3' }),
      ],
      { batch: 'Season 1' },
    );
    await flush();

    // Only ep-1 and ep-3 are new rows; the completed ep-2 was skipped.
    expect(ids).toHaveLength(2);
    expect(ids).not.toContain('dl-ep-2-old');
    const tasks = Object.values(useDownloadStore.getState().tasks);
    // 2 fresh + the retained completed row = 3 total.
    expect(tasks).toHaveLength(3);
    const ep2Rows = tasks.filter((t) => t.itemId === 'ep-2');
    expect(ep2Rows).toHaveLength(1);
    expect(ep2Rows[0].id).toBe('dl-ep-2-old');
    expect(ep2Rows[0].status).toBe('completed');
  });

  it('dedupes an in-flight row through the single-item door and keeps one row per item', async () => {
    // ep-1 is already downloading (a live row). The batch door's completed-
    // only skip does NOT catch it, so it falls through to startDownload,
    // whose live-row guard returns the EXISTING id — the batch result still
    // names one row per episode and no second row is created.
    const { service } = loadService({ withNative: true });
    const firstId = await service.startDownload(makeEpisode({ id: 'ep-1' }));
    await flush();

    const ids = await service.enqueueBatch(
      [makeEpisode({ id: 'ep-1' }), makeEpisode({ id: 'ep-2' })],
      { batch: 'Season 1' },
    );
    await flush();

    expect(ids).toContain(firstId);
    const ep1Rows = Object.values(useDownloadStore.getState().tasks).filter(
      (t) => t.itemId === 'ep-1',
    );
    expect(ep1Rows).toHaveLength(1);
    expect(ep1Rows[0].id).toBe(firstId);
  });

  it('an empty batch enqueues nothing and returns an empty list', async () => {
    const { service } = loadService({ withNative: true });
    const ids = await service.enqueueBatch([], { batch: 'Season 9' });
    expect(ids).toEqual([]);
    expect(Object.values(useDownloadStore.getState().tasks)).toHaveLength(0);
  });
});

describe('batchProgressSummary (S-monce-025 Downloads-tab surface)', () => {
  function row(overrides: Partial<DownloadTask>): DownloadTask {
    return {
      id: `dl-${Math.random()}`,
      itemId: 'x',
      item: makeEpisode(),
      status: 'queued',
      progress: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      localPath: '',
      quality: 'original',
      createdAt: 1,
      ...overrides,
    };
  }

  it('groups batch-labelled rows into one honest line per batch', () => {
    const tasks = [
      row({ itemId: 'a', batch: 'Season 1', status: 'completed', createdAt: 10 }),
      row({ itemId: 'b', batch: 'Season 1', status: 'completed', createdAt: 11 }),
      row({ itemId: 'c', batch: 'Season 1', status: 'downloading', createdAt: 12 }),
    ];
    const summary = batchProgressSummary(tasks);
    expect(summary).toEqual([{ label: 'Season 1', total: 3, completed: 2 }]);
  });

  it('ignores unlabelled (single-download) rows', () => {
    const tasks = [
      row({ batch: 'Season 1', status: 'completed' }),
      row({ /* no batch */ }),
    ];
    const summary = batchProgressSummary(tasks);
    expect(summary).toHaveLength(1);
    expect(summary[0].label).toBe('Season 1');
    expect(summary[0].total).toBe(1);
  });

  it('orders batches oldest gesture first and counts failed rows toward the total', () => {
    const tasks = [
      row({ batch: 'Newer', createdAt: 100, status: 'failed' }),
      row({ batch: 'Older', createdAt: 50, status: 'queued' }),
    ];
    const summary = batchProgressSummary(tasks);
    expect(summary.map((s) => s.label)).toEqual(['Older', 'Newer']);
    // A failed row still prices the gesture the user made.
    expect(summary.find((s) => s.label === 'Newer')!.total).toBe(1);
    expect(summary.find((s) => s.label === 'Newer')!.completed).toBe(0);
  });

  it('a queue with no batch rows yields an empty summary', () => {
    expect(batchProgressSummary([row({})])).toEqual([]);
  });
});
