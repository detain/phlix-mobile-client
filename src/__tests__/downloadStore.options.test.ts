/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/downloadStore.options.test.ts
//
// S-mobile-once-17 (finding phlix-mobile-once-030, medium): the download
// creation options (quality rung + subtitle track) must LAND ON THE TASK —
// surviving defaults, the legacy positional-string shorthand, the persisted
// blob restore, and the failed-row revival. The sibling downloadStore.test.ts
// owns the general queue laws; this file owns the once-030 option laws only.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useDownloadStore, type DownloadTask } from '../store/downloadStore';
import { MediaItem } from '../types/media';

const DOWNLOADS_KEY = 'phlix_downloads_v2';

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

function makeTask(overrides: Partial<DownloadTask> = {}): DownloadTask {
  return {
    id: 'dl_media-1_1234567890',
    itemId: 'media-1',
    item: makeItem(),
    status: 'queued',
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 1024 * 1024 * 500,
    localPath: '/storage/emulated/0/Download/Phlix/media-1_Test_Movie.mp4',
    quality: 'original',
    createdAt: Date.now(),
    ...overrides,
  };
}

describe('downloadStore download options (phlix-mobile-once-030)', () => {
  beforeEach(async () => {
    useDownloadStore.setState({
      tasks: {},
      isLoading: false,
      error: null,
      totalStorageUsed: 0,
      availableStorage: 10 * 1024 * 1024 * 1024,
    });
    await AsyncStorage.clear();
  });

  it('defaults to Original + None when no options are passed', async () => {
    const taskId = await useDownloadStore.getState().addDownload(makeItem());
    const task = useDownloadStore.getState().tasks[taskId];
    expect(task.quality).toBe('original');
    expect(task.subtitleTrackId).toBeNull();
  });

  it('accepts the legacy positional quality string as { quality } shorthand', async () => {
    const taskId = await useDownloadStore.getState().addDownload(makeItem(), '720p');
    const task = useDownloadStore.getState().tasks[taskId];
    expect(task.quality).toBe('720p');
    expect(task.subtitleTrackId).toBeNull();
  });

  it('lands both selections from an options object', async () => {
    const taskId = await useDownloadStore
      .getState()
      .addDownload(makeItem(), { quality: '1080p', subtitleTrackId: 'sub-2' });
    const task = useDownloadStore.getState().tasks[taskId];
    expect(task.quality).toBe('1080p');
    expect(task.subtitleTrackId).toBe('sub-2');
  });

  it('persists the selections and restores them through the usable-task boundary', async () => {
    const taskId = await useDownloadStore
      .getState()
      .addDownload(makeItem(), { quality: '1080p', subtitleTrackId: 'sub-2' });

    // The written blob carries both fields verbatim.
    const raw = await AsyncStorage.getItem(DOWNLOADS_KEY);
    expect(raw).toBeTruthy();
    const blob = JSON.parse(raw as string) as Record<string, DownloadTask>;
    expect(blob[taskId].quality).toBe('1080p');
    expect(blob[taskId].subtitleTrackId).toBe('sub-2');

    // A restore of a pre-step task WITHOUT the new field is still usable and
    // simply carries it as undefined (readers treat that as null).
    const legacy = { ...blob[taskId] } as Record<string, unknown>;
    delete legacy.subtitleTrackId;
    await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify({ legacy_task: legacy }));
    await useDownloadStore.getState().loadPersistedTasks();
    const restored = useDownloadStore.getState().tasks.legacy_task;
    expect(restored).toBeDefined();
    expect(restored.quality).toBe('1080p');
    expect(restored.subtitleTrackId).toBeUndefined();
  });

  it('revives a failed row with its options intact (requeuedFrom spread)', async () => {
    const failed = makeTask({ status: 'failed', quality: '1080p', subtitleTrackId: 'sub-2', error: 'boom' });
    useDownloadStore.setState({ tasks: { [failed.id]: failed } });

    const again = await useDownloadStore.getState().addDownload(makeItem());
    expect(again).toBe(failed.id);
    const task = useDownloadStore.getState().tasks[failed.id];
    expect(task.status).toBe('queued');
    expect(task.quality).toBe('1080p');
    expect(task.subtitleTrackId).toBe('sub-2');
  });
});
