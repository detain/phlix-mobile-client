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

/**
 * Drain the microtask queue a good deal so chained persistTasks writes reach
 * the (mock-resolved) AsyncStorage before the next assertion. The jest
 * async-storage mock settles on microtasks, never timers, so a bounded turn
 * loop is deterministic here.
 */
async function flushMicrotasks(turns = 25): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

describe('downloadStore', () => {
  beforeEach(() => {
    useDownloadStore.setState({
      tasks: {},
      isLoading: false,
      error: null,
      totalStorageUsed: 0,
      // S-mdata-039: the hydration slot is store state like the rest, so
      // every case starts from a clean slate.
      lastHydrationError: null,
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
    it('removes all completed tasks', async () => {
      // S-mdata-018: the forget is confirmation-gated, so the bridge must
      // vouch for the bytes (deleteFile resolves true) and the verb is
      // awaited. See the S-data-02 block below for the unconfirmed arm.
      (NativeModules as Record<string, unknown>).PhlixDownloader = {
        documentsPath: '/Documents',
        deleteFile: jest.fn().mockResolvedValue(true),
      };
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', status: 'completed' }),
          'task-2': makeTask({ id: 'task-2', status: 'downloading' }),
          'task-3': makeTask({ id: 'task-3', status: 'completed' }),
        },
      });
      await useDownloadStore.getState().clearCompleted();
      const tasks = useDownloadStore.getState().tasks;
      expect(Object.keys(tasks).length).toBe(1);
      expect(tasks['task-2']).toBeDefined();
      delete (NativeModules as Record<string, unknown>).PhlixDownloader;
    });
  });

  describe('clearFailed', () => {
    it('removes all failed tasks', async () => {
      (NativeModules as Record<string, unknown>).PhlixDownloader = {
        documentsPath: '/Documents',
        deleteFile: jest.fn().mockResolvedValue(true),
      };
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', status: 'failed' }),
          'task-2': makeTask({ id: 'task-2', status: 'downloading' }),
        },
      });
      await useDownloadStore.getState().clearFailed();
      const tasks = useDownloadStore.getState().tasks;
      expect(Object.keys(tasks).length).toBe(1);
      expect(tasks['task-2']).toBeDefined();
      delete (NativeModules as Record<string, unknown>).PhlixDownloader;
    });
  });

  // S-mdata-017 (phlix-mobile-data-004) — the cancelled-row sweep. Before this
  // verb existed, a 'cancelled' row was immortal: cancelUnfinishedTasks and
  // cancelDownload produced them, nothing consumed them, and the server-switch
  // cascade re-marked a fresh batch on EVERY hub switch, so the persisted blob
  // grew switches × library size. clearCancelled mirrors clearFailed.
  describe('clearCancelled', () => {
    it('removes all cancelled tasks and leaves every other status', async () => {
      // S-mdata-018: the forget is confirmation-gated, so the bridge vouches
      // for the bytes and the verb is awaited (see the S-data-02 block).
      (NativeModules as Record<string, unknown>).PhlixDownloader = {
        documentsPath: '/Documents',
        deleteFile: jest.fn().mockResolvedValue(true),
      };
      useDownloadStore.setState({
        tasks: {
          'c-1': makeTask({ id: 'c-1', itemId: 'c-1', status: 'cancelled', localPath: '/Documents/c1.mp4' }),
          'c-2': makeTask({ id: 'c-2', itemId: 'c-2', status: 'cancelled', localPath: '/Documents/c2.mp4' }),
          'downloading': makeTask({ id: 'downloading', itemId: 'd', status: 'downloading', localPath: '/Documents/dl.mp4' }),
          'completed': makeTask({ id: 'completed', itemId: 'co', status: 'completed', localPath: '/Documents/co.mp4' }),
          'failed': makeTask({ id: 'failed', itemId: 'f', status: 'failed', localPath: '/Documents/f.mp4' }),
        },
      });
      await useDownloadStore.getState().clearCancelled();
      const tasks = useDownloadStore.getState().tasks;
      expect(Object.keys(tasks).sort()).toEqual(['completed', 'downloading', 'failed']);
      delete (NativeModules as Record<string, unknown>).PhlixDownloader;
    });

    it('is a no-op when nothing is cancelled (the per-switch janitor law)', async () => {
      // The cascade calls clearCancelled on every hub switch. With no cancelled
      // row it must NOT start a persist — serverScope.test pins the second
      // sweep's silence, and this is the verb's own half of that law.
      useDownloadStore.setState({
        tasks: { 'q': makeTask({ id: 'q', status: 'queued' }) },
      });
      (AsyncStorage.setItem as jest.Mock).mockClear();
      useDownloadStore.getState().clearCancelled();
      await flushMicrotasks();
      expect(useDownloadStore.getState().tasks['q'].status).toBe('queued');
      expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    });
  });

  // S-data-02 (phlix-mobile-data-007) — the batch deletes used to touch
  // records only: every file the removed rows named stayed on disk forever
  // (and Android stream/pause rows leave their .part siblings). The clear
  // verbs hand each removed row's non-empty localPath to the native
  // deleteFile, and S-mdata-018 (finding mobile-data-005) closed the
  // best-effort hole: the row now leaves ONLY once the bridge confirms the
  // bytes are gone (deleteFile resolves true), so a rejection or a missing
  // module keeps the row flagged instead of orphaning its bytes invisibly.
  // The storage meter is re-priced before the persist either way.
  describe('S-data-02 — batch clears unlink the files they forget (data-007)', () => {
    afterEach(() => {
      delete (NativeModules as Record<string, unknown>).PhlixDownloader;
    });

    function withUnlinkMock() {
      const deleteFile = jest.fn().mockResolvedValue(true);
      (NativeModules as Record<string, unknown>).PhlixDownloader = {
        documentsPath: '/Documents',
        deleteFile,
      };
      return deleteFile;
    }

    it('clearCompleted hands deleteFile every removed completed path, exactly once each', async () => {
      const deleteFile = withUnlinkMock();
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', status: 'completed', localPath: '/Documents/a.mp4' }),
          'task-2': makeTask({ id: 'task-2', status: 'downloading', localPath: '/Documents/keep.mp4' }),
          'task-3': makeTask({ id: 'task-3', status: 'completed', localPath: '/Documents/b.mp4' }),
        },
      });
      await useDownloadStore.getState().clearCompleted();
      expect(deleteFile).toHaveBeenCalledTimes(2);
      expect(deleteFile.mock.calls.map((c) => c[0]).sort()).toEqual(['/Documents/a.mp4', '/Documents/b.mp4']);
      expect(Object.keys(useDownloadStore.getState().tasks)).toEqual(['task-2']);
    });

    it('never names an empty path — rows that own no file simply clear', async () => {
      const deleteFile = withUnlinkMock();
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', status: 'completed', localPath: '' }),
          'task-2': makeTask({ id: 'task-2', status: 'completed', localPath: '/Documents/real.mp4' }),
        },
      });
      await useDownloadStore.getState().clearCompleted();
      expect(deleteFile).toHaveBeenCalledTimes(1);
      expect(deleteFile).toHaveBeenCalledWith('/Documents/real.mp4');
      expect(useDownloadStore.getState().tasks).toEqual({});
    });

    it('clearFailed unlinks the failed rows it drops', async () => {
      const deleteFile = withUnlinkMock();
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', status: 'failed', localPath: '/Documents/f1.mp4' }),
          'task-2': makeTask({ id: 'task-2', status: 'failed', localPath: '/Documents/f2.mp4' }),
        },
      });
      await useDownloadStore.getState().clearFailed();
      expect(deleteFile.mock.calls.map((c) => c[0]).sort()).toEqual(['/Documents/f1.mp4', '/Documents/f2.mp4']);
      expect(useDownloadStore.getState().tasks).toEqual({});
    });

    // S-mdata-017 (phlix-mobile-data-004) — clearCancelled obeys the SAME
    // unlink-dedupe law as clearFailed: forget every cancelled row's file, but
    // skip a path a surviving row still names (the survivor's own lane owns it).
    it('clearCancelled unlinks the cancelled rows it drops', async () => {
      const deleteFile = withUnlinkMock();
      useDownloadStore.setState({
        tasks: {
          'c-1': makeTask({ id: 'c-1', status: 'cancelled', localPath: '/Documents/c1.mp4' }),
          'c-2': makeTask({ id: 'c-2', status: 'cancelled', localPath: '/Documents/c2.mp4' }),
        },
      });
      await useDownloadStore.getState().clearCancelled();
      expect(deleteFile.mock.calls.map((c) => c[0]).sort()).toEqual(['/Documents/c1.mp4', '/Documents/c2.mp4']);
      expect(useDownloadStore.getState().tasks).toEqual({});
    });

    it('clearCancelled skips a path a surviving sibling row still names', async () => {
      const deleteFile = withUnlinkMock();
      useDownloadStore.setState({
        tasks: {
          'done-1': makeTask({ id: 'done-1', itemId: 'item-s', status: 'cancelled', localPath: '/Documents/shared.mp4' }),
          'live-1': makeTask({ id: 'live-1', itemId: 'item-s', status: 'downloading', localPath: '/Documents/shared.mp4' }),
        },
      });
      await useDownloadStore.getState().clearCancelled();
      expect(deleteFile).not.toHaveBeenCalled();
      expect(Object.keys(useDownloadStore.getState().tasks)).toEqual(['live-1']);
    });

    // S-mdata-018 (finding phlix-mobile-data-005) — the best-effort inversion.
    // The pre-fix shape swallowed every unlink failure into allSettled and
    // dropped the row anyway, which is exactly how bytes became invisible
    // orphans. A rejection now means UNCONFIRMED, and an unconfirmed row is
    // kept with the orphan flag + copy instead of being forgotten.
    it('a rejected unlink KEEPS the row flagged (bytes never vanish silently)', async () => {
      const deleteFile = jest.fn().mockRejectedValue(new Error('EACCES'));
      (NativeModules as Record<string, unknown>).PhlixDownloader = {
        documentsPath: '/Documents',
        deleteFile,
      };
      useDownloadStore.setState({
        tasks: { 'task-1': makeTask({ id: 'task-1', status: 'failed', localPath: '/Documents/x.mp4' }) },
      });
      const orphaned = await useDownloadStore.getState().clearFailed();
      expect(deleteFile).toHaveBeenCalledWith('/Documents/x.mp4');
      expect(orphaned).toEqual(['task-1']);
      const kept = useDownloadStore.getState().tasks['task-1'];
      expect(kept).toBeDefined();
      expect(kept.fileOrphaned).toBe(true);
      expect(kept.error).toBe('The downloaded file could not be deleted — it is still using space on this device. Try removing it again.');
      // The flag persists through the write-back, so the next boot still
      // names the bytes.
      await flushMicrotasks();
      const disk = JSON.parse(((await AsyncStorage.getItem('phlix_downloads_v2')) ?? '{}') as string);
      expect(disk['task-1'].fileOrphaned).toBe(true);
    });

    // A non-true resolution is just as unconfirmed: the bridge promised
    // boolean, and anything else proves nothing about the bytes.
    it('a deleteFile that resolves non-true keeps the row flagged too', async () => {
      const deleteFile = jest.fn().mockResolvedValue(false);
      (NativeModules as Record<string, unknown>).PhlixDownloader = {
        documentsPath: '/Documents',
        deleteFile,
      };
      useDownloadStore.setState({
        tasks: { 'task-1': makeTask({ id: 'task-1', status: 'completed', localPath: '/Documents/x.mp4' }) },
      });
      const orphaned = await useDownloadStore.getState().clearCompleted();
      expect(orphaned).toEqual(['task-1']);
      expect(useDownloadStore.getState().tasks['task-1'].fileOrphaned).toBe(true);
    });

    it('module absent: the clear never throws; fileless rows still clear, path rows are kept flagged', async () => {
      // Plain Jest default — no native module at all.
      useDownloadStore.setState({
        tasks: {
          'fileless': makeTask({ id: 'fileless', status: 'completed', localPath: '' }),
          'names-file': makeTask({ id: 'names-file', status: 'completed', localPath: '/Documents/x.mp4' }),
        },
      });
      const orphaned = await useDownloadStore.getState().clearCompleted();
      expect(orphaned).toEqual(['names-file']);
      expect(useDownloadStore.getState().tasks['fileless']).toBeUndefined();
      expect(useDownloadStore.getState().tasks['names-file'].fileOrphaned).toBe(true);
    });

    it('a flagged row is forgotten by the retry once the bridge confirms', async () => {
      const deleteFile = jest.fn().mockRejectedValue(new Error('EACCES'));
      (NativeModules as Record<string, unknown>).PhlixDownloader = {
        documentsPath: '/Documents',
        deleteFile,
      };
      useDownloadStore.setState({
        tasks: { 'task-1': makeTask({ id: 'task-1', status: 'failed', localPath: '/Documents/x.mp4' }) },
      });
      await useDownloadStore.getState().clearFailed();
      expect(useDownloadStore.getState().tasks['task-1'].fileOrphaned).toBe(true);
      // The user's second gesture: the bridge answers true this time.
      deleteFile.mockResolvedValue(true);
      const orphaned = await useDownloadStore.getState().clearFailed();
      expect(orphaned).toEqual([]);
      expect(useDownloadStore.getState().tasks['task-1']).toBeUndefined();
    });

    it('cancelUnfinishedTasks unlinks the queued/paused rows it cancels and keeps the rows', async () => {
      const deleteFile = withUnlinkMock();
      useDownloadStore.setState({
        tasks: {
          q1: makeTask({ id: 'q1', itemId: 'item-q', status: 'queued', localPath: '/Documents/q.mp4' }),
          p1: makeTask({ id: 'p1', itemId: 'item-p', status: 'paused', localPath: '/Documents/p.mp4' }),
          d1: makeTask({ id: 'd1', itemId: 'item-d', status: 'downloading', localPath: '/Documents/d.mp4' }),
        },
      });
      // S-mdata-018: the byte sweep is confirmed per row now (one native
      // call at a time), so the second unlink lands after the first
      // resolves — await the verb, then observe both calls.
      const orphaned = await useDownloadStore.getState().cancelUnfinishedTasks();
      expect(orphaned).toEqual([]);
      expect(deleteFile).toHaveBeenCalledTimes(2);
      expect(deleteFile.mock.calls.map((c) => c[0]).sort()).toEqual(['/Documents/p.mp4', '/Documents/q.mp4']);
      const tasks = useDownloadStore.getState().tasks;
      expect(Object.keys(tasks).sort()).toEqual(['d1', 'p1', 'q1']);
      expect(tasks.q1.status).toBe('cancelled');
      expect(tasks.p1.status).toBe('cancelled');
      expect(tasks.d1.status).toBe('downloading');
    });

    // S-mdata-018: the mark leg keeps its rows (server-switch history) but a
    // byte sweep the bridge cannot confirm flags them — the bytes stay named.
    it('S-mdata-018: cancelUnfinishedTasks flags a row whose bytes it cannot confirm gone', async () => {
      const deleteFile = jest.fn().mockRejectedValue(new Error('EACCES'));
      (NativeModules as Record<string, unknown>).PhlixDownloader = {
        documentsPath: '/Documents',
        deleteFile,
      };
      useDownloadStore.setState({
        tasks: {
          'p-file': makeTask({ id: 'p-file', itemId: 'item-pf', status: 'paused', localPath: '/Documents/pf.mp4', downloadedBytes: 7 }),
        },
      });
      const orphaned = await useDownloadStore.getState().cancelUnfinishedTasks();
      expect(orphaned).toEqual(['p-file']);
      const row = useDownloadStore.getState().tasks['p-file'];
      expect(row.status).toBe('cancelled');
      expect(row.fileOrphaned).toBe(true);
      // The flagged row keeps its bytes priced in the meter (the arm below
      // calculateTotalStorageUsed's status law).
      expect(useDownloadStore.getState().calculateTotalStorageUsed()).toBe(7);
    });

    // S-mdata-017 (phlix-mobile-data-004) — the immortality cure, mark half:
    // a queued/paused row whose localPath is empty owns NO on-disk file, so
    // retaining it as 'cancelled' only kept its full `item` copy in the blob
    // forever (this verb runs on every hub-server switch). Fileless rows are
    // DROPPED at mark time; rows whose bytes still exist survive as
    // 'cancelled' until clearCancelled forgets them.
    it('S-mdata-017: cancelUnfinishedTasks drops fileless queued/paused rows instead of retaining them', () => {
      const deleteFile = withUnlinkMock();
      useDownloadStore.setState({
        tasks: {
          'q-empty': makeTask({ id: 'q-empty', itemId: 'item-qe', status: 'queued', localPath: '' }),
          'p-empty': makeTask({ id: 'p-empty', itemId: 'item-pe', status: 'paused', localPath: '' }),
          'p-file': makeTask({ id: 'p-file', itemId: 'item-pf', status: 'paused', localPath: '/Documents/pf.mp4' }),
          'd-live': makeTask({ id: 'd-live', itemId: 'item-dl', status: 'downloading', localPath: '/Documents/dl.mp4' }),
        },
      });
      useDownloadStore.getState().cancelUnfinishedTasks();
      const tasks = useDownloadStore.getState().tasks;
      // Fileless marks are gone, not immortal.
      expect(tasks['q-empty']).toBeUndefined();
      expect(tasks['p-empty']).toBeUndefined();
      // The row whose bytes still exist survives as cancelled history...
      expect(tasks['p-file'].status).toBe('cancelled');
      // ...and its file is unlinked (the old row-keeps-bytes law holds).
      expect(deleteFile).toHaveBeenCalledTimes(1);
      expect(deleteFile).toHaveBeenCalledWith('/Documents/pf.mp4');
      // The live row is untouched by law.
      expect(tasks['d-live'].status).toBe('downloading');
    });

    it('S-mdata-017: a legacy row with an undefined localPath is dropped at mark, never bridged', () => {
      const deleteFile = withUnlinkMock();
      useDownloadStore.setState({
        tasks: {
          'q-undef': makeTask({ id: 'q-undef', itemId: 'item-qu', status: 'queued', localPath: undefined as unknown as string }),
        },
      });
      useDownloadStore.getState().cancelUnfinishedTasks();
      expect(useDownloadStore.getState().tasks['q-undef']).toBeUndefined();
      expect(deleteFile).not.toHaveBeenCalled();
    });

    it('PIN (data-007 meter half): after a clear, totalStorageUsed re-prices to the surviving rows only', async () => {
      withUnlinkMock();
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({
            id: 'task-1', status: 'completed',
            localPath: '/Documents/a.mp4', totalBytes: 100 * 1024 * 1024,
          }),
          'task-2': makeTask({
            id: 'task-2', status: 'failed',
            localPath: '/Documents/b.part', downloadedBytes: 30 * 1024 * 1024,
            totalBytes: 300 * 1024 * 1024,
          }),
        },
        totalStorageUsed: 999 * 1024 * 1024, // stale lie from the pre-fix era
      });
      await useDownloadStore.getState().clearFailed();
      // The failed row's 30 MiB of .part bytes leave the meter with the row;
      // the completed row's 100 MiB remain.
      expect(useDownloadStore.getState().totalStorageUsed).toBe(100 * 1024 * 1024);
    });

    it('fix1 MINOR-1: a restored row without the localPath field never reaches the bridge', async () => {
      const deleteFile = withUnlinkMock();
      // Legacy blobs predate `localPath`; the sanitize boundary admits such
      // rows (string OR absent), so at runtime the field can be literally
      // undefined — the type-guarded filter must keep it off the bridge.
      useDownloadStore.setState({
        tasks: {
          'legacy-1': makeTask({
            id: 'legacy-1', status: 'completed',
            localPath: undefined as unknown as string,
          }),
          'task-2': makeTask({ id: 'task-2', status: 'completed', localPath: '/Documents/ok.mp4' }),
        },
      });
      await useDownloadStore.getState().clearCompleted();
      expect(deleteFile).toHaveBeenCalledTimes(1);
      expect(deleteFile).toHaveBeenCalledWith('/Documents/ok.mp4');
      expect(useDownloadStore.getState().tasks).toEqual({});
    });

    it('fix1 MINOR-2: clearCompleted skips a path a surviving sibling row still names', () => {
      const deleteFile = withUnlinkMock();
      // data-036 lets a completed row coexist with a re-added downloading
      // row for the SAME item, and getLocalPath is deterministic — both rows
      // name one file. Clearing the completed row must NOT unlink the live
      // stream's file; the survivor's own cancel/delete lane owns it.
      useDownloadStore.setState({
        tasks: {
          'done-1': makeTask({ id: 'done-1', itemId: 'item-s', status: 'completed', localPath: '/Documents/shared.mp4' }),
          'live-1': makeTask({ id: 'live-1', itemId: 'item-s', status: 'downloading', localPath: '/Documents/shared.mp4' }),
        },
      });
      useDownloadStore.getState().clearCompleted();
      expect(deleteFile).not.toHaveBeenCalled();
      expect(Object.keys(useDownloadStore.getState().tasks)).toEqual(['live-1']);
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
    // S-data-02 (phlix-mobile-data-007 second half): the meter prices DISK
    // bytes, not just completed rows — an abandoned partial file is real
    // space the download feature owns.
    it('sums completed rows by totalBytes', () => {
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', status: 'completed', totalBytes: 100 * 1024 * 1024 }),
          'task-2': makeTask({ id: 'task-2', status: 'completed', totalBytes: 200 * 1024 * 1024 }),
          'task-3': makeTask({ id: 'task-3', status: 'downloading', totalBytes: 300 * 1024 * 1024 }),
        },
      });
      expect(useDownloadStore.getState().calculateTotalStorageUsed()).toBe(300 * 1024 * 1024);
    });

    it('counts the bytes a downloading / paused / failed row actually holds (downloadedBytes)', () => {
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', status: 'downloading', downloadedBytes: 50 * 1024 * 1024, totalBytes: 300 * 1024 * 1024 }),
          'task-2': makeTask({ id: 'task-2', status: 'paused', downloadedBytes: 10 * 1024 * 1024 }),
          'task-3': makeTask({ id: 'task-3', status: 'failed', downloadedBytes: 5 * 1024 * 1024 }),
        },
      });
      expect(useDownloadStore.getState().calculateTotalStorageUsed()).toBe(65 * 1024 * 1024);
    });

    it('queued and cancelled rows own nothing (never-started / unlinked by law)', () => {
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', status: 'queued', downloadedBytes: 99 * 1024 * 1024 }),
          'task-2': makeTask({ id: 'task-2', status: 'cancelled', downloadedBytes: 99 * 1024 * 1024 }),
        },
      });
      expect(useDownloadStore.getState().calculateTotalStorageUsed()).toBe(0);
    });

    it('returns 0 when no tasks exist', () => {
      expect(useDownloadStore.getState().calculateTotalStorageUsed()).toBe(0);
    });
  });

  // S-data-02 (phlix-mobile-data-028): refreshStorageStats used to fabricate
  // `availableStorage = 10 GiB − used` — a capacity figure with no free-space
  // API behind it. The field is gone from the store; the refresh now only
  // re-prices the honest totalStorageUsed.
  describe('refreshStorageStats honesty (data-028)', () => {
    it('re-prices totalStorageUsed from the rows', async () => {
      useDownloadStore.setState({
        tasks: {
          'task-1': makeTask({ id: 'task-1', status: 'completed', totalBytes: 7 * 1024 * 1024 }),
        },
        totalStorageUsed: 0,
      });
      await useDownloadStore.getState().refreshStorageStats();
      expect(useDownloadStore.getState().totalStorageUsed).toBe(7 * 1024 * 1024);
    });

    it('PIN: no 10 GiB capacity fiction survives anywhere on the state shape', async () => {
      await useDownloadStore.getState().refreshStorageStats();
      const state = useDownloadStore.getState() as unknown as Record<string, unknown>;
      expect('availableStorage' in state).toBe(false);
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
    // S-mdata-019 (data-024): the fixtures here carry the nested fields the
    // door now demands (item with a string id, string quality) — the rows
    // that must still DROP are convicted by their own malformed arm.
    it('prunes tasks whose localPath escapes documentsPath, keeps honest ones', async () => {
      const base = { itemId: 'm', status: 'completed', item: { id: 'm' }, quality: 'original' };
      await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify({
        ok: { ...base, id: 'ok', localPath: '/Documents/m_Movie.mp4' },
        dotdot: { ...base, id: 'dotdot', localPath: '/Documents/../etc/passwd' },
        nested: { ...base, id: 'nested', localPath: '/Documents/a/b.mp4' },
        foreign: { ...base, id: 'foreign', localPath: '/data/other/m.mp4' },
        sibling: { ...base, id: 'sibling', localPath: '/DocumentsEvil/m.mp4' },
        numeric: { ...base, id: 'numeric', localPath: 42 },
        queued: { itemId: 'q', status: 'queued', id: 'queued', localPath: '', item: { id: 'q' }, quality: 'original' },
      }));
      await useDownloadStore.getState().loadPersistedTasks();
      expect(Object.keys(useDownloadStore.getState().tasks).sort()).toEqual(['ok', 'queued']);
    });

    // MOB-S22: pruned tasks are written back so they do not re-warn each restore.
    it('re-persists the pruned map when restore dropped entries', async () => {
      await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify({
        good: { id: 'good', itemId: 'media-1', status: 'completed', item: { id: 'media-1' }, quality: 'original' },
        bad: { id: 'bad', itemId: 'media-2', status: 'completed', localPath: '/etc/passwd', item: { id: 'media-2' }, quality: 'original' },
      }));
      await useDownloadStore.getState().loadPersistedTasks();
      const stored = JSON.parse((await AsyncStorage.getItem(DOWNLOADS_KEY)) as string);
      expect(Object.keys(stored)).toEqual(['good']);
    });

    it('leaves storage untouched when nothing was pruned', async () => {
      const blob = JSON.stringify({ good: { id: 'good', itemId: 'media-1', status: 'completed', item: { id: 'media-1' }, quality: 'original' } });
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
        flat: { id: 'flat', itemId: 'm', status: 'completed', localPath: '/x.mp4', item: { id: 'm' }, quality: 'original' },
        queued: { id: 'queued', itemId: 'q', status: 'queued', localPath: '', item: { id: 'q' }, quality: 'original' },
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
          good: { id: 'good', itemId: 'media-1', status: 'completed', item: { id: 'media-1' }, quality: 'original' },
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
      // S-data-02 (phlix-mobile-data-028): the pre-fix blob's
      // `availableStorage` key is simply ignored — no field receives it any
      // more, and the next persist sweeps it off disk.
    });

    it('restores a well-formed task and storage totals', async () => {
      await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify({
        good: {
          id: 'good', itemId: 'media-1', status: 'downloading',
          progress: 0.5, downloadedBytes: 10, totalBytes: 20,
          localPath: '/Documents/x.mp4', quality: 'high', createdAt: 1,
          item: { id: 'media-1' },
        },
      }));
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({
        totalStorageUsed: 123, availableStorage: 456,
      }));
      await useDownloadStore.getState().loadPersistedTasks();
      expect(Object.keys(useDownloadStore.getState().tasks)).toEqual(['good']);
      expect(useDownloadStore.getState().totalStorageUsed).toBe(123);
      expect('availableStorage' in useDownloadStore.getState()).toBe(false);
    });
  });

  // S-mdata-039 (finding mobile-data-043): cold-boot hydration failures
  // become observable. The restore used to fail in silence — a storage
  // rejection or a corrupt-but-parseable blob reached state only as a
  // console line while the library stayed empty for no visible reason.
  // The fail-soft availability choice stands (the boot still proceeds on
  // whatever the door kept), but the silence ends: both failure classes
  // populate `lastHydrationError` — the slot the ui lane's non-blocking
  // banner consumes — and the next clean load clears it.
  describe('lastHydrationError slot (S-mdata-039 / data-043)', () => {
    const DOWNLOADS_KEY = 'phlix_downloads_v2';

    beforeEach(async () => {
      await AsyncStorage.clear();
      (NativeModules as Record<string, unknown>).PhlixDownloader = { documentsPath: '/Documents' };
    });

    afterEach(() => {
      delete (NativeModules as Record<string, unknown>).PhlixDownloader;
    });

    it('a storage rejection populates the slot and the boot stays fail-soft', async () => {
      // Manual property swap (jest.spyOn would reuse and mutate the mock's
      // own jest.fn — see the serialization test's note). A zero-argument
      // thrower is assignable to the getItem signature.
      const originalGetItem = AsyncStorage.getItem;
      AsyncStorage.getItem = (() => {
        throw new Error('disk on fire');
      }) as typeof AsyncStorage.getItem;
      try {
        await useDownloadStore.getState().loadPersistedTasks();
      } finally {
        AsyncStorage.getItem = originalGetItem;
      }
      const state = useDownloadStore.getState();
      // Fail-soft availability unchanged: no throw out of the load, the
      // library simply stays empty…
      expect(state.tasks).toEqual({});
      // …but the silence ended: the reason names the failure class.
      expect(state.lastHydrationError).toContain(
        'Failed to restore downloads from device storage'
      );
      expect(state.lastHydrationError).toContain('disk on fire');
    });

    it('a corrupt-but-parseable blob (rows dropped at the door) populates the slot', async () => {
      await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify({
        good: { id: 'good', itemId: 'media-1', status: 'completed', localPath: '/Documents/m.mp4', item: { id: 'media-1' }, quality: 'original' },
        scalar: 42,
      }));
      await useDownloadStore.getState().loadPersistedTasks();
      const state = useDownloadStore.getState();
      // The honest row still restores (fail-soft); the corruption is named.
      expect(Object.keys(state.tasks)).toEqual(['good']);
      expect(state.lastHydrationError).toContain('malformed');
    });

    it('a non-object blob populates the slot', async () => {
      await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify('not-an-object'));
      await useDownloadStore.getState().loadPersistedTasks();
      expect(useDownloadStore.getState().lastHydrationError).toContain('malformed');
    });

    it('the next clean load clears the notice a failed boot left', async () => {
      useDownloadStore.setState({ lastHydrationError: 'stale notice' });
      await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify({
        good: { id: 'good', itemId: 'media-1', status: 'completed', localPath: '/Documents/m.mp4', item: { id: 'media-1' }, quality: 'original' },
      }));
      await useDownloadStore.getState().loadPersistedTasks();
      expect(useDownloadStore.getState().lastHydrationError).toBeNull();
    });

    it('a clean load on an empty slot leaves it untouched (conditional clear)', async () => {
      await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify({
        good: { id: 'good', itemId: 'media-1', status: 'completed', localPath: '/Documents/m.mp4', item: { id: 'media-1' }, quality: 'original' },
      }));
      await useDownloadStore.getState().loadPersistedTasks();
      expect(useDownloadStore.getState().lastHydrationError).toBeNull();
    });
  });

  // phlix-mobile-data-022 — persistTasks used to fire-and-forget full-snapshot
  // writes; overlapping calls could complete out of order and an OLDER list
  // could land last. Writes are now chained: snapshot order equals write order,
  // and the next write does not even START while one is in flight.
  describe('persist write serialization (S-data-03 / data-022)', () => {
    const DOWNLOADS_KEY = 'phlix_downloads_v2';

    it('chains overlapping persistTasks calls so an older snapshot cannot land last', async () => {
      // The AsyncStorage jest mock's methods are themselves jest.fn(), and
      // jest.spyOn on an existing mock REUSES it (mutating the base impl) —
      // so the gate is installed as a manual property swap and restored
      // byte-exact. Non-DOWNLOADS writes settle locally: this test asserts
      // only on the gated snapshots, never on live storage.
      const originalSetItem = AsyncStorage.setItem;
      const gated: Array<{ value: string; resolve: () => void }> = [];
      AsyncStorage.setItem = ((key: string, value: string) =>
        key === DOWNLOADS_KEY
          ? new Promise<void>((resolve) => gated.push({ value, resolve }))
          : Promise.resolve()) as typeof AsyncStorage.setItem;
      try {
        useDownloadStore.setState({ tasks: { 'task-1': makeTask({ id: 'task-1' }) } });
        const first = useDownloadStore.getState().persistTasks();

        // Mutate and persist again BEFORE the first write resolves: the second
        // call's snapshot is the newer truth and must land after it.
        useDownloadStore.setState({ tasks: {} });
        const second = useDownloadStore.getState().persistTasks();

        await flushMicrotasks();
        // Serialization proof: only the FIRST write has even been issued. The
        // pre-chain shape would have called setItem twice by now.
        expect(gated.length).toBe(1);
        expect(JSON.parse(gated[0].value)).toHaveProperty('task-1');

        // A third call rides the back of the chain while link 1 is still in
        // flight — releasing link 1 must start link 2, never link 3.
        useDownloadStore.setState({ tasks: { 'task-2': makeTask({ id: 'task-2' }) } });
        const third = useDownloadStore.getState().persistTasks();
        expect(gated.length).toBe(1);
        gated[0].resolve();

        await flushMicrotasks();
        expect(gated.length).toBe(2);
        expect(JSON.parse(gated[1].value)).toEqual({});
        gated[1].resolve();

        await flushMicrotasks();
        expect(gated.length).toBe(3);
        expect(JSON.parse(gated[2].value)).toHaveProperty('task-2');
        gated[2].resolve();

        await Promise.all([first, second, third]);
      } finally {
        AsyncStorage.setItem = originalSetItem;
      }
    });

    it('keeps the chain alive after a failing write (rejected link cannot wedge later persists)', async () => {
      // Manual property swap (see the serialization test's note) with a
      // SYNCHRONOUS throw for the failure: a detached Promise.reject would
      // orphan its rejection (unhandledRejection kills the jest worker
      // before results print). The link's try/catch must absorb the throw
      // and later links must still run.
      const originalSetItem = AsyncStorage.setItem;
      const written: string[] = [];
      let failNext = true;
      AsyncStorage.setItem = ((key: string, value: string) => {
        if (key === DOWNLOADS_KEY) {
          if (failNext) {
            failNext = false;
            throw new Error('quota');
          }
          written.push(value);
        }
        return Promise.resolve();
      }) as typeof AsyncStorage.setItem;
      try {
        useDownloadStore.setState({ tasks: { 'task-bad': makeTask({ id: 'task-bad', itemId: 'item-bad' }) } });
        await useDownloadStore.getState().persistTasks();
        expect(useDownloadStore.getState().error).toContain('Failed to save downloads');
        expect(written.length).toBe(0);
        // A later persist must still reach disk and clear the error slot.
        useDownloadStore.setState({ tasks: { 'task-9': makeTask({ id: 'task-9', itemId: 'item-9' }) } });
        await useDownloadStore.getState().persistTasks();
        expect(written.length).toBe(1);
        expect(JSON.parse(written[0])).toHaveProperty('task-9');
        expect(useDownloadStore.getState().error).toBeNull();
      } finally {
        AsyncStorage.setItem = originalSetItem;
      }
    });
  });

  // phlix-mobile-data-038 — the v2 key bump left 'phlix_downloads_v1' rows in
  // AsyncStorage forever (unreadable, undeletable). First restore now reads
  // the v1 key once for accounting and sweeps it; its rows are NOT migrated
  // back into the shaped restore path.
  describe('legacy v1 key sweep (S-data-03 / data-038)', () => {
    const LEGACY_KEY = 'phlix_downloads_v1';
    const DOWNLOADS_KEY = 'phlix_downloads_v2';

    beforeEach(async () => {
      await AsyncStorage.clear();
      (NativeModules as Record<string, unknown>).PhlixDownloader = { documentsPath: '/Documents' };
    });

    afterEach(() => {
      delete (NativeModules as Record<string, unknown>).PhlixDownloader;
    });

    it('removes the phlix_downloads_v1 key on first restore without migrating its rows', async () => {
      await AsyncStorage.setItem(
        LEGACY_KEY,
        JSON.stringify({ old_task: { id: 'old_task', itemId: 'm', status: 'completed', localPath: '/old/path.mp4' } })
      );
      await useDownloadStore.getState().loadPersistedTasks();
      expect(await AsyncStorage.getItem(LEGACY_KEY)).toBeNull();
      expect(useDownloadStore.getState().tasks).toEqual({});
    });

    it('sweeps an unparseable v1 blob too and still restores v2 rows normally', async () => {
      await AsyncStorage.setItem(LEGACY_KEY, '{not json');
      await AsyncStorage.setItem(
        DOWNLOADS_KEY,
        JSON.stringify({ good: { id: 'good', itemId: 'media-1', status: 'completed', localPath: '/Documents/m.mp4', item: { id: 'media-1' }, quality: 'original' } })
      );
      await useDownloadStore.getState().loadPersistedTasks();
      expect(await AsyncStorage.getItem(LEGACY_KEY)).toBeNull();
      expect(Object.keys(useDownloadStore.getState().tasks)).toEqual(['good']);
    });

    it('does not touch AsyncStorage removal at all when the v1 key is absent', async () => {
      // Manual property swap (jest.spyOn would reuse and mutate the mock's
      // own jest.fn — see the serialization test's note).
      const originalRemoveItem = AsyncStorage.removeItem;
      const removeCalls: string[] = [];
      AsyncStorage.removeItem = ((key: string) => {
        removeCalls.push(key);
        return originalRemoveItem.call(AsyncStorage, key);
      }) as typeof AsyncStorage.removeItem;
      try {
        await useDownloadStore.getState().loadPersistedTasks();
        expect(removeCalls).toEqual([]);
      } finally {
        AsyncStorage.removeItem = originalRemoveItem;
      }
    });
  });

  // phlix-mobile-data-039 — updateTaskProgress used to update resumeOffset in
  // memory only; a process kill restored a stale (often zero) offset and the
  // bytes re-downloaded from scratch. Persistence now rides the in-memory
  // update, throttled to ≥2% progress or ≥5s since the last offset write.
  describe('throttled resumeOffset persistence (S-data-03 / data-039)', () => {
    const DOWNLOADS_KEY = 'phlix_downloads_v2';

    beforeEach(async () => {
      await AsyncStorage.clear();
      (NativeModules as Record<string, unknown>).PhlixDownloader = { documentsPath: '/Documents' };
    });

    afterEach(() => {
      delete (NativeModules as Record<string, unknown>).PhlixDownloader;
    });

    it('persists the first progress report, holds sub-2% follow-ups, writes on the ≥2% arm', async () => {
      const taskId = await useDownloadStore.getState().addDownload(makeItem({ id: 'item-thr-1' }));
      // No spies: the throttle is observed through what actually lands on
      // disk after each progress report (the jest storage mock settles on
      // microtasks, so flushMicrotasks drains the write chain).
      const readDisk = async (): Promise<Record<string, DownloadTask>> =>
        JSON.parse(((await AsyncStorage.getItem(DOWNLOADS_KEY)) ?? '{}') as string);
      const store = useDownloadStore.getState();
      store.updateTaskProgress(taskId, 1, 100); // first report => persists immediately, seeds stamp
      await flushMicrotasks();
      expect((await readDisk())[taskId].resumeOffset).toBe(1);

      store.updateTaskProgress(taskId, 2, 100); // +1% inside the window => throttled, disk unchanged
      await flushMicrotasks();
      expect((await readDisk())[taskId].resumeOffset).toBe(1);

      store.updateTaskProgress(taskId, 5, 100); // +3% over the last written point => fires
      await flushMicrotasks();
      const stored = await readDisk();
      expect(stored[taskId].resumeOffset).toBe(5);
      expect(stored[taskId].status).toBe('downloading');
    });

    it('writes on the ≥5s time arm even below the progress floor', async () => {
      const taskId = await useDownloadStore.getState().addDownload(makeItem({ id: 'item-thr-2' }));
      const readDisk = async (): Promise<Record<string, DownloadTask>> =>
        JSON.parse(((await AsyncStorage.getItem(DOWNLOADS_KEY)) ?? '{}') as string);
      // Date.now is a plain native fn — spyOn/rebuild is safe here (unlike
      // the AsyncStorage mock's own jest.fn methods).
      const nowSpy = jest.spyOn(Date, 'now');
      try {
        const store = useDownloadStore.getState();
        const t0 = Date.now();
        nowSpy.mockReturnValue(t0);
        store.updateTaskProgress(taskId, 1, 100); // seed write
        await flushMicrotasks();
        expect((await readDisk())[taskId].resumeOffset).toBe(1);

        nowSpy.mockReturnValue(t0 + 6000); // +0.5% but 6s later => time arm fires
        store.updateTaskProgress(taskId, 1.5, 100);
        await flushMicrotasks();
        expect((await readDisk())[taskId].resumeOffset).toBe(1.5);
      } finally {
        nowSpy.mockRestore();
      }
    });

    it('PIN: a restored task carries a NON-ZERO resumeOffset from mid-flight progress alone', async () => {
      const taskId = await useDownloadStore.getState().addDownload(makeItem({ id: 'item-kill' }));
      // Only progress callbacks — NO status change — feed the bytes…
      useDownloadStore.getState().updateTaskProgress(taskId, 30 * 1024 * 1024, 100 * 1024 * 1024);
      await flushMicrotasks();
      // …then simulate the process kill: memory gone, cold-boot restore.
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks({ requeueZombies: true });
      const restored = useDownloadStore.getState().tasks[taskId];
      expect(restored).toBeDefined();
      expect(restored.resumeOffset).toBe(30 * 1024 * 1024);
      expect(restored.resumeOffset).toBeGreaterThan(0);
      // The cold-boot zombie sweep requeues the row while the offset rides
      // along — exactly what beginDownload hands the native resume.
      expect(restored.status).toBe('queued');
    });
  });

  // S-mnative-005 (finding mobile-native-005): the boot destination
  // reconcile + the constraint slot's store door.
  describe('S-mnative-005 — boot destination reconcile + constraint slot', () => {
    const DOWNLOADS_KEY = 'phlix_downloads_v2';

    beforeEach(async () => {
      await AsyncStorage.clear();
    });

    afterEach(() => {
      delete (NativeModules as Record<string, unknown>).PhlixDownloader;
    });

    function nativeWithProbe(exists: boolean): { fileExists: jest.Mock; acknowledgeTerminal: jest.Mock } {
      const native = {
        documentsPath: '/Documents',
        fileExists: jest.fn().mockResolvedValue(exists),
        acknowledgeTerminal: jest.fn(),
      };
      (NativeModules as Record<string, unknown>).PhlixDownloader = native;
      return native;
    }

    async function seedDownloadingRow(id: string, localPath: string): Promise<void> {
      await AsyncStorage.setItem(
        DOWNLOADS_KEY,
        JSON.stringify({
          [id]: makeTask({ id, itemId: id, status: 'downloading', localPath, progress: 0.4, downloadedBytes: 40 }),
        })
      );
    }

    it('a zombie row whose destination file EXISTS settles completed from disk and acks — no re-download from zero', async () => {
      const native = nativeWithProbe(true);
      await seedDownloadingRow('zombie-done', '/Documents/zombie_done.mp4');
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks({ requeueZombies: true });
      const row = useDownloadStore.getState().tasks['zombie-done'];
      expect(row.status).toBe('completed');
      expect(row.progress).toBe(1);
      expect(row.completedAt).toBeGreaterThan(0);
      expect(row.resumeOffset).toBeUndefined();
      // The ack is what prunes the native ledger anchor — it must fire with
      // the row's id and only after the settle.
      expect(native.fileExists).toHaveBeenCalledWith('/Documents/zombie_done.mp4');
      expect(native.acknowledgeTerminal).toHaveBeenCalledWith('zombie-done');
      // The settle lands in the blob (prunedAtRestore write-back), so the
      // next boot reads 'completed', not a fresh zombie.
      await flushMicrotasks();
      const disk = JSON.parse(((await AsyncStorage.getItem(DOWNLOADS_KEY)) ?? '{}') as string);
      expect(disk['zombie-done'].status).toBe('completed');
    });

    it('a zombie row whose file is ABSENT keeps the old honest law: requeued, no ack', async () => {
      const native = nativeWithProbe(false);
      await seedDownloadingRow('zombie-part', '/Documents/zombie_part.mkv');
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks({ requeueZombies: true });
      expect(useDownloadStore.getState().tasks['zombie-part'].status).toBe('queued');
      expect(native.acknowledgeTerminal).not.toHaveBeenCalled();
    });

    it('a zombie row with NO localPath never probes: requeued', async () => {
      const native = nativeWithProbe(true);
      await AsyncStorage.setItem(
        DOWNLOADS_KEY,
        JSON.stringify({ 'zombie-nopath': makeTask({ id: 'zombie-nopath', itemId: 'zombie-nopath', status: 'downloading', localPath: '' }) })
      );
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks({ requeueZombies: true });
      expect(useDownloadStore.getState().tasks['zombie-nopath'].status).toBe('queued');
      expect(native.fileExists).not.toHaveBeenCalled();
    });

    it('a bridge that rejects the probe falls to re-queue (fail-closed, never a false complete)', async () => {
      const native = {
        documentsPath: '/Documents',
        fileExists: jest.fn().mockRejectedValue(new Error('boom')),
        acknowledgeTerminal: jest.fn(),
      };
      (NativeModules as Record<string, unknown>).PhlixDownloader = native;
      await seedDownloadingRow('zombie-throw', '/Documents/zombie_throw.mp4');
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks({ requeueZombies: true });
      expect(useDownloadStore.getState().tasks['zombie-throw'].status).toBe('queued');
      expect(native.acknowledgeTerminal).not.toHaveBeenCalled();
    });

    it('the mid-session mount (no requeueZombies) never probes nor settles — live rows untouched', async () => {
      const native = nativeWithProbe(true);
      await seedDownloadingRow('live-row', '/Documents/live_row.mp4');
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks();
      expect(useDownloadStore.getState().tasks['live-row'].status).toBe('downloading');
      expect(native.fileExists).not.toHaveBeenCalled();
    });

    it('setTaskConstraint annotates a LIVE row only; a terminal row refuses; the slot rides the blob', async () => {
      (NativeModules as Record<string, unknown>).PhlixDownloader = { documentsPath: '/Documents' };
      const live = makeTask({ id: 'c-live', itemId: 'c-live', status: 'downloading', localPath: '/Documents/c_live.mp4' });
      const settled = makeTask({ id: 'c-done', itemId: 'c-done', status: 'completed', localPath: '/Documents/c_done.mp4' });
      useDownloadStore.setState({ tasks: { 'c-live': live, 'c-done': settled } });
      useDownloadStore.getState().setTaskConstraint('c-live', 'foreground_promotion_failed');
      useDownloadStore.getState().setTaskConstraint('c-done', 'foreground_promotion_failed');
      expect(useDownloadStore.getState().tasks['c-live'].constraint).toBe('foreground_promotion_failed');
      expect(useDownloadStore.getState().tasks['c-done'].constraint).toBeUndefined();
      // clearing
      useDownloadStore.getState().setTaskConstraint('c-live', undefined);
      expect(useDownloadStore.getState().tasks['c-live'].constraint).toBeUndefined();
      // round-trip through the restore door
      useDownloadStore.getState().setTaskConstraint('c-live', 'foreground_promotion_failed');
      await flushMicrotasks();
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks();
      expect(useDownloadStore.getState().tasks['c-live'].constraint).toBe('foreground_promotion_failed');
    });

    it('restore door: a non-string constraint drops the row (M-MOBILE-31 shaping)', async () => {
      (NativeModules as Record<string, unknown>).PhlixDownloader = { documentsPath: '/Documents' };
      await AsyncStorage.setItem(
        DOWNLOADS_KEY,
        JSON.stringify({
          bad: makeTask({ id: 'bad', itemId: 'bad', constraint: 42 as unknown as string }),
        })
      );
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks();
      expect(useDownloadStore.getState().tasks.bad).toBeUndefined();
    });
  });

  // S-mdata-018 (finding phlix-mobile-data-005) — the GHOST half of the
  // cold-boot reconcile. A 'completed' row is a promise the device still
  // holds the bytes, and the restore used to take that promise on faith: an
  // OS-evicted file, a user sweeping the files folder, or a crash between the
  // native rename and the persist left rows the library rendered as
  // offline-ready until playback failed, with no demotion and no repair
  // affordance.
  describe('S-mdata-018 — cold-boot exists-check demotes ghost completed rows', () => {
    const DOWNLOADS_KEY = 'phlix_downloads_v2';

    beforeEach(async () => {
      await AsyncStorage.clear();
    });

    afterEach(() => {
      delete (NativeModules as Record<string, unknown>).PhlixDownloader;
    });

    function nativeWithExists(exists: boolean | 'throw'): {
      fileExists: jest.Mock;
      deleteFile: jest.Mock;
    } {
      const fileExists =
        exists === 'throw'
          ? jest.fn().mockRejectedValue(new Error('boom'))
          : jest.fn().mockResolvedValue(exists);
      const native = { documentsPath: '/Documents', fileExists, deleteFile: jest.fn().mockResolvedValue(true) };
      (NativeModules as Record<string, unknown>).PhlixDownloader = native;
      return native;
    }

    async function seedCompletedRow(id: string, localPath: string): Promise<void> {
      await AsyncStorage.setItem(
        DOWNLOADS_KEY,
        JSON.stringify({
          [id]: makeTask({
            id, itemId: id, status: 'completed', progress: 1, localPath,
            quality: 'original', totalBytes: 500, downloadedBytes: 500, completedAt: 5,
          }),
        })
      );
    }

    it('PIN: a completed row whose file is GONE is demoted to failed "file missing" at cold boot', async () => {
      const native = nativeWithExists(false);
      await seedCompletedRow('ghost', '/Documents/ghost.mp4');
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks({ requeueZombies: true });

      const row = useDownloadStore.getState().tasks['ghost'];
      expect(row.status).toBe('failed');
      expect(row.error).toBe('file missing');
      expect(native.fileExists).toHaveBeenCalledWith('/Documents/ghost.mp4');
      // One native fs call for the row — no stampede, no per-pixel probe.
      expect(native.fileExists).toHaveBeenCalledTimes(1);
      // The phantom media claim is gone from the meter too: a completed row
      // priced its whole file; the demoted row prices what it can prove.
      expect(useDownloadStore.getState().calculateTotalStorageUsed()).toBe(0);
      // The demotion is written back, so the next boot reads 'failed' and the
      // exists-check is not re-run and re-warned forever.
      await flushMicrotasks();
      const disk = JSON.parse(((await AsyncStorage.getItem(DOWNLOADS_KEY)) ?? '{}') as string);
      expect(disk['ghost'].status).toBe('failed');
      expect(disk['ghost'].error).toBe('file missing');
    });

    it('a completed row whose file EXISTS keeps its claim, untouched', async () => {
      const native = nativeWithExists(true);
      await seedCompletedRow('real', '/Documents/real.mp4');
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks({ requeueZombies: true });

      const row = useDownloadStore.getState().tasks['real'];
      expect(row.status).toBe('completed');
      expect(row.error).toBeUndefined();
      expect(native.fileExists).toHaveBeenCalledTimes(1);
      expect(useDownloadStore.getState().calculateTotalStorageUsed()).toBe(500);
    });

    it('a completed row with NO path owns nothing to prove: never probed, never demoted', async () => {
      const native = nativeWithExists(false);
      await AsyncStorage.setItem(
        DOWNLOADS_KEY,
        JSON.stringify({ 'no-path': makeTask({ id: 'no-path', itemId: 'no-path', status: 'completed', progress: 1, localPath: '' }) })
      );
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks({ requeueZombies: true });

      expect(useDownloadStore.getState().tasks['no-path'].status).toBe('completed');
      expect(native.fileExists).not.toHaveBeenCalled();
    });

    it('an absent fileExists verb demotes NOTHING — unknown is not proof of absence', async () => {
      // A module-less Jest build or a pre-probe native must not have the
      // user's whole offline library erased by a bridge that never answered.
      (NativeModules as Record<string, unknown>).PhlixDownloader = { documentsPath: '/Documents' };
      await seedCompletedRow('quiet', '/Documents/quiet.mp4');
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks({ requeueZombies: true });
      expect(useDownloadStore.getState().tasks['quiet'].status).toBe('completed');
    });

    it('a rejecting fileExists probe demotes NOTHING (fail-closed against destruction)', async () => {
      nativeWithExists('throw');
      await seedCompletedRow('throws', '/Documents/throws.mp4');
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks({ requeueZombies: true });
      expect(useDownloadStore.getState().tasks['throws'].status).toBe('completed');
    });

    it('the mid-session mount (no requeueZombies) never runs the ghost leg', async () => {
      // DownloadsScreen re-loads on every mount; second-guessing live
      // completed rows there is not this leg's contract (same restriction law
      // as the S-native-12 zombie sweep).
      const native = nativeWithExists(false);
      await seedCompletedRow('mid', '/Documents/mid.mp4');
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks();
      expect(useDownloadStore.getState().tasks['mid'].status).toBe('completed');
      expect(native.fileExists).not.toHaveBeenCalled();
    });

    it('the row the destination reconcile just settled from disk is not probed twice', async () => {
      // S-mnative-005 settles a zombie whose file exists; re-asking the
      // bridge about the same path in the same boot would break the
      // acceptance's "one native fs call per row".
      const native = nativeWithExists(true);
      await AsyncStorage.setItem(
        DOWNLOADS_KEY,
        JSON.stringify({ z: makeTask({ id: 'z', itemId: 'z', status: 'downloading', localPath: '/Documents/z.mp4', progress: 0.4 }) })
      );
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks({ requeueZombies: true });
      expect(useDownloadStore.getState().tasks['z'].status).toBe('completed');
      expect(native.fileExists).toHaveBeenCalledTimes(1);
    });

    it('a demoted row is retryable: re-adding the item revives it through the failed arm', async () => {
      nativeWithExists(false);
      await seedCompletedRow('retry', '/Documents/retry.mp4');
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks({ requeueZombies: true });
      expect(useDownloadStore.getState().tasks['retry'].status).toBe('failed');
      // addDownload's failed arm (data-036) revives the row in place — the
      // repair affordance the finding asked for, already the store's shape.
      const again = await useDownloadStore.getState().addDownload(makeItem({ id: 'retry' }));
      expect(again).toBe('retry');
      expect(useDownloadStore.getState().tasks['retry'].status).toBe('queued');
    });

    it('restore door: a non-boolean fileOrphaned drops the row (M-MOBILE-31 shaping)', async () => {
      (NativeModules as Record<string, unknown>).PhlixDownloader = { documentsPath: '/Documents' };
      await AsyncStorage.setItem(
        DOWNLOADS_KEY,
        JSON.stringify({
          bad: makeTask({ id: 'bad', itemId: 'bad', localPath: '/Documents/bad.mp4', fileOrphaned: 'yes' as unknown as boolean }),
          good: makeTask({ id: 'good', itemId: 'good', localPath: '/Documents/good.mp4', fileOrphaned: true }),
        })
      );
      useDownloadStore.setState({ tasks: {} });
      await useDownloadStore.getState().loadPersistedTasks();
      const tasks = useDownloadStore.getState().tasks;
      expect(tasks.bad).toBeUndefined();
      expect(tasks.good).toBeDefined();
      expect(tasks.good.fileOrphaned).toBe(true);
    });

    it('a re-queued row retires the orphan flag with the old drive', async () => {
      (NativeModules as Record<string, unknown>).PhlixDownloader = { documentsPath: '/Documents' };
      useDownloadStore.setState({
        tasks: {
          'orphan-failed': makeTask({
            id: 'orphan-failed', itemId: 'item-of', status: 'failed',
            localPath: '/Documents/of.mp4', fileOrphaned: true, error: 'kept',
          }),
        },
      });
      useDownloadStore.getState().retryDownload('orphan-failed');
      const row = useDownloadStore.getState().tasks['orphan-failed'];
      expect(row.status).toBe('queued');
      expect(row.fileOrphaned).toBeUndefined();
      expect(row.error).toBeUndefined();
    });
  });

  // S-data-01 (findings phlix-mobile-data-001/-011) — status transition
  // guards. A terminal row is settled history: a straggler progress frame
  // must never resurrect it (pumpQueue counts 'downloading' rows against
  // MAX_CONCURRENT_DOWNLOADS, so a resurrected row wedges a slot forever),
  // cancel is not a delete path and must not fire on settled rows, and a
  // restore merge may never clobber a fresher in-memory row.
  describe('S-data-01 — status transition guards (findings phlix-mobile-data-001/-011)', () => {
    const DOWNLOADS_KEY = 'phlix_downloads_v2';

    beforeEach(async () => {
      await AsyncStorage.clear();
      (NativeModules as Record<string, unknown>).PhlixDownloader = { documentsPath: '/Documents' };
    });

    afterEach(() => {
      delete (NativeModules as Record<string, unknown>).PhlixDownloader;
    });

    async function seedTerminal(status: 'completed' | 'cancelled' | 'failed'): Promise<string> {
      const taskId = await useDownloadStore.getState().addDownload(makeItem({ id: `item-${status}` }));
      useDownloadStore.getState().updateTaskStatus(taskId, status);
      return taskId;
    }

    it('PIN (data-011): progress events cannot flip completed / cancelled / failed rows back to downloading', async () => {
      for (const status of ['completed', 'cancelled', 'failed'] as const) {
        const taskId = await seedTerminal(status);
        const before = useDownloadStore.getState().tasks[taskId];
        useDownloadStore.getState().updateTaskProgress(taskId, 50 * 1024 * 1024, 100 * 1024 * 1024);
        const after = useDownloadStore.getState().tasks[taskId];
        expect(after.status).toBe(status);
        expect(after.progress).toBe(before.progress);
        expect(after.downloadedBytes).toBe(before.downloadedBytes);
      }
    });

    it('law kept: progress on a live (paused) row still flips to downloading', async () => {
      useDownloadStore.setState({
        tasks: {
          p1: makeTask({ id: 'p1', itemId: 'item-p1', status: 'paused', localPath: '/Documents/p1_Movie.mp4' }),
        },
      });
      useDownloadStore.getState().updateTaskProgress('p1', 10, 100);
      const row = useDownloadStore.getState().tasks.p1;
      expect(row.status).toBe('downloading');
      expect(row.progress).toBe(0.1);
    });

    it('PIN (data-011): store cancelDownload rejects terminal statuses', async () => {
      for (const status of ['completed', 'cancelled', 'failed'] as const) {
        const taskId = await seedTerminal(status);
        useDownloadStore.getState().cancelDownload(taskId);
        expect(useDownloadStore.getState().tasks[taskId].status).toBe(status);
      }
    });

    it('PIN (data-001 class): restore merge never clobbers a live memory row (disjoint ids)', async () => {
      useDownloadStore.setState({
        tasks: {
          m1: makeTask({ id: 'm1', itemId: 'item-m1', status: 'paused', localPath: '/Documents/m1_Movie.mp4' }),
        },
      });
      await AsyncStorage.setItem(
        DOWNLOADS_KEY,
        JSON.stringify({
          d1: {
            id: 'd1', itemId: 'media-1', status: 'completed', progress: 1,
            downloadedBytes: 10, totalBytes: 10,
            localPath: '/Documents/d1_Movie.mp4', quality: 'original', createdAt: 1,
            item: { id: 'media-1' },
          },
        })
      );
      await useDownloadStore.getState().loadPersistedTasks();
      expect(Object.keys(useDownloadStore.getState().tasks).sort()).toEqual(['d1', 'm1']);
      expect(useDownloadStore.getState().tasks.m1.status).toBe('paused');
    });

    it('PIN (data-001 class): same-id divergence — the fresher memory row wins over the stale disk mirror', async () => {
      useDownloadStore.setState({
        tasks: {
          c1: makeTask({ id: 'c1', itemId: 'media-1', status: 'paused', progress: 0.2, downloadedBytes: 200, localPath: '/Documents/c1_Movie.mp4' }),
        },
      });
      await AsyncStorage.setItem(
        DOWNLOADS_KEY,
        JSON.stringify({
          c1: {
            id: 'c1', itemId: 'media-1', status: 'downloading', progress: 0.9,
            downloadedBytes: 900, totalBytes: 1000,
            localPath: '/Documents/c1_Movie.mp4', quality: 'original', createdAt: 1,
            item: { id: 'media-1' },
          },
        })
      );
      await useDownloadStore.getState().loadPersistedTasks();
      const row = useDownloadStore.getState().tasks.c1;
      expect(row.status).toBe('paused');
      expect(row.progress).toBe(0.2);
    });
  });

  // S-mdata-019 (findings phlix-mobile-data-006/-024/-037) — the three door
  // guards: the STATUS door refuses a resurrection, the restore door reaches
  // the nested fields, and the progress ratio clamps at its single write site.
  describe('S-mdata-019 — door guards (findings phlix-mobile-data-006/-024/-037)', () => {
    const DOWNLOADS_KEY = 'phlix_downloads_v2';

    beforeEach(async () => {
      await AsyncStorage.clear();
      (NativeModules as Record<string, unknown>).PhlixDownloader = { documentsPath: '/Documents' };
    });

    afterEach(() => {
      delete (NativeModules as Record<string, unknown>).PhlixDownloader;
    });

    // mobile-data-006: updateTaskStatus mirrors updateTaskProgress's S-data-1
    // law — a late 'downloading' from DownloadService's beginDownload used to
    // flip a just-cancelled row back to live, where pumpQueue counts it
    // against MAX_CONCURRENT_DOWNLOADS forever with no native task behind it.
    it('PIN (data-006): a foreign status cannot resurrect a terminal row; the SAME terminal re-settles', async () => {
      const taskId = await useDownloadStore.getState().addDownload(makeItem({ id: 'item-res' }));
      useDownloadStore.getState().updateTaskStatus(taskId, 'cancelled');
      // The resurrection arm — the exact straggler the finding names.
      useDownloadStore.getState().updateTaskStatus(taskId, 'downloading');
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('cancelled');
      // completed/failed rows are equally dead to every foreign status.
      for (const terminal of ['completed', 'failed'] as const) {
        const t = await useDownloadStore.getState().addDownload(makeItem({ id: `item-${terminal}` }));
        useDownloadStore.getState().updateTaskStatus(t, terminal);
        useDownloadStore.getState().updateTaskStatus(t, 'queued');
        expect(useDownloadStore.getState().tasks[t].status).toBe(terminal);
      }
      // The same-terminal arm: a re-settle stays honest — a double
      // native-fail refreshes the error copy instead of being swallowed.
      const f = await useDownloadStore.getState().addDownload(makeItem({ id: 'item-refail' }));
      useDownloadStore.getState().updateTaskStatus(f, 'failed', 'first');
      useDownloadStore.getState().updateTaskStatus(f, 'failed', 'second');
      expect(useDownloadStore.getState().tasks[f].error).toBe('second');
    });

    // mobile-data-024: isUsablePersistedTask now reaches the nesting level —
    // item (object with a string id), quality (string) and subtitleTrackId
    // (string|null|undefined) are proven at the door, malformed rows drop.
    it('PIN (data-024): the restore door drops rows with malformed nested item/quality/subtitleTrackId', async () => {
      const honest = {
        itemId: 'm', status: 'completed', localPath: '',
        item: { id: 'm' }, quality: 'original',
      };
      await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify({
        scalarItem: { ...honest, id: 'scalarItem', item: 'media-1' },
        itemIdless: { ...honest, id: 'itemIdless', item: { name: 'no id' } },
        numericQuality: { ...honest, id: 'numericQuality', quality: 42 },
        bogusSubtitle: { ...honest, id: 'bogusSubtitle', subtitleTrackId: { id: 'sub' } },
        // The honest shapes that must SURVIVE: an absent subtitleTrackId is
        // the pre-once-030 row (undefined stays restorable), null is the
        // explicit "None", and a non-canonical rung id is REAL data —
        // contracts' RenditionId is open (`${number}p` fallback rungs), so
        // the door proves quality by type, never by a closed whitelist.
        good: { ...honest, id: 'good' },
        legacyNoSubtitle: { ...honest, id: 'legacyNoSubtitle' },
        nullSubtitle: { ...honest, id: 'nullSubtitle', subtitleTrackId: null },
        oddRung: { ...honest, id: 'oddRung', quality: '144p' },
      }));
      await useDownloadStore.getState().loadPersistedTasks();
      expect(Object.keys(useDownloadStore.getState().tasks).sort()).toEqual([
        'good', 'legacyNoSubtitle', 'nullSubtitle', 'oddRung',
      ]);
    });

    // mobile-data-037: the ratio clamps at its single write site — the raw
    // byte fields stay honest (resume accounting reads them), only the
    // 0..1 promise the bar and the persisted blob rely on is enforced.
    it('PIN (data-037): an overshooting progress report clamps to 1', async () => {
      const taskId = await useDownloadStore.getState().addDownload(makeItem({ id: 'item-overshoot' }));
      useDownloadStore.getState().updateTaskProgress(taskId, 150, 100);
      const row = useDownloadStore.getState().tasks[taskId];
      expect(row.progress).toBe(1);
      expect(row.downloadedBytes).toBe(150);
      expect(row.totalBytes).toBe(100);
    });
  });
});
