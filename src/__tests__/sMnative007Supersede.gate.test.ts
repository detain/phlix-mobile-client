/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative007Supersede.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-007 (finding mobile-native-007): iOS start supersede + awaited
// boot reconcile + the single-writer interleave proof.
//
// The defect: PhlixDownloader.swift's startDownloadOnQueue registered a
// fresh task over an existing `tasks[taskId]` entry WITHOUT cancelling the
// incumbent — the old entry was simply overwritten, orphaning a live
// URLSessionDownloadTask on the SAME destination (two writers, last move
// wins, two terminal frames for one row). Android never had this hole: its
// facade marks the prior occupant (PhlixDownloadRegistry.supersedeRunning)
// and re-enqueues under ExistingWorkPolicy.REPLACE before registering the
// fresh drive. The realistic iOS interleave is the background relaunch:
// rebuildTaskMaps re-adopts the still-streaming Foundation task into `tasks`
// while JS's boot reconcile re-queues the same row and the settle-pump
// re-issues it — startDownloadOnQueue then registers a second task on the
// same destination behind the adopted one.
//
// The fix, three layers, pinned here:
//   (1) iOS same-id supersede — startDownloadOnQueue cancels + de-maps the
//       incumbent BEFORE the fresh task registers, and blacklists its
//       identifier so its late delegate callbacks stay silent (the
//       Android identity-keyed silent-exit parity);
//   (2) iOS destination-keyed supersede — a DIFFERENT id's live task
//       writing the same path is cancelled, its ledger anchor pruned, and
//       its row settled honestly via emitTerminal(kError) (unlike the
//       same-id leg, whose JS row the fresh drive continues);
//   (3) the JS choke point — DownloadService keeps an activeDestinations
//       map (path -> live id) and beginDownload claims the destination
//       before the bridge call, superseding any other live holder
//       (native cancel, claim release, localPath clear, 'cancelled'
//       settle); every settle path (complete/error/pause/cancel/failure-
//       before-start) releases the claim keyed by HOLDER ID, so a
//       superseded row's late frame can never drop the fresh writer's
//       claim. Plus the awaited reconcile: ensureStarted now stores the
//       loadPersistedTasks({requeueZombies:true}) settle chain in a field
//       exposed as bootReconciled() — the zombie pump already ran only
//       after the reconcile (the S-data-01 latch), but the chain was
//       unobservable; now it is awaitable, and leg (5) proves the pump
//       provably waits on it with the boot window pinned OPEN.
//   Interleaving proof (4): two rows whose server ids sanitize to the SAME
//   filename ('x-1' and 'x_1' → 'x_1_…'; the store dedupes by itemId, not
//   by the sanitized name) can never share one live writer — the second
//   start supersedes the first at the bridge, and a late terminal frame
//   for the superseded row does not un-claim the fresh writer.
//
// Swift has no CI-executable harness in this venue (the UNTESTED-in-CI
// disclosure the file header carries), so legs (1)-(2) ride as source-shape
// pins in the fail-loud slice-helper idiom; codeLines() strips comments so
// prose can never satisfy a pin. Leg (3)'s JS half is BEHAVIORAL (the
// interleave test), with a source-shape pin for the Swift/JS mirror anchors.

import fs from 'fs';
import * as path from 'path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MediaItem } from '../types/media';
import { useDownloadStore, isTerminalDownloadStatus, type DownloadTask } from '../store/downloadStore';

const mockGetStreamUrl = jest.fn();
jest.mock('../api/PlaybackManager', () => ({
  playbackManager: {
    getStreamUrl: (id: string) => mockGetStreamUrl(id),
  },
}));

const SWIFT = path.join(
  __dirname, '..', '..', 'ios', 'LocalPods', 'PhlixPlayer', 'PhlixDownloader.swift',
);
const SERVICE_TS = path.join(__dirname, '..', 'services', 'DownloadService.ts');

function read(label: string, file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-mnative-007 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
    );
  }
}

/** Body slice between two anchors; fails loud if either anchor is absent. */
function slice(src: string, from: string, to: string, _label: string): string {
  const start = src.indexOf(from);
  expect(start).toBeGreaterThan(-1);
  const end = src.indexOf(to, start + from.length);
  expect(end).toBeGreaterThan(start);
  return src.slice(start, end);
}

/** Strip whole-line comments so prose never satisfies a code-shape pin. */
function codeLines(body: string): string {
  return body
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//') && !l.trimStart().startsWith('*'))
    .join('\n');
}

