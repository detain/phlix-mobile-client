/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/__tests__/DownloadService.test.ts
// Gate category [S-mui-016 / finding mobile-ui-018]: the source-read legs in
// this suite are STRUCTURAL conduit + absence-census pins (wiring and
// attribute laws a mock tree cannot convict); the behavioral laws are driven
// directly by the rest of the file.

import fs from 'fs';
import path from 'path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules as GlobalNativeModules } from 'react-native';
import { MediaItem } from '../../types/media';
import { useDownloadStore, isTerminalDownloadStatus, type DownloadTask, type DownloadStatus } from '../../store/downloadStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
// S-native-20 (finding mobile-native-037): the scrub helper is a pure module
// export; importing it top-level is the proven pattern from the sibling
// DownloadService.failureCopy.test.ts.
// S-native-21 (finding mobile-native-038): the extension-derivation helper is
// pure for the same reason and rides the same import.
import { scrubSignedUrlQueries, honestContainerExtension } from '../DownloadService';

// ── playbackManager mock (E2 signed stream URL resolver) ───────────────────────
const mockGetStreamUrl = jest.fn();
jest.mock('../../api/PlaybackManager', () => ({
  playbackManager: {
    getStreamUrl: (id: string) => mockGetStreamUrl(id),
  },
}));

// Flush pending micro + macro tasks so the async beginDownload chain settles.
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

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

// Native module shapes captured per test so we can flip presence/absence.
interface NativeDownloaderMock {
  startDownload: jest.Mock;
  pauseDownload: jest.Mock;
  resumeDownload: jest.Mock;
  cancelDownload: jest.Mock;
  deleteFile: jest.Mock;
  // S-mnative-005 (finding mobile-native-005): the terminal-frame ack and
  // the boot-reconcile probe ride the same bridge surface.
  acknowledgeTerminal: jest.Mock;
  fileExists: jest.Mock;
  documentsPath: string;
}

interface EmitterMock {
  addListener: jest.Mock;
  listeners: Record<string, (payload: unknown) => void>;
}

/**
 * Load a FRESH copy of DownloadService (and its module graph) with react-native
 * mocked so we control whether NativeModules.PhlixDownloader exists and capture
 * the NativeEventEmitter listener registrations. Returns the service singleton.
 */
function loadService(opts: { withNative: boolean }): {
  service: typeof import('../DownloadService').downloadService;
  native: NativeDownloaderMock | null;
  emitter: EmitterMock;
  showNotification: jest.Mock;
  client: typeof import('../../api/client');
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

  const emitter: EmitterMock = {
    listeners: {},
    addListener: jest.fn((name: string, cb: (payload: unknown) => void) => {
      emitter.listeners[name] = cb;
      return { remove: jest.fn() };
    }),
  };

  // S-mdata-018 (finding phlix-mobile-data-005): the unlink moved from the
  // service into the STORE's confirmation gate, and the store module is the
  // REAL one passed through the isolate seam below — so it reads
  // NativeModules off the un-isolated react-native, not off this file's
  // mock. Publish the same object there so `native.deleteFile` stays the one
  // bridge both lanes call (and so the assertions below mean what they say).
  if (native) {
    (GlobalNativeModules as Record<string, unknown>).PhlixDownloader = native;
  } else {
    delete (GlobalNativeModules as Record<string, unknown>).PhlixDownloader;
  }

  let serviceMod!: typeof import('../DownloadService');
  let clientMod!: typeof import('../../api/client');
  const showNotification = jest.fn();
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({
      Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android },
      NativeModules: { PhlixDownloader: native ?? undefined },
      NativeEventEmitter: jest.fn().mockImplementation(() => emitter),
    }));
    // S-data-23b: require the api client FIRST inside this isolate so the
    // isolated DownloadService binds to THIS copy — the caller installs the
    // hub relay authority on it and the awaited door sees the same module
    // state the beginDownload lane actually resolves through.
    clientMod = require('../../api/client');
    // Keep the isolated DownloadService bound to the SAME store singleton the
    // test inspects (isolateModules would otherwise give it a fresh store copy).
    // S-data-01: the service module also imports the terminal-status helper
    // from the store — pass the REAL binding through the same seam so the
    // isolated copy sees exactly what every other consumer sees.
    jest.doMock('../../store/downloadStore', () => ({
      useDownloadStore,
      isTerminalDownloadStatus,
    }));
    // Same law for the settings singleton: the notification gate must read the
    // store instance the test mutates, not a fresh isolated copy.
    jest.doMock('../../stores/useSettingsStore', () => ({ useSettingsStore }));
    // Capture the completion-notification seam (review mobile__crossfe M3):
    // the wiring under test is the CALL SITE firing; NotificationService's own
    // notifee surface is pinned in NotificationService.test.ts.
    jest.doMock('../NotificationService', () => ({
      notificationService: {
        showLocalNotification: showNotification,
        // M-MOBILE-72 (review mobile__casualgamer Minor 2): the permission
        // ask moved off app boot to the first download completion — the call
        // site now confirms before firing. Grant=true keeps every
        // showLocalNotification assertion below meaningful.
        requestPermissions: jest.fn().mockResolvedValue(true),
      },
    }));
    serviceMod = require('../DownloadService');
  });

  return {
    service: serviceMod.downloadService,
    native,
    emitter,
    showNotification,
    client: clientMod,
  };
}

function resetStore(): void {
  useDownloadStore.setState({
    tasks: {},
    isLoading: false,
    error: null,
    totalStorageUsed: 0,
  });
}

