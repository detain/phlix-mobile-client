/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/__tests__/DownloadService.networkCache.test.ts
// Gate category [S-mui-016 / finding mobile-ui-018]: the source-read legs in
// this suite are STRUCTURAL conduit + absence-census pins (wiring and
// attribute laws a mock tree cannot convict); the behavioral laws are driven
// directly by the rest of the file.

// S-mnative-032 (finding mobile-native-034): the queue pump used to await a
// fresh NetInfo.fetch() on EVERY iteration — a needless bridge round-trip per
// start, and an async boundary where a concurrent cancel/start could slip
// between probe and pick. The pump now reads the subscription-maintained
// cache (warmed by NetInfo's immediate current-state delivery on subscribe,
// refreshed by every push); fetch() is dialed ONLY when the cache is cold.
// These pins prove the acceptance law: no await-fetch on the hot path once
// the subscription has reported.
import NetInfo from "@react-native-community/netinfo";
import AsyncStorage from '@react-native-async-storage/async-storage';
import fs from 'fs';
import path from 'path';
import type { MediaItem } from '../../types/media';
import { useDownloadStore } from '../../store/downloadStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { downloadService } from '../DownloadService';

// Full-replacement react-native mock for this file's graph — the same minimal
// shape DownloadService.wifiGate.test.ts pins (requireActual does not boot
// under `testEnvironment: node`).
jest.mock('react-native', () => {
  const downloader = {
    startDownload: jest.fn(),
    pauseDownload: jest.fn(),
    resumeDownload: jest.fn(),
    cancelDownload: jest.fn(),
    deleteFile: jest.fn(),
    documentsPath: '/Documents',
  };
  return {
    Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios },
    NativeModules: { PhlixDownloader: downloader },
    NativeEventEmitter: jest.fn().mockImplementation(() => ({
      addListener: jest.fn(() => ({ remove: jest.fn() })),
    })),
  };
});

const mockGetStreamUrl = jest.fn();
jest.mock('../../api/PlaybackManager', () => ({
  playbackManager: {
    getStreamUrl: (id: string) => mockGetStreamUrl(id),
  },
}));

const netinfo = NetInfo as unknown as {
  __setNetwork: (patch: Record<string, unknown>) => void;
  __resetNetwork: () => void;
  fetch: jest.Mock;
};

beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());

// Drain promises (pump → beginDownload chain) without firing timers.
const settle = async () => {
  await jest.advanceTimersByTimeAsync(0);
  await jest.advanceTimersByTimeAsync(0);
};

function makeItem(id: string): MediaItem {
  return {
    id,
    name: `Cache Movie ${id}`,
    type: 'movie',
    overview: 'x',
    poster_url: '',
    year: 2026,
    runtime: 1000,
    genres: [],
  } as unknown as MediaItem;
}

async function taskOf(itemId: string) {
  const tasks = useDownloadStore.getState().tasks;
  return Object.values(tasks).find((t) => t.itemId === itemId);
}

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  await useDownloadStore.setState({ tasks: {} } as never);
  useSettingsStore.setState({ downloadOverWifiOnly: true });
  netinfo.__resetNetwork(); // Wi-Fi baseline; the service watcher is live.
  mockGetStreamUrl.mockResolvedValue('https://server.example/stream/master.m3u8');
});

afterAll(async () => {
  for (const t of Object.values(useDownloadStore.getState().tasks)) {
    await downloadService.cancelDownload(t.id);
  }
  downloadService.dispose();
});

describe('download pump network cache (S-mnative-032)', () => {
  it('starts a Wi-Fi download with ZERO NetInfo.fetch() calls — the gate rides the cache', async () => {
    await downloadService.startDownload(makeItem('cache-wifi'));
    await settle();
    expect((await taskOf('cache-wifi'))?.status).toBe('downloading');
    expect(NetInfo.fetch).not.toHaveBeenCalled();
  });

  it('holds a cellular task with ZERO NetInfo.fetch() calls — the watcher push is the verdict', async () => {
    netinfo.__setNetwork({ type: 'cellular' }); // watcher updates the cache synchronously
    await downloadService.startDownload(makeItem('cache-cell'));
    await settle();
    expect((await taskOf('cache-cell'))?.status).toBe('queued');
    expect(mockGetStreamUrl).not.toHaveBeenCalled();
    expect(NetInfo.fetch).not.toHaveBeenCalled();
  });

  it('auto-starts the held task on leaving cellular from the cache alone — no probe', async () => {
    netinfo.__setNetwork({ type: 'cellular' });
    await downloadService.startDownload(makeItem('cache-leave'));
    await settle();
    expect((await taskOf('cache-leave'))?.status).toBe('queued');

    netinfo.__setNetwork({ type: 'wifi' }); // watcher fires with no user action
    await settle();
    expect((await taskOf('cache-leave'))?.status).toBe('downloading');
    expect(NetInfo.fetch).not.toHaveBeenCalled();
  });

  it('source law pin: the gate consults isCellularCached() with isCellularNow() only as the cold fallback', () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, '../DownloadService.ts'),
      'utf8',
    );
    // The hot read is the cache; the one-shot probe survives exactly once,
    // inside the cold-cache `cached !== undefined ? cached : await …` arm.
    expect(source).toContain('isCellularCached()');
    const fallbackArms = source.match(/await isCellularNow\(\)/g) ?? [];
    expect(fallbackArms).toHaveLength(1);
  });
});
