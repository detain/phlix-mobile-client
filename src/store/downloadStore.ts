/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/store/downloadStore.ts
import { NativeModules } from 'react-native';
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MediaItem } from '../types/media';

export type DownloadStatus = 'queued' | 'downloading' | 'paused' | 'completed' | 'failed' | 'cancelled';

/** Runtime whitelist for the persisted status union (M-MOBILE-31). */
const DOWNLOAD_STATUSES: readonly string[] = [
  'queued',
  'downloading',
  'paused',
  'completed',
  'failed',
  'cancelled',
];

/**
 * MOB-27 — a restored `localPath` is untrusted input that the player later
 * hands to the native decoder. The honest write path (DownloadService
 * getLocalPath) is exactly `${documentsPath}/<sanitized-filename>`, so the
 * only acceptable restored value is a direct child of the native-published
 * `documentsPath` constant: right prefix, a single flat segment, no `.`/`..`.
 * Empty is allowed (queued tasks have no file yet). Anything else is
 * rejected and the whole task pruned at restore.
 */
function isContainedLocalPath(localPath: string): boolean {
  if (localPath === '') {
    return true;
  }
  const native = NativeModules.PhlixDownloader as { documentsPath?: string } | undefined;
  const root = (native?.documentsPath || '').replace(/\/+$/, '');
  // MOB-S22: with no published root the prefix would collapse to '/', letting
  // any flat '/x' pass. No honest write path exists without the native root
  // (beginDownload refuses module-absent builds), so a non-empty path is
  // untrustable here.
  if (root === '') {
    return false;
  }
  const prefix = `${root}/`;
  if (!localPath.startsWith(prefix)) {
    return false;
  }
  const rest = localPath.slice(prefix.length);
  return rest !== '' && rest !== '.' && rest !== '..' && !rest.includes('/') && !rest.includes('\\') && !rest.includes('\0');
}

/** One persisted task is usable only if it is an object with the identity and
 * status fields every consumer reads. Anything else is dropped at the restore
 * boundary rather than trusted into state. */
function isUsablePersistedTask(value: unknown): value is DownloadTask {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const task = value as Record<string, unknown>;
  return (
    typeof task.id === 'string' &&
    typeof task.itemId === 'string' &&
    typeof task.status === 'string' &&
    DOWNLOAD_STATUSES.includes(task.status) &&
    (task.localPath === undefined ||
      (typeof task.localPath === 'string' && isContainedLocalPath(task.localPath)))
  );
}

function sanitizeTasksBlob(parsed: unknown): Record<string, DownloadTask> {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    console.warn('[downloadStore] Ignoring non-object persisted tasks blob');
    return {};
  }
  const tasks: Record<string, DownloadTask> = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (isUsablePersistedTask(value)) {
      tasks[key] = value;
    } else {
      console.warn(`[downloadStore] Dropping malformed persisted task '${key}'`);
    }
  }
  return tasks;
}

export interface DownloadTask {
  id: string;
  itemId: string;
  item: MediaItem;
  status: DownloadStatus;
  progress: number; // 0-1
  downloadedBytes: number;
  totalBytes: number;
  localPath: string;
  quality: string;
  /**
   * phlix-mobile-once-030 (finding phlix-mobile-once-030): the subtitle
   * selection collected at creation time (a playback-info `SubtitleTrack.id`,
   * or null for "None"). Like `quality` it RIDES the task — through queue,
   * retry (`requeuedFrom` spreads it) and the persisted blob — so the
   * sidecar/quality file lanes consume the user's choice instead of the
   * task silently falling back to the original-only path. Absent on tasks
   * persisted before this step; readers treat undefined as null.
   */
  subtitleTrackId?: string | null;
  createdAt: number;
  completedAt?: number;
  error?: string;
  resumeOffset?: number;
}

