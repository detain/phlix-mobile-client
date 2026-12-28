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

// S-data-01 (findings phlix-mobile-data-001/-011) — a terminal download row
// is settled history. Progress frames that race a cancel/complete boundary
// must never resurrect it: pumpQueue counts 'downloading' rows against
// MAX_CONCURRENT_DOWNLOADS, so a resurrected row wedges a concurrency slot
// forever while no native task exists to fill it.
export const isTerminalDownloadStatus = (status: DownloadStatus): boolean =>
  status === 'completed' || status === 'cancelled' || status === 'failed';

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

/**
 * S-mdata-018 (finding phlix-mobile-data-005) — rows vs filesystem,
 * reconciled on the delete path.
 *
 * The S-data-02 cure (finding phlix-mobile-data-007) taught every batch
 * verb to unlink what it forgets, but fire-and-forget: results were
 * swallowed into Promise.allSettled, so on module absence, verb absence,
 * a rejection, or a non-true resolution the row dropped ANYWAY and its
 * bytes outlived their only name — the invisible orphans this finding
 * convicts. The law now: a row may leave the store only after its bytes
 * are CONFIRMED gone — native deleteFile resolving true (its published
 * contract vouches for an already-absent path too, so a stale restored
 * path is a safe true, never a stuck row). Anything else means
 * unconfirmed, and an unconfirmed row is KEPT with the `fileOrphaned`
 * flag and this copy instead of being forgotten — a visible orphan whose
 * next gesture retries the unlink.
 *
 * Containment law is unchanged: the native modules re-validate each path,
 * so a tampered restored path can never escape the download directory.
 */
export const DOWNLOAD_DELETE_UNCONFIRMED =
  'The downloaded file could not be deleted — it is still using space on this device. Try removing it again.';

async function bytesConfirmedGone(path: string): Promise<boolean> {
  const native = NativeModules.PhlixDownloader as { deleteFile?: (path: string) => Promise<boolean> } | undefined;
  if (!native?.deleteFile) {
    return false;
  }
  try {
    return (await native.deleteFile(path)) === true;
  } catch {
    return false;
  }
}

/** The store `set` narrowed to the updater shape the helpers below use. */
type DownloadSet = (updater: (state: DownloadState) => Partial<DownloadState>) => void;

function dropRowsById(set: DownloadSet, ids: string[]): void {
  if (ids.length === 0) {
    return;
  }
  set((state) => {
    const next = { ...state.tasks };
    ids.forEach((id) => delete next[id]);
    return { tasks: next };
  });
}

function flagOrphanedRows(set: DownloadSet, ids: string[]): void {
  if (ids.length === 0) {
    return;
  }
  set((state) => {
    const next = { ...state.tasks };
    ids.forEach((id) => {
      const row = next[id];
      if (row) {
        next[id] = { ...row, fileOrphaned: true, error: DOWNLOAD_DELETE_UNCONFIRMED };
      }
    });
    return { tasks: next };
  });
}

/**
 * S-mdata-018: the confirmed-forget engine shared by every verb that DROPS
 * rows (removeDownload / clearCompleted / clearFailed / clearCancelled).
 *
 * The S-data-02 fix1 (r1 MINOR-2) survivor law rides unchanged: a path a
 * row OUTSIDE the gesture still names is skipped without unlinking — the
 * survivor owns those bytes (possibly the live stream itself) and its own
 * lane sweeps them, so the forgotten row's removal orphans nothing. A row
 * naming no usable path owns nothing to sweep. Both halves drop
 * SYNCHRONOUSLY, before the first await (an async function body runs to
 * its first await synchronously), so the server-switch cascade keeps the
 * same-frame fileless-drop law that carries the S-mdata-017 census cure.
 *
 * Everything else probes the bridge one row at a time — one native call
 * per row's bytes, no stampede — confirmed rows leave as their probe
 * lands, unconfirmed ones are KEPT and flagged. Returns the orphaned ids.
 *
 * S-data-02 fix1 (r1 MINOR-1): `localPath` is typed required but the
 * sanitize door admits legacy blobs that predate the field — such a row
 * can carry a literally-undefined path at runtime. The filter stays
 * type-guarded, not just ''-checked, or the bridge receives a malformed
 * argument for a pointless rejected round-trip.
 */
async function forgetRowsConfirmingUnlink(
  set: DownloadSet,
  removed: DownloadTask[],
  survivorPaths: string[],
): Promise<string[]> {
  const usablePath = (p: unknown): p is string => typeof p === 'string' && p !== '';
  const survivors = new Set(survivorPaths.filter(usablePath));
  const forgetNow: string[] = [];
  const needProbe: DownloadTask[] = [];
  for (const row of removed) {
    const path = row.localPath;
    if (!usablePath(path) || survivors.has(path)) {
      forgetNow.push(row.id);
    } else {
      needProbe.push(row);
    }
  }
  dropRowsById(set, forgetNow);
  const orphaned: string[] = [];
  for (const row of needProbe) {
    if (await bytesConfirmedGone(row.localPath)) {
      dropRowsById(set, [row.id]);
    } else {
      orphaned.push(row.id);
    }
  }
  flagOrphanedRows(set, orphaned);
  return orphaned;
}

/**
 * S-mdata-018: the cancel-mark leg. cancelUnfinishedTasks KEEPS its
 * byte-owning rows (the server-switch law wants that history) but must not
 * keep their bytes; an unlink the bridge cannot confirm flags the retained
 * row instead of being swallowed. Survivor-named paths are skipped exactly
 * as in forgetRowsConfirmingUnlink — those bytes have an owner and need no
 * flag. Returns the orphaned ids.
 */
async function sweepBytesOrFlag(
  set: DownloadSet,
  rows: DownloadTask[],
  survivorPaths: string[],
): Promise<string[]> {
  const usablePath = (p: unknown): p is string => typeof p === 'string' && p !== '';
  const survivors = new Set(survivorPaths.filter(usablePath));
  const orphaned: string[] = [];
  for (const row of rows) {
    const path = row.localPath;
    if (!usablePath(path) || survivors.has(path)) {
      continue;
    }
    if (!(await bytesConfirmedGone(path))) {
      orphaned.push(row.id);
    }
  }
  flagOrphanedRows(set, orphaned);
  return orphaned;
}

