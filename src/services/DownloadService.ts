/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/DownloadService.ts
import { NativeModules, NativeEventEmitter } from 'react-native';
import type { EmitterSubscription } from 'react-native';
import { MediaItem } from '../types/media';
import { useDownloadStore, isTerminalDownloadStatus, DownloadTask, type DownloadOptions } from '../store/downloadStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { playbackManager } from '../api/PlaybackManager';
import { notificationService } from './NotificationService';
import { isCellularCached, isCellularNow, onNetworkChange } from '../utils/networkState';
import {
  DOWNLOAD_EVENTS,
  type PhlixDownloaderInterface,
  type DownloadProgressPayload,
  type DownloadCompletePayload,
  type DownloadErrorPayload,
  type DownloadPausedPayload,
  type DownloadConstraintPayload,
} from '../native/types';
import { apiErrorMessage, absolutizeApiPathAsync } from '../api/client';

// The ONE source of truth for download concurrency (S-data-05 /
// phlix-mobile-data-018): the former useSettingsStore.maxConcurrentDownloads
// key and the downloadStore.queue mirror were dead counterparts to this cap
// — no UI ever set the key and no reader consumed either mirror — so both
// are retired and pumpQueue honours only this constant.
const MAX_CONCURRENT_DOWNLOADS = 2;

// Re-export the native event-name constants so callers/tests share one source.
export { DOWNLOAD_EVENTS };

/* ── MW-045 (review mobile__casualgamer #2): actionable failure copy ───────
 * Native download failures arrive as raw wire/OS strings. The full inventory
 * at the emitting boundary:
 *   - Android PhlixDownloaderModule.kt finishError: "HTTP ${code}",
 *     "Empty response body", and unwrapped OkHttp exception messages;
 *   - iOS PhlixDownloader.swift: URLSession/NSError localizedDescription;
 *   - the JS lane: axios text and the app's own throws.
 * None of it tells a user what to DO — the list used to render verbatim
 * after "Failed: ". `describeDownloadFailure` parses every known shape at
 * this boundary into one short, actionable sentence; unmappable text falls
 * to the generic retry copy instead of echoing machine noise. The string
 * survives for field diagnosis in handleNativeError's console line — with
 * signed-URL queries scrubbed (S-native-20, finding mobile-native-037).
 */
const DOWNLOAD_CONNECTIVITY = 'Your connection was interrupted — check the network and try again.';
const DOWNLOAD_DISK_FULL = 'Not enough free storage on this device — make space and try again.';
const DOWNLOAD_LINK_EXPIRED = 'The download link expired — start the download again.';
const DOWNLOAD_ITEM_GONE = 'That item could not be found on this server.';
const DOWNLOAD_SERVER_ERROR = 'The server had a problem delivering the file — try again later.';
const DOWNLOAD_EMPTY_BODY = 'The server sent no data — try again later.';
const DOWNLOAD_GENERIC = 'The download failed — try again.';

const DISK_FULL_SHAPE = /no space left|volume .*is full|not enough space|insufficient storage|ENOSPC/i;
// ORDERING LAW (folded from the w09L1 review; the arm order below ENFORCES
// it, not the narrowness of the gone pattern): connectivity/DNS wording is
// tested BEFORE the "could not be found" item lane. iOS prints "A server
// with the specified hostname could not be found." for dead DNS — a
// connectivity event, not a vanished item — and any future widening of
// RESOURCE_GONE_SHAPE toward a bare /could not be found/ keeps that sentence
// on connectivity copy because CONNECTIVITY_SHAPE is consulted first. The
// inventory pins both shapes matching one sentence to the CONNECTIVITY
// answer (DownloadService.failureCopy suite).
const CONNECTIVITY_SHAPE = /resolve host|hostname|connection|network|offline|timed out|timeout|socket|ECONNRESET|EAI_AGAIN/i;
const RESOURCE_GONE_SHAPE = /resource could not be found|no longer available/i;

export const describeDownloadFailure = (raw: string): string => {
  const text = raw.trim();
  if (text === '') {
    return DOWNLOAD_GENERIC;
  }
  const http = /^HTTP (\d{3})$/.exec(text);
  if (http) {
    const code = Number(http[1]);
    if (code === 401 || code === 403) {
      return DOWNLOAD_LINK_EXPIRED;
    }
    if (code === 404 || code === 410) {
      return DOWNLOAD_ITEM_GONE;
    }
    if (code >= 500) {
      return DOWNLOAD_SERVER_ERROR;
    }
    return `The server rejected the download (HTTP ${code}).`;
  }
  if (DISK_FULL_SHAPE.test(text)) {
    return DOWNLOAD_DISK_FULL;
  }
  if (text === 'Empty response body') {
    return DOWNLOAD_EMPTY_BODY;
  }
  if (CONNECTIVITY_SHAPE.test(text)) {
    return DOWNLOAD_CONNECTIVITY;
  }
  if (RESOURCE_GONE_SHAPE.test(text)) {
    return DOWNLOAD_ITEM_GONE;
  }
  return DOWNLOAD_GENERIC;
};