/**
 * phlix-mobile-once-030 — download-time options the creation sheet collects.
 *
 * `quality` holds a ladder rung id (`'original'` = the direct-play source
 * passthrough rung, which is what the single-file bridge fetches today);
 * `subtitleTrackId` holds the chosen subtitle row id, null for "None".
 */
export interface DownloadOptions {
  quality?: string;
  subtitleTrackId?: string | null;
}

/**
 * phlix-mobile-data-036 — the single retry shape shared by `retryDownload`
 * and the failed-row arm of `addDownload`: a failed task re-enters the queue
 * from zero with its error and half-progress bytes cleared, so the two revival
 * paths can never drift apart.
 */
function requeuedFrom(task: DownloadTask): DownloadTask {
  return { ...task, status: 'queued', progress: 0, downloadedBytes: 0, error: undefined, resumeOffset: undefined };
}

interface DownloadState {
  tasks: Record<string, DownloadTask>;
  isLoading: boolean;
  error: string | null;
  totalStorageUsed: number;
  availableStorage: number;

  addDownload: (item: MediaItem, options?: DownloadOptions | string) => Promise<string>;
  removeDownload: (taskId: string) => Promise<void>;
  pauseDownload: (taskId: string) => void;
  resumeDownload: (taskId: string) => void;
  cancelDownload: (taskId: string) => void;
  retryDownload: (taskId: string) => void;
  /**
   * Cancel every not-yet-streaming task (queued/paused) — the server-switch
   * law (M-MOBILE-18). Each task pins the ADD-time server's `itemId`, and the
   * next queue drain would resolve `getStreamUrl(itemId)` against the NEW
   * server: a 404 at best, an unrelated same-id title at worst.
   * `downloading` tasks KEEP streaming — their signed URL was already
   * resolved from the old server at start, so the bytes landing are
   * content-correct. completed/failed/cancelled are untouched. Persists once.
   */
  cancelUnfinishedTasks: () => void;
  clearCompleted: () => void;
  clearFailed: () => void;
  updateTaskProgress: (taskId: string, downloadedBytes: number, totalBytes: number) => void;
  updateTaskStatus: (taskId: string, status: DownloadStatus, error?: string) => void;
  updateTaskLocalPath: (taskId: string, localPath: string) => void;
  /**
   * Restore boundary. `opts.requeueZombies` marks the COLD-BOOT restore (only
   * DownloadService's constructor passes it): a persisted 'downloading' row
   * there belongs to a dead process and is swept to 'queued'. Mid-session
   * callers (DownloadsScreen mount) must NOT sweep — their 'downloading' rows
   * are live by construction (S-native-12 r1).
   */
  loadPersistedTasks: (opts?: { requeueZombies?: boolean }) => Promise<void>;
  persistTasks: () => Promise<void>;
  refreshStorageStats: () => Promise<void>;
  calculateTotalStorageUsed: () => number;
  getActiveDownloads: () => DownloadTask[];
  getQueuedDownloads: () => DownloadTask[];
  getCompletedDownloads: () => DownloadTask[];
  getDownloadForItem: (itemId: string) => DownloadTask | undefined;
  isItemDownloaded: (itemId: string) => boolean;
  getItemLocalPath: (itemId: string) => string | null;
}

const DOWNLOADS_KEY = 'phlix_downloads_v2';
const STORAGE_KEY = 'phlix_download_storage';