/** One persisted task is usable only if it is an object with the identity and
 * status fields every consumer reads. Anything else is dropped at the restore
 * boundary rather than trusted into state. */
function isUsablePersistedTask(value: unknown): value is DownloadTask {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const task = value as Record<string, unknown>;
  // S-mdata-019 (phlix-mobile-data-024): the door used to stop at the FIRST
  // nesting level — `item`, `quality` and `subtitleTrackId` rode the blob into
  // state unvalidated even though DownloadService composes bridge/file
  // arguments from them. M-MOBILE-31 now reaches that nesting: the item must
  // be an object carrying a string id (the field getLocalPath names the file
  // after), quality must be the string the type declares, and subtitleTrackId
  // must be exactly one of string | null | undefined (undefined is the
  // pre-once-030 shape, which stays restorable). Any other row drops whole.
  //
  // quality is proven by TYPE, not by a closed whitelist on purpose:
  // @phlix/contracts declares `RenditionId = CanonicalRenditionId |
  // `${number}p`` and says outright "Treat the id as an opaque string … do not
  // assume it is one of the canonical rungs" — a server's source-sized
  // fallback rung ('144p') is honest data, and enumerating the canonical rungs
  // here would drop it at the door.
  const item = task.item;
  if (typeof item !== 'object' || item === null || Array.isArray(item)) {
    return false;
  }
  return (
    typeof task.id === 'string' &&
    typeof task.itemId === 'string' &&
    typeof task.status === 'string' &&
    DOWNLOAD_STATUSES.includes(task.status) &&
    (task.localPath === undefined ||
      (typeof task.localPath === 'string' && isContainedLocalPath(task.localPath))) &&
    typeof (item as Record<string, unknown>).id === 'string' &&
    typeof task.quality === 'string' &&
    (task.subtitleTrackId === undefined ||
      task.subtitleTrackId === null ||
      typeof task.subtitleTrackId === 'string') &&
    // S-mnative-005: the constraint slot rides the blob like quality, so it
    // gets the same door — a string or nothing. Anything else drops the row.
    (task.constraint === undefined || typeof task.constraint === 'string') &&
    // S-monce-025: same door law for the batch label — a string or nothing.
    (task.batch === undefined || typeof task.batch === 'string') &&
    // S-mdata-018: same door law for the orphan flag — a boolean or nothing.
    // A row that arrives claiming an unconfirmed unlink must have that
    // claim proven typed, or the whole row drops: an untypeable flag is
    // exactly the shape that would let a tampered blob hide orphaned bytes
    // behind a truthy non-boolean.
    (task.fileOrphaned === undefined || typeof task.fileOrphaned === 'boolean')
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
  /**
   * S-mnative-005 (finding mobile-native-005, RN-003 facet): an explicit,
   * observable platform constraint on this task. Today the only producer is
   * the Android foreground-promotion failure (`'foreground_promotion_failed'`)
   * — the run continues but is subject to background-execution limits. The
   * finding's harm was a silent swallow; this field is what makes the
   * degradation visible to JS (and to the persisted blob) instead of living
   * only in logcat. Cleared on re-queue (requeuedFrom) — a fresh drive is a
   * fresh promotion attempt.
   */
  constraint?: string;
  /**
   * S-monce-025 (finding mobile-once-026): the human label of the batch that
   * created this row — the season "Download all" stamps its season name. Only
   * rows enqueued through the batch lane carry it; the Downloads tab groups
   * these into the batch progress summary. Like `constraint` it rides the
   * persisted blob, and the restore door validates it as an optional string.
   */
  batch?: string;
  /**
   * S-mdata-018 (finding phlix-mobile-data-005): the row names bytes the
   * device could NOT confirm are gone. A delete gesture may only forget a
   * row once `deleteFile` resolves true for its path; when the bridge is
   * absent, refuses or answers anything but true, the row is KEPT and
   * flagged instead of dropped — the alternative is an invisible orphan
   * (bytes on disk with no row naming them, so no meter, no UI, no retry).
   * The flag rides the persisted blob like `constraint`, the restore door
   * proves it as an optional boolean, and a confirmed re-delete (or a fresh
   * re-queued drive) retires it.
   */
  fileOrphaned?: boolean;
}

/**
 * phlix-mobile-once-030 — download-time options the creation sheet collects.
 *
 * `quality` holds a ladder rung id (`'original'` = the direct-play source
 * passthrough rung, which is what the single-file bridge fetches today);
 * `subtitleTrackId` holds the chosen subtitle row id, null for "None".
 * S-monce-025 adds `batch`: the label the batch lane stamps on every row it
 * feeds (a single download leaves it unset).
 */
export interface DownloadOptions {
  quality?: string;
  subtitleTrackId?: string | null;
  batch?: string;
}

/**
 * phlix-mobile-data-036 — the single retry shape shared by `retryDownload`
 * and the failed-row arm of `addDownload`: a failed task re-enters the queue
 * from zero with its error and half-progress bytes cleared, so the two revival
 * paths can never drift apart.
 */
function requeuedFrom(task: DownloadTask): DownloadTask {
  // S-mnative-005: the constraint dies with the old drive — a re-queue
  // re-attempts the foreground promotion, so a stale constraint must not
  // haunt the fresh run.
  // S-mdata-018: the orphan flag dies with it on the same law. A re-queued
  // row drives its own destination again, so the bytes a failed unlink
  // could not confirm are being overwritten by the fresh run; the flag (and
  // its copy) retire, and a later delete re-probes them honestly.
  return {
    ...task,
    status: 'queued',
    progress: 0,
    downloadedBytes: 0,
    error: undefined,
    resumeOffset: undefined,
    constraint: undefined,
    fileOrphaned: undefined,
  };
}

interface DownloadState {
  tasks: Record<string, DownloadTask>;
  isLoading: boolean;
  error: string | null;
  // S-data-02 (phlix-mobile-data-028): `availableStorage` was removed, not
  // re-sourced. Its ONLY producer was refreshStorageStats fabricating
  // `10 GiB − used` — no free-space API exists anywhere in this app — and
  // DownloadsScreen's StorageHeader rendered that fiction as "X of Y". Until
  // a native free-disk probe lands (S-native lane), the honest meter is the
  // bytes this feature's rows own; capacity is simply not claimed.
  totalStorageUsed: number;
  /**
   * S-mdata-039 (finding mobile-data-043): the cold-boot hydration lane's
   * observability slot. The restore used to fail entirely in silence — a
   * storage rejection or a corrupt-but-parseable blob reached state only
   * as a console line, and the library stayed empty with no visible
   * reason. The fail-soft availability choice stands (the boot still
   * proceeds on an empty map), but the silence ends: restore failure and
   * dropped-at-door corruption populate this slot, and the next clean
   * load clears it. The non-blocking banner consuming the slot is the ui
   * lane's belt (registered there, not implemented here).
   */
  lastHydrationError: string | null;

  addDownload: (item: MediaItem, options?: DownloadOptions | string) => Promise<string>;
  /**
   * S-mdata-018 (phlix-mobile-data-005): the forget is CONFIRMATION-GATED.
   * The row leaves only once `deleteFile` resolves true for the path it
   * names (or it names no path / a path a surviving row still owns).
   * Anything else keeps the row with `fileOrphaned` set, so bytes can never
   * become invisible.
   */
  removeDownload: (taskId: string) => Promise<void>;
  pauseDownload: (taskId: string) => void;
  resumeDownload: (taskId: string) => void;
  cancelDownload: (taskId: string) => void;
  retryDownload: (taskId: string) => void;
  // S-mdata-018 (phlix-mobile-data-005): these batch verbs are async now
  // because each one awaits the bridge's confirmation per row before it
  // forgets it. The fileless half of the work still lands synchronously
  // (see forgetRowsConfirmingUnlink), so the server-switch cascade keeps
  // its same-frame drop law; awaiting the returned promise observes the
  // confirmed-forget half too. Resolves with the ids left flagged.
  /**
   * Cancel every not-yet-streaming task (queued/paused) — the server-switch
   * law (M-MOBILE-18). Each task pins the ADD-time server's `itemId`, and the
   * next queue drain would resolve `getStreamUrl(itemId)` against the NEW
   * server: a 404 at best, an unrelated same-id title at worst.
   * `downloading` tasks KEEP streaming — their signed URL was already
   * resolved from the old server at start, so the bytes landing are
   * content-correct. completed/failed/cancelled are untouched. Persists once.
   *
   * S-mdata-017 (phlix-mobile-data-004): a marked row that owns NO on-disk
   * file (its `localPath` is empty — a queued row that never started, or a
   * paused row whose bytes were already unlinked) is DROPPED rather than
   * retained. Retaining it kept a full `item: MediaItem` copy in the blob
   * forever, and this verb runs on EVERY hub-server switch, so the map grew
   * switches × library size with zero sweep. A marked row whose bytes still
   * exist survives (its file is the user-visible history the server-switch
   * law wants kept) until `clearCancelled` forgets it.
   */
  cancelUnfinishedTasks: () => Promise<string[]>;
  clearCompleted: () => Promise<string[]>;
  clearFailed: () => Promise<string[]>;
  /**
   * S-mdata-017 (phlix-mobile-data-004): the cancelled-row sweep that never
   * existed. Mirrors `clearFailed`'s unlink-dedupe law — forget every
   * 'cancelled' row AND the file it names (a path a surviving row still
   * names is skipped; the survivor's own lane owns it). Joins the
   * server-switch cascade in serverScope.ts next to `cancelUnfinishedTasks`,
   * so the cancelled population stays bounded across N switches instead of
   * accumulating forever.
   */
  clearCancelled: () => Promise<string[]>;
  updateTaskProgress: (taskId: string, downloadedBytes: number, totalBytes: number) => void;
  updateTaskStatus: (taskId: string, status: DownloadStatus, error?: string) => void;
  updateTaskLocalPath: (taskId: string, localPath: string) => void;
  /**
   * S-mnative-005 (finding mobile-native-005, RN-003 facet): mark the
   * explicit constraint a native frame reported. Only a NON-TERMINAL row
   * takes it (a settled row's history is immutable — the S-mdata-019 door
   * law), and an empty/undefined name clears the slot.
   */
  setTaskConstraint: (taskId: string, constraint: string | undefined) => void;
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

/**
 * phlix-mobile-data-038 — the key pre-v2-bump builds wrote. Nothing in this
 * store can read it any more, so its rows used to sit in AsyncStorage forever,
 * invisible and undeletable. loadPersistedTasks now reads it ONCE (to log what
 * it drops) and removes it — the same one-time sweep discipline hubStore
 * applies to its legacy keys. No migration: the v1 era predates the restore
 * shaping (sanitized localPath, status whitelist) this store refuses to
 * re-trust, and the plan rules are read-and-remove.
 */
const LEGACY_DOWNLOADS_KEY = 'phlix_downloads_v1';

/**
 * phlix-mobile-data-022 — the single serialized write chain. Every
 * persistTasks() call takes its snapshot synchronously at CALL time and its
 * AsyncStorage write runs at the back of this chain, so overlapping
 * fire-and-forget callers can never land an older snapshot after a newer one
 * (completion order now equals snapshot order). Each link swallows its own
 * errors into the store `error` slot, so the chain never carries a rejected
 * tail that would wedge all later persists.
 */
let writeChain: Promise<void> = Promise.resolve();

/**
 * phlix-mobile-data-039 — mid-flight offset throttle bookkeeping. Maps a
 * task id to the {progress, time} point of its LAST persist fired from
 * updateTaskProgress; a write only rides the next progress callback once
 * progress has advanced by OFFSET_PERSIST_MIN_PROGRESS_DELTA since it, or
 * OFFSET_PERSIST_MIN_INTERVAL_MS has elapsed (first report of a task always
 * persists, seeding the stamp).
 */
interface OffsetPersistStamp {
  progress: number;
  time: number;
}
const offsetPersistStamps = new Map<string, OffsetPersistStamp>();
const OFFSET_PERSIST_MIN_PROGRESS_DELTA = 0.02;
const OFFSET_PERSIST_MIN_INTERVAL_MS = 5000;

export const useDownloadStore = create<DownloadState>((set, get) => ({
  tasks: {},
  // S-data-05 (phlix-mobile-data-018): the former `queue` mirror was dead
  // state — currentDownloadIds was never written, maxConcurrent never read.
  // Download concurrency has ONE source of truth: DownloadService's
  // documented MAX_CONCURRENT_DOWNLOADS constant.
  isLoading: false,
  error: null,
  totalStorageUsed: 0,
  lastHydrationError: null,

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
      // phlix-mobile-data-039 — revival resets progress to zero; drop the
      // stale throttle stamp so the revived run's first progress report
      // persists a fresh offset instead of comparing against the failed run.
      offsetPersistStamps.delete(failed.id);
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
      // S-monce-025 (finding mobile-once-026): the batch label the enqueue
      // lane stamped (season "Download all" → season name). Undefined for a
      // single download — JSON.stringify drops the key from the blob, and
      // the restore door below admits string-or-absent only.
      batch: opts.batch,
      createdAt: Date.now(),
    };

    set((state) => ({ tasks: { ...state.tasks, [taskId]: task }, error: null }));
    await get().persistTasks();
    return taskId;
  },

  removeDownload: async (taskId: string) => {
    const { tasks } = get();
    const row = tasks[taskId];
    if (!row) {
      return;
    }
    // S-mdata-018 (phlix-mobile-data-005): the row may leave ONLY once the
    // bridge confirms its bytes are gone. The old shape deleted the row
    // first and left the unlink entirely to the caller (DownloadService's
    // try/catch, which swallowed every failure) — so a rejected deleteFile
    // produced exactly this finding's invisible orphan: disk full, no row
    // naming the bytes, meter reporting the space as free.
    const survivorPaths = Object.values(get().tasks)
      .filter((t) => t.id !== taskId)
      .map((t) => t.localPath);
    const orphaned = await forgetRowsConfirmingUnlink(set, [row], survivorPaths);
    if (orphaned.length === 0) {
      // phlix-mobile-data-039 — the row is gone; its throttle stamp must not
      // outlive it (an id re-added later starts from a clean slate). A row
      // KEPT by the confirm gate still exists, so its stamp stays.
      offsetPersistStamps.delete(taskId);
    }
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
    // S-data-01 (phlix-mobile-data-011) — cancel only applies to live rows.
    if (task && !isTerminalDownloadStatus(task.status)) {
      get().updateTaskStatus(taskId, 'cancelled');
    }
  },

  retryDownload: (taskId: string) => {
    const task = get().tasks[taskId];
    if (task && task.status === 'failed') {
      // phlix-mobile-data-039 — revival resets progress/resumeOffset; drop
      // the stale stamp so the retried run's first report persists afresh.
      offsetPersistStamps.delete(taskId);
      set((state) => ({ tasks: { ...state.tasks, [taskId]: requeuedFrom(task) } }));
      get().persistTasks();
    }
  },

  cancelUnfinishedTasks: async () => {
    const { tasks } = get();
    const stale = Object.values(tasks).filter((t) => t.status === 'queued' || t.status === 'paused');
    const staleIds = stale.map((t) => t.id);
    if (staleIds.length === 0) {
      return [];
    }
    // S-mdata-017 (phlix-mobile-data-004): split the marked set by whether the
    // row owns bytes. A row with an empty/absent localPath (a queued task that
    // never started, or a paused task whose partial a prior lane already
    // unlinked) is pure blob bloat — it embeds a full `item` copy, names no
    // file, and shows no history the user can act on, so it is DROPPED at mark
    // time instead of being retained forever. A row whose bytes still exist
    // survives as 'cancelled' (the server-switch law wants that history) until
    // clearCancelled forgets it. This is what bounds the cancelled population
    // across N hub switches: the fileless majority never accumulates, and the
    // file-owning remnant is swept by the clearCancelled leg of the cascade.
    const ownsFile = (t: DownloadTask): boolean => typeof t.localPath === 'string' && t.localPath !== '';
    const survivors = stale.filter(ownsFile);
    const droppedIds = stale.filter((t) => !ownsFile(t)).map((t) => t.id);
    const survivorIds = survivors.map((t) => t.id);
    staleIds.forEach((id) => offsetPersistStamps.delete(id));
    set((state) => {
      const next = { ...state.tasks };
      droppedIds.forEach((id) => delete next[id]);
      survivorIds.forEach((id) => {
        next[id] = { ...next[id], status: 'cancelled' };
      });
      // Nothing left may enter the drain; the live 'downloading' set is by
      // law untouched (its URL is already old-server-bound — see the action
      // contract in DownloadState).
      return { tasks: next };
    });
    // S-data-02 (phlix-mobile-data-007): a surviving cancelled row KEEPS its
    // row (the server-switch law wants the history) but must not keep its
    // bytes — the paused rows here can own a partial (or, after a rename race,
    // final) file on the OLD server's item. The dropped rows named no file,
    // so there is nothing to sweep for them.
    // S-data-02 fix1 (r1 MINOR-2): the survivor rows stay IN THE MAP as
    // 'cancelled', so survivor truth is every row this gesture did not
    // touch — a live 'downloading' sibling on the same path keeps its file.
    // S-mdata-018 (phlix-mobile-data-005): this sweep is no longer
    // fire-and-forget. A retained row whose bytes the bridge cannot confirm
    // gone is flagged `fileOrphaned` — the row is the only name those bytes
    // have, and the server-switch cascade is exactly the gesture that used to
    // lose them silently by the hundred.
    const orphaned = await sweepBytesOrFlag(
      set,
      survivors,
      Object.values(get().tasks)
        .filter((t) => staleIds.indexOf(t.id) === -1)
        .map((t) => t.localPath),
    );
    // Re-price AFTER the sweep resolves and BEFORE persisting, so the
    // on-disk blob prices the disk the bridge just vouched for (refresh's
    // set() is synchronous — the persist snapshot sees it).
    get().refreshStorageStats();
    get().persistTasks();
    return orphaned;
  },

  clearCompleted: async () => {
    const { tasks } = get();
    // S-data-02 (phlix-mobile-data-007): the batch clear must forget the
    // FILES too, not just the rows. Capture the removed rows (their
    // localPath) while deleting, unlink, then re-price the meter — the old
    // shape dropped rows only, so "Clear completed" left every finished
    // download on disk while totalStorageUsed fell to zero.
    // S-mdata-018 (phlix-mobile-data-005): the unlink is now CONFIRMED per
    // row, and a row whose bytes the bridge cannot vouch for is kept and
    // flagged instead of being forgotten — the same meter lie one gesture
    // later is exactly the finding's orphan class.
    const removed = Object.values(tasks).filter((t) => t.status === 'completed');
    const completedIds = removed.map((t) => t.id);
    // S-data-02 fix1 (r1 MINOR-2): survivor truth is every row this gesture
    // is NOT touching (the old shape read it back from the map after the
    // delete — the same set, computed before the first await instead).
    const notThisGesture = new Set(completedIds);
    const survivorPaths = Object.values(tasks)
      .filter((t) => !notThisGesture.has(t.id))
      .map((t) => t.localPath);
    completedIds.forEach((id) => offsetPersistStamps.delete(id));
    const orphaned = await forgetRowsConfirmingUnlink(set, removed, survivorPaths);
    // Re-price before persisting (see cancelUnfinishedTasks) — the cleared
    // rows' bytes must be gone from BOTH the live meter and the blob.
    get().refreshStorageStats();
    get().persistTasks();
    return orphaned;
  },

  clearFailed: async () => {
    const { tasks } = get();
    // S-data-02 (phlix-mobile-data-007) — same law as clearCompleted: a
    // failed row can own bytes (the Android `.part` of a broken stream, or
    // the final path when the rename beat the error). Forget the file with
    // the row; a failed row's localPath is '' only while nothing was ever
    // streamed (rows that started carry it from the beginDownload latch —
    // see DownloadService), so this is a real unlink on the partial era.
    // S-mdata-018: confirmed per row, kept-and-flagged otherwise.
    const removed = Object.values(tasks).filter((t) => t.status === 'failed');
    const failedIds = removed.map((t) => t.id);
    // S-data-03 r1 (phlix-mobile-data-039) — mirroring clearCompleted: a late
    // progress callback re-seeds a stamp for a failed row, so the ids this
    // verb deletes must retire their stamps or the module-level Map strands
    // entries for rows that no longer exist.
    failedIds.forEach((id) => offsetPersistStamps.delete(id));
    const notThisGesture = new Set(failedIds);
    const survivorPaths = Object.values(tasks)
      .filter((t) => !notThisGesture.has(t.id))
      .map((t) => t.localPath);
    const orphaned = await forgetRowsConfirmingUnlink(set, removed, survivorPaths);
    // Re-price before persisting (see cancelUnfinishedTasks) — the cleared
    // rows' bytes must be gone from BOTH the live meter and the blob.
    get().refreshStorageStats();
    get().persistTasks();
    return orphaned;
  },

  clearCancelled: async () => {
    const { tasks } = get();
    // S-mdata-017 (phlix-mobile-data-004): the cancelled-row sweep that never
    // existed. Mirrors clearFailed's unlink-dedupe law — forget every
    // 'cancelled' row AND the file it names, skipping any path a surviving row
    // still names (that survivor's own lane owns it). Before this verb a
    // 'cancelled' row was immortal: cancelUnfinishedTasks / cancelDownload
    // produced them, no batch clear consumed them, and the server-switch
    // cascade re-marked a fresh batch on EVERY hub switch, so the persisted
    // blob grew switches × library size with only a manual per-row delete to
    // prune it. It runs from the cascade (serverScope.ts) right next to
    // cancelUnfinishedTasks, which is what keeps the census bounded.
    const removed = Object.values(tasks).filter((t) => t.status === 'cancelled');
    const cancelledIds = removed.map((t) => t.id);
    // Inert when nothing is cancelled. The cascade calls this verb on every
    // switch, and a repeat sweep must not start a persist — serverScope.test
    // pins the second sweep's silence. (clearCompleted/clearFailed always
    // write because they are user-gesture verbs; this one doubles as a
    // per-switch janitor and must be a no-op on an empty floor.)
    if (cancelledIds.length === 0) {
      return [];
    }
    cancelledIds.forEach((id) => offsetPersistStamps.delete(id));
    // S-mdata-018: the same confirmed-forget gate as clearFailed. A cancelled
    // row the bridge cannot prove empty is KEPT and flagged. The census law
    // and the orphan law genuinely collide here, and the resolution is the
    // finding's: bytes that no row names are unrecoverable, a flagged row is
    // visible history the next sweep retries — so boundedness yields to
    // visibility, and the flagged remnant is still consumed by the next
    // clearCancelled (which re-probes and forgets it once the bridge answers).
    const notThisGesture = new Set(cancelledIds);
    const survivorPaths = Object.values(tasks)
      .filter((t) => !notThisGesture.has(t.id))
      .map((t) => t.localPath);
    const orphaned = await forgetRowsConfirmingUnlink(set, removed, survivorPaths);
    get().refreshStorageStats();
    get().persistTasks();
    return orphaned;
  },

  updateTaskProgress: (taskId: string, downloadedBytes: number, totalBytes: number) => {
    // S-data-01 (phlix-mobile-data-011) — the progress below forces status
    // 'downloading'; a straggler frame for a terminal row must not
    // resurrect it (slot-wedge + false 'live' UI, data-001 class).
    const current = get().tasks[taskId];
    if (current && isTerminalDownloadStatus(current.status)) {
      return;
    }
    set((state) => {
      const task = state.tasks[taskId];
      if (!task) {
        return state;
      }
      // S-mdata-019 (phlix-mobile-data-037): the ONE write site for progress
      // now clamps the ratio to 1 — an overshooting native report (a resumed
      // partial whose byte count outruns the late-arriving totalBytes) used to
      // store >1 into rows every consumer reads as a 0..1 bar width and that
      // ride the persisted blob back through restore math.
      const progress = totalBytes > 0 ? Math.min(1, downloadedBytes / totalBytes) : 0;
      return {
        tasks: {
          ...state.tasks,
          [taskId]: { ...task, status: 'downloading', downloadedBytes, totalBytes, progress, resumeOffset: downloadedBytes },
        },
      };
    });
    // phlix-mobile-data-039 — resumeOffset used to be an in-memory-only field:
    // nothing here persisted while bytes arrived, so a process kill left the
    // on-disk copy stale (typically 0) and beginDownload re-fetched from zero
    // despite the partial file. A throttled persist now rides the in-memory
    // update: the first report of a task writes immediately (seeding the
    // stamp), and later ones only once progress has advanced ≥2% or ≥5s have
    // passed since the last offset write — hot progress callbacks stay cheap.
    const task = get().tasks[taskId];
    if (!task) {
      return;
    }
    const now = Date.now();
    const stamp = offsetPersistStamps.get(taskId);
    if (
      !stamp ||
      task.progress - stamp.progress >= OFFSET_PERSIST_MIN_PROGRESS_DELTA ||
      now - stamp.time >= OFFSET_PERSIST_MIN_INTERVAL_MS
    ) {
      offsetPersistStamps.set(taskId, { progress: task.progress, time: now });
      get().persistTasks();
    }
  },

  updateTaskStatus: (taskId: string, status: DownloadStatus, error?: string) => {
    // S-mdata-019 (phlix-mobile-data-006) — mirror of the S-data-1 progress
    // guard above, at the status door: a late 'downloading' from
    // DownloadService's beginDownload (:566) or a straggler native frame
    // used to land on an already-terminal row, resurrecting a cancelled
    // download as live — the revived row counts against
    // MAX_CONCURRENT_DOWNLOADS in pumpQueue with no native task behind it,
    // wedging the queue until restart. A terminal row only accepts the SAME
    // terminal state (idempotent re-settle: a double native-complete stays
    // honest, a re-fail refreshes its error); every other transition off a
    // terminal row is dropped whole — no set(), no persist, no re-price.
    const current = get().tasks[taskId];
    if (current && isTerminalDownloadStatus(current.status) && current.status !== status) {
      return;
    }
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
    // phlix-mobile-data-039 — a terminal status ends the byte stream; its
    // throttle stamp is retired (the persistTasks() below already writes the
    // final state to disk, and a future re-run seeds a fresh stamp).
    const settled = get().tasks[taskId];
    if (settled && isTerminalDownloadStatus(settled.status)) {
      offsetPersistStamps.delete(taskId);
    }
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

  setTaskConstraint: (taskId: string, constraint: string | undefined) => {
    // S-mnative-005 (finding mobile-native-005, RN-003 facet): the
    // constraint slot is mutable state on a LIVE row only — a terminal row
    // is settled history (the S-mdata-019 door law), and a constraint frame
    // racing a terminal settle must not rewrite it. No status change: the
    // constraint annotates the run, it never verdicts it.
    set((state) => {
      const task = state.tasks[taskId];
      if (!task || isTerminalDownloadStatus(task.status)) {
        return state;
      }
      return { tasks: { ...state.tasks, [taskId]: { ...task, constraint } } };
    });
    get().persistTasks();
  },

  loadPersistedTasks: async (opts?: { requeueZombies?: boolean }) => {
    try {
      let prunedAtRestore = false;
      // S-mdata-039 (finding mobile-data-043): "corrupt but parseable" —
      // the blob read and parsed, but the M-MOBILE-31 door threw rows
      // away (or the container itself was no object at all). Tracked
      // separately from prunedAtRestore because that flag also rides
      // zombie rewrites, which are repairs, not corruption.
      let corruptAtRestore = false;
      const [data, storageData, legacyData] = await Promise.all([
        AsyncStorage.getItem(DOWNLOADS_KEY),
        AsyncStorage.getItem(STORAGE_KEY),
        AsyncStorage.getItem(LEGACY_DOWNLOADS_KEY),
      ]);
      // phlix-mobile-data-038 — one-time sweep of the pre-v2 key. The blob is
      // read only to account for what is dropped in the log; its rows are NOT
      // migrated (v1 predates this store's restore shaping and must not be
      // re-trusted through it) and the key is removed so it can never squat
      // in AsyncStorage again. Absent key: no removeItem, nothing to do.
      if (legacyData !== null) {
        let dropped = 'unparseable';
        try {
          const parsedLegacy: unknown = JSON.parse(legacyData);
          if (typeof parsedLegacy === 'object' && parsedLegacy !== null && !Array.isArray(parsedLegacy)) {
            dropped = `${Object.keys(parsedLegacy as object).length} row(s)`;
          } else {
            dropped = 'non-object blob';
          }
        } catch {
          // leave `dropped` as 'unparseable'
        }
        await AsyncStorage.removeItem(LEGACY_DOWNLOADS_KEY);
        console.warn(
          `[downloadStore] Swept legacy '${LEGACY_DOWNLOADS_KEY}' key (${dropped}); pre-v2 rows were not migrated.`,
        );
      }
      if (data) {
        // M-MOBILE-31 — the restored map feeds `Object.values(tasks)` loops in
        // the queue scheduler; a corrupted/tampered blob (scalar, array, or
        // entries missing `id`/`status`) used to land in state verbatim.
        // Shape-check the container AND every task at this boundary; bad
        // entries are dropped, not trusted.
        const raw = JSON.parse(data);
        const clean = sanitizeTasksBlob(raw);
        // S-mdata-039: corruption verdict at the restore door — a
        // non-object container (sanitize warns and returns {}), or a
        // row count the door shrank. The console.warn stays; this is
        // the store-visible half.
        corruptAtRestore =
          typeof raw !== 'object' ||
          raw === null ||
          Array.isArray(raw) ||
          Object.keys(clean).length !== Object.keys(raw as object).length;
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
        // S-mnative-005 (finding mobile-native-005): rows settled from
        // disk by the destination reconcile (their file proved to exist —
        // the terminal frame died in the no-listener window, but the bytes
        // landed). Counted separately so the log says what actually
        // happened to the row.
        let settledFromDisk = 0;
        // S-mdata-018 (phlix-mobile-data-005): 'completed' rows whose file the
        // GHOST leg found gone, demoted to failed. Counted separately so the
        // log names which half of the reconcile did what.
        let ghostRows = 0;
        // The keys the destination reconcile above just settled FROM DISK —
        // their existence is already proven this boot, so the ghost leg must
        // not spend a second native call on them (one fs call per row).
        const settledFromDiskKeys = new Set<string>();
        if (opts?.requeueZombies) {
          // The reconcile probe runs through the SAME bridge the terminal
          // lane persists against: fileExists re-validates containment
          // natively, and an absent file (or a module-less Jest/failed-
          // registration build) resolves false / is skipped — the row then
          // falls to the honest old law: re-queue from zero.
          const native = NativeModules.PhlixDownloader as
            | { fileExists?: (path: string) => Promise<boolean>; acknowledgeTerminal?: (taskId: string) => void }
            | undefined;
          for (const key of Object.keys(clean)) {
            const task = clean[key];
            if (task.status === 'downloading') {
              // S-mnative-005 destination reconcile BEFORE re-queue: a
              // 'downloading' row whose destination file EXISTS is not a
              // stalled pull to revive — it is a completed download whose
              // terminal frame was never acked (process died between the
              // native move/rename and JS's settle). Re-queueing from zero
              // re-downloaded gigabytes the disk already holds; settle it
              // from disk instead and ack so the native ledger anchor
              // prunes with the row.
              let fileOnDisk = false;
              if (task.localPath && native?.fileExists) {
                try {
                  fileOnDisk = (await native.fileExists(task.localPath)) === true;
                } catch {
                  fileOnDisk = false;
                }
              }
              if (fileOnDisk) {
                clean[key] = {
                  ...task,
                  status: 'completed',
                  progress: 1,
                  completedAt: Date.now(),
                  error: undefined,
                  resumeOffset: undefined,
                };
                settledFromDisk += 1;
                settledFromDiskKeys.add(key);
                try {
                  native?.acknowledgeTerminal?.(key);
                } catch {
                  // Ack theater never blocks the settle: the row is
                  // settled; the anchor is bookkeeping the next boot
                  // re-checks honestly.
                }
              } else {
                clean[key] = { ...task, status: 'queued' };
                revivedZombies += 1;
              }
            }
          }
          // S-mdata-018 (phlix-mobile-data-005) — the GHOST leg of the same
          // cold-boot reconcile. A 'completed' row is a promise the device
          // still holds the bytes, and the restore used to take that promise
          // on faith: an OS-evicted cache, a user sweeping the files folder,
          // or a crash between the native rename and the persist left rows
          // the library rendered as offline-ready until playback failed, with
          // no demotion and no repair affordance. One native exists-check per
          // completed row that names a path; a PROVEN miss demotes the row to
          // failed 'file missing' and clears its phantom byte accounting, so
          // neither the library nor the meter keeps claiming media that is
          // gone. Cold-boot only — the same `requeueZombies` restriction as
          // the zombie sweep: a mid-session mount must never rewrite live
          // rows it has no business second-guessing.
          // The leg demotes on a resolved false, never on an unknown: with no
          // `fileExists` verb (a module-less Jest build, a pre-probe native)
          // or a rejecting bridge there is nothing to convict the row, and
          // "cannot prove it is there" is not "proved it is gone" — the
          // honest target here is no ghost CLAIMS, not destroying the user's
          // history whenever the bridge is quiet.
          for (const key of Object.keys(clean)) {
            const task = clean[key];
            if (task.status !== 'completed' || !task.localPath) {
              continue;
            }
            if (settledFromDiskKeys.has(key) || !native?.fileExists) {
              continue;
            }
            let fileThere: boolean;
            try {
              fileThere = (await native.fileExists(task.localPath)) === true;
            } catch {
              continue;
            }
            if (!fileThere) {
              clean[key] = {
                ...task,
                status: 'failed',
                error: 'file missing',
                progress: 0,
                downloadedBytes: 0,
                totalBytes: 0,
                completedAt: undefined,
                resumeOffset: undefined,
              };
              ghostRows += 1;
            }
          }
          if (revivedZombies > 0) {
            console.warn(
              `[downloadStore] Requeued ${revivedZombies} zombie 'downloading' row(s) restored after a process death`,
            );
          }
          if (settledFromDisk > 0) {
            console.warn(
              `[downloadStore] Settled ${settledFromDisk} zombie row(s) from their existing destination file instead of re-downloading (S-mnative-005)`,
            );
          }
          if (ghostRows > 0) {
            console.warn(
              `[downloadStore] Demoted ${ghostRows} 'completed' row(s) to failed: their files are no longer on disk (S-mdata-018)`,
            );
          }
        }
        // S-data-01 (phlix-mobile-data-001, boot reconciliation second leg) —
        // the restore used to be a BLIND REPLACEMENT: any row added or mutated
        // in memory while this async read was in flight (a boot-window
        // addDownload racing the constructor load, or a live mutation during a
        // mid-session mount) was silently clobbered by the disk mirror. The
        // memory map is the fresher truth: it wins per-id, and the restored
        // blob only fills ids memory does not hold. Cold boot keeps its full
        // meaning (memory starts empty, disk fills every row) and the zombie
        // downgrade above still lands before the first pump can run.
        set((state) => {
          const merged: Record<string, DownloadTask> = { ...clean };
          for (const [id, task] of Object.entries(state.tasks)) {
            merged[id] = task;
          }
          return { tasks: merged };
        });
        // MOB-S22: write the pruned map back so dropped tasks are not
        // re-warned and re-filtered on every restore. Deferred until the
        // storage stats below are restored (persistTasks writes both keys).
        // S-native-12: the zombie rewrite rides the same write-back so the
        // repaired statuses land in the blob, not just in memory.
        prunedAtRestore =
          revivedZombies > 0 ||
          settledFromDisk > 0 ||
          // S-mdata-018: a demoted ghost rides the same write-back, so the
          // next boot reads 'failed' and the exists-check is not re-run and
          // re-warned forever.
          ghostRows > 0 ||
          (typeof raw === 'object' &&
            raw !== null &&
            !Array.isArray(raw) &&
            Object.keys(clean).length !== Object.keys(raw as object).length);
      }
      if (storageData) {
        const parsed = JSON.parse(storageData) as Record<string, unknown>;
        // Same boundary law: numbers only — the old destructure let a string
        // 'totalStorageUsed' render garbage in the storage bar.
        // S-data-02 (phlix-mobile-data-028): the `availableStorage` half of
        // the blob is no longer restored — the number it carried was always
        // the 10 GiB fabrication. A pre-fix blob's stale key is simply
        // ignored here and swept by the next persistTasks() write.
        set({
          totalStorageUsed:
            typeof parsed?.totalStorageUsed === 'number' && Number.isFinite(parsed.totalStorageUsed)
              ? parsed.totalStorageUsed
              : 0,
        });
      }
      if (prunedAtRestore) {
        await get().persistTasks();
      }
      // S-mdata-039 (finding mobile-data-043): the load reached the end of
      // its try arm, so the disk read itself succeeded. Corruption the
      // door absorbed (dropped rows, garbage container) now populates the
      // hydration slot instead of living only in console.warn; a clean
      // read retires a notice an earlier boot left behind — the same
      // conditional-set discipline as the S-data-04 persist-success
      // clear above, so clean loads stay identity-stable.
      if (corruptAtRestore) {
        set({
          lastHydrationError:
            'Some saved downloads were malformed and were dropped when restoring the library.',
        });
      } else if (get().lastHydrationError !== null) {
        set({ lastHydrationError: null });
      }
    } catch (err) {
      console.error('[downloadStore] Failed to load:', err);
      // Fail-soft availability stands (the boot proceeds with whatever
      // state already holds), but the silence ends (S-mdata-039): a
      // storage rejection or an unparseable blob names its reason in the
      // hydration slot, mirroring persistTasks' S-data-04 copy shape.
      const reason = err instanceof Error ? err.message : String(err);
      set({
        lastHydrationError: `Failed to restore downloads from device storage (${reason})`,
      });
    }
  },

  persistTasks: async () => {
    // phlix-mobile-data-022 — the snapshot is taken HERE, synchronously at
    // call time (exactly what the old body serialized before its first
    // await), but the write itself is appended to `writeChain` instead of
    // racing every other caller's write. The returned promise settles with
    // THIS link, so awaited call sites (addDownload, removeDownload, the
    // restore write-back) still mean what they always meant.
    const { tasks, totalStorageUsed } = get();
    const tasksSnapshot = JSON.stringify(tasks);
    // S-data-02 (phlix-mobile-data-028): the storage blob dropped its
    // `availableStorage` key — persisting a fabricated number under an
    // honest-looking name is how the lie survived restarts.
    const storageSnapshot = JSON.stringify({ totalStorageUsed });
    const write = writeChain.then(async () => {
      try {
        await Promise.all([
          AsyncStorage.setItem(DOWNLOADS_KEY, tasksSnapshot),
          AsyncStorage.setItem(STORAGE_KEY, storageSnapshot),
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
    });
    writeChain = write;
    return write;
  },

  refreshStorageStats: async () => {
    // S-data-02 (phlix-mobile-data-028): the fabrication is gone. The old
    // body derived `availableStorage = 10 GiB − used` when NO free-space
    // API exists anywhere in this app — a capacity lie the StorageHeader
    // rendered as fact. The honest scope of this number is what the
    // download feature's own rows own on disk; device capacity returns to
    // the UI only with a real native probe (deferred native lane).
    set({ totalStorageUsed: get().calculateTotalStorageUsed() });
  },

  calculateTotalStorageUsed: () => {
    // S-data-02 (phlix-mobile-data-007 second half) — price the DISK, not
    // just the surviving completed rows. A downloading/paused/failed row
    // counts its `downloadedBytes` on BOTH platforms, one honest rule:
    // Android streams into `<final>.part` (bytes it holds right now), and
    // iOS parks the same bytes in an OS-owned temp that genuinely consumes
    // the volume for the whole stream — and can outlive a crash until the
    // OS reclaims it. (The old row-only sum let the meter drop to 0 while
    // every abandoned partial still filled the volume.)
    // queued owns nothing (never started), and a cancelled row owns nothing
    // EITHER — but that is now a law the code enforces instead of a comment
    // asserting it. S-mdata-018 (phlix-mobile-data-005) is exactly this
    // sentence's audit: the pre-fix `unlinkOwnedFiles` fire-and-forgot into
    // Promise.allSettled, so an absent/rejecting/non-true `deleteFile` dropped
    // the row ANYWAY and its bytes outlived their only name — invisible to
    // this sum, to the UI and to any retry. Every forget path now awaits the
    // bridge's confirmation, so a row leaves only once its bytes are gone,
    // and the unconfirmed case is KEPT and flagged (the `fileOrphaned` arm
    // below) — a row the law could not empty is a row the meter still prices.
    let sum = 0;
    for (const t of Object.values(get().tasks)) {
      if (t.status === 'completed') {
        sum += t.totalBytes;
      } else if (t.status === 'downloading' || t.status === 'paused' || t.status === 'failed') {
        sum += t.downloadedBytes;
      } else if (t.fileOrphaned === true) {
        // S-mdata-018: a flagged 'cancelled' (or 'queued') row is the sole
        // name its surviving bytes have. Pricing them is what keeps the flag
        // honest instead of decorative.
        sum += t.downloadedBytes;
      }
    }
    return sum;
  },

  getActiveDownloads: () => Object.values(get().tasks).filter((t) => t.status === 'downloading' || t.status === 'queued'),
  getQueuedDownloads: () => Object.values(get().tasks).filter((t) => t.status === 'queued'),
  getCompletedDownloads: () => Object.values(get().tasks).filter((t) => t.status === 'completed'),
  getDownloadForItem: (itemId: string) => Object.values(get().tasks).find((t) => t.itemId === itemId && t.status === 'completed'),
  isItemDownloaded: (itemId: string) => get().getDownloadForItem(itemId) !== undefined,
  getItemLocalPath: (itemId: string) => get().getDownloadForItem(itemId)?.localPath ?? null,
}));