describe('DownloadService', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    jest.resetModules();
    // S-mdata-018: loadService publishes its native mock on the real
    // NativeModules for the store's unlink gate — start every case clean so
    // a stale bridge can never leak into the next one.
    delete (GlobalNativeModules as Record<string, unknown>).PhlixDownloader;
    await AsyncStorage.clear();
    resetStore();
    mockGetStreamUrl.mockReset();
  });

  describe('startDownload + queue', () => {
    it('enqueues a download and reflects it in the store', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      const task = useDownloadStore.getState().tasks[taskId];
      expect(task).toBeDefined();
      expect(task.itemId).toBe('item-1');
    });

    it('reuses the existing task id for an in-progress item', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service } = loadService({ withNative: true });
      const item = makeItem({ id: 'item-1' });
      const id1 = await service.startDownload(item);
      const id2 = await service.startDownload(item);
      expect(id1).toBe(id2);
    });

    it('respects MAX_CONCURRENT=2 (third stays queued)', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service } = loadService({ withNative: true });
      await service.startDownload(makeItem({ id: 'a' }));
      await service.startDownload(makeItem({ id: 'b' }));
      await service.startDownload(makeItem({ id: 'c' }));
      // let the async beginDownload chains settle
      await flush();

      const tasks = Object.values(useDownloadStore.getState().tasks);
      const downloading = tasks.filter((t) => t.status === 'downloading');
      const queued = tasks.filter((t) => t.status === 'queued');
      expect(downloading.length).toBe(2);
      expect(queued.length).toBe(1);
    });
  });

  describe('beginDownload', () => {
    it('resolves the signed URL then calls native startDownload (5-arg shape)', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      expect(mockGetStreamUrl).toHaveBeenCalledWith('item-1');
      expect(native!.startDownload).toHaveBeenCalledTimes(1);
      const args = native!.startDownload.mock.calls[0];
      expect(args.length).toBe(5);
      expect(args[1]).toBe('https://signed/stream.mp4'); // url
      expect(typeof args[0]).toBe('string'); // taskId
    });

    it('sanitizes BOTH the id and the name out of the destination filename (M-MOBILE-30)', async () => {
      // `item.id` is server content too: the old code only sanitized the
      // title, letting '../../etc/passwd'-shaped ids escape the download
      // directory via the filename.
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      await service.startDownload(makeItem({ id: '../../etc/passwd', name: 'Bad/../Name' }));
      await flush();

      expect(native!.startDownload).toHaveBeenCalledTimes(1);
      const destination = String(native!.startDownload.mock.calls[0][2]);
      expect(destination.endsWith('______etc_passwd_Bad____Name.mp4')).toBe(true);
      expect(destination).not.toMatch(/\.\./);
    });

    // MW-027 (review mobile__crossfe #14): this pin used to ENCODE the bug —
    // with the native module absent the service ran a simulator that faked
    // progress to 100% and marked the task 'completed' with a getLocalPath()
    // for a file NEVER WRITTEN: a phantom-complete offline promise. A build
    // without PhlixDownloader cannot produce a playable file, so the task now
    // FAILS LOUDLY with the named missing-module reason — and fails BEFORE
    // the stream-URL dial, which was wasted network for an impossible work.
    it('native module absent: fails loudly with the named missing-module error (MW-027)', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: false });
      expect(native).toBeNull();
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      const task = useDownloadStore.getState().tasks[taskId];
      expect(task.status).toBe('failed');
      expect(task.error).toMatch(/PhlixDownloader native module is not registered/);
      expect(mockGetStreamUrl).not.toHaveBeenCalled();
    });

    it('marks the task failed when no stream URL is available', async () => {
      mockGetStreamUrl.mockResolvedValue(undefined);
      const { service } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('failed');
    });

    // Review mobile__crossfe M1: the Android arm used to hand the native
    // module a hardcoded /storage/emulated/0/Download/Phlix/ path — raw File
    // creation there is forbidden by enforced scoped storage at targetSdk 36,
    // while the module's OWN exported private-dir constant (reactContext
    // .filesDir as `documentsPath`) was simply ignored. This harness loads
    // the service under Platform.OS === 'android', so the test asserts the
    // real Android lane of the unified law: native-published constant, both
    // platforms.
    it('Android destination derives from the native-published private dir', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      await service.startDownload(makeItem({ id: 'item-1', name: 'Ep One' }));
      await flush();

      const destination = String(native!.startDownload.mock.calls[0][2]);
      expect(destination).toBe('/Documents/item_1_Ep_One.mp4');
      expect(destination).not.toMatch(/\/storage\//);
    });

    it('the scoped-storage-forbidden literal stays OUT of the service (permanent law pin)', () => {
      // fs-read gate precedent: versionSync.test.ts / routeManifest.gate.test.ts.
      const src = fs.readFileSync(
        path.resolve(__dirname, '../DownloadService.ts'),
        'utf8'
      );
      expect(src).not.toContain('/storage/emulated/0');
    });
  });

  describe('native event handlers', () => {
    it('handleNativeProgress updates store progress', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      service.handleNativeProgress(taskId, 50, 100);
      const task = useDownloadStore.getState().tasks[taskId];
      expect(task.downloadedBytes).toBe(50);
      expect(task.totalBytes).toBe(100);
      expect(task.progress).toBe(0.5);
    });

    it('handleNativeComplete marks completed with local path', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      service.handleNativeComplete(taskId, '/Documents/item-1.mp4');
      const task = useDownloadStore.getState().tasks[taskId];
      expect(task.status).toBe('completed');
      expect(task.localPath).toBe('/Documents/item-1.mp4');
    });

    // S-mnative-005 (finding mobile-native-005): a terminal frame that has
    // settled the store row must ACK itself — both native modules queue every
    // complete/error frame until this ack (replay-on-attach closes the
    // no-listener drop window; on iOS the ack is what prunes the retained
    // destinations ledger anchor).
    it('handleNativeComplete acks the terminal frame after the row settles', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      service.handleNativeComplete(taskId, '/Documents/item-1.mp4');
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('completed');
      expect(native?.acknowledgeTerminal).toHaveBeenCalledWith(taskId);
    });

    it('handleNativeError acks the terminal frame after the row settles', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      service.handleNativeError(taskId, 'HTTP 503');
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('failed');
      expect(native?.acknowledgeTerminal).toHaveBeenCalledWith(taskId);
    });

    it('a module without the ack method (pre-ack build) never crashes the settle', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();
      // Optional-call law: strip the method the way an OLD registered module
      // presents it — the settle must still complete, silently.
      const NativeModules = require('react-native').NativeModules;
      delete (NativeModules.PhlixDownloader as { acknowledgeTerminal?: unknown }).acknowledgeTerminal;
      service.handleNativeComplete(taskId, '/Documents/item-1.mp4');
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('completed');
    });

    // Review mobile__crossfe M3: the completion lane must reach the user.
    // handleNativeComplete is the one real production call site of the whole
    // NotificationService subsystem; the enableNotifications gate is what
    // makes the Settings toggle honest (the M-01 theater family).
    it('fires a completion notification through the service when the setting is ON', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      useSettingsStore.setState({ enableNotifications: true });
      const { service, showNotification } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      service.handleNativeComplete(taskId, '/Documents/item-1.mp4');
      // M-MOBILE-72: the notification now rides the permission confirmation
      // (promise chain) — one flush before asserting the call.
      await flush();
      expect(showNotification).toHaveBeenCalledWith({
        title: 'Download complete',
        message: 'Test Movie is ready for offline playback.',
        type: 'download_complete',
        data: { itemId: 'item-1' },
      });
    });

    it('stays silent when enableNotifications is OFF, and still completes the task', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      useSettingsStore.setState({ enableNotifications: false });
      const { service, showNotification } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      service.handleNativeComplete(taskId, '/Documents/item-1.mp4');
      expect(showNotification).not.toHaveBeenCalled();
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('completed');
      useSettingsStore.setState({ enableNotifications: true });
    });

    it('handleNativeError marks failed with message', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      // MW-045 (review mobile__casualgamer #2): the store now holds ACTIONABLE
      // prose, not the raw native string — 'Network down' is transport-class
      // and maps to the connectivity copy (table pinned in
      // DownloadService.failureCopy.test.ts). This pin used to enshrine the
      // raw echo; the law inverted with the fix.
      service.handleNativeError(taskId, 'Network down');
      const task = useDownloadStore.getState().tasks[taskId];
      expect(task.status).toBe('failed');
      expect(task.error).toBe('Your connection was interrupted — check the network and try again.');
    });

    it('handleNativePaused marks paused', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      service.handleNativePaused(taskId, 42);
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('paused');
    });
  });

  describe('native event-emitter subscription', () => {
    it('subscribes to all 5 event names when the module is present', () => {
      // S-native-22 (finding phlix-mobile-native-024): subscription moved from
      // import time to ensureStarted() — arm the service, then read the
      // registrations. The lazy half of this law is pinned separately in the
      // 'lazy boot law' block below.
      // S-mnative-005 (finding mobile-native-005): the roster grew the
      // constraint channel (PhlixDownloadConstraint) — the Android
      // foreground-promotion failure made observable to JS.
      const { service, emitter } = loadService({ withNative: true });
      service.ensureStarted();
      const names = emitter.addListener.mock.calls.map((c) => c[0]);
      expect(names).toEqual(
        expect.arrayContaining([
          'PhlixDownloadProgress',
          'PhlixDownloadComplete',
          'PhlixDownloadError',
          'PhlixDownloadPaused',
          'PhlixDownloadConstraint',
        ]),
      );
    });

    it('routes emitted events to the matching handlers', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, emitter } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      // Simulate a native progress event arriving over the emitter.
      emitter.listeners.PhlixDownloadProgress({ taskId, downloadedBytes: 30, totalBytes: 60 });
      expect(useDownloadStore.getState().tasks[taskId].progress).toBe(0.5);

      // Simulate completion.
      emitter.listeners.PhlixDownloadComplete({ taskId, localPath: '/Documents/x.mp4' });
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('completed');
    });

    it('routes a constraint frame to the store slot (S-mnative-005 RN-003 facet)', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, emitter } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      // The Android worker's failed foreground promotion rides this frame;
      // the JS lane must mark the task observably — the finding's harm was
      // a silent swallow. No status change, no queue pump: advisory.
      emitter.listeners.PhlixDownloadConstraint({
        taskId,
        constraint: 'foreground_promotion_failed',
        detail: 'Background foreground-service start not allowed',
      });
      const task = useDownloadStore.getState().tasks[taskId];
      expect(task.constraint).toBe('foreground_promotion_failed');
      expect(task.status).toBe('downloading');
    });

    it('does not subscribe (no crash) when the module is absent', () => {
      // S-native-22: ensureStarted() is now the arm point — exercised here so
      // the pin tests the GUARD in initNativeEvents (absent module), not just
      // the absence of any call at all.
      const { service, emitter } = loadService({ withNative: false });
      service.ensureStarted();
      expect(emitter.addListener).not.toHaveBeenCalled();
    });

    it('both downloader native modules gate EVENT_* emits behind listener state (permanent law pin)', () => {
      // fs-read gate precedent: the scrub pin in the S-native-20 describe
      // below. The native lanes have no CI-compiled unit harness in this
      // venue, so the Android listener gating (phlix-mobile-native-031) is
      // pinned by source text: re-inlining an emit past the guard, dropping
      // the listenerCount check, or reverting addListener/removeListeners to
      // no-ops must redden jest, not just a one-time manual grep.
      // S-native-13: the counter and the gated emit moved with the engine
      // into PhlixDownloadRegistry (the module now delegates its hooks
      // there); read the pair in facade→registry order so the ordering
      // pins below still anchor on the module's override sites.
      const kotlin =
        fs.readFileSync(
          path.resolve(
            __dirname,
            '../../../android/app/src/main/java/com/phlixmobile/download/PhlixDownloaderModule.kt'
          ),
          'utf8'
        ) +
        '\n' +
        fs.readFileSync(
          path.resolve(
            __dirname,
            '../../../android/app/src/main/java/com/phlixmobile/download/PhlixDownloadRegistry.kt'
          ),
          'utf8'
        );
      // The gate counter exists...
      expect(kotlin).toContain('private val listenerCount = AtomicInteger(0)');
      // ...every emit path checks it BEFORE touching the JS emitter...
      const guard = kotlin.indexOf('if (listenerCount.get() <= 0)');
      const jsTouch = kotlin.indexOf('getJSModule(DeviceEventManagerModule');
      expect(guard).toBeGreaterThan(-1);
      expect(jsTouch).toBeGreaterThan(guard);
      // ...and the hooks NativeEventEmitter drives are real, not decorative:
      // addListener increments, removeListeners decrements floored at zero.
      const addHook = kotlin.indexOf('fun addListener(eventName: String)');
      expect(addHook).toBeGreaterThan(-1);
      expect(kotlin.indexOf('listenerCount.incrementAndGet()')).toBeGreaterThan(addHook);
      const removeHook = kotlin.indexOf('fun removeListeners(count: Int)');
      expect(removeHook).toBeGreaterThan(-1);
      expect(
        kotlin.indexOf('listenerCount.updateAndGet { (it - count).coerceAtLeast(0) }')
      ).toBeGreaterThan(removeHook);

      // Symmetry side (the acceptance names it): the iOS RCTEventEmitter
      // counterpart the Kotlin gate mirrors stays overridden and enforced.
      const swift = fs.readFileSync(
        path.resolve(__dirname, '../../../ios/LocalPods/PhlixPlayer/PhlixDownloader.swift'),
        'utf8'
      );
      expect(swift).toContain('override func startObserving');
      expect(swift).toContain('override func stopObserving');
      expect(swift).toContain('guard hasListeners else { return }');
    });
  });

  // S-native-22 (finding phlix-mobile-native-024): the IMPORT-TIME contract
  // itself, under test. The service used to do all of its boot work in the
  // constructor — requiring the module kicked the persisted-restore reads,
  // registered the four native event listeners and armed the wifi-gate
  // watchers before anyone ever USED the service. These pins hold the lazy
  // law both ways: require = zero work; first public use = the full arm.
  describe('lazy boot law (S-native-22)', () => {
    // jest.spyOn is unusable on a zustand state fn here: setState merges copy
    // the wrapper forward into later state objects, and mockRestore then leaves
    // a reset zombie on the LIVE state (measured at gate run 1 — every later
    // suite's boot kick read loadPersistedTasks() as undefined and crashed).
    // The counter rides setState itself and is restored through that same
    // channel, so nothing ever reaches the jest mock registry.
    function armLoadCounter(): { count: () => number; restore: () => void } {
      const original = useDownloadStore.getState().loadPersistedTasks;
      let calls = 0;
      useDownloadStore.setState({
        loadPersistedTasks: (opts?: { requeueZombies?: boolean }) => {
          calls += 1;
          return original(opts);
        },
      });
      return {
        count: () => calls,
        restore: () => useDownloadStore.setState({ loadPersistedTasks: original }),
      };
    }

    it('importing the service registers no listeners and kicks no boot restore', () => {
      const counter = armLoadCounter();
      try {
        const { emitter } = loadService({ withNative: true });
        expect(emitter.addListener).not.toHaveBeenCalled();
        expect(counter.count()).toBe(0);
      } finally {
        counter.restore();
      }
    });

    it('the first public use arms the full boot (restore kick + subscriptions)', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const counter = armLoadCounter();
      try {
        const { service, emitter } = loadService({ withNative: true });
        await service.startDownload(makeItem({ id: 'lazy-1' }));
        // Exactly one restore kick (ensureStarted's own guard, not the
        // per-method backstop) and the full native event wiring, both now.
        // S-mnative-005: the roster is 5 with the constraint channel.
        expect(counter.count()).toBe(1);
        expect(emitter.addListener).toHaveBeenCalledTimes(5);
      } finally {
        counter.restore();
      }
    });
  });

  describe('cancel / delete via native', () => {
    it('cancelDownload calls native cancel, unlinks the file its row owns, and removes the task', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      // S-data-02 (phlix-mobile-data-007): beginDownload records the
      // destination on the row the moment the stream starts, so a cancelled
      // mid-flight row can NAME the bytes it owns (Android streams them at
      // `<path>.part`; the module sweeps that sibling in the same gesture).
      const owned = useDownloadStore.getState().tasks[taskId].localPath;
      expect(owned).toBe('/Documents/item_1_Test_Movie.mp4');

      await service.cancelDownload(taskId);
      expect(native!.cancelDownload).toHaveBeenCalledWith(taskId);
      // The JS side of the unlink bridge — the acceptance (b) pin: cancel
      // now drives the native deleteFile for the path it owned.
      expect(native!.deleteFile).toHaveBeenCalledWith(owned);
      expect(useDownloadStore.getState().tasks[taskId]).toBeUndefined();
    });

    it('cancelDownload of a row that owns no path unlinks nothing', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      // A queued row never reached beginDownload: empty localPath, nothing
      // on disk to name. The guard must skip the deleteFile call entirely
      // (and 'paused' keeps the pump from racing this assertion).
      const item = makeItem({ id: 'item-q' });
      const row: DownloadTask = {
        id: 'queued-1',
        itemId: item.id,
        item,
        status: 'paused',
        progress: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        localPath: '',
        quality: 'original',
        createdAt: 1,
      };
      useDownloadStore.setState({ tasks: { 'queued-1': row } });

      await service.cancelDownload('queued-1');
      expect(native!.cancelDownload).toHaveBeenCalledWith('queued-1');
      expect(native!.deleteFile).not.toHaveBeenCalled();
      expect(useDownloadStore.getState().tasks['queued-1']).toBeUndefined();
    });

    it('deleteDownload calls native deleteFile for a completed task', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();
      service.handleNativeComplete(taskId, '/Documents/item-1.mp4');

      await service.deleteDownload(taskId);
      expect(native!.deleteFile).toHaveBeenCalledWith('/Documents/item-1.mp4');
      expect(useDownloadStore.getState().tasks[taskId]).toBeUndefined();
    });

    // S-native-08 (phlix-mobile-native-013): the delete lane used to be
    // COMPLETED-ONLY — a failed row that had already written bytes (the
    // stream parks them at `<path>.part` on Android) could never be
    // cleared: deleteDownload returned without unlinking or removing the
    // row, so the partial sat on disk forever with no honest path to
    // reclaim it. deleteDownload now sweeps everything a TERMINAL row
    // names, exactly like the cancel lane sweeps a live one.
    it('deleteDownload unlinks the owned bytes of a failed row and removes the row', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();
      const owned = useDownloadStore.getState().tasks[taskId].localPath;
      expect(owned).toBe('/Documents/item_1_Test_Movie.mp4');

      service.handleNativeError(taskId, 'HTTP 500');
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('failed');

      await service.deleteDownload(taskId);
      expect(native!.deleteFile).toHaveBeenCalledWith(owned);
      expect(useDownloadStore.getState().tasks[taskId]).toBeUndefined();
    });

    it('deleteDownload unlinks the owned bytes of a cancelled row', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      // A 'cancelled' row that outlived its service call (store-persisted,
      // as the store's own cancelTask writes produce) must still be
      // clearable: same terminal-status law as 'failed'.
      const item = makeItem({ id: 'item-c' });
      const row: DownloadTask = {
        id: 'canc-1',
        itemId: item.id,
        item,
        status: 'cancelled',
        progress: 50,
        downloadedBytes: 500,
        totalBytes: 1000,
        localPath: '/Documents/item_c_Test_Movie.mp4',
        quality: 'original',
        createdAt: 1,
      };
      useDownloadStore.setState({ tasks: { 'canc-1': row } });

      await service.deleteDownload('canc-1');
      expect(native!.deleteFile).toHaveBeenCalledWith('/Documents/item_c_Test_Movie.mp4');
      expect(useDownloadStore.getState().tasks['canc-1']).toBeUndefined();
    });

    it('deleteDownload stays inert for a non-terminal row', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('downloading');

      // An in-flight row is the cancel lane's contract, not the delete
      // lane's — deleting live bytes would orphan the writer. Gate shape
      // stays terminal-only (S-data-01 symmetry).
      await service.deleteDownload(taskId);
      expect(native!.deleteFile).not.toHaveBeenCalled();
      expect(useDownloadStore.getState().tasks[taskId]).toBeDefined();
    });

    // S-mdata-018 (finding phlix-mobile-data-005): the service's delete/cancel
    // lanes used to call deleteFile themselves inside a catch-everything
    // try/catch and remove the row regardless — a rejected unlink therefore
    // produced exactly the finding's invisible orphan (bytes on disk, no row
    // naming them, meter reporting the space as free). The sweep now rides the
    // store's confirmation gate, so an unconfirmed delete KEEPS the row
    // flagged. Both lanes share that one gate.
    it('S-mdata-018: a rejected deleteFile keeps the completed row flagged instead of orphaning its bytes', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();
      service.handleNativeComplete(taskId, '/Documents/item_1_Test_Movie.mp4');
      native!.deleteFile.mockRejectedValue(new Error('EACCES'));

      await service.deleteDownload(taskId);
      expect(native!.deleteFile).toHaveBeenCalledWith('/Documents/item_1_Test_Movie.mp4');
      const kept = useDownloadStore.getState().tasks[taskId];
      expect(kept).toBeDefined();
      expect(kept.status).toBe('completed');
      expect(kept.fileOrphaned).toBe(true);
      // The bytes stay priced: the row is the only name they have.
      expect(useDownloadStore.getState().calculateTotalStorageUsed()).toBe(kept.totalBytes);
    });

    it('S-mdata-018: a rejected cancel unlink keeps the row, flagged, instead of dropping it', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();
      const owned = useDownloadStore.getState().tasks[taskId].localPath;
      native!.deleteFile.mockRejectedValue(new Error('EIO'));

      await service.cancelDownload(taskId);
      expect(native!.cancelDownload).toHaveBeenCalledWith(taskId);
      const kept = useDownloadStore.getState().tasks[taskId];
      expect(kept).toBeDefined();
      expect(kept.fileOrphaned).toBe(true);
      // The destination claim still retires with the (kept) row — the writer
      // is gone even though the bytes are not.
      expect(kept.localPath).toBe(owned);
    });

    it('S-mdata-018: with no deleteFile verb at all the row is kept flagged, never silently dropped', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();
      service.handleNativeComplete(taskId, '/Documents/item_1_Test_Movie.mp4');
      // A pre-deleteFile build presents exactly this shape.
      delete (native as Partial<NativeDownloaderMock>).deleteFile;

      await service.deleteDownload(taskId);
      const kept = useDownloadStore.getState().tasks[taskId];
      expect(kept).toBeDefined();
      expect(kept.fileOrphaned).toBe(true);
    });
  });

  // S-native-20 (finding mobile-native-037): native error strings can embed
  // the failing SIGNED stream URL — its ?exp=…&sig=… query is a delegation
  // credential, and handleNativeError echoes the string to the device console
  // (logcat-visible). Every URL's query must be stripped at all three emit
  // sites before the text rides on.
  describe('signed-URL query scrub (S-native-20)', () => {
    it('strips query and fragment from embedded URLs, keeps scheme+host+path', () => {
      expect(
        scrubSignedUrlQueries(
          'Failed https://srv.example.com/api/v1/stream/master.m3u8?exp=1700000000&sig=deadbeef after 3 retries'
        )
      ).toBe('Failed https://srv.example.com/api/v1/stream/master.m3u8 after 3 retries');
      expect(scrubSignedUrlQueries('err http://h/a/b.ts#frag=1 tail')).toBe(
        'err http://h/a/b.ts tail'
      );
    });

    it('leaves query-free URLs and plain prose untouched', () => {
      expect(scrubSignedUrlQueries('Network down')).toBe('Network down');
      expect(
        scrubSignedUrlQueries('see https://example.com/poster.jpg and C:\\path\\file')
      ).toBe('see https://example.com/poster.jpg and C:\\path\\file');
    });

    it('survives quoted/JSON-ish context: only the query is dropped', () => {
      expect(scrubSignedUrlQueries('{"url":"https://h/p/m3u8?sig=x","status":403}')).toBe(
        '{"url":"https://h/p/m3u8","status":403}'
      );
    });

    it('handleNativeError console line carries no signed query', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      try {
        const { service } = loadService({ withNative: true });
        const taskId = await service.startDownload(makeItem({ id: 'item-1' }));
        await flush();

        service.handleNativeError(
          taskId,
          'Task failed https://srv.example.com/api/v1/stream/master.m3u8?exp=1700000000&sig=supersecrettoken'
        );

        expect(warnSpy).toHaveBeenCalledTimes(1);
        const line = String(warnSpy.mock.calls[0][0]);
        expect(line).toContain('native failure');
        expect(line).toContain('master.m3u8');
        expect(line).not.toContain('supersecrettoken');
        expect(line).not.toContain('sig=');
        expect(line).not.toContain('exp=');
        expect(useDownloadStore.getState().tasks[taskId].status).toBe('failed');
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('the two native emit sites strip URL queries too (permanent law pin)', () => {
      // fs-read gate precedent: the scoped-storage pin above. The native
      // lanes have no CI-compiled unit harness in this venue, so the scrub
      // wiring is pinned by source text.
      const swift = fs.readFileSync(
        path.resolve(__dirname, '../../../ios/LocalPods/PhlixPlayer/PhlixPlayerView.swift'),
        'utf8'
      );
      expect(swift).toContain('signedUrlQueryPattern');
      expect(swift).toContain('onError?(["error": Self.scrubbedForLog(raw)])');

      const kotlin = fs.readFileSync(
        path.resolve(
          __dirname,
          '../../../android/app/src/main/java/com/phlixmobile/player/PhlixPlayerView.kt'
        ),
        'utf8'
      );
      expect(kotlin).toContain('SIGNED_URL_QUERY.replace(it)');

      const ts = fs.readFileSync(path.resolve(__dirname, '../DownloadService.ts'), 'utf8');
      expect(ts).toContain('${scrubSignedUrlQueries(error)}');
    });
  });

  // S-native-07 (findings mobile-native-002 / -003 / -004): the Android
  // downloader's stream-correctness laws. The native lane has no CI-compiled
  // harness in this venue (fs-read gate precedent: the scrub and listener
  // pins above), so each law is pinned by source text — a regression must
  // redden jest, not survive on a one-time manual grep.
  describe('S-native-07 — Android downloader stream shape (source guards)', () => {
    // S-native-13 re-anchor: the stream laws moved from the module's
    // background thread into the WorkManager trio — facade (guards +
    // enqueue), registry (identity + emit gate), worker (the stream body).
    // The pins read all three in a FIXED order (module → registry → worker)
    // so every ordering check below lands on the same file that owns the
    // obligation today; a missing file still fails loud.
    function downloaderSource(): string {
      const dir = '../../../android/app/src/main/java/com/phlixmobile/download';
      let src = '';
      for (const file of [
        'PhlixDownloaderModule.kt',
        'PhlixDownloadRegistry.kt',
        'PhlixDownloadWorker.kt',
      ]) {
        try {
          src += fs.readFileSync(path.resolve(__dirname, `${dir}/${file}`), 'utf8') + '\n';
        } catch {
          throw new Error(
            `S-native-07 pin cannot be measured: ${file} is missing — FAIL LOUD.`
          );
        }
      }
      return src;
    }

    it('COMPLETE is gated on byte accounting and published by atomic rename off <dest>.part', () => {
      const src = downloaderSource();
      // phlix-mobile-native-002: the writer only ever touches the .part temp
      // path — never the final path in place — so a crash mid-stream leaves
      // a resumable .part, never a half-written "downloaded" file.
      expect(src).toContain('val part = File(dest.path + ".part")');
      expect(src).toContain('RandomAccessFile(part, "rw")');
      expect(src).not.toContain('RandomAccessFile(dest, "rw")');
      // COMPLETE requires written == totalBytes (unknown totals — totalBytes
      // <= 0 — are the only honest exemption) and the publish is the atomic
      // rename, ordered validation → rename → EVENT_COMPLETE emit. The
      // emit anchor is the qualified registry call the worker makes.
      const validation = src.indexOf('written == totalBytes');
      const rename = src.indexOf('part.renameTo(dest)');
      const complete = src.indexOf('PhlixDownloadRegistry.EVENT_COMPLETE');
      expect(validation).toBeGreaterThan(-1);
      expect(rename).toBeGreaterThan(validation);
      expect(complete).toBeGreaterThan(rename);
    });

    it('resume is trusted only on 206 + Content-Range starting at our offset; otherwise restart at 0', () => {
      const src = downloaderSource();
      // phlix-mobile-native-003: a server that answers Range with 200 (or a
      // 206 for a different range) is sending the whole representation —
      // appending at the old offset would corrupt the file. The gate needs
      // the status code AND the declared range; a failed gate resets the
      // offset and setLength truncates the .part back to the restart point.
      expect(src).toMatch(/response\.code == 206 &&/);
      expect(src).toContain('Content-Range');
      expect(src).toContain('offset = 0L');
      expect(src).toContain('raf.setLength(offset)');
      // The resume source of truth is the .part length, not the final file.
      // S-native-13: the Long conversion moved to the bridge boundary
      // (module workDataOf input). S-mnative-002 round 1 re-anchor: the
      // worker gate seeds the write offset from part.length() on EVERY
      // drive — the prior `resumeOffset > 0 && part.exists()` form pinned
      // every Result.retry() re-drive to byte 0 (a retry reuses the SAME
      // persisted input data), which is exactly the defect the r1 verdict
      // cured; the 206/Content-Range gate above stays the authority that
      // validates the seeded length.
      expect(src).toContain('var offset = if (part.exists()) part.length() else 0L');
      expect(src).not.toContain('resumeOffset > 0 && part.exists()');
      expect(src).toContain('resumeOffset.toLong()');
    });

    it('URL is parsed to http(s) before any work is scheduled, and the worker catches Throwable', () => {
      const src = downloaderSource();
      // phlix-mobile-native-004 (re-anchored by S-native-13): an
      // unparsable/non-http(s) URL must fail closed on the caller thread
      // into the EVENT_ERROR contract — never inside a background body,
      // where IllegalArgumentException (not an IOException) reached the
      // default handler and killed the process. The bridge-era guard
      // parses before enqueue; the worker independently re-validates the
      // persisted URL before registering anything (S-native-13 defense,
      // pinned below). Same no-control-registered law as native-036 path
      // guard: refusal emits and returns, the scheduler is never reached.
      const guard = src.indexOf('url.toHttpUrlOrNull()');
      const schedule = src.indexOf('enqueueUniqueWork');
      expect(guard).toBeGreaterThan(-1);
      expect(schedule).toBeGreaterThan(guard);
      // The request is built from the validated HttpUrl, not the raw string.
      expect(src).toContain('Request.Builder().url(httpUrl)');
      // phlix-mobile-native-004: the worker body's sole catch arm must be
      // Throwable; an IOException-only catch lets RuntimeException/Error
      // escape to the default handler (process death). Scoped to the
      // worker's download body (last file in the pin's read order).
      const slice = src.slice(src.indexOf('private fun runDownload('));
      expect(slice).toContain('catch (e: Throwable)');
      expect(slice).not.toContain('catch (e: IOException)');
    });
  });

  // S-native-08 (findings phlix-mobile-native-013 / -014 / -015): the
  // Android downloader's task-lifecycle laws — identity-keyed map surgery,
  // a cancel flag that out-lives its reader, an interruptible OkHttp call.
  // Same fs-read law as S-native-07 above: the native lane has no
  // CI-compiled harness in this venue, so each law is pinned by source
  // text — a regression must redden jest, not survive on manual review.
  describe('S-native-08 — Android downloader task lifecycle (source guards)', () => {
    // S-native-13 re-anchor (see the S-native-07 helper above): the
    // lifecycle laws now split across facade → registry → worker; the pin
    // reads the three files in that fixed order.
    function downloaderSource(): string {
      const dir = '../../../android/app/src/main/java/com/phlixmobile/download';
      let src = '';
      for (const file of [
        'PhlixDownloaderModule.kt',
        'PhlixDownloadRegistry.kt',
        'PhlixDownloadWorker.kt',
      ]) {
        try {
          src += fs.readFileSync(path.resolve(__dirname, `${dir}/${file}`), 'utf8') + '\n';
        } catch {
          throw new Error(
            `S-native-08 pin cannot be measured: ${file} is missing — FAIL LOUD.`
          );
        }
      }
      return src;
    }

    it('map removals are identity CAS — a superseded worker cannot evict a new generation', () => {
      const src = downloaderSource();
      // phlix-mobile-native-014: taskIds are re-issued (resume re-drives
      // startDownload with the same id). Bare `controls.remove(taskId)`
      // let the OLD thread's exit — or a pre-thread rejection — evict the
      // NEW generation's control. Every removal compares identities first.
      expect(src).not.toMatch(/controls\.remove\(taskId\)/);
      expect(src).toContain('controls.remove(taskId, control)');
      expect(src).toContain('controls[taskId] === control');
    });

    it('the in-flight Call is kept on the control and cancelled on replace', () => {
      const src = downloaderSource();
      // phlix-mobile-native-015: the reader sat blocked in
      // `input.read(buffer)` — the cancel flag was only noticed at the
      // next chunk boundary (or after the 60s read timeout). Storing the
      // Call lets cancel/replace break the block immediately.
      expect(src).toContain('import okhttp3.Call');
      expect(src).toContain('@Volatile var call: Call?');
      expect(src).toContain('control.call = call');
      expect(src).toContain('prior.call?.cancel()');
    });

    it('cancelDownload flags and interrupts but never evicts — the worker exit is the sweeper', () => {
      const src = downloaderSource();
      // phlix-mobile-native-015 (registry-era under S-native-13): cancel
      // used to remove the entry FIRST, so the worker's cancel-induced
      // IOException found `controls[taskId]?.cancelled` null (slot gone),
      // failed the != true guard, and emitted a spurious EVENT_ERROR for
      // a task the user just cancelled. The flagged control now stays
      // registered until the worker itself leaves. The mark-and-interrupt
      // arm is the registry's cancel(); the facade's job is only to reach
      // it (pinned in the S-native-13 describe).
      const slice = src.slice(src.indexOf('fun cancel(taskId'), src.indexOf('fun unlinkOwned'));
      expect(slice).toContain('cancelled = true');
      expect(slice).toContain('call?.cancel()');
      expect(slice).not.toContain('controls.remove');
    });

    it('the catch guard consults its OWN control, and the worker finally CAS-sweeps the slot', () => {
      const src = downloaderSource();
      // phlix-mobile-native-014 (worker-era under S-native-13): the old
      // guard read `controls[taskId]?.cancelled` — a slot a re-issue could
      // already have replaced, so the verdict belonged to someone else.
      // Ownership is reference identity (registry ownsSlot), and every
      // exit path of the worker's download body funnels through one
      // finally-sweep that removes only that generation's own slot
      // (removeIfOwned).
      expect(src).toContain('fun ownsSlot(');
      const workerBodyStart = src.indexOf('private fun runDownload(');
      expect(workerBodyStart).toBeGreaterThan(-1);
      const slice = src.slice(workerBodyStart);
      expect(slice).toContain('ownsSlot(taskId, control)');
      expect(slice).toMatch(/finally\s*\{[\s\S]*removeIfOwned\(taskId, control\)/);
    });

    it('pre-enqueue rejections emit the contract without touching the registry', () => {
      const src = downloaderSource();
      // phlix-mobile-native-014: the path/URL refusal arms used to run
      // finishError's bare remove — evicting a live same-id download
      // while refusing this one. A rejection registers nothing, so it
      // must emit nothing but the EVENT_ERROR frame. On the bridge era
      // that means emitError-and-return BEFORE the enqueue; the worker's
      // re-validation of the persisted spec is pinned separately below.
      const guardStart = src.indexOf('val dest = PhlixDownloadRegistry.containedDestination');
      const schedule = src.indexOf('enqueueUniqueWork');
      expect(guardStart).toBeGreaterThan(-1);
      expect(schedule).toBeGreaterThan(guardStart);
      const slice = src.slice(guardStart, schedule);
      expect(slice).toContain('emitError(');
      expect(slice).not.toContain('finishError(');
    });

    it('the final leg re-checks the cancel flag before publishing, and sweeps its own slot before COMPLETE', () => {
      const src = downloaderSource();
      // phlix-mobile-native-015: between the byte-validation gate and the
      // rename a cancel can land — its unlink targets the very paths the
      // publish is about to bless. The writer re-reads its own flag first
      // and leaves silently (cancel owns the row; no COMPLETE lie, no
      // EVENT_ERROR noise). Then it CAS-exits BEFORE the emits, so the
      // cancel lane can no longer find a live entry to sweep after the
      // final file exists.
      const rename = src.indexOf('part.renameTo(dest)');
      const cas = src.indexOf('removeIfOwned(taskId, control)', rename);
      const complete = src.indexOf('PhlixDownloadRegistry.EVENT_COMPLETE');
      expect(rename).toBeGreaterThan(-1);
      expect(cas).toBeGreaterThan(rename);
      expect(complete).toBeGreaterThan(cas);
      const finalSlice = src.slice(src.indexOf('val validated ='), rename);
      expect(finalSlice).toContain('if (control.cancelled)');
    });

    it('fresh writes truncate the stale .part tail (no old bytes past the new EOF)', () => {
      const src = downloaderSource();
      // phlix-mobile-native-013 (fresh-start leg, sealed by S-native-07's
      // gate): a restart-at-0 arm that only seek()s keeps yesterday's
      // tail past the new stream's EOF — silently published into a
      // "complete" file. Every write leg sets the length before seeking.
      expect(src).toContain('raf.setLength(offset)');
      expect(src).toContain('raf.seek(offset)');
    });
  });

  // S-native-13 (finding phlix-mobile-native-012): the download engine runs
  // inside a WorkManager worker so work survives the React host and the
  // process, with the platform's data-sync foreground contract for the
  // active pull. These pins govern the NEW laws of that era: scheduler-level
  // supersede, the worker's re-validation of the persisted spec (a headless
  // restart never passed the bridge guards), fail-soft foreground promotion,
  // and the split where a constraint stop keeps the error contract while a
  // user cancel still exits silent.
  describe('S-native-13 — WorkManager download engine (source guards)', () => {
    function engineSource(): string {
      const dir = '../../../android/app/src/main/java/com/phlixmobile/download';
      let src = '';
      for (const file of [
        'PhlixDownloaderModule.kt',
        'PhlixDownloadRegistry.kt',
        'PhlixDownloadWorker.kt',
      ]) {
        try {
          src += fs.readFileSync(path.resolve(__dirname, `${dir}/${file}`), 'utf8') + '\n';
        } catch {
          throw new Error(`S-native-13 pin cannot be measured: ${file} is missing — FAIL LOUD.`);
        }
      }
      return src;
    }

    it('startDownload enqueues unique per-task work with REPLACE — supersede is scheduler-level', () => {
      const src = engineSource();
      // The pre-WorkManager era superseded a same-id generation inside the
      // registry install; the scheduler must now carry the same law or a
      // re-issued task would double-schedule two writers on one .part.
      expect(src).toContain('enqueueUniqueWork(');
      expect(src).toContain('ExistingWorkPolicy.REPLACE');
      // Registry install still supersedes defensively (control identity).
      expect(src).toContain('PhlixDownloadRegistry.install(taskId, workerControl)');
    });

    it('the worker re-validates the persisted spec before registering anything', () => {
      const src = engineSource();
      // InputData survives process death; a resumed worker starts from
      // disk-written input with NO JS bridge and no caller-thread guards.
      // The containment and URL arms must run inside doWork BEFORE the
      // registry install, and must fail into the EVENT_ERROR contract
      // (emitError + Result.failure) rather than throwing across the
      // worker boundary.
      const bodyStart = src.indexOf('override fun doWork');
      const install = src.indexOf('PhlixDownloadRegistry.install(');
      expect(bodyStart).toBeGreaterThan(-1);
      expect(install).toBeGreaterThan(bodyStart);
      const slice = src.slice(bodyStart, install);
      expect(slice).toContain('containedDestination');
      expect(slice).toContain('toHttpUrlOrNull');
      expect(slice).toContain('emitError(');
      expect(slice).toContain('Result.failure()');
    });

    it('foreground promotion is fail-soft AND getForegroundInfo is overridden — the platform contract is complete (S-native-13 fix1 MAJOR-1, INFO-1)', () => {
      const src = engineSource();
      // setForegroundAsync can legitimately fail (POST_NOTIFICATIONS
      // denied, background-start policy). The pull is durable work; losing
      // the notification must never lose the download, so the promotion
      // sits in its own try/catch(Throwable) and the channel is created
      // idempotently before it.
      //
      // S-native-13 fix1 (MAJOR-1): the old pin CLAIMED the override in a
      // comment and asserted a string the promotion call site satisfied
      // vacuously. The androidx Worker DEFAULT getForegroundInfo() THROWS
      // IllegalStateException, and WorkManager calls it on the
      // SystemForegroundService restore path — the process-reclaim restart
      // this step exists to survive. Assert the override itself, and that
      // both paths share ONE build so the restore re-presents the same
      // honest id/notification.
      const overrideAt = src.indexOf('override fun getForegroundInfo(): ForegroundInfo');
      expect(overrideAt).toBeGreaterThan(-1);
      expect(src.slice(overrideAt, overrideAt + 120)).toContain('buildForegroundInfo()');
      expect(src).toContain('setForegroundAsync(buildForegroundInfo())');
      expect(src).toContain('return ForegroundInfo(NOTIFICATION_ID, notification)');
      expect(src).toContain('NotificationCompat.Builder(applicationContext, CHANNEL_ID)');
      expect(src).toContain('ensureNotificationChannel');
      // INFO-1 cure: bounded slice — the old src.slice(promo) ran to EOF,
      // so runDownload's later catch (e: Throwable) would have satisfied it
      // even with the promotion's own try/catch removed.
      const promoBlock = src.slice(
        src.indexOf('setForegroundAsync(buildForegroundInfo())'),
        src.indexOf('return runDownload(')
      );
      // S-mnative-033 (mobile-native-035): the bound is the 2 s constant,
      // not the old 10 s literal — a slow system may tax TTFB by at most
      // two seconds. The wait stays bounded and the catch stays here.
      expect(src).toContain('private const val FOREGROUND_PROMOTION_TIMEOUT_SECONDS = 2L');
      expect(promoBlock).toContain('.get(FOREGROUND_PROMOTION_TIMEOUT_SECONDS, TimeUnit.SECONDS)');
      expect(promoBlock).toMatch(/catch \(e: Throwable\)/);
      // The shared builder sits between doWork and onStopped, so the slice
      // above cannot reach any later catch arm by file construction.
      expect(src.indexOf('private fun buildForegroundInfo')).toBeLessThan(
        src.indexOf('override fun onStopped')
      );
    });

    it('a same-taskId re-issue marks the live control cancelled BEFORE the REPLACE enqueue — no spurious EVENT_ERROR (S-native-13 fix1 MAJOR-2)', () => {
      const src = engineSource();
      // Base-era law (81076d50, phlix-mobile-native-014/015): startDownload
      // synchronously flagged AND interrupted the prior control on the
      // caller thread, so a supersede always exited silent. WorkManager's
      // REPLACE can only stop the prior generation through onStopped,
      // which interrupts WITHOUT the flag (classic Worker carries no
      // StopReason there — a constraint stop must keep its EVENT_ERROR
      // contract) — the carrier's claim that the scheduler supersede
      // matched the registry's was false: re-issue fired a transient
      // failure frame for the row the replacement was about to drive.
      const facade = src.slice(
        src.indexOf('fun startDownload('),
        src.indexOf('fun pauseDownload(')
      );
      const markAt = facade.indexOf('PhlixDownloadRegistry.supersedeRunning(taskId)');
      const enqueueAt = facade.indexOf('enqueueUniqueWork(');
      expect(markAt).toBeGreaterThan(-1);
      expect(enqueueAt).toBeGreaterThan(markAt);
      // Mark is caller-time AND guard-passing: a refused re-issue (bad
      // path or URL) must not disturb a live generation's control —
      // phlix-mobile-native-014 refusal law, preserved.
      expect(markAt).toBeGreaterThan(facade.indexOf('not a valid http(s) URL'));
      // The registry arm: mark + interrupt, no eviction, no byte sweep —
      // the replacement resumes from the .part the prior generation left;
      // only the cancel lane sweeps bytes.
      const sup = src.slice(
        src.indexOf('fun supersedeRunning('),
        src.indexOf('fun ownsSlot(')
      );
      expect(sup).toContain('prior.cancelled = true');
      expect(sup).toContain('prior.call?.cancel()');
      expect(sup).not.toContain('unlinkOwned');
      expect(sup).not.toContain('controls.remove');
    });

    it('a pause armed in the constraint-queued window binds at install — the user intent is preserved (S-native-13 fix1 MINOR-1)', () => {
      const src = engineSource();
      // WorkManager added a state class the bare-thread era never had:
      // enqueued-but-not-started (the NetworkType.CONNECTED queue). There
      // was no control to flag, so pause was silently lost and the row sat
      // 'downloading' while the download eventually completed against the
      // user's wish. The honest bind chosen here: park a process-wide
      // intent marker and let install() start the generation PAUSED — its
      // first loop check then exits with the real EVENT_PAUSED frame
      // before writing a byte. (updatePause/EnabledState and a JS-side
      // optimistic row flip were the alternatives; the first cannot be
      // verified on this SDK-less host and would cancel-with-error-frame a
      // RUNNING generation, the second lies about state the worker has not
      // agreed to. Disclosed in the changelog bank per the verdict's
      // document-your-choice instruction.)
      const pause = src.slice(src.indexOf('fun pause(taskId'), src.indexOf('fun resume(taskId'));
      expect(pause).toContain('control.paused = true');
      expect(pause).toContain('pendingPauses.add(taskId)');
      const install = src.slice(
        src.indexOf('fun install('),
        src.indexOf('fun supersedeRunning(')
      );
      expect(install).toContain('control.paused = taskId in pendingPauses');
      expect(install).toContain('pendingPauses.remove(taskId)');
      // Every fresh-intent path drops a stale marker: re-issue supersedes
      // it, JS resume re-issues past it, cancel deletes the row that owns
      // it.
      const sup = src.slice(src.indexOf('fun supersedeRunning('), src.indexOf('fun ownsSlot('));
      expect(sup).toContain('pendingPauses.remove(taskId)');
      const resume = src.slice(src.indexOf('fun resume(taskId'), src.indexOf('fun cancel(taskId'));
      expect(resume).toContain('pendingPauses.remove(taskId)');
      const cancel = src.slice(src.indexOf('fun cancel(taskId'), src.indexOf('fun unlinkOwned'));
      expect(cancel).toContain('pendingPauses.remove(taskId)');
    });

    it('onStopped interrupts the call without setting cancelled — user cancel still marks first', () => {
      const src = engineSource();
      // A constraint stop (device offline, battery, REPLACE supersede
      // interrupt) must leave the error arm to deliver EVENT_ERROR — the
      // task is not "cancelled by the user" and silent success would lie
      // about the file. The facade's cancel lane marks the flag BEFORE
      // cancelUniqueWork (pinned in the S-native-08 block) so THAT exit
      // stays silent.
      const stop = src.slice(
        src.indexOf('override fun onStopped'),
        src.indexOf('private fun runDownload')
      );
      expect(stop).toContain('call?.cancel()');
      expect(stop).not.toContain('cancelled = true');
      expect(stop).not.toContain('removeIfOwned');
    });

    it('the engine declaration layer carries work-runtime and the data-sync FGS type', () => {
      // Gradle: the androidx.work dependency is what the engine compiles
      // against. Manifest: FOREGROUND_SERVICE_DATA_SYNC permission plus a
      // tools:node="merge" element adding android:foregroundServiceType=
      // "dataSync" to the library-contributed SystemForegroundService entry
      // (the documented Android-14 WorkManager recipe — the class
      // registration itself is NOT duplicated here; the merged manifest
      // shows ONE entry carrying the type, attested at build time).
      const gradle = fs.readFileSync(
        path.resolve(__dirname, '../../../android/app/build.gradle'),
        'utf8'
      );
      expect(gradle).toContain('androidx.work:work-runtime');
      const manifest = fs.readFileSync(
        path.resolve(__dirname, '../../../android/app/src/main/AndroidManifest.xml'),
        'utf8'
      );
      expect(manifest).toContain('android.permission.FOREGROUND_SERVICE_DATA_SYNC');
      expect(manifest).toContain('androidx.work.impl.foreground.SystemForegroundService');
      expect(manifest).toContain('android:foregroundServiceType="dataSync"');
      expect(manifest).toContain('tools:node="merge"');
    });
  });

  // S-native-12 (findings mobile-native-011 / mobile-native-025): the restore
  // boundary sweeps zombie 'downloading' rows (native registries cannot
  // survive a process death) and the pump fills every free slot per kick.
  describe('S-native-12 — boot zombie sweep + pump-to-cap', () => {
    // The key downloadStore persists the tasks map under (not exported).
    const DOWNLOADS_KEY = 'phlix_downloads_v2';

    function seededTask(
      id: string,
      itemId: string,
      status: DownloadStatus,
      extra: Partial<DownloadTask> = {},
    ): DownloadTask {
      return {
        id,
        itemId,
        item: makeItem({ id: itemId }),
        status,
        progress: 0,
        downloadedBytes: 0,
        totalBytes: 10000,
        localPath: '',
        quality: 'original',
        createdAt: 1,
        ...extra,
      };
    }

    it('rewrites persisted zombie \'downloading\' rows to \'queued\' and writes the repair back (finding mobile-native-011)', async () => {
      await AsyncStorage.setItem(
        DOWNLOADS_KEY,
        JSON.stringify({
          z1: seededTask('z1', 'item-z1', 'downloading', {
            progress: 0.4,
            downloadedBytes: 4096,
            resumeOffset: 4096,
          }),
        }),
      );

      // S-native-12 r1: this pins the COLD-BOOT restore boundary — the flag
      // is exactly what DownloadService's constructor passes on boot.
      await useDownloadStore.getState().loadPersistedTasks({ requeueZombies: true });

      const restored = useDownloadStore.getState().tasks.z1;
      expect(restored.status).toBe('queued');
      // Resume semantics ride along: the partial file must still resume.
      expect(restored.resumeOffset).toBe(4096);

      // The repair lands in the blob, not just in memory — a later restore
      // cannot resurrect the zombie status or re-warn forever.
      const blob = JSON.parse((await AsyncStorage.getItem(DOWNLOADS_KEY)) as string);
      expect(blob.z1.status).toBe('queued');
    });

    it('boot re-issues swept zombies and un-wedges a queue they had blocked (finding mobile-native-011)', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      await AsyncStorage.setItem(
        DOWNLOADS_KEY,
        JSON.stringify({
          z1: seededTask('z1', 'item-z1', 'downloading', { downloadedBytes: 4096, resumeOffset: 4096 }),
          z2: seededTask('z2', 'item-z2', 'downloading', { downloadedBytes: 2048, resumeOffset: 2048 }),
          q3: seededTask('q3', 'item-q3', 'queued'),
        }),
      );

      const { service, native } = loadService({ withNative: true });
      // S-native-22: importing the service no longer kicks the boot restore —
      // the deliberate arm does. The swept-zombie law pinned here is the same;
      // only the trigger moves to the lazy-boot entry point.
      service.ensureStarted();
      await flush();

      // The two zombies fill the cap of 2 and BOTH resume now; before this
      // step they sat 'downloading' over dead native registries and nothing
      // ever started again. q3 stays queued (cap respected).
      expect(service).toBeDefined();
      expect(native).not.toBeNull();
      expect(native!.startDownload).toHaveBeenCalledTimes(2);
      const started = native!.startDownload.mock.calls.map((c) => c[0]);
      expect(started.sort()).toEqual(['z1', 'z2']);
      // The saved resumeOffset survives the sweep into the 5-arg start call.
      const z1Call = native!.startDownload.mock.calls.find((c) => c[0] === 'z1');
      expect(z1Call?.[3]).toBe(4096);

      const tasks = useDownloadStore.getState().tasks;
      expect(tasks.z1.status).toBe('downloading');
      expect(tasks.z2.status).toBe('downloading');
      expect(tasks.q3.status).toBe('queued');
    });

    it('mid-session load (screen mount) never sweeps a LIVE row; no pump kick double-starts it (finding r1)', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      await flush();

      // Begin one download through the service with the native mock active.
      const liveId = await service.startDownload(makeItem({ id: 'live' }));
      await flush();
      expect(useDownloadStore.getState().tasks[liveId].status).toBe('downloading');
      expect(native!.startDownload).toHaveBeenCalledTimes(1);

      // The live row sits in the blob as 'downloading' (the start flip
      // persisted it). Navigating to the Downloads screen mid-session runs
      // loadPersistedTasks() with NO opts. Before this cure the sweep fired
      // THERE TOO, rewriting the LIVE row to 'queued' — the next pump kick
      // then re-issued beginDownload for the id still in activeDownloads:
      // iOS spawns a second URLSessionDownloadTask on one destination
      // (identifierToTaskId keeps the old identifier; the cap is blown at
      // the network layer), Android cancels the live writer and re-downloads
      // from offset 0. See reviews/exec/issues/S-native-12-r1.md.
      const blob = JSON.parse((await AsyncStorage.getItem(DOWNLOADS_KEY)) as string);
      expect(blob[liveId].status).toBe('downloading'); // the scenario is real

      await useDownloadStore.getState().loadPersistedTasks();

      // The mid-session restore leaves the live row 'downloading'…
      expect(useDownloadStore.getState().tasks[liveId].status).toBe('downloading');

      // …and a pump kick (every completion/cancel/netinfo/settings re-pump
      // rides this same entry point) finds no candidate: the service never
      // issues a second native start for the live id.
      service.processQueue();
      await flush();
      expect(native!.startDownload).toHaveBeenCalledTimes(1);
      expect(useDownloadStore.getState().tasks[liveId].status).toBe('downloading');
    });

    it('defense in depth: a LIVE id whose row shows \'queued\' is never double-started (finding r1)', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      await flush();

      const liveId = await service.startDownload(makeItem({ id: 'live' }));
      await flush();
      expect(native!.startDownload).toHaveBeenCalledTimes(1);

      // Forge the pathological shape the OLD mid-session sweep produced: the
      // live id (still in the service's activeDownloads set) with its row
      // rewritten to 'queued'. No restricted restore path does this anymore;
      // the service itself must still refuse the double start — and refuse it
      // WITHOUT spinning the pump-to-cap loop (the pick excludes active ids,
      // the beginDownload top-guard is the backstop for any future path).
      const store = useDownloadStore.getState();
      store.updateTaskStatus(liveId, 'queued');

      service.processQueue();
      await flush();

      expect(native!.startDownload).toHaveBeenCalledTimes(1); // never a second
      expect(useDownloadStore.getState().tasks[liveId].status).toBe('queued'); // untouched, no flip, no spin
    });

    it('one pump kick fills every free slot up to the cap (finding mobile-native-025)', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      await flush(); // settle the empty boot pump before seeding

      // Three queued rows at once (e.g. a sweep + fresh enqueues): ONE kick
      // must start TWO, not one — the old pump began exactly one task per
      // kick and only the completion/failure re-pumps filled the rest.
      useDownloadStore.setState({
        tasks: {
          a: seededTask('a', 'item-a', 'queued'),
          b: seededTask('b', 'item-b', 'queued'),
          c: seededTask('c', 'item-c', 'queued'),
        },
      });
      service.processQueue();
      await flush();

      expect(native!.startDownload).toHaveBeenCalledTimes(2);
      const statuses = Object.values(useDownloadStore.getState().tasks).map((t) => t.status);
      expect(statuses.filter((s) => s === 'downloading')).toHaveLength(2);
      expect(statuses.filter((s) => s === 'queued')).toHaveLength(1);
    });

    it('enqueue-2 starts two tasks under cap=2 (finding mobile-native-025)', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });

      await service.startDownload(makeItem({ id: 'e1' }));
      await service.startDownload(makeItem({ id: 'e2' }));
      await flush();

      expect(native!.startDownload).toHaveBeenCalledTimes(2);
    });
  });

  // S-native-21 (finding mobile-native-038): the stored extension used to be a
  // hardcoded `.mp4` on every download, whatever container actually arrived.
  describe('honest container extension (S-native-21)', () => {
    /**
     * Destination the service handed the native writer for one stream URL.
     * Fully isolated per call (mirrors beforeEach): sharing the store between
     * calls would let an earlier row ride into the next loadService as a boot
     * zombie and pollute the captured start list.
     */
    async function destinationFor(streamUrl: string): Promise<string> {
      jest.clearAllMocks();
      jest.resetModules();
      await AsyncStorage.clear();
      resetStore();
      mockGetStreamUrl.mockResolvedValue(streamUrl);
      const { service, native } = loadService({ withNative: true });
      await service.startDownload(makeItem({ id: 'item-1', name: 'Ep One' }));
      await flush();
      expect(native!.startDownload).toHaveBeenCalledTimes(1);
      return String(native!.startDownload.mock.calls[0][2]);
    }

    it('an mkv direct-play source is stored with an .mkv name, not a pretend .mp4', async () => {
      // The whole finding in one line: getStreamUrl hands back the original
      // container (direct-play copies it verbatim), so the name must say mkv.
      expect(await destinationFor('https://srv/origin/Movie.mkv')).toBe(
        '/Documents/item_1_Ep_One.mkv',
      );
    });

    it('the suffix is read from the PATH only — the signed query and any fragment never decide it', async () => {
      // An HLS master mint carries a `.m3u8` PATH and a query; the payload this
      // URL actually delivers is whatever the manifest points at, so the name
      // must NOT claim the manifest extension.
      expect(
        await destinationFor('https://srv/api/v1/media/item-1/stream/master.m3u8?exp=1700000000&sig=deadbeef'),
      ).toBe('/Documents/item_1_Ep_One');
      // A fragment-shaped suffix is equally inert.
      expect(await destinationFor('https://srv/Movie#notes.mkv')).toBe('/Documents/item_1_Ep_One');
    });

    it('an unrecognized or absent suffix stores NO extension (honest absence beats a confident lie)', async () => {
      // The estate's real mint path: `/media/{id}/stream` with no suffix at all.
      expect(
        await destinationFor('https://honeypot.phlix.is.cc/api/v1/media/abc-123/stream?exp=1&sig=x'),
      ).toBe('/Documents/item_1_Ep_One');
      expect(await destinationFor('https://srv/Movie.xyz')).toBe('/Documents/item_1_Ep_One');
      expect(await destinationFor('https://srv/Movie.')).toBe('/Documents/item_1_Ep_One');
      expect(await destinationFor('https://srv/dir/')).toBe('/Documents/item_1_Ep_One');
    });

    it('a server-supplied suffix cannot smuggle a path separator into the destination (M-MOBILE-30 law, extended to the extension)', async () => {
      // stream_url is server content. The whitelist — not a regex on the URL —
      // is what makes this safe: only a table entry ever reaches the name.
      expect(await destinationFor('https://srv/Movie.mkv/../../etc/passwd')).toBe(
        '/Documents/item_1_Ep_One',
      );
      expect(await destinationFor('https://srv/Movie.mp4%2F..%2Fevil')).toBe(
        '/Documents/item_1_Ep_One',
      );
      const dest = await destinationFor('https://srv/Movie.%6D%70%34');
      expect(dest).toBe('/Documents/item_1_Ep_One');
      expect(dest).not.toMatch(/\.\./);
    });

    it('recognized containers ride through lowercased, and the known set covers the direct-play reality', () => {
      expect(honestContainerExtension('https://srv/Film.MKV')).toBe('mkv');
      expect(honestContainerExtension('https://srv/Film.Mp4?x=1')).toBe('mp4');
      expect(honestContainerExtension('https://srv/Film.ts')).toBe('ts');
      expect(honestContainerExtension('https://srv/Film.webm')).toBe('webm');
      expect(honestContainerExtension('https://srv/Film.mov')).toBe('mov');
      expect(honestContainerExtension('https://srv/Film.m2ts')).toBe('m2ts');
    });

    it('playlist manifests and non-containers are never claimed as the stored format', () => {
      for (const url of ['a/b.m3u8', 'a/b.mpd', 'a/b.m3u', 'a/b.xml', 'a/b.mjpg']) {
        expect(honestContainerExtension(`https://srv/${url}`)).toBeNull();
      }
      // A dotfile-style last segment has no suffix to trust.
      expect(honestContainerExtension('https://srv/.mkv')).toBeNull();
      expect(honestContainerExtension('')).toBeNull();
    });

    it('the .mp4 claim is now DERIVED, never a literal — a source with no suffix no longer says mp4 (permanent law pin)', () => {
      const src = fs.readFileSync(path.resolve(__dirname, '../DownloadService.ts'), 'utf8');
      // The filename is built from the derived extension; the old hardcoded
      // template is gone from the construction site.
      expect(src).toContain('honestContainerExtension(streamUrl)');
      expect(src).not.toMatch(/const filename = `\$\{safeId\}_\$\{safeName\}\.mp4`;?/);
      // And the derivation is a closed table, not an open regex on server text.
      expect(src).toMatch(/const CONTAINER_EXTENSIONS[^=]*=\s*\[/);
      expect(src).toContain('CONTAINER_EXTENSIONS.includes(ext) ? ext : null');
    });

    it('the destination extension always matches what the URL declared (round-trip honesty)', async () => {
      for (const url of [
        'https://srv/a/Film.mkv',
        'https://srv/a/Film.MP4',
        'https://srv/a/Film.webm',
        'https://srv/a/Film',
        'https://srv/a/Film.iso',
      ]) {
        const expected = honestContainerExtension(url);
        const suffix = expected === null ? '' : `.${expected}`;
        const dest = await destinationFor(url);
        expect(dest).toBe(`/Documents/item_1_Ep_One${suffix}`);
      }
    });
  });

  // S-data-01 (finding phlix-mobile-data-001 second legs + -011) — the boot
  // restore must settle before the first pump, the restore merge must
  // preserve rows enqueued inside the boot window, and the service cancel
  // verb must not delete settled history.
  describe('S-data-01 — boot reconciliation + terminal cancel (findings phlix-mobile-data-001/-011)', () => {
    const DOWNLOADS_KEY = 'phlix_downloads_v2';

    it('boot-window row survives restore and the first pump runs on the reconciled store', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      await AsyncStorage.setItem(
        DOWNLOADS_KEY,
        JSON.stringify({
          z1: {
            id: 'z1', itemId: 'item-z1', item: makeItem({ id: 'item-z1' }),
            status: 'downloading', progress: 0.4,
            downloadedBytes: 4096, totalBytes: 10000, resumeOffset: 4096,
            localPath: '', quality: 'original', createdAt: 1,
          },
        })
      );

      // S-data-01 fix1 (MAJOR-1 teeth) — pin the boot window OPEN: the disk
      // read is gated on a manual release, so the restored rows are provably
      // still absent when the enqueue kick arrives. A latched pump defers the
      // kick (nothing starts); an unlatched one pumps the pre-restore,
      // memory-only store RIGHT THERE — the deterministic conviction point
      // the plain-order variant could not reach under mock timing.
      const originalGetItem = AsyncStorage.getItem;
      // Snapshot the boot disk bytes NOW: the enqueue's persist write rides
      // the same key, and the gated read must observe the disk as it stood
      // when boot began — not a mid-window persist overwrite.
      const diskAtBoot = (await AsyncStorage.getItem(DOWNLOADS_KEY)) as string;
      let releaseDisk!: () => void;
      const diskGate = new Promise<void>((resolve) => {
        releaseDisk = resolve;
      });
      AsyncStorage.getItem = ((key: string) =>
        key === DOWNLOADS_KEY
          ? diskGate.then(() => diskAtBoot)
          : originalGetItem.call(AsyncStorage, key)) as typeof AsyncStorage.getItem;

      let freshId = '';
      let service!: typeof import('../DownloadService').downloadService;
      let native: NativeDownloaderMock | null = null;
      try {
        const loaded = loadService({ withNative: true });
        service = loaded.service;
        native = loaded.native;
        // An enqueue that lands inside the boot window (restore still in
        // flight): the old blind set() wiped exactly this shape.
        freshId = await service.startDownload(makeItem({ id: 'fresh' }));
        await flush(); // full microtask drain — a store-blind kick would have
                       // reached native by now

        expect(native!.startDownload).not.toHaveBeenCalled();
        expect(useDownloadStore.getState().tasks[freshId].status).toBe('queued');

        releaseDisk();
        await flush();
      } finally {
        AsyncStorage.getItem = originalGetItem;
        releaseDisk();
        await flush();
      }

      const tasks = useDownloadStore.getState().tasks;
      expect(tasks[freshId]).toBeDefined();
      expect(tasks[freshId].status).toBe('downloading');
      // The zombie was downgraded to 'queued' before the first pump picked
      // it (the pump only ever selects 'queued' rows), so boot drains BOTH
      // the reconciled zombie and the boot-window enqueue within the cap.
      const started = native!.startDownload.mock.calls.map((c) => c[0]);
      // Order discriminator (MAJOR-1 companion): the reconciled pump runs on
      // the merged map, which puts disk rows first — the requeued zombie
      // starts ahead of the boot-window memory row.
      expect(started[0]).toBe('z1');
      expect(started).toContain('z1');
      expect(started).toContain(freshId);
      expect(native!.startDownload).toHaveBeenCalledTimes(2);
      // Resume semantics ride the reconciled start: the swept offset survives.
      const z1Call = native!.startDownload.mock.calls.find((c) => c[0] === 'z1');
      expect(z1Call?.[3]).toBe(4096);
    });

    it('service cancelDownload on a completed row never fires native cancel and keeps the record', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service, native } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'done-1' }));
      await flush();
      service.handleNativeComplete(taskId, '/Documents/done-1.mp4');
      expect(useDownloadStore.getState().tasks[taskId].status).toBe('completed');

      native!.cancelDownload.mockClear();
      await service.cancelDownload(taskId);

      expect(native!.cancelDownload).not.toHaveBeenCalled();
      const row = useDownloadStore.getState().tasks[taskId];
      expect(row).toBeDefined();
      expect(row.status).toBe('completed');
    });

    it('a late native progress frame after completion cannot resurrect the row', async () => {
      mockGetStreamUrl.mockResolvedValue('https://signed/stream.mp4');
      const { service } = loadService({ withNative: true });
      const taskId = await service.startDownload(makeItem({ id: 'done-2' }));
      await flush();
      service.handleNativeComplete(taskId, '/Documents/done-2.mp4');

      service.handleNativeProgress(taskId, 9 * 1024 * 1024, 10 * 1024 * 1024);

      const row = useDownloadStore.getState().tasks[taskId];
      expect(row.status).toBe('completed');
      expect(row.progress).toBe(1);
    });
  });

  // ── S-data-23b (finding phlix-mobile-data-009, beginDownload base
  // consumption) ────────────────────────────────────────────────────────────
  // The catalog leg that MINTS stream_url now dials the effective (hub-active)
  // server under relay. The download lane must consume that payload through
  // the awaited door: a server-relative signed path joins the SAME effective
  // root that served it (the hub-proxy host, so the HMAC verifies against the
  // host the bytes are fetched from), an absolute mint rides unchanged, and
  // with no authority installed the behavior is byte-for-byte the legacy
  // login-root join.
  describe('beginDownload — effective-base consumption (S-data-23b)', () => {
    const PROXY_ROOT = 'https://hub.example/api/v1/servers/srv-1/proxy';

    const relayAuthority = (): import('../../api/client').RestBaseAuthority => ({
      hubProxyRoot: () => PROXY_ROOT,
      activeServerRoot: () => 'https://srv1.example',
      hubAccessToken: () => 'hub-bearer-1',
      refreshHubToken: async () => null,
      vaultMatchesActiveHost: async () => false,
    });

    it('joins a server-relative signed stream URL onto the hub-proxy root under relay', async () => {
      mockGetStreamUrl.mockResolvedValue('/media/item-1/stream?exp=1&sig=a');
      const { service, native, client } = loadService({ withNative: true });
      client.setRestBaseAuthority(relayAuthority());
      await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      const args = native!.startDownload.mock.calls[0];
      expect(args.length).toBe(5);
      expect(args[1]).toBe(`${PROXY_ROOT}/media/item-1/stream?exp=1&sig=a`);
      // signed-URL host match: the bytes are fetched from the host the
      // hub-active server answered on, never the login server.
      expect(args[1]).not.toContain('login.example');
    });

    it('passes an ABSOLUTE signed stream URL through untouched (minting host keeps serving)', async () => {
      mockGetStreamUrl.mockResolvedValue('https://srv1.example/media/item-1/stream?exp=1&sig=a');
      const { service, native, client } = loadService({ withNative: true });
      client.setRestBaseAuthority(relayAuthority());
      await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      expect(native!.startDownload.mock.calls[0][1]).toBe(
        'https://srv1.example/media/item-1/stream?exp=1&sig=a',
      );
    });

    it('no authority installed: the relative URL rides the login root exactly as before the seam', async () => {
      await useSettingsStore.getState().setServerUrl('https://login.example');
      mockGetStreamUrl.mockResolvedValue('/media/item-1/stream?exp=1&sig=a');
      const { service, native } = loadService({ withNative: true });
      await service.startDownload(makeItem({ id: 'item-1' }));
      await flush();

      expect(native!.startDownload.mock.calls[0][1]).toBe(
        'https://login.example/media/item-1/stream?exp=1&sig=a',
      );
    });
  });
});