export const useDownloadStore = create<DownloadState>((set, get) => ({
  tasks: {},
  // S-data-05 (phlix-mobile-data-018): the former `queue` mirror was dead
  // state — currentDownloadIds was never written, maxConcurrent never read.
  // Download concurrency has ONE source of truth: DownloadService's
  // documented MAX_CONCURRENT_DOWNLOADS constant.
  isLoading: false,
  error: null,
  totalStorageUsed: 0,
  availableStorage: 0,

  addDownload: async (item: MediaItem, options: DownloadOptions | string = {}) => {
    // phlix-mobile-once-030 — the second parameter was historically a bare
    // quality string (call sites and the legacy persisted-era tests pass one);
    // the union absorbs both shapes, the string is shorthand for { quality }.
    const opts: DownloadOptions = typeof options === 'string' ? { quality: options } : options;
    const { tasks } = get();
    // phlix-mobile-data-036 — the pass-through guard predicate now equals
    // DownloadService.startDownload's exactly: a row is 'existing' while it is
    // queued/downloading/paused, and completed/cancelled rows never block a
    // fresh add. 'failed' used to sit in this branch, which dead-ended the
    // service path for a retryable item: the service lets failed rows through
    // its guard, the store then handed the untouched failed row back, and
    // nothing re-entered the queue. 'failed' is now covered by the dedupe
    // below — the row is revived in place (retryDownload's own shape via
    // requeuedFrom), so a retryable item can never append a second row.
    const existing = Object.values(tasks).find(
      (t) => t.itemId === item.id && t.status !== 'completed' && t.status !== 'cancelled' && t.status !== 'failed'
    );
    if (existing) {
      return existing.id;
    }

    const failed = Object.values(tasks).find((t) => t.itemId === item.id && t.status === 'failed');
    if (failed) {
      set((state) => ({ tasks: { ...state.tasks, [failed.id]: requeuedFrom(failed) }, error: null }));
      await get().persistTasks();
      return failed.id;
    }

    const taskId = `dl_${item.id}_${Date.now()}`;
    const task: DownloadTask = {
      id: taskId,
      itemId: item.id,
      item,
      status: 'queued',
      progress: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      localPath: '',
      quality: opts.quality ?? 'original',
      subtitleTrackId: opts.subtitleTrackId ?? null,
      createdAt: Date.now(),
    };

    set((state) => ({ tasks: { ...state.tasks, [taskId]: task }, error: null }));
    await get().persistTasks();
    return taskId;
  },

  removeDownload: async (taskId: string) => {
    const { tasks } = get();
    if (!tasks[taskId]) {
      return;
    }
    set((state) => {
      const next = { ...state.tasks };
      delete next[taskId];
      return { tasks: next };
    });
    await get().persistTasks();
    await get().refreshStorageStats();
  },

  pauseDownload: (taskId: string) => {
    const task = get().tasks[taskId];
    if (task && task.status === 'downloading') {
      get().updateTaskStatus(taskId, 'paused');
    }
  },

  resumeDownload: (taskId: string) => {
    const task = get().tasks[taskId];
    if (task && task.status === 'paused') {
      get().updateTaskStatus(taskId, 'queued');
    }
  },

  cancelDownload: (taskId: string) => {
    const task = get().tasks[taskId];
    if (task) {
      get().updateTaskStatus(taskId, 'cancelled');
    }
  },

  retryDownload: (taskId: string) => {
    const task = get().tasks[taskId];
    if (task && task.status === 'failed') {
      set((state) => ({ tasks: { ...state.tasks, [taskId]: requeuedFrom(task) } }));
      get().persistTasks();
    }
  },

  cancelUnfinishedTasks: () => {
    const { tasks } = get();
    const staleIds = Object.values(tasks)
      .filter((t) => t.status === 'queued' || t.status === 'paused')
      .map((t) => t.id);
    if (staleIds.length === 0) {
      return;
    }
    set((state) => {
      const next = { ...state.tasks };
      staleIds.forEach((id) => {
        next[id] = { ...next[id], status: 'cancelled' };
      });
      // Nothing left may enter the drain; the live 'downloading' set is by
      // law untouched (its URL is already old-server-bound — see the action
      // contract in DownloadState).
      return { tasks: next };
    });
    get().persistTasks();
  },

  clearCompleted: () => {
    const { tasks } = get();
    const completedIds = Object.values(tasks).filter((t) => t.status === 'completed').map((t) => t.id);
    set((state) => {
      const next = { ...state.tasks };
      completedIds.forEach((id) => delete next[id]);
      return { tasks: next };
    });
    get().persistTasks();
  },

  clearFailed: () => {
    const { tasks } = get();
    const failedIds = Object.values(tasks).filter((t) => t.status === 'failed').map((t) => t.id);
    set((state) => {
      const next = { ...state.tasks };
      failedIds.forEach((id) => delete next[id]);
      return { tasks: next };
    });
    get().persistTasks();
  },

  updateTaskProgress: (taskId: string, downloadedBytes: number, totalBytes: number) => {
    set((state) => {
      const task = state.tasks[taskId];
      if (!task) {
        return state;
      }
      const progress = totalBytes > 0 ? downloadedBytes / totalBytes : 0;
      return {
        tasks: {
          ...state.tasks,
          [taskId]: { ...task, status: 'downloading', downloadedBytes, totalBytes, progress, resumeOffset: downloadedBytes },
        },
      };
    });
  },

  updateTaskStatus: (taskId: string, status: DownloadStatus, error?: string) => {
    set((state) => {
      const task = state.tasks[taskId];
      if (!task) {
        return state;
      }
      const updates: Partial<DownloadTask> = { status };
      if (error !== undefined) {
        updates.error = error;
      }
      if (status === 'completed') {
        updates.completedAt = Date.now();
        updates.progress = 1;
      }
      return { tasks: { ...state.tasks, [taskId]: { ...task, ...updates } } };
    });
    get().persistTasks();
    get().refreshStorageStats();
  },

  updateTaskLocalPath: (taskId: string, localPath: string) => {
    set((state) => {
      const task = state.tasks[taskId];
      if (!task) {
        return state;
      }
      return { tasks: { ...state.tasks, [taskId]: { ...task, localPath } } };
    });
    get().persistTasks();
  },

  loadPersistedTasks: async (opts?: { requeueZombies?: boolean }) => {
    try {
      let prunedAtRestore = false;
      const [data, storageData] = await Promise.all([
        AsyncStorage.getItem(DOWNLOADS_KEY),
        AsyncStorage.getItem(STORAGE_KEY),
      ]);
      if (data) {
        // M-MOBILE-31 — the restored map feeds `Object.values(tasks)` loops in
        // the queue scheduler; a corrupted/tampered blob (scalar, array, or
        // entries missing `id`/`status`) used to land in state verbatim.
        // Shape-check the container AND every task at this boundary; bad
        // entries are dropped, not trusted.
        const raw = JSON.parse(data);
        const clean = sanitizeTasksBlob(raw);
        // S-native-12 (finding mobile-native-011): a persisted 'downloading'
        // row is a provable zombie — the native downloader registries died
        // with the JS process and cannot re-attach. Restored verbatim they
        // counted against MAX_CONCURRENT_DOWNLOADS forever: two zombies
        // wedged the whole queue while the UI rendered them as live. The
        // restore boundary rewrites them to 'queued' (the same shape
        // resumeDownload produces — progress/resumeOffset ride along so the
        // native side resumes the partial file); DownloadService's boot pump
        // re-issues them.
        // S-native-12 r1: that premise holds ONLY at the cold-boot restore,
        // where no native registry can be alive. DownloadsScreen calls this
        // same function on every mount mid-session, while live downloads'
        // rows legitimately carry status 'downloading' — sweeping there
        // rewrote a LIVE row to 'queued' and let the next pump kick
        // double-start it natively (iOS: a parallel task on one destination
        // past the concurrency cap; Android: cancelled writer + full
        // re-download). The sweep is therefore restricted to
        // `requeueZombies` callers, and the prunedAtRestore write-back below
        // rides the same restriction (revivedZombies stays 0 when skipped).
        let revivedZombies = 0;
        if (opts?.requeueZombies) {
          for (const key of Object.keys(clean)) {
            const task = clean[key];
            if (task.status === 'downloading') {
              clean[key] = { ...task, status: 'queued' };
              revivedZombies += 1;
            }
          }
          if (revivedZombies > 0) {
            console.warn(
              `[downloadStore] Requeued ${revivedZombies} zombie 'downloading' row(s) restored after a process death`,
            );
          }
        }
        set({ tasks: clean });
        // MOB-S22: write the pruned map back so dropped tasks are not
        // re-warned and re-filtered on every restore. Deferred until the
        // storage stats below are restored (persistTasks writes both keys).
        // S-native-12: the zombie rewrite rides the same write-back so the
        // repaired statuses land in the blob, not just in memory.
        prunedAtRestore =
          revivedZombies > 0 ||
          (typeof raw === 'object' &&
            raw !== null &&
            !Array.isArray(raw) &&
            Object.keys(clean).length !== Object.keys(raw as object).length);
      }
      if (storageData) {
        const parsed = JSON.parse(storageData) as Record<string, unknown>;
        // Same boundary law: numbers only — the old destructure let a string
        // 'totalStorageUsed' render garbage in the storage bar.
        set({
          totalStorageUsed:
            typeof parsed?.totalStorageUsed === 'number' && Number.isFinite(parsed.totalStorageUsed)
              ? parsed.totalStorageUsed
              : 0,
          availableStorage:
            typeof parsed?.availableStorage === 'number' && Number.isFinite(parsed.availableStorage)
              ? parsed.availableStorage
              : 0,
        });
      }
      if (prunedAtRestore) {
        await get().persistTasks();
      }
    } catch (err) { console.error('[downloadStore] Failed to load:', err); }
  },

  persistTasks: async () => {
    try {
      const { tasks, totalStorageUsed, availableStorage } = get();
      await Promise.all([
        AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify(tasks)),
        AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ totalStorageUsed, availableStorage })),
      ]);
      // S-data-04 (phlix-mobile-data-023): a later successful write proves the
      // in-memory map and the on-disk blob agree again, so the persist-failure
      // notice retires instead of haunting the slot forever. Conditional set
      // keeps clean persists identity-stable.
      if (get().error !== null) {
        set({ error: null });
      }
    } catch (err) {
      // S-data-04 (phlix-mobile-data-023): console.error alone let every
      // caller — addDownload handing back its taskId, clear/cancel/retry
      // returning normally — report success on data that never reached disk
      // (quota/IO failure), losing rows on kill. The store `error` slot
      // exists for exactly this failure class; surface it there as well as
      // the console. Callers keep their void-ish contract: the truth lives
      // in the slot, not in a thrown exception the fire-and-forget arms
      // (updateTaskStatus etc.) could not catch.
      console.error('[downloadStore] Failed to persist:', err);
      const reason = err instanceof Error ? err.message : String(err);
      set({ error: `Failed to save downloads to device storage (${reason})` });
    }
  },

  refreshStorageStats: async () => {
    const totalUsed = get().calculateTotalStorageUsed();
    const available = 10 * 1024 * 1024 * 1024 - totalUsed;
    set({ totalStorageUsed: totalUsed, availableStorage: Math.max(0, available) });
  },

  calculateTotalStorageUsed: () => {
    return Object.values(get().tasks)
      .filter((t) => t.status === 'completed')
      .reduce((sum, t) => sum + t.totalBytes, 0);
  },

  getActiveDownloads: () => Object.values(get().tasks).filter((t) => t.status === 'downloading' || t.status === 'queued'),
  getQueuedDownloads: () => Object.values(get().tasks).filter((t) => t.status === 'queued'),
  getCompletedDownloads: () => Object.values(get().tasks).filter((t) => t.status === 'completed'),
  getDownloadForItem: (itemId: string) => Object.values(get().tasks).find((t) => t.itemId === itemId && t.status === 'completed'),
  isItemDownloaded: (itemId: string) => get().getDownloadForItem(itemId) !== undefined,
  getItemLocalPath: (itemId: string) => get().getDownloadForItem(itemId)?.localPath ?? null,
}));