/* ── S-native-20 (finding mobile-native-037): signed-URL credential scrub ────
 * Native failure strings routinely embed the failing media URL, and Phlix
 * stream URLs are signed — the `?exp=…&sig=…` query is a delegation
 * credential. handleNativeError echoes the raw text to the device console
 * (adb logcat / USB-debug output), so every URL's query (and fragment) is
 * stripped before the string rides on; scheme+host+path stay for field
 * diagnosis. The user-facing lane never saw raw text anyway (the MW-045
 * mapped prose above). The two native emit sites (PhlixPlayerView.swift,
 * PhlixPlayerView.kt) carry mirror copies of this pattern — all three move
 * together.
 */
const SIGNED_URL_QUERY =
  /([a-zA-Z][a-z0-9+.-]*:\/\/[^\s"'<>\\^`|{}()[\]?#]+)[?#][^\s"'<>\\^`|{}()[\]]*/gi;

export const scrubSignedUrlQueries = (raw: string): string =>
  raw.replace(SIGNED_URL_QUERY, '$1');

/* ── S-native-21 (finding mobile-native-038): honest container extension ─────
 * getLocalPath used to stamp a literal `.mp4` onto EVERY download, but
 * beginDownload streams whatever `getStreamUrl` hands back: the server
 * direct-play lane forwards the ORIGINAL container bytes (an mkv source
 * arrives as mkv), and the estate's minted URL `/media/{id}/stream?exp=…&sig=…`
 * carries no extension at all. The stored name lied: export/share/Quick Look
 * see a misnamed container, and a URI-extension mime hint (Android Media3)
 * can pick the wrong extractor before content sniffing. The extension is now
 * DERIVED from the stream URL path: a recognized container suffix is kept
 * (lowercased), and when the URL declares none the file is stored WITHOUT a
 * fake extension — honest absence beats a confident lie. The whitelist IS the
 * sanitizer: only a literal table entry can reach the filename, so a hostile
 * `stream_url` cannot smuggle separators into the name (same law as
 * M-MOBILE-30 for id/name). In-app offline playback is unaffected by either
 * outcome: both native players content-sniff the local file — no surface
 * reads a mime from this name (verified: no setMimeType from URI on either
 * bridge, and downloadStore's MOB-27 containment checks flatness, not the
 * suffix).
 */
const CONTAINER_EXTENSIONS: readonly string[] = [
  'mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'ts', 'm2ts', 'mts', 'mpg',
  'mpeg', 'wmv', 'flv', 'ogv', '3gp',
];

/**
 * The honest container extension declared by a stream URL's PATH, or null
 * when the URL declares none the table recognizes. Query and fragment are
 * cut before the probe (signed URLs carry their credentials there); the
 * final path segment's trailing suffix is matched case-insensitively against
 * CONTAINER_EXTENSIONS and returned lowercased. Playlist manifests (`m3u8`,
 * `mpd`) are deliberately NOT containers — they name no payload format.
 */
export const honestContainerExtension = (streamUrl: string): string | null => {
  const pathPart = streamUrl.split(/[?#]/)[0] ?? '';
  const segment = pathPart.slice(pathPart.lastIndexOf('/') + 1);
  const dot = segment.lastIndexOf('.');
  // dot <= 0: no dot, or a leading-dot hidden name ('.hidden').
  // dot at the end: a trailing dot names no extension ('file.').
  if (dot <= 0 || dot === segment.length - 1) {
    return null;
  }
  const ext = segment.slice(dot + 1).toLowerCase();
  return CONTAINER_EXTENSIONS.includes(ext) ? ext : null;
};

function getNativeDownloader(): PhlixDownloaderInterface | undefined {
  return NativeModules.PhlixDownloader as PhlixDownloaderInterface | undefined;
}

class DownloadService {
  private activeDownloads: Set<string> = new Set();
  private listeners: Set<(task: DownloadTask) => void> = new Set();
  private resumeData: Map<string, { downloadedBytes: number }> = new Map();
  // S-mnative-007 (finding mobile-native-007): destination path -> the LIVE
  // task id writing it. Two rows CAN name one file (server ids are content:
  // 'x-1' and 'x_1' sanitize to the same filename, and the store dedupes by
  // itemId, not by the sanitized name), and the old lane handed the bridge
  // both starts: iOS ran two URLSessionDownloadTasks on one destination (the
  // loser's terminal frame settled a row the winner was still writing),
  // Android two workers. The service owns the ONE queue both platforms
  // drain, so the single-writer law rides at this choke point:
  // beginDownload supersedes any live holder of a destination before
  // claiming it (Android supersedeRunning + REPLACE parity; the same law is
  // mirrored natively in PhlixDownloader.swift's startDownloadOnQueue for
  // writers this process never registered — e.g. a task re-adopted by the
  // background relaunch while the boot reconcile re-issued its row).
  private activeDestinations: Map<string, string> = new Map();
  private eventSubscriptions: EmitterSubscription[] = [];
  // M3 (deferred lane): wifi-gate subscriptions + pump coalescing state.
  private networkUnsubscribe: (() => void) | undefined;
  private settingsUnsubscribe: (() => void) | undefined;
  private queuePumpRunning = false;
  private queuePumpRerun = false;
  // S-data-01 (phlix-mobile-data-001 second leg) — pump kicks are inert
  // until the boot restore settles; see ensureStarted/processQueue.
  private bootRestoreSettled = false;
  // S-mnative-007 (finding mobile-native-007): the settle above rode an
  // unawaited `.finally()` chain nobody could observe — the zombie pump
  // correctly waits on the reconcile, but no caller (or boot sequencer, or
  // test) could await the reconcile itself to prove it. The chain is now a
  // field exposed through bootReconciled(); the settle-pump law is
  // unchanged.
  private bootReconcilePromise: Promise<void> | null = null;
  // S-native-22 (finding phlix-mobile-native-024): boot legs used to run in
  // the CONSTRUCTOR — importing this module kicked the persisted-restore
  // AsyncStorage reads, the native event subscriptions and the wifi-gate
  // watchers before first paint, on every cold start (the boot graph reaches
  // this file through App → RootNavigator/screens). All of that now lives
  // behind ensureStarted(); the singleton instantiation at the module tail is
  // inert field-defaults only.
  private started = false;

  /**
   * S-native-22 (finding phlix-mobile-native-024): start the service. The
   * app's mount effect (src/App.tsx) calls this deliberately after render,
   * and every public entry point calls it as a first-use backstop, so no
   * caller can ever observe an inert service. Idempotent (own guard; the
   * settle-latch and watcher arms below each run at most once).
   */
  ensureStarted(): void {
    if (this.started) {
      return;
    }
    this.started = true;

    // S-native-12 (finding mobile-native-011): loadPersistedTasks now sweeps
    // zombie 'downloading' rows to 'queued' at the restore boundary; pump once
    // the load settles so the revived rows re-issue without waiting for the
    // next network/settings event. processQueue coalesces, and a pump on an
    // empty queue is a cheap no-op, so the common boot path costs nothing.
    // S-native-12 r1: the sweep runs ONLY through this cold-boot call site —
    // the zombie premise (no native registry can be alive) is true just here.
    // DownloadsScreen's mid-session mount loads without the flag so LIVE
    // 'downloading' rows are never rewritten and requeued.
    // S-data-01 (phlix-mobile-data-001 second leg): the load is unawaited, so
    // pumps kicked during the boot window (NetInfo's immediate callback) used
    // to run store-blind. bootRestoreSettled latches those until this settle-
    // pump fires, so the FIRST real pump always runs on the reconciled
    // (downgraded + merge-safe) store.
    this.bootReconcilePromise = useDownloadStore
      .getState()
      .loadPersistedTasks({ requeueZombies: true })
      .finally(() => {
        this.bootRestoreSettled = true;
        this.processQueue();
      });
    // S-mnative-007: the awaited form of the same chain — the settle-pump
    // fires from the finally BEFORE this promise resolves, so awaiting it
    // observes a reconciled store AND a drained pump kick. loadPersistedTasks
    // swallows its own failures (restore-boundary contract), so the chain
    // never rejects.
    this.initNativeEvents();
    this.armWifiGateWatchers();
  }

  /**
   * S-mnative-007 (finding mobile-native-007): resolve once the cold-boot
   * zombie reconcile has settled and its settle-pump has fired. The boot
   * pump already waits on the reconcile through the settle latch; this is
   * the explicit await the finding names — the one handle that lets any
   * caller prove the zombie rows were reconciled before they were re-driven.
   * ensureStarted() first (the lazy-boot law), so awaiting before the app's
   * mount effect still kicks the boot exactly once.
   */
  bootReconciled(): Promise<void> {
    this.ensureStarted();
    return this.bootReconcilePromise ?? Promise.resolve();
  }

  /**
   * M3 (deferred lane): data-plan gate wiring. Every connectivity change (and
   * every flip of `downloadOverWifiOnly`) re-runs the queue, so tasks that
   * were held on cellular auto-start the moment the connection leaves it —
   * no user action, no polling. The NetInfo listener contract also fires the
   * callback once with the CURRENT state on subscribe; a queue-empty pump is
   * a cheap no-op there.
   */
  private armWifiGateWatchers(): void {
    this.networkUnsubscribe = onNetworkChange(() => this.processQueue());
    try {
      this.settingsUnsubscribe = useSettingsStore.subscribe((state, prev) => {
        if (state.downloadOverWifiOnly !== prev.downloadOverWifiOnly) {
          this.processQueue();
        }
      });
    } catch {
      // Subscription is a nicety; the NetInfo arm + normal event pumps still
      // cover the common paths if the store shape ever changes.
      this.settingsUnsubscribe = undefined;
    }
  }

  /**
   * Subscribe to the native PhlixDownloader event stream. Guarded so it is a
   * no-op when the native module is absent (Jest), which keeps module load
   * harmless before the native side is built — the download START itself
   * fails loudly in that state (MW-027), it is never simulated.
   */
  private initNativeEvents(): void {
    const downloader = getNativeDownloader();
    if (!downloader) {
      return;
    }
    let emitter: NativeEventEmitter;
    try {
      emitter = new NativeEventEmitter(
        downloader as unknown as ConstructorParameters<typeof NativeEventEmitter>[0],
      );
    } catch {
      // NativeEventEmitter can throw if the module isn't a real emitter —
      // degrade to no live progress events rather than crashing the service.
      return;
    }
    this.eventSubscriptions = [
      emitter.addListener(DOWNLOAD_EVENTS.progress, (payload: object) => {
        const p = payload as DownloadProgressPayload;
        this.handleNativeProgress(p.taskId, p.downloadedBytes, p.totalBytes);
      }),
      emitter.addListener(DOWNLOAD_EVENTS.complete, (payload: object) => {
        const p = payload as DownloadCompletePayload;
        this.handleNativeComplete(p.taskId, p.localPath);
      }),
      emitter.addListener(DOWNLOAD_EVENTS.error, (payload: object) => {
        const p = payload as DownloadErrorPayload;
        this.handleNativeError(p.taskId, p.error);
      }),
      emitter.addListener(DOWNLOAD_EVENTS.paused, (payload: object) => {
        const p = payload as DownloadPausedPayload;
        this.handleNativePaused(p.taskId, p.downloadedBytes);
      }),
      // S-mnative-005 (finding mobile-native-005, RN-003 facet): the
      // explicit constraint channel — a failed Android foreground
      // promotion marks the task observably instead of vanishing into
      // logcat. Advisory: no store status change, no queue pump.
      emitter.addListener(DOWNLOAD_EVENTS.constraint, (payload: object) => {
        const p = payload as DownloadConstraintPayload;
        useDownloadStore.getState().setTaskConstraint(p.taskId, p.constraint);
      }),
    ];
  }

  /**
   * Remove all native event subscriptions. Not used in the normal app lifecycle
   * (the service is an app-lifetime singleton) but provided for completeness /
   * tests so listeners can be torn down deterministically.
   */
  dispose(): void {
    this.eventSubscriptions.forEach((sub) => sub.remove());
    this.eventSubscriptions = [];
    this.networkUnsubscribe?.();
    this.settingsUnsubscribe?.();
  }

  /**
   * phlix-mobile-once-030 — the second parameter collects the creation-sheet
   * selections (quality rung + subtitle track). It also still accepts a bare
   * quality string, the historical shape every existing call site uses
   * (`startDownload(item)` / `startDownload(item, '1080p')` are unchanged in
   * behavior); the string is shorthand for `{ quality }`.
   */
  async startDownload(item: MediaItem, options: DownloadOptions | string = {}): Promise<string> {
    this.ensureStarted();
    const store = useDownloadStore.getState();
    const existingTask = Object.values(store.tasks).find(
      (t) => t.itemId === item.id && t.status !== 'completed' && t.status !== 'cancelled' && t.status !== 'failed'
    );
    if (existingTask) {
      return existingTask.id;
    }

    const taskId = await store.addDownload(item, options);
    this.processQueue();
    return taskId;
  }

  /**
   * S-monce-025 (finding mobile-once-026): the season "Download all" batch
   * door. Every episode rides the SAME startDownload entry the single-item
   * lane uses — one queue, one dedupe law, one MAX_CONCURRENT_DOWNLOADS
   * serializer (untouched: this method never starts a download, it only
   * feeds rows into the queue and lets the pump decide what runs).
   *
   * Per-item dedupe: an episode whose COMPLETED row already exists is
   * skipped outright — "Download all" re-tapped after a partial season must
   * not re-fetch finished bytes (startDownload's own guard only dedupes
   * LIVE rows, and the store deliberately lets completed rows through for a
   * fresh single add; a batch is not that gesture). An in-flight/queued row
   * is deduped by startDownload and its existing id rides back in the
   * result, so the caller sees one row per episode either way.
   *
   * Returns the task ids of the rows the batch touched, in input order.
   */
  async enqueueBatch(
    items: MediaItem[],
    options: DownloadOptions | string = {},
  ): Promise<string[]> {
    this.ensureStarted();
    const opts: DownloadOptions = typeof options === 'string' ? { quality: options } : options;
    const store = useDownloadStore.getState();
    const taskIds: string[] = [];
    for (const item of items) {
      if (store.isItemDownloaded(item.id)) {
        continue;
      }
      taskIds.push(await this.startDownload(item, opts));
    }
    return taskIds;
  }

  pauseDownload(taskId: string): void {
    this.ensureStarted();
    const store = useDownloadStore.getState();
    const task = store.tasks[taskId];
    if (!task || task.status !== 'downloading') {
      return;
    }

    const PhlixDownloader = getNativeDownloader();
    if (PhlixDownloader?.pauseDownload) {
      PhlixDownloader.pauseDownload(taskId);
    } else {
      store.updateTaskStatus(taskId, 'paused');
    }
    this.activeDownloads.delete(taskId);
    // S-mnative-007: a paused row is not a live writer — release the claim
    // (idempotent: the kPaused arm releases again when the native echo
    // arrives; the resume's fresh beginDownload re-claims).
    this.releaseDestination(taskId);
    this.processQueue();
  }

  resumeDownload(taskId: string): void {
    this.ensureStarted();
    const store = useDownloadStore.getState();
    const task = store.tasks[taskId];
    if (!task || task.status !== 'paused') {
      return;
    }
    store.updateTaskStatus(taskId, 'queued');
    this.processQueue();
  }

  async cancelDownload(taskId: string): Promise<void> {
    this.ensureStarted();
    const store = useDownloadStore.getState();
    const task = store.tasks[taskId];
    // S-data-01 (phlix-mobile-data-011) — cancel is not a delete path: a
    // terminal row (completed included) must not lose its record + file
    // bookkeeping to a cancel race; deleteDownload owns settled rows and
    // unlinks first. Unknown/terminal ids are inert here.
    if (!task || isTerminalDownloadStatus(task.status)) {
      return;
    }
    const PhlixDownloader = getNativeDownloader();
    if (PhlixDownloader?.cancelDownload) {
      PhlixDownloader.cancelDownload(taskId);
    }
    // S-data-02 (phlix-mobile-data-007): the cancel flag alone orphaned the
    // bytes a started task already owned — Android's writer parked a
    // `<final>.part` on disk and iOS could lose the race where didFinish had
    // already moved the final file in. The byte sweep is named at the bridge
    // (which also sweeps the `.part` sibling on Android and re-validates
    // containment), and S-mdata-018 (phlix-mobile-data-005) moved that sweep
    // INSIDE the store's forget gate: this used to be a local try/catch that
    // swallowed every failure and then removed the row regardless, which is
    // precisely how a rejected `deleteFile` turned bytes into an invisible
    // orphan. `removeDownload` below now unlinks and awaits the
    // confirmation, keeping the row flagged when the bridge cannot vouch.
    this.activeDownloads.delete(taskId);
    this.resumeData.delete(taskId);
    // S-mnative-007: a cancelled row must not haunt the destination ledger —
    // its claim, if any, retires with the row.
    this.releaseDestination(taskId);
    await store.removeDownload(taskId);
    this.processQueue();
  }

  retryDownload(taskId: string): void {
    this.ensureStarted();
    useDownloadStore.getState().retryDownload(taskId);
    this.processQueue();
  }

  subscribe(callback: (task: DownloadTask) => void): () => void {
    this.ensureStarted();
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  getAllDownloads(): DownloadTask[] {
    this.ensureStarted();
    return Object.values(useDownloadStore.getState().tasks);
  }

  getCompletedDownloads(): DownloadTask[] {
    this.ensureStarted();
    return useDownloadStore.getState().getCompletedDownloads();
  }

  getDownloadForItem(itemId: string): DownloadTask | undefined {
    this.ensureStarted();
    return useDownloadStore.getState().getDownloadForItem(itemId);
  }

  isItemDownloaded(itemId: string): boolean {
    this.ensureStarted();
    return useDownloadStore.getState().isItemDownloaded(itemId);
  }

  getItemLocalPath(itemId: string): string | null {
    this.ensureStarted();
    return useDownloadStore.getState().getItemLocalPath(itemId);
  }

  async deleteDownload(taskId: string): Promise<void> {
    this.ensureStarted();
    const store = useDownloadStore.getState();
    const task = store.tasks[taskId];
    // S-native-08 (phlix-mobile-native-013): the delete lane used to be
    // COMPLETED-ONLY, so a failed or cancelled row that had already
    // written bytes — Android streams them at `<path>.part`, iOS parks
    // partials the same way — could never be cleared: this gate returned
    // early, orphaning the partial on disk alongside the row that named
    // it. The law now mirrors the store's terminal-status shape: every
    // SETTLED row's paths are swept (the native deleteFile deletes both
    // the final path and its `.part` sibling, containment-validated in
    // the module), then the row goes. An in-flight row stays the cancel
    // lane's contract — unlinking bytes a live writer holds would orphan
    // the stream (S-data-01 symmetry).
    if (!task || !isTerminalDownloadStatus(task.status)) {
      return;
    }

    // S-mdata-018 (phlix-mobile-data-005): the unlink moved inside the
    // store's confirmation gate. This leg used to call `deleteFile` here
    // with a swallow-everything try/catch and then remove the row
    // regardless — a rejected unlink left bytes on disk with no row naming
    // them, the invisible orphan the finding convicts. `removeDownload` now
    // unlinks and only forgets the row once the bridge resolves true for
    // its path (a settled row that never reached beginDownload names no
    // path, so it simply clears); anything the bridge cannot confirm keeps
    // the row flagged.
    await store.removeDownload(taskId);
  }

  /**
   * Queue pump. Kept a synchronous-void entry point (every existing call
   * site treats it as fire-and-forget); the async body runs at most once at
   * a time, and a kick that arrives mid-pump is COALESCED into one re-run so
   * a state change during the network probe can never be swallowed.
   */
  processQueue(): void {
    // S-native-22: public pump entry backstops the boot (already started via
    // ensureStarted's settle-pump when that is what called here).
    this.ensureStarted();
    // S-data-01 (phlix-mobile-data-001): a kick that arrived while the boot
    // restore was still in flight ran store-blind against the pre-reconciled
    // map (NetInfo fires once with the current state on subscribe, and the
    // unawaited load had not swept/restored yet). Kicks before settle are
    // dropped because the boot kick's own finally-pump (ensureStarted) re-runs
    // the queue on the settled, zombie-downgraded, merge-safe store — nothing
    // is stranded.
    if (!this.bootRestoreSettled) {
      return;
    }
    if (this.queuePumpRunning) {
      this.queuePumpRerun = true;
      return;
    }
    this.queuePumpRunning = true;
    this.pumpQueue().finally(() => {
      this.queuePumpRunning = false;
      if (this.queuePumpRerun) {
        this.queuePumpRerun = false;
        this.processQueue();
      }
    });
  }

  private async pumpQueue(): Promise<void> {
    // S-native-12 (finding mobile-native-025): pump TO THE CAP, not one task
    // per kick. beginDownload flips its row to 'downloading' synchronously
    // before its first await, so each start consumes a slot in the re-read
    // below and the loop terminates on `activeCount >= cap` or an empty
    // queue — it never spins. A row that left the queue during the async
    // probe is skipped by re-reading (continue), and beginDownload's own
    // failure leg re-pumps, so no iteration needs to await a start.
    for (;;) {
      const store = useDownloadStore.getState();
      const tasks = Object.values(store.tasks);
      const activeCount = tasks.filter((t) => t.status === 'downloading').length;
      if (activeCount >= MAX_CONCURRENT_DOWNLOADS) {
        return;
      }
      const queued = tasks.filter((t) => t.status === 'queued' && !this.activeDownloads.has(t.id));
      // S-native-12 r1 (defense in depth): an id the service already tracks
      // as live is NEVER a start candidate, whatever status its row shows —
      // a duplicated native start double-writes one destination (iOS) or
      // restarts the stream as a wasted re-download (Android). Excluding
      // active ids in the pick (rather than skipping after queued[0]) keeps
      // the loop's termination law intact: every iteration still either
      // returns or hands beginDownload a row that flips status synchronously.
      if (queued.length === 0) {
        return;
      }
      // M3 (deferred lane): the Wi-Fi-only gate, made real by netinfo. Held
      // tasks STAY 'queued' (visible as waiting in the list) and start via the
      // watcher the moment the connection leaves cellular.
      // S-mnative-032 (finding mobile-native-034): the verdict comes from the
      // subscription-maintained cache, not a fresh probe. The wifi-gate
      // watcher arms in ensureStarted before any pump can run, and NetInfo's
      // contract fires the listener once with the CURRENT state on subscribe,
      // so the gate is synchronous on the hot path. NetInfo.fetch() is dialed
      // ONLY when the cache is still cold/unknown (a throwing register, or a
      // pump that beat the first delivery).
      if (useSettingsStore.getState().downloadOverWifiOnly) {
        const cached = isCellularCached();
        if (cached !== undefined ? cached : await isCellularNow()) {
          return;
        }
      }
      // The cold-cache fallback above may await — re-read the slot; it may
      // have been cancelled or started by a concurrent event while we
      // awaited. On the cached hot path there is no await and this stays
      // synchronous.
      const fresh = useDownloadStore.getState().tasks[queued[0].id];
      if (!fresh || fresh.status !== 'queued') {
        continue;
      }
      this.beginDownload(fresh);
    }
  }

  private async beginDownload(task: DownloadTask): Promise<void> {
    const taskId = task.id;
    // S-native-12 r1 (defense in depth): decline a start for an id already
    // live in this process's native registry — pumpQueue's pick already
    // excludes these, so no production path reaches here with an active id
    // (returning without a status flip is loop-safe by that same fact); this
    // guard makes any future restore path structurally unable to double-start
    // either. The iOS bridge would spawn a second URLSessionDownloadTask on
    // one destination past MAX_CONCURRENT_DOWNLOADS; Android would stop the
    // old writer and re-download from offset 0.
    if (this.activeDownloads.has(taskId)) {
      return;
    }
    this.activeDownloads.add(taskId);

    const store = useDownloadStore.getState();
    store.updateTaskStatus(taskId, 'downloading');

    try {
      // MW-027 (review mobile__crossfe #14): with the native downloader
      // unregistered this device CANNOT produce a playable file — the old
      // lane ran a simulator that faked progress to 100% and marked the task
      // 'completed' over a path never written: a phantom-complete offline
      // promise. Fail the task LOUDLY with the named missing-module reason,
      // and fail BEFORE the stream-URL dial, which is wasted network for
      // work this build cannot do.
      const PhlixDownloader = getNativeDownloader();
      if (!PhlixDownloader?.startDownload) {
        throw new Error(
          'Downloads are unavailable in this build: the PhlixDownloader native module is not registered'
        );
      }

      // E2: getStreamUrl resolves the signed direct-play URL from media detail.
      // S-monce-021 (finding phlix-mobile-once-022) restates this lane's law
      // to what actually ships: this fetches the ORIGINAL bytes, and that is
      // now the whole honest story because the creation sheet GATES every
      // pick the single-URL bridge cannot honor — non-Original rungs and all
      // subtitle rows are disabled and flagged 'server support needed'
      // (DownloadOptionsSheet), so no user can believe a 480p pick is being
      // downloaded. task.quality / task.subtitleTrackId still RIDE the task
      // through queue, retry and persistence — the recorded preference the
      // rung-file / subtitle-sidecar server lane will consume the day it
      // lands; until then the only selectable quality is Original, which is
      // exactly what this fetch delivers.
      // The total size is not known up front (no transcode probe here) — pass 0
      // and let the native downloader report the real size as it streams.
      // TODO(E3): use the transcode probe / Content-Length for an accurate total.
      const streamUrl = await playbackManager.getStreamUrl(task.itemId);
      if (!streamUrl) {
        throw new Error('No downloadable stream available for this item');
      }
      // S-data-23b (phlix-mobile-data-009, beginDownload base consumption):
      // the catalog leg that MINTED this URL now dials the effective
      // (hub-active) server, but the payload itself may arrive server-relative
      // or absolute. The awaited door is the ONE resolution law: an absolute
      // http(s) URL rides unchanged (its minting host signed it — the host
      // match data-009 demanded), a server-relative signed path is joined onto
      // the SAME effective root that served the detail call — under relay that
      // is the hub-proxy root, so the signature verifies against the host the
      // bytes are fetched from. A foreign scheme demotes loudly (door law) and
      // a refusal fails the task through the catch below.
      const downloadUrl = await absolutizeApiPathAsync(streamUrl);
      const localPath = this.getLocalPath(task.item, downloadUrl);
      // S-mnative-007 (finding mobile-native-007): claim the destination
      // under the single-writer law BEFORE the bridge call — a live row of
      // a DIFFERENT id already writing this path is superseded first, so
      // two started downloads can never share one destination (Android
      // supersedeRunning + REPLACE parity at the JS choke point; the Swift
      // mirror in startDownloadOnQueue additionally covers writers this
      // process never registered, e.g. a relaunch re-adoption).
      this.claimDestination(localPath, taskId);
      // S-data-02 (phlix-mobile-data-007): record the owned path the moment
      // the stream starts, not only at completion. handleNativeComplete's
      // own updateTaskLocalPath stays (it re-affirms the path the native
      // side published); this latch is what gives a mid-flight row — and
      // therefore every cancel/clear/partial-accounting path below the
      // finish line — a file to name. The row value is the contained
      // destination the native call is issued with, byte-identical.
      store.updateTaskLocalPath(taskId, localPath);
      store.updateTaskProgress(taskId, task.resumeOffset ?? 0, 0);

      // 5-arg shape (taskId, url, localPath, resumeOffset, totalBytesHint) —
      // identical across the TS interface and both native modules.
      PhlixDownloader.startDownload(taskId, downloadUrl, localPath, task.resumeOffset ?? 0, 0);
    } catch (err) {
      // MW-098's sibling on this surface (review mobile__casualgamer #1/#2):
      // the app's own throws above ("No downloadable stream available…") are
      // already user prose and ride through quarantine unchanged; axios junk
      // is replaced by the door's catalog/transport/fallback precedence.
      store.updateTaskStatus(taskId, 'failed', apiErrorMessage(err, 'The download could not be started — try again.'));
      this.activeDownloads.delete(taskId);
      // S-mnative-007: a start that never reached the bridge owns no
      // destination; retire any claim it made (inert when the throw
      // preceded the claim).
      this.releaseDestination(taskId);
      this.processQueue();
    }
  }

  /**
   * S-mnative-007 (finding mobile-native-007): the destination claim at the
   * ONE choke point every start on this device passes through. If another
   * LIVE row already holds this path, it is superseded before the fresh
   * start rides: cancelled at the bridge (the writer stops now), de-mapped
   * here, its localPath cleared (the bytes belong to the fresh writer — a
   * stale path on the settled row would let the delete lane unlink a live
   * file), then settled 'cancelled' through the store's terminal door. The
   * same-id re-issue case re-points its own claim; the double-start case
   * never reaches here (the activeDownloads guard above), and its NATIVE
   * mirror — cancelling a task this JS process never registered — is the
   * supersede leg of PhlixDownloader.swift startDownloadOnQueue.
   */
  private claimDestination(localPath: string, taskId: string): void {
    // A resume whose fresh URL derives a different honest name re-points
    // this task's own claim; the old path is no longer written by anyone.
    for (const [owned, holder] of this.activeDestinations) {
      if (holder === taskId && owned !== localPath) {
        this.activeDestinations.delete(owned);
      }
    }
    const holder = this.activeDestinations.get(localPath);
    if (holder && holder !== taskId) {
      const PhlixDownloader = getNativeDownloader();
      if (PhlixDownloader?.cancelDownload) {
        PhlixDownloader.cancelDownload(holder);
      }
      this.activeDownloads.delete(holder);
      this.resumeData.delete(holder);
      this.activeDestinations.delete(localPath);
      const store = useDownloadStore.getState();
      // Clear the path BEFORE the settle: 'cancelled' is terminal and a
      // terminal row's localPath is an unlink target (deleteDownload /
      // cancelDownload name it at the bridge).
      store.updateTaskLocalPath(holder, '');
      store.updateTaskStatus(holder, 'cancelled');
    }
    this.activeDestinations.set(localPath, taskId);
  }

  /**
   * S-mnative-007: retire a task's destination claim. Every settle path
   * (complete / error / pause / cancel / failure-before-start / supersede)
   * calls it; releasing an id that owns no path is inert, so a superseded
   * row's late native echo can never drop the fresh writer's claim — the
   * maps are keyed by holder id, and the fresh start already re-set the
   * path under its own id.
   */
  private releaseDestination(taskId: string): void {
    for (const [owned, holder] of this.activeDestinations) {
      if (holder === taskId) {
        this.activeDestinations.delete(owned);
      }
    }
  }

  // (MW-027 removed the `downloadSimulated` lane that once lived here: with
  // no native writer it could only ever fabricate completion. beginDownload
  // now refuses the work up front instead.)

  private getLocalPath(item: MediaItem, streamUrl: string): string {
    // BOTH wire-supplied parts are sanitized, not just the title: `item.id` is
    // server content, and an unsanitized id smuggles path separators
    // ('../../etc/x') or bare dots ('..') into the filename, escaping the
    // download directory (review M-MOBILE-30). Server ids are UUIDs, so the
    // class-preserving replace is a no-op on honest input.
    const safeId = item.id.replace(/[^a-z0-9]/gi, '_');
    const safeName = item.name.replace(/[^a-z0-9]/gi, '_');
    // S-native-21 (finding mobile-native-038): the extension comes from the
    // stream URL the bytes actually arrive on, never from a stamped-on
    // pretend; an unrecognized container keeps the name extensionless.
    const ext = honestContainerExtension(streamUrl);
    const filename = ext === null ? `${safeId}_${safeName}` : `${safeId}_${safeName}.${ext}`;
    // BOTH platforms consume the native-published `documentsPath` constant
    // (review mobile__crossfe M1). The Android arm used to return a hardcoded
    // a shared-storage Downloads path: at targetSdk 36, enforced
    // scoped storage forbids raw File creation in shared external storage
    // (no MANAGE_EXTERNAL_STORAGE is declared and the legacy
    // WRITE_EXTERNAL_STORAGE is a no-op at this target), while the native
    // module already exported its private `reactContext.filesDir` as
    // `documentsPath` — which the JS side simply ignored. The Kotlin side
    // writes exactly the path JS hands it, so the JS↔native contract is now
    // ONE constant on both platforms. Since MW-027 the module-absent build
    // fails in `beginDownload` before reaching here, so every destination
    // this returns is handed to a REGISTERED native writer; the `|| ''` tier
    // stays as the published-constant-not-present degrade.
    const docsPath = getNativeDownloader()?.documentsPath || '';
    return `${docsPath}/${filename}`;
  }

  handleNativeProgress(taskId: string, downloadedBytes: number, totalBytes: number): void {
    this.ensureStarted();
    const store = useDownloadStore.getState();
    store.updateTaskProgress(taskId, downloadedBytes, totalBytes);
    this.resumeData.set(taskId, { downloadedBytes });
    const updated = store.tasks[taskId];
    if (updated) {
      this.notifyListeners(updated);
    }
  }

  handleNativeComplete(taskId: string, localPath: string): void {
    this.ensureStarted();
    const store = useDownloadStore.getState();
    store.updateTaskLocalPath(taskId, localPath);
    store.updateTaskStatus(taskId, 'completed');
    // S-mnative-005 (finding mobile-native-005): the frame has SETTLED the
    // row, so ack it — both native modules queue every terminal frame until
    // this ack (replay-on-attach for the no-listener window), and on iOS the
    // ack is what prunes the retained destinations ledger anchor. Optional
    // call: a pre-ack build's module (or the Jest mock) simply has none.
    getNativeDownloader()?.acknowledgeTerminal?.(taskId);
    this.activeDownloads.delete(taskId);
    this.resumeData.delete(taskId);
    // S-mnative-007: the writer finished — its destination is no longer
    // being written. Keyed by holder id, so a superseded row's late frame
    // can never drop the fresh writer's claim.
    this.releaseDestination(taskId);
    const updated = store.tasks[taskId];
    if (updated) {
      this.notifyListeners(updated);
      // Review mobile__crossfe M3: the notification subsystem used to be
      // dead-wired (zero production call sites). Download completion is the
      // one user-visible event this app can emit locally; the settings gate
      // is what makes the enableNotifications toggle real (M-01 theater).
      if (useSettingsStore.getState().enableNotifications) {
        // M-MOBILE-72 (review mobile__casualgamer Minor 2): the ask now
        // happens HERE — the first moment a notification would matter —
        // instead of a cold-boot popup. After an earlier denial the OS does
        // not re-show a dialog; requestPermissions just re-reads status, so
        // this is never a nag.
        notificationService.requestPermissions().then((granted) => {
          if (!granted) {
            return;
          }
          notificationService.showLocalNotification({
            title: 'Download complete',
            message: `${updated.item.name} is ready for offline playback.`,
            type: 'download_complete',
            data: { itemId: updated.itemId },
          });
        }).catch(() => undefined);
      }
    }
    this.processQueue();
  }

  handleNativeError(taskId: string, error: string): void {
    this.ensureStarted();
    // MW-045: the user gets the mapped prose; the native/OS string stays
    // in the console for field diagnosis (it is never user-facing copy).
    // S-native-20 (finding mobile-native-037): "stays" means the URL-query
    // SCRUBBED string — a native error can embed the failing signed stream
    // URL, and its exp/sig credentials must not reach logcat. The
    // scheme+host+path remain, which is everything a field diagnosis needs.
    console.warn(
      `[DownloadService] native failure for ${taskId}: ${scrubSignedUrlQueries(error)}`,
    );
    const store = useDownloadStore.getState();
    store.updateTaskStatus(taskId, 'failed', describeDownloadFailure(error));
    // S-mnative-005: same ack law as the complete arm — the error frame
    // settles the row, so it leaves the native replay ledger now. An ack
    // for a row the store's terminal door refused is harmless: the frame
    // was already processed either way (this is its second delivery).
    getNativeDownloader()?.acknowledgeTerminal?.(taskId);
    this.activeDownloads.delete(taskId);
    // S-mnative-007: a failed writer owns no live destination.
    this.releaseDestination(taskId);
    this.processQueue();
  }

  handleNativePaused(taskId: string, downloadedBytes: number): void {
    this.ensureStarted();
    const store = useDownloadStore.getState();
    this.resumeData.set(taskId, { downloadedBytes });
    store.updateTaskStatus(taskId, 'paused');
    this.activeDownloads.delete(taskId);
    // S-mnative-007: paused is not writing; the resume re-claims.
    this.releaseDestination(taskId);
    this.processQueue();
  }

  private notifyListeners(task: DownloadTask): void {
    this.listeners.forEach((cb) => cb(task));
  }
}

// The tail instantiation is now CHEAP: with the constructor gone, `new
// DownloadService()` sets field defaults only — the restore read, the native
// event subscriptions and the wifi-gate watchers all wait for ensureStarted()
// (App's mount effect or first public use). S-native-22 / finding
// phlix-mobile-native-024.
export const downloadService = new DownloadService();
export default downloadService;
