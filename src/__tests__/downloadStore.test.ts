/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/downloadStore.test.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules } from 'react-native';
import { useDownloadStore, DownloadTask } from '../store/downloadStore';
import { MediaItem } from '../types/media';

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

describe('downloadStore', () => {
  beforeEach(() => {
    useDownloadStore.setState({
      tasks: {},
      queue: { id: 'main', maxConcurrent: 2, currentDownloadIds: [] },
      isLoading: false,
      error: null,
      totalStorageUsed: 0,
      availableStorage: 10 * 1024 * 1024 * 1024,
    });
  });

  describe('addDownload', () => {
    it('adds a new download task to the store', async () => {
      const store = useDownloadStore.getState();
      const taskId = await store.addDownload(makeItem({ id: 'item-1', name: 'Movie 1' }));
      const tasks = useDownloadStore.getState().tasks;
      expect(tasks[taskId]).toBeDefined();
      expect(tasks[taskId].status).toBe('queued');
      expect(tasks[taskId].itemId).toBe('item-1');
    });

    it('reuses existing task id for same item if not completed', async () => {
      const store = useDownloadStore.getState();
      const item = makeItem({ id: 'item-1', name: 'Movie 1' });
      const taskId1 = await store.addDownload(item);
      const taskId2 = await store.addDownload(item);
      expect(taskId1).toBe(taskId2);
      expect(Object.keys(useDownloadStore.getState().tasks).length).toBe(1);
    });

    it('creates separate tasks for different items', async () => {
      const store = useDownloadStore.getState();
      const taskId1 = await store.addDownload(makeItem({ id: 'item-1' }));
      const taskId2 = await store.addDownload(makeItem({ id: 'item-2' }));
      expect(taskId1).not.toBe(taskId2);
      expect(Object.keys(useDownloadStore.getState().tasks).length).toBe(2);
    });

    it('sets default quality to original', async () => {
      const store = useDownloadStore.getState();
      const taskId = await store.addDownload(makeItem({ id: 'item-1' }));
      expect(useDownloadStore.getState().tasks[taskId].quality).toBe('original');
    });

    it('accepts custom quality', async () => {
      const store = useDownloadStore.getState();
      const taskId = await store.addDownload(makeItem({ id: 'item-1' }), '1080p');
      expect(useDownloadStore.getState().tasks[taskId].quality).toBe('1080p');
    });

    // phlix-mobile-data-036 — 'failed' rows are covered by the dedupe: the
    // retryable row is revived in place (retryDownload's shape) and no second
    // row can ever be appended for the same item.
    it('revives a failed row in place instead of appending a second row', async () => {
      const item = makeItem({ id: 'item-1' });
      const taskId = await useDownloadStore.getState().addDownload(item);
      useDownloadStore.setState((state) => ({
        tasks: {
          ...state.tasks,
          [taskId]: {
            ...state.tasks[taskId],
            status: 'failed' as const,
            error: 'Network timeout',
            progress: 0.5,
            downloadedBytes: 250000,
            resumeOffset: 250000,
          },
        },
      }));

      const again = await useDownloadStore.getState().addDownload(item);
      const tasks = useDownloadStore.getState().tasks;
      expect(again).toBe(taskId);
      expect(Object.keys(tasks)).toEqual([taskId]);
      const revived = tasks[taskId];
      expect(revived.status).toBe('queued');
      expect(revived.error).toBeUndefined();
      expect(revived.progress).toBe(0);
      expect(revived.downloadedBytes).toBe(0);
      expect(revived.resumeOffset).toBeUndefined();

      // The revival reaches disk like every other mutation of the map:
      // the addDownload contract has always awaited persistTasks().
      const stored = JSON.parse((await AsyncStorage.getItem('phlix_downloads_v2')) as string);
      expect(stored[taskId].status).toBe('queued');
    });

    // Predicate-parity with DownloadService.startDownload (data-036): the
    // pass-through set is exactly queued/downloading/paused — in-flight rows
    // are handed back untouched (no revival, no second row).
    it.each(['downloading', 'paused'] as const)(
      'reuses a %s row untouched (store guard equals service predicate)',
      async (status) => {
        useDownloadStore.setState({
          tasks: { 'task-1': makeTask({ id: 'task-1', itemId: 'item-1', status }) },
        });
        const again = await useDownloadStore.getState().addDownload(makeItem({ id: 'item-1' }));
        const tasks = useDownloadStore.getState().tasks;
        expect(again).toBe('task-1');
        expect(Object.keys(tasks)).toEqual(['task-1']);
        expect(tasks['task-1'].status).toBe(status);
      },
    );

    // ...and terminal completed/cancelled rows block nothing on either side of
    // the pair, so a genuinely new request still gets a fresh row.
    it('still appends a fresh row after a cancelled row (cancelled excluded on both sides)', async () => {
      useDownloadStore.setState({
        tasks: { 'task-1': makeTask({ id: 'task-1', itemId: 'item-1', status: 'cancelled' }) },
      });
      const again = await useDownloadStore.getState().addDownload(makeItem({ id: 'item-1' }));
      const tasks = useDownloadStore.getState().tasks;
      expect(again).not.toBe('task-1');
      expect(Object.keys(tasks).length).toBe(2);
      expect(tasks[again].status).toBe('queued');
    });
  });

  describe('removeDownload', () => {
    it('removes a task from the store', async () => {
      const store = useDownloadStore.getState();
      const taskId = await store.addDownload(makeItem({ id: 'item-1' }));
      await store.removeDownload(taskId);
      expect(useDownloadStore.getState().tasks[taskId]).toBeUndefined();
    });

    it('handles non-existent task id gracefully', async () => {
      const store = useDownloadStore.getState();
      await store.addDownload(makeItem({ id: 'item-1' }));
      await store.removeDownload('non-existent-id');
      expect(Object.keys(useDownloadStore.getState().tasks).length).toBe(1);
    });
  });

  describe('pauseDownload', () => {
    it('changes downloading task to paused', async () => {
      const store = useDownloadStore.getState();
      const taskId = await store.addDownload(makeItem({ id: 'item-1' }));
      store.updateTaskStatus(taskId, 'downloading');
      store.pauseDownload(taskId);
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('paused');
    });

    it('does nothing for non-downloading task', async () => {
      const store = useDownloadStore.getState();
      const taskId = await store.addDownload(makeItem({ id: 'item-1' }));
      store.pauseDownload(taskId);
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('queued');
    });
  });

  describe('resumeDownload', () => {
    it('changes paused task back to queued', async () => {
      const store = useDownloadStore.getState();
      const taskId = await store.addDownload(makeItem({ id: 'item-1' }));
      store.updateTaskStatus(taskId, 'paused');
      store.resumeDownload(taskId);
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('queued');
    });

    it('does nothing for non-paused task', async () => {
      const store = useDownloadStore.getState();
      const taskId = await store.addDownload(makeItem({ id: 'item-1' }));
      store.resumeDownload(taskId);
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('queued');
    });
  });

  describe('cancelDownload', () => {
    it('marks task as cancelled', async () => {
      const store = useDownloadStore.getState();
      const taskId = await store.addDownload(makeItem({ id: 'item-1' }));
      store.cancelDownload(taskId);
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('cancelled');
    });
  });

  describe('retryDownload', () => {
    it('resets failed task to queued and clears error', async () => {
      const store = useDownloadStore.getState();
      const taskId = await store.addDownload(makeItem({ id: 'item-1' }));
      useDownloadStore.setState((state) => ({
        tasks: {
          ...state.tasks,
          [taskId]: { ...state.tasks[taskId], status: 'failed' as const, error: 'Network timeout', progress: 0.5, downloadedBytes: 250000 },
        },
      }));
      store.retryDownload(taskId);
      const task = useDownloadStore.getState().tasks[taskId];
      expect(task.status).toBe('queued');
      expect(task.error).toBeUndefined();
      expect(task.progress).toBe(0);
    });
  });

  describe('updateTaskProgress', () => {
    it('updates progress correctly', async () => {
      const store = useDownloadStore.getState();
      const taskId = await store.addDownload(makeItem({ id: 'item-1' }));
      store.updateTaskProgress(taskId, 50 * 1024 * 1024, 100 * 1024 * 1024);
      const task = useDownloadStore.getState().tasks[taskId];
      expect(task.downloadedBytes).toBe(50 * 1024 * 1024);
      expect(task.totalBytes).toBe(100 * 1024 * 1024);
      expect(task.progress).toBe(0.5);
    });

    it('handles zero totalBytes gracefully', async () => {
      const store = useDownloadStore.getState();
      const taskId = await store.addDownload(makeItem({ id: 'item-1' }));
      store.updateTaskProgress(taskId, 0, 0);
      expect(useDownloadStore.getState().tasks[taskId].progress).toBe(0);
    });
  });

  describe('updateTaskStatus', () => {
    it('updates status correctly', async () => {
      const store = useDownloadStore.getState();
      const taskId = await store.addDownload(makeItem({ id: 'item-1' }));
      store.updateTaskStatus(taskId, 'downloading');
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('downloading');
    });

    it('sets completedAt when status is completed', async () => {
      const store = useDownloadStore.getState();
      const taskId = await store.addDownload(makeItem({ id: 'item-1' }));
      store.updateTaskStatus(taskId, 'completed');
      const task = useDownloadStore.getState().tasks[taskId];
      expect(task.status).toBe('completed');
      expect(task.completedAt).toBeDefined();
    });

    it('sets error message when provided', async () => {
      const store = useDownloadStore.getState();
      const taskId = await store.addDownload(makeItem({ id: 'item-1' }));
      store.updateTaskStatus(taskId, 'failed', 'Connection refused');
      const task = useDownloadStore.getState().tasks[taskId];
      expect(task.status).toBe('failed');
      expect(task.error).toBe('Connection refused');
    });
  });

  describe('clearCompleted', () => {
    it('removes all completed tasks', () => {
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', status: 'completed' }),
          'task-2': makeTask({ id: 'task-2', status: 'downloading' }),
          'task-3': makeTask({ id: 'task-3', status: 'completed' }),
        },
      });
      useDownloadStore.getState().clearCompleted();
      const tasks = useDownloadStore.getState().tasks;
      expect(Object.keys(tasks).length).toBe(1);
      expect(tasks['task-2']).toBeDefined();
    });
  });

  describe('clearFailed', () => {
    it('removes all failed tasks', () => {
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', status: 'failed' }),
          'task-2': makeTask({ id: 'task-2', status: 'downloading' }),
        },
      });
      useDownloadStore.getState().clearFailed();
      const tasks = useDownloadStore.getState().tasks;
      expect(Object.keys(tasks).length).toBe(1);
      expect(tasks['task-2']).toBeDefined();
    });
  });

  describe('getActiveDownloads', () => {
    it('returns only downloading and queued tasks', () => {
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', status: 'downloading' }),
          'task-2': makeTask({ id: 'task-2', status: 'queued' }),
          'task-3': makeTask({ id: 'task-3', status: 'completed' }),
          'task-4': makeTask({ id: 'task-4', status: 'failed' }),
        },
      });
      const active = useDownloadStore.getState().getActiveDownloads();
      expect(active.length).toBe(2);
      expect(active.map((t) => t.id)).toEqual(['task-1', 'task-2']);
    });
  });

  describe('getCompletedDownloads', () => {
    it('returns only completed tasks', () => {
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', status: 'completed' }),
          'task-2': makeTask({ id: 'task-2', status: 'downloading' }),
          'task-3': makeTask({ id: 'task-3', status: 'completed' }),
        },
      });
      expect(useDownloadStore.getState().getCompletedDownloads().length).toBe(2);
    });
  });

  describe('getDownloadForItem', () => {
    it('returns completed download for item', () => {
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', itemId: 'item-1', status: 'completed' }),
          'task-2': makeTask({ id: 'task-2', itemId: 'item-2', status: 'downloading' }),
        },
      });
      const download = useDownloadStore.getState().getDownloadForItem('item-1');
      expect(download).toBeDefined();
      expect(download!.itemId).toBe('item-1');
    });

    it('returns undefined for non-downloaded item', () => {
      useDownloadStore.setState({
        tasks: { 'task-1': makeTask({ id: 'task-1', itemId: 'item-1', status: 'downloading' }) },
      });
      expect(useDownloadStore.getState().getDownloadForItem('item-1')).toBeUndefined();
    });
  });

  describe('isItemDownloaded', () => {
    it('returns true for downloaded item', () => {
      useDownloadStore.setState({
        tasks: { 'task-1': makeTask({ id: 'task-1', itemId: 'item-1', status: 'completed' }) },
      });
      expect(useDownloadStore.getState().isItemDownloaded('item-1')).toBe(true);
    });

    it('returns false for non-downloaded item', () => {
      useDownloadStore.setState({
        tasks: { 'task-1': makeTask({ id: 'task-1', itemId: 'item-1', status: 'downloading' }) },
      });
      expect(useDownloadStore.getState().isItemDownloaded('item-1')).toBe(false);
    });
  });

  describe('getItemLocalPath', () => {
    it('returns local path for completed download', () => {
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', itemId: 'item-1', status: 'completed', localPath: '/storage/downloads/movie.mp4' }),
        },
      });
      expect(useDownloadStore.getState().getItemLocalPath('item-1')).toBe('/storage/downloads/movie.mp4');
    });

    it('returns null for non-downloaded item', () => {
      expect(useDownloadStore.getState().getItemLocalPath('non-existent')).toBeNull();
    });
  });

  describe('calculateTotalStorageUsed', () => {
    it('sums only completed downloads', () => {
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', status: 'completed', totalBytes: 100 * 1024 * 1024 }),
          'task-2': makeTask({ id: 'task-2', status: 'completed', totalBytes: 200 * 1024 * 1024 }),
          'task-3': makeTask({ id: 'task-3', status: 'downloading', totalBytes: 300 * 1024 * 1024 }),
        },
      });
      expect(useDownloadStore.getState().calculateTotalStorageUsed()).toBe(300 * 1024 * 1024);
    });

    it('returns 0 when no completed downloads', () => {
      expect(useDownloadStore.getState().calculateTotalStorageUsed()).toBe(0);
    });
  });

  describe('updateTaskProgress edge cases', () => {
    it('handles non-existent task id gracefully', async () => {
      const store = useDownloadStore.getState();
      // This should not throw - it just returns early
      store.updateTaskProgress('non-existent-id', 50 * 1024 * 1024, 100 * 1024 * 1024);
      // Verify state is unchanged
      expect(Object.keys(useDownloadStore.getState().tasks).length).toBe(0);
    });
  });

  describe('updateTaskStatus edge cases', () => {
    it('handles non-existent task id gracefully', async () => {
      const store = useDownloadStore.getState();
      // This should not throw - it just returns early
      store.updateTaskStatus('non-existent-id', 'downloading');
      // Verify state is unchanged
      expect(Object.keys(useDownloadStore.getState().tasks).length).toBe(0);
    });
  });

  describe('updateTaskLocalPath edge cases', () => {
    it('handles non-existent task id gracefully', async () => {
      const store = useDownloadStore.getState();
      // This should not throw - it just returns early
      store.updateTaskLocalPath('non-existent-id', '/some/path');
      // Verify state is unchanged
      expect(Object.keys(useDownloadStore.getState().tasks).length).toBe(0);
    });
  });

  // M-MOBILE-31 — loadPersistedTasks is an UNTRUSTED restore boundary: the
  // on-disk blob feeds `Object.values(tasks)` scheduler loops, so a scalar/array
  // container or an entry missing id/status must never reach state.
  describe('loadPersistedTasks restore shaping', () => {
    const DOWNLOADS_KEY = 'phlix_downloads_v2';
    const STORAGE_KEY = 'phlix_download_storage';

    beforeEach(async () => {
      await AsyncStorage.clear();
      (NativeModules as Record<string, unknown>).PhlixDownloader = { documentsPath: '/Documents' };
    });

    afterEach(() => {
      delete (NativeModules as Record<string, unknown>).PhlixDownloader;
    });

    // MOB-27 — restored localPath must be a direct child of documentsPath.
    it('prunes tasks whose localPath escapes documentsPath, keeps honest ones', async () => {
      const base = { itemId: 'm', status: 'completed' };
      await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify({
        ok: { ...base, id: 'ok', localPath: '/Documents/m_Movie.mp4' },
        dotdot: { ...base, id: 'dotdot', localPath: '/Documents/../etc/passwd' },
        nested: { ...base, id: 'nested', localPath: '/Documents/a/b.mp4' },
        foreign: { ...base, id: 'foreign', localPath: '/data/other/m.mp4' },
        sibling: { ...base, id: 'sibling', localPath: '/DocumentsEvil/m.mp4' },
        numeric: { ...base, id: 'numeric', localPath: 42 },
        queued: { itemId: 'q', status: 'queued', id: 'queued', localPath: '' },
      }));
      await useDownloadStore.getState().loadPersistedTasks();
      expect(Object.keys(useDownloadStore.getState().tasks).sort()).toEqual(['ok', 'queued']);
    });

    // MOB-S22: pruned tasks are written back so they do not re-warn each restore.
    it('re-persists the pruned map when restore dropped entries', async () => {
      await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify({
        good: { id: 'good', itemId: 'media-1', status: 'completed' },
        bad: { id: 'bad', itemId: 'media-2', status: 'completed', localPath: '/etc/passwd' },
      }));
      await useDownloadStore.getState().loadPersistedTasks();
      const stored = JSON.parse((await AsyncStorage.getItem(DOWNLOADS_KEY)) as string);
      expect(Object.keys(stored)).toEqual(['good']);
    });

    it('leaves storage untouched when nothing was pruned', async () => {
      const blob = JSON.stringify({ good: { id: 'good', itemId: 'media-1', status: 'completed' } });
      await AsyncStorage.setItem(DOWNLOADS_KEY, blob);
      await useDownloadStore.getState().loadPersistedTasks();
      // persistTasks writes BOTH keys; the stats key staying absent proves no write-back ran.
      expect(await AsyncStorage.getItem(STORAGE_KEY)).toBeNull();
      expect(await AsyncStorage.getItem(DOWNLOADS_KEY)).toBe(blob);
    });

    // MOB-S22: no published documentsPath => prefix would be '/', admitting any flat '/x'.
    it('rejects a flat root path when documentsPath is empty/absent', async () => {
      delete (NativeModules as Record<string, unknown>).PhlixDownloader;
      await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify({
        flat: { id: 'flat', itemId: 'm', status: 'completed', localPath: '/x.mp4' },
        queued: { id: 'queued', itemId: 'q', status: 'queued', localPath: '' },
      }));
      await useDownloadStore.getState().loadPersistedTasks();
      expect(Object.keys(useDownloadStore.getState().tasks)).toEqual(['queued']);
    });

    it('drops a non-object tasks blob', async () => {
      await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify('not-an-object'));
      await useDownloadStore.getState().loadPersistedTasks();
      expect(useDownloadStore.getState().tasks).toEqual({});
    });

    it('drops malformed task entries but keeps well-formed ones', async () => {
      await AsyncStorage.setItem(
        DOWNLOADS_KEY,
        JSON.stringify({
          good: { id: 'good', itemId: 'media-1', status: 'completed' },
          scalar: 42,
          noStatus: { id: 'x', itemId: 'media-2' },
          bogusStatus: { id: 'y', itemId: 'media-3', status: 'teleporting' },
        })
      );
      await useDownloadStore.getState().loadPersistedTasks();
      const tasks = useDownloadStore.getState().tasks;
      expect(Object.keys(tasks)).toEqual(['good']);
    });

    it('coerces non-numeric storage totals to zero', async () => {
      await AsyncStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ totalStorageUsed: 'lots', availableStorage: Number.NaN })
      );
      await useDownloadStore.getState().loadPersistedTasks();
      expect(useDownloadStore.getState().totalStorageUsed).toBe(0);
      expect(useDownloadStore.getState().availableStorage).toBe(0);
    });

    it('restores a well-formed task and storage totals', async () => {
      await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify({
        good: {
          id: 'good', itemId: 'media-1', status: 'downloading',
          progress: 0.5, downloadedBytes: 10, totalBytes: 20,
          localPath: '/Documents/x.mp4', quality: 'high', createdAt: 1,
        },
      }));
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({
        totalStorageUsed: 123, availableStorage: 456,
      }));
      await useDownloadStore.getState().loadPersistedTasks();
      expect(Object.keys(useDownloadStore.getState().tasks)).toEqual(['good']);
      expect(useDownloadStore.getState().totalStorageUsed).toBe(123);
      expect(useDownloadStore.getState().availableStorage).toBe(456);
    });
  });
});