// ── JS behavioral harness (mirrors DownloadService.test.ts's loadService) ──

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
  service: typeof import('../services/DownloadService').downloadService;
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

  let serviceMod!: typeof import('../services/DownloadService');
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({
      Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios },
      NativeModules: { PhlixDownloader: native ?? undefined },
      NativeEventEmitter: jest.fn().mockImplementation(() => emitter),
    }));
    jest.doMock('../store/downloadStore', () => ({
      useDownloadStore,
      isTerminalDownloadStatus,
    }));
    serviceMod = require('../services/DownloadService');
  });

  return { service: serviceMod.downloadService, native };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function resetStore(): void {
  useDownloadStore.setState({
    tasks: {},
    isLoading: false,
    error: null,
    totalStorageUsed: 0,
  });
}

describe('PhlixDownloader.swift — start supersede legs (S-mnative-007 legs 1-2)', () => {
  const code = () => codeLines(read('PhlixDownloader.swift', SWIFT));

  it('(1a) a same-id re-issue cancels + de-maps the incumbent BEFORE the fresh task registers', () => {
    const start = slice(code(), 'private func startDownloadOnQueue(', '@objc(pauseDownload:)', 'startDownloadOnQueue');
    const arm = start.indexOf('if let prior = tasks[taskId] {');
    expect(arm).toBeGreaterThan(-1);
    // Blacklist first (its callbacks die), then map surgery, then cancel.
    expect(start).toContain('supersededIdentifiers.insert(prior.taskIdentifier)');
    expect(start).toContain('identifierToTaskId[prior.taskIdentifier] = nil');
    expect(start).toContain('tasks[taskId] = nil');
    expect(start).toContain('prior.cancel()');
    // THE ordering law: the whole supersede leg precedes the fresh
    // registration — a supersede after `tasks[taskId] = task` would cancel
    // the NEW task instead of the incumbent.
    const register = start.indexOf('tasks[taskId] = task');
    expect(register).toBeGreaterThan(start.indexOf('prior.cancel()'));
    // The refusal legs (containment, scheme) precede the supersede: a
    // refused start never kills a healthy incumbent.
    expect(start.indexOf('guard containedDestination(localPath) != nil')).toBeLessThan(arm);
    expect(start.indexOf('guard let parsed = URL(string: url), isHTTPURL(parsed)')).toBeLessThan(arm);
  });

  it('(1b) the destination-keyed leg settles the other row honestly: cancel, anchor prune + persist, kError terminal frame', () => {
    const start = slice(code(), 'private func startDownloadOnQueue(', '@objc(pauseDownload:)', 'startDownloadOnQueue');
    // Syntax law (r1 cure): the for-where conditions are joined with `&&`.
    // The comma form is NOT valid Swift — `swiftc -parse` fails the file
    // with "expected '{' to start the body of for-each loop", which breaks
    // the pod build and the xcodebuild CI legs. This pin is source-shape
    // only and cannot validate Swift syntax in this venue, so it must move
    // with the syntax — do not re-introduce the comma form.
    const loop = start.indexOf('for (otherId, otherTask) in tasks where otherId != taskId && destinations[otherId] == localPath {');
    expect(loop).toBeGreaterThan(-1);
    expect(start).toContain('supersededIdentifiers.insert(otherTask.taskIdentifier)');
    expect(start).toContain('identifierToTaskId[otherTask.taskIdentifier] = nil');
    expect(start).toContain('tasks[otherId] = nil');
    // Unlike the same-id leg, the colliding row's JS twin must settle: the
    // ledger anchor dies BEFORE the terminal frame (no resurrection on a
    // later relaunch), and the frame rides the durable emitTerminal lane.
    const anchorPrune = start.indexOf('destinations[otherId] = nil', loop);
    const persist = start.indexOf('persistDestinations()', anchorPrune);
    const errFrame = start.indexOf('Download superseded: another download now writes this file', persist);
    expect(anchorPrune).toBeGreaterThan(loop);
    expect(persist).toBeGreaterThan(anchorPrune);
    expect(errFrame).toBeGreaterThan(persist);
    expect(start.slice(persist, errFrame)).toContain('emitTerminal(PhlixDownloader.kError');
    expect(start).toContain('otherTask.cancel()');
    // Same ordering law: both supersede arms precede the fresh registration.
    expect(errFrame).toBeLessThan(start.indexOf('tasks[taskId] = task'));
    // The same-id arm runs before the destination arm (an incumbent under
    // the SAME id must not be mistaken for a foreign collision).
    expect(start.indexOf('if let prior = tasks[taskId]')).toBeLessThan(loop);
  });

  it('(2) the blacklist is a Set<Int> owned by sessionQueue and inserted at exactly the two supersede arms', () => {
    const s = code();
    expect(s).toContain('private var supersededIdentifiers: Set<Int> = []');
    expect((s.match(/supersededIdentifiers\.insert\(/g) ?? []).length).toBe(2);
  });

  it('(3) superseded generations stay silent in all three delegate arms; the terminal arms retire the entry, didWriteData only checks', () => {
    const s = code();
    // didWriteData: CHECK (not consume) before resolving — resolveTaskId
    // would backfill the reverse map for the dead identifier.
    const write = slice(s, 'didWriteData bytesWritten: Int64', 'didFinishDownloadingTo location: URL', 'didWriteData');
    const writeCheck = write.indexOf('if supersededIdentifiers.contains(downloadTask.taskIdentifier) { return }');
    expect(writeCheck).toBeGreaterThan(-1);
    expect(write.indexOf('resolveTaskId(for: downloadTask)')).toBeGreaterThan(writeCheck);
    expect(write).not.toContain('supersededIdentifiers.remove');
    // didFinish: retire + return BEFORE any resolution or move — the
    // superseded temp file must never land on the destination.
    const finish = slice(s, 'didFinishDownloadingTo location: URL', 'didCompleteWithError error: Error?', 'didFinish');
    const retire1 = finish.indexOf('supersededIdentifiers.remove(downloadTask.taskIdentifier)');
    expect(retire1).toBeGreaterThan(-1);
    expect(finish.indexOf('moveItem')).toBeGreaterThan(retire1);
    expect(finish.indexOf('let resolvedTaskId =')).toBeGreaterThan(
      finish.indexOf('if supersededIdentifiers.contains(downloadTask.taskIdentifier) {'),
    );
    // didCompleteWithError: the nil-error SUCCESS early-exit stays FIRST
    // (S-native-10b law untouched), then the retire, then the resolve.
    const done = slice(s, 'didCompleteWithError error: Error?', 'private func ledgerURL()', 'didComplete');
    expect(done.indexOf('guard let error = error else { return }')).toBeLessThan(
      done.indexOf('if supersededIdentifiers.contains(task.taskIdentifier) {'),
    );
    const retire2 = done.indexOf('supersededIdentifiers.remove(task.taskIdentifier)');
    expect(retire2).toBeGreaterThan(-1);
    expect(done.indexOf('guard let taskId = resolveTaskId(for: task)')).toBeGreaterThan(retire2);
    // Exactly two removes file-wide (the two terminal arms).
    expect((s.match(/supersededIdentifiers\.remove\(/g) ?? []).length).toBe(2);
  });
});

describe('DownloadService.ts — the JS single-writer choke point (S-mnative-007 legs 4-5)', () => {
  const DOWNLOADS_KEY = 'phlix_downloads_v2';

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.resetModules();
    await AsyncStorage.clear();
    resetStore();
    mockGetStreamUrl.mockReset();
  });

  it('(4) interleave proof: two live writers can never share one destination', async () => {
    // 'x-1', 'x_1' and 'x.1' are three DISTINCT itemIds that sanitize to the
    // same filename stem ('x_1') — the store dedupes by itemId only, so all
    // three rows exist and all three derive ONE path. Without the claim,
    // every started pair would be two native writers on one file.
    mockGetStreamUrl.mockImplementation((id: string) => Promise.resolve(`https://signed/${id}.mp4`));
    const { service, native } = loadService({ withNative: true });

    const idA = await service.startDownload(makeItem({ id: 'x-1', name: 'One' }));
    await flush();
    expect(useDownloadStore.getState().tasks[idA].status).toBe('downloading');

    const idB = await service.startDownload(makeItem({ id: 'x_1', name: 'One' }));
    await flush();

    const destA = String(native!.startDownload.mock.calls[0][2]);
    const destB = String(native!.startDownload.mock.calls[1][2]);
    expect(destB).toBe(destA); // the collision is REAL: one path, two rows
    // The fresh start superseded the incumbent at the bridge...
    expect(native!.cancelDownload).toHaveBeenCalledWith(idA);
    // ...and the old row settled cancelled with its path cleared (a
    // terminal row's localPath is an unlink target — the bytes now belong
    // to the fresh writer).
    const rowA = useDownloadStore.getState().tasks[idA];
    expect(rowA.status).toBe('cancelled');
    expect(rowA.localPath).toBe('');
    expect(useDownloadStore.getState().tasks[idB].status).toBe('downloading');
    // At no point were two rows 'downloading' on the shared path.
    const downloading = Object.values(useDownloadStore.getState().tasks).filter((t) => t.status === 'downloading');
    expect(downloading.map((t) => t.id)).toEqual([idB]);

    // A superseded row's late terminal frame must NOT drop the fresh
    // writer's claim (release is keyed by holder id): feed the delayed
    // error for idA, then start a THIRD row on the same path — it must
    // supersede idB, proving idB still holds the claim.
    service.handleNativeError(idA, 'HTTP 500');
    expect(useDownloadStore.getState().tasks[idA].status).toBe('cancelled'); // terminal door refused the rewrite

    const idC = await service.startDownload(makeItem({ id: 'x.1', name: 'One' }));
    await flush();
    expect(native!.cancelDownload).toHaveBeenCalledWith(idB);
    expect(useDownloadStore.getState().tasks[idB].status).toBe('cancelled');
    expect(useDownloadStore.getState().tasks[idC].status).toBe('downloading');
    // Exactly the two supersede cancels — no writer was left un-stopped.
    expect(native!.cancelDownload).toHaveBeenCalledTimes(2);
  });

  it('(5) the zombie pump awaits the boot reconcile: no native start while the reconcile is in flight, and bootReconciled() resolves after the settle-pump', async () => {
    mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
    const zombie: DownloadTask = {
      id: 'z1', itemId: 'item-z1', item: makeItem({ id: 'item-z1' }),
      status: 'downloading', progress: 0.4,
      downloadedBytes: 4096, totalBytes: 10000, resumeOffset: 4096,
      localPath: '', quality: 'original', createdAt: 1,
    };
    await AsyncStorage.setItem(DOWNLOADS_KEY, JSON.stringify({ z1: zombie }));

    // Pin the boot window OPEN (the S-data-01 MAJOR-1 technique): the disk
    // read is gated, so the reconcile is PROVABLY still in flight when the
    // assertions below run.
    const originalGetItem = AsyncStorage.getItem;
    const diskAtBoot = (await AsyncStorage.getItem(DOWNLOADS_KEY)) as string;
    let releaseDisk!: () => void;
    const diskGate = new Promise<void>((resolve) => {
      releaseDisk = resolve;
    });
    AsyncStorage.getItem = ((key: string) =>
      key === DOWNLOADS_KEY
        ? diskGate.then(() => diskAtBoot)
        : originalGetItem.call(AsyncStorage, key)) as typeof AsyncStorage.getItem;

    try {
      const { service, native } = loadService({ withNative: true });
      const reconciled = service.bootReconciled();
      await flush();
      // Reconcile in flight: the zombie row is NOT yet re-driven — the pump
      // waits on it (store-blind starts are the condemned shape).
      expect(native!.startDownload).not.toHaveBeenCalled();

      releaseDisk();
      await reconciled;
      await flush();
      // The awaited chain settles AFTER the reconcile AND its settle-pump:
      // the zombie is re-issued with its saved resumeOffset.
      expect(native!.startDownload).toHaveBeenCalledTimes(1);
      expect(native!.startDownload.mock.calls[0][0]).toBe('z1');
      expect(native!.startDownload.mock.calls[0][3]).toBe(4096);
      expect(useDownloadStore.getState().tasks.z1.status).toBe('downloading');
    } finally {
      AsyncStorage.getItem = originalGetItem;
      releaseDisk();
      await flush();
    }
  });

  it('(6) permanent law pin — the claim/release choke point is wired at every settle path (source shape)', () => {
    const s = codeLines(read('DownloadService.ts', SERVICE_TS));
    expect(s).toContain('private activeDestinations: Map<string, string> = new Map();');
    // Claim BEFORE the bridge call, not after.
    const claim = s.indexOf('this.claimDestination(localPath, taskId);');
    const bridge = s.indexOf('PhlixDownloader.startDownload(taskId, downloadUrl, localPath');
    expect(claim).toBeGreaterThan(-1);
    expect(bridge).toBeGreaterThan(claim);
    // Release at every settle path: complete, error, paused, cancel,
    // pause, and the failure-before-start catch — five call sites plus the
    // two helper definitions.
    expect((s.match(/this\.releaseDestination\(/g) ?? []).length).toBeGreaterThanOrEqual(6);
    // The awaited reconcile handle exists and rides the SAME settle chain
    // the pump fires from (assignment of loadPersistedTasks to the field).
    expect(s).toContain('this.bootReconcilePromise = useDownloadStore');
    expect(s).toContain('bootReconciled(): Promise<void>');
    // The superseded row's path is cleared BEFORE the terminal settle — the
    // order that keeps the delete lane from unlinking the fresh writer's
    // bytes.
    const claimBody = slice(s, 'private claimDestination(', 'private releaseDestination(', 'claimDestination');
    const pathClear = claimBody.indexOf("store.updateTaskLocalPath(holder, '');");
    const settle = claimBody.indexOf("store.updateTaskStatus(holder, 'cancelled');");
    expect(pathClear).toBeGreaterThan(-1);
    expect(settle).toBeGreaterThan(pathClear);
    // Mirror anchor on the native side (the Swift legs are pinned above).
    const swift = codeLines(read('PhlixDownloader.swift', SWIFT));
    expect(swift).toContain('supersededIdentifiers');
  });
});
