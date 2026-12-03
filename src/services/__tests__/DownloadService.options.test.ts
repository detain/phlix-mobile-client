/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/__tests__/DownloadService.options.test.ts
//
// S-mobile-once-17 (finding phlix-mobile-once-030, medium): the creation
// sheet's DownloadOptions must survive the service hop — startDownload is the
// app's download entry point, so the pair (rung + subtitle pick) has to land
// on the store task it creates, defaults intact, and the legacy positional
// quality-string callers must be unaffected. The general queue/failure laws
// live in the sibling DownloadService.test.ts; this file owns the once-030
// option-forwarding contract only.
//
// Harness: the proven loadService isolation pattern from the sibling file
// (fresh module copy under a controlled react-native mock, bound to the SAME
// store/settings singletons the test inspects).

import AsyncStorage from '@react-native-async-storage/async-storage';
import { MediaItem } from '../../types/media';
import { useDownloadStore, isTerminalDownloadStatus } from '../../store/downloadStore';
import { useSettingsStore } from '../../stores/useSettingsStore';

const mockGetStreamUrl = jest.fn();
jest.mock('../../api/PlaybackManager', () => ({
  playbackManager: {
    getStreamUrl: (id: string) => mockGetStreamUrl(id),
  },
}));

function makeItem(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id: 'media-1',
    name: 'Test Movie',
    type: 'movie',
    overview: 'A test movie',
    poster_url: 'https://example.com/poster.jpg',
    year: 2024,
    runtime: 7200,
    genres: ['Action'],
    ...overrides,
  };
}

function loadService(): typeof import('../DownloadService').downloadService {
  const native = {
    startDownload: jest.fn(),
    pauseDownload: jest.fn(),
    resumeDownload: jest.fn(),
    cancelDownload: jest.fn(),
    deleteFile: jest.fn().mockResolvedValue(true),
    documentsPath: '/Documents',
  };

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
      NativeModules: { PhlixDownloader: native },
      NativeEventEmitter: jest.fn().mockImplementation(() => emitter),
    }));
    jest.doMock('../../store/downloadStore', () => ({ useDownloadStore, isTerminalDownloadStatus })); // S-data-01: service imports the helper too
    jest.doMock('../../stores/useSettingsStore', () => ({ useSettingsStore }));
    jest.doMock('../NotificationService', () => ({
      notificationService: {
        showLocalNotification: jest.fn(),
        requestPermissions: jest.fn().mockResolvedValue(true),
      },
    }));
    serviceMod = require('../DownloadService');
  });

  return serviceMod.downloadService;
}

function resetStore(): void {
  useDownloadStore.setState({
    tasks: {},
    isLoading: false,
    error: null,
    totalStorageUsed: 0,
    availableStorage: 10 * 1024 * 1024 * 1024,
  });
}

describe('DownloadService download options (phlix-mobile-once-030)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    jest.resetModules();
    await AsyncStorage.clear();
    resetStore();
    mockGetStreamUrl.mockReset();
    mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
  });

  it('forwards an options object onto the created task', async () => {
    const service = loadService();
    const taskId = await service.startDownload(makeItem({ id: 'item-1' }), {
      quality: '1080p',
      subtitleTrackId: 'sub-9',
    });
    const task = useDownloadStore.getState().tasks[taskId];
    expect(task.quality).toBe('1080p');
    expect(task.subtitleTrackId).toBe('sub-9');
  });

  it('defaults to Original + None with no second argument', async () => {
    const service = loadService();
    const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
    const task = useDownloadStore.getState().tasks[taskId];
    expect(task.quality).toBe('original');
    expect(task.subtitleTrackId).toBeNull();
  });

  it('keeps the legacy positional quality-string call shape working', async () => {
    const service = loadService();
    const taskId = await service.startDownload(makeItem({ id: 'item-1' }), '480p');
    const task = useDownloadStore.getState().tasks[taskId];
    expect(task.quality).toBe('480p');
    expect(task.subtitleTrackId).toBeNull();
  });

  it('the single-file lane still fetches the direct-play URL regardless of the pick', async () => {
    // Honesty pin for the beginDownload docblock: options ride the task, but
    // the transport today is the signed direct-play stream — no pick may
    // silently change (or fake-change) the fetched URL lane.
    const service = loadService();
    await service.startDownload(makeItem({ id: 'item-1' }), {
      quality: '1080p',
      subtitleTrackId: 'sub-9',
    });
    expect(mockGetStreamUrl).toHaveBeenCalledWith('item-1');
  });
});
