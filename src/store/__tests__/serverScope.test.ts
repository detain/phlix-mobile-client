/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/store/__tests__/serverScope.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: the source-read legs in
// this suite are STRUCTURAL conduit + absence-census pins (wiring and
// attribute laws a mock tree cannot convict); the behavioral laws are driven
// directly by the rest of the file.
//
// M-MOBILE-18 (review mobile__gameux M-G): the cascade itself. When the hub
// active-server identity moves, EVERY piece of state addressed by the old
// server must vanish in the same frame: cached rows (they must never render
// as the new server's truth) and queued old-id mutations (a favorite/play/
// download id from server A aimed at server B is at best a 404 and at worst
// an unrelated same-id title). This file pins what `resetServerScopedState`
// clears, what it deliberately keeps, and the idempotence of a repeat sweep.
//
// Deliberately NOT cleared (each law commented in serverScope.ts and here):
// the playing session in `usePlayerStore`, syncplay ROOM state, `useCastStore`,
// direct-login `useSettingsStore`/`useAuthStore` — none is an old-server cache.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules } from 'react-native';
import fs from 'fs';
import path from 'path';

import { resetServerScopedState } from '../serverScope';

import { useAdminStore } from '../../stores/useAdminStore';
import { useCollectionStore } from '../../stores/useCollectionStore';
import { useFavoritesStore } from '../../stores/useFavoritesStore';
import { useLibraryStore } from '../../stores/useLibraryStore';
import { useLiveTvStore } from '../../stores/useLiveTvStore';
import { useMusicStore } from '../../stores/useMusicStore';
import { usePhotoStore } from '../../stores/usePhotoStore';
import { useProfileStore } from '../../stores/useProfileStore';
import { useSearchStore } from '../../stores/useSearchStore';
import { useWatchHistoryStore } from '../../stores/useWatchHistoryStore';
import { useWebAuthnStore } from '../../stores/useWebAuthnStore';

import { useDownloadStore, DownloadTask } from '../downloadStore';
import { useSyncplayStore } from '../syncplayStore';

jest.mock('@react-native-async-storage/async-storage');

// S-mdata-002: the cascade now statically imports useWebAuthnStore, whose
// service dependency reaches useAuthStore -> SyncPlayService -> hubStore. The
// serverScope header law is that the cascade stays testable WITHOUT the hub
// auth surface, so the passkey service is mocked here (same shape as
// useWebAuthnStore.test.ts) and that whole chain never evaluates.
jest.mock('../../services/WebAuthnService', () => ({
  __esModule: true,
  webAuthnService: {
    listPasskeys: jest.fn(),
    registerPasskey: jest.fn(),
    deletePasskey: jest.fn(),
  },
}));

// The stores' API managers pull axios in at module load; nothing here may
// reach a network — every seed is a direct setState, every law is local.
jest.mock('../../api/client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
    getServerRoot: jest.fn(() => 'https://server.invalid'),
  },
  // S-mdata-002: the cascade's stores import apiErrorMessage by name; the
  // admin/webauthn resets never fire a loader here, but keep the named
  // export present so the module graph evaluates cleanly.
  apiErrorMessage: (_error: unknown, fallback: string) => fallback,
}));

const oldItem = { id: 'old-1', title: 'Old Server Truth' } as never;

const downloadTask = (id: string, status: DownloadTask['status']): DownloadTask =>
  ({
    id,
    itemId: `item-${id}`,
    item: oldItem,
    status,
    progress: status === 'completed' ? 1 : 0,
    downloadedBytes: 0,
    totalBytes: 100,
    localPath: '',
    quality: 'original',
    createdAt: 1,
  }) as DownloadTask;

/**
 * S-data-03 r1 — drain the microtask queue so a download-store persist
 * reaches the (mock-resolved) AsyncStorage before the next assertion.
 * data-022 moved every write behind the serialized `writeChain`, so a
 * persist now lands at least one microtask after its trigger; the jest
 * async-storage mock settles on microtasks, never timers, making this
 * bounded turn loop deterministic (same idiom as downloadStore.test.ts).
 */
async function flushMicrotasks(turns = 25): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);

  // Seed every cache with unmistakable OLD-server rows — if the sweep misses
  // one, the sentinel renders as the new server's truth (the review's bug).
  useLibraryStore.setState({
    libraries: [{ id: 'lib-old' } as never],
    libraryItems: { 'lib-old': [oldItem] },
    recentlyAdded: [oldItem],
    continueWatching: [oldItem],
    searchResults: [oldItem],
    searchQuery: 'stale',
    error: 'stale error',
  });
  useFavoritesStore.setState({
    items: [oldItem],
    offset: 10,
    hasMore: true,
    error: 'stale error',
  });
  useWatchHistoryStore.setState({ items: [oldItem], loading: true, error: 'stale' });
  useSearchStore.setState({
    query: 'old query',
    results: [oldItem],
    total: 42,
    letterIndex: { letters: ['A'] } as never,
    error: 'stale',
  });
  useCollectionStore.setState({
    collections: [{ id: 'col-old' } as never],
    currentCollection: { id: 'col-old' } as never,
    currentItems: [oldItem],
    collectionsError: 'stale',
  });
  useMusicStore.setState({
    artists: [{ id: 'art-old' } as never],
    albums: [{ id: 'alb-old' } as never],
    tracks: [{ id: 'trk-old' } as never],
    nowPlaying: { id: 'np-old' } as never,
  });
  usePhotoStore.setState({
    photoLibraries: [{ id: 'plib-old' } as never],
    albums: [{ id: 'palb-old' } as never],
    currentAlbum: { id: 'palb-old' } as never,
  });
  useLiveTvStore.setState({
    channels: [{ id: 'ch-old' } as never],
    guide: [{ id: 'prog-old' } as never],
    recordings: [{ id: 'rec-old' } as never],
    seriesRules: [{ id: 'rule-old' } as never],
  });
  useProfileStore.setState({
    profiles: [{ id: 'prof-old', name: 'Old' } as never],
    activeProfile: { id: 'prof-old', name: 'Old' } as never,
    activeProfileId: 'prof-old',
    isLoading: true,
    error: 'stale',
  });
  // S-mdata-002: the admin surfaces + passkey roster are server-addressed
  // caches — unmistakable OLD-server rows so a missed sweep renders them as
  // the new server's truth.
  useAdminStore.setState({
    users: [{ id: 'user-old' } as never],
    nowPlaying: [{ id: 'np-old' } as never],
    serverSettings: { old: true } as never,
    usersLoading: true,
    usersError: 'stale',
    libraries: [{ id: 'lib-old' } as never],
    plugins: [{ name: 'plugin-old' } as never],
    backups: [{ id: 'bk-old' } as never],
    activity: [{ id: 'act-old' } as never],
    metricsSnapshot: { old: true } as never,
    relayStatus: { old: true } as never,
  });
  useWebAuthnStore.setState({
    credentials: [{ id: 'pk-old' } as never],
    loading: true,
    error: 'stale',
  });
  // Queued old-server-id mutations that could still fire post-switch:
  useSyncplayStore.setState({
    pendingPlayMedia: {
      type: 'pending_command',
      command: 'play_media',
      serverId: 'server-old',
      mediaId: 'media-old',
      title: 'Voice-picked old-server title',
      source: 'alexa',
      issuedAt: 1,
    },
  });
  useDownloadStore.setState({
    tasks: {
      't-queued': downloadTask('t-queued', 'queued'),
      't-paused': downloadTask('t-paused', 'paused'),
      // S-mdata-017: a pre-existing cancelled row (downloadTask defaults
      // localPath to '' — fileless). clearCancelled now sweeps it in the
      // cascade, which is the whole point of the immortality cure.
      't-cancelled': downloadTask('t-cancelled', 'cancelled'),
      't-downloading': downloadTask('t-downloading', 'downloading'),
      't-completed': downloadTask('t-completed', 'completed'),
      't-failed': downloadTask('t-failed', 'failed'),
    },
  });
});

describe('resetServerScopedState — every old-server cache drops (M-MOBILE-18)', () => {
  it('library/home/search rails are gone in the same frame', () => {
    resetServerScopedState();
    const s = useLibraryStore.getState();
    expect(s.libraries).toEqual([]);
    expect(s.libraryItems).toEqual({});
    expect(s.recentlyAdded).toEqual([]);
    expect(s.continueWatching).toEqual([]);
    expect(s.searchResults).toEqual([]);
    expect(s.searchQuery).toBe('');
    expect(s.error).toBeNull();
  });

  it('favorites, watch history, search, collections, music, photos, live TV and profiles are gone', () => {
    resetServerScopedState();
    expect(useFavoritesStore.getState().items).toEqual([]);
    expect(useFavoritesStore.getState().offset).toBe(0);
    expect(useWatchHistoryStore.getState().items).toEqual([]);
    expect(useSearchStore.getState().results).toEqual([]);
    expect(useSearchStore.getState().query).toBe('');
    expect(useCollectionStore.getState().collections).toEqual([]);
    expect(useCollectionStore.getState().currentItems).toEqual([]);
    expect(useMusicStore.getState().artists).toEqual([]);
    expect(useMusicStore.getState().tracks).toEqual([]);
    expect(usePhotoStore.getState().albums).toEqual([]);
    expect(useLiveTvStore.getState().channels).toEqual([]);
    expect(useLiveTvStore.getState().recordings).toEqual([]);
    expect(useProfileStore.getState().profiles).toEqual([]);
    expect(useProfileStore.getState().activeProfile).toBeNull();
  });

  it('admin rows (users/nowPlaying/settings) and passkeys are gone — empty until each loader re-fires', () => {
    // S-mdata-002 (finding mobile-data-002): the sweep's old omission. The
    // admin surfaces and the passkey roster are server-addressed caches, so
    // a hub switch must drop them in the same frame — they stay empty until
    // each screen's loader re-fires against the NEW server.
    resetServerScopedState();
    const a = useAdminStore.getState();
    expect(a.users).toEqual([]);
    expect(a.nowPlaying).toEqual([]);
    expect(a.serverSettings).toBeNull();
    expect(a.libraries).toEqual([]);
    expect(a.plugins).toEqual([]);
    expect(a.backups).toEqual([]);
    expect(a.activity).toEqual([]);
    expect(a.metricsSnapshot).toBeNull();
    expect(a.relayStatus).toBeNull();
    // No loading flag is latched behind a stale in-flight: the next loader
    // starts clean.
    expect(a.usersLoading).toBe(false);
    expect(a.usersError).toBeNull();
    const w = useWebAuthnStore.getState();
    expect(w.credentials).toEqual([]);
    expect(w.loading).toBe(false);
    expect(w.error).toBeNull();
  });

  it('watch-history reset is a LOCAL eviction — it must never fire the server DELETE', () => {
    // The review's trap in miniature: `clearHistory` is the user's destructive
    // verb; the switch cure must not silently erase the old server's history.
    resetServerScopedState();
    expect(useWatchHistoryStore.getState().items).toEqual([]);
    // api/client is jest-mocked above; if any DELETE walked out, it lands here:
    const { apiClient } = jest.requireMock('../../api/client') as {
      apiClient: Record<string, jest.Mock>;
    };
    expect(apiClient.delete).not.toHaveBeenCalled();
    expect(apiClient.post).not.toHaveBeenCalled();
    expect(apiClient.get).not.toHaveBeenCalled();
  });

  it('an unconsumed voice pick for the OLD server is discarded, never re-aimed', () => {
    resetServerScopedState();
    expect(useSyncplayStore.getState().pendingPlayMedia).toBeNull();
  });

  it('the download queue drops its old-id entries: fileless queued/paused/cancelled vanish, downloading/completed/failed keep their state', async () => {
    // S-mdata-017 (phlix-mobile-data-004): the seed's queued/paused/cancelled
    // rows are all fileless (downloadTask defaults localPath to ''), so the
    // cascade now DROPS them rather than retaining them as immortal cancelled
    // rows — cancelUnfinishedTasks drops the fileless queued/paused marks, and
    // clearCancelled sweeps the pre-existing cancelled row. Only the rows that
    // are not old-id cancellations survive.
    resetServerScopedState();
    const { tasks } = useDownloadStore.getState();
    expect(tasks['t-queued']).toBeUndefined();
    expect(tasks['t-paused']).toBeUndefined();
    expect(tasks['t-cancelled']).toBeUndefined();
    // Streaming keeps going: its signed URL was resolved from the old server
    // BEFORE the switch, so the bytes landing are content-correct anyway.
    expect(tasks['t-downloading'].status).toBe('downloading');
    expect(tasks['t-completed'].status).toBe('completed');
    expect(tasks['t-failed'].status).toBe('failed');
    // The cancel/drop must persist (the pruned map lands in the blob, so the
    // drain cannot resurrect old-id tasks on a later launch).
    // S-data-03 r1: persistTasks writes now ride the serialized writeChain
    // (data-022), which defers the setItem call itself by a microtask —
    // drain the chain before observing. The pin stays load-bearing: if the
    // cancel never starts a persist, no amount of draining produces the
    // write and this assertion still convicts.
    await flushMicrotasks();
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      'phlix_downloads_v2',
      expect.any(String)
    );
  });

  it('S-mdata-017: a cancelled row whose bytes still exist is unlinked then swept by the cascade', async () => {
    // The acceptance's "rows whose bytes still exist survive until cleared"
    // leg, seen from the cascade: cancelUnfinishedTasks keeps a file-owning
    // paused row as cancelled (unlinking its file), and the clearCancelled leg
    // that runs in the SAME sweep then forgets the row. The net effect across a
    // hub switch is that no cancelled row — fileless or file-owning — survives
    // the cascade, which is exactly what bounds the census.
    const deleteFile = jest.fn().mockResolvedValue(true);
    (NativeModules as Record<string, unknown>).PhlixDownloader = {
      documentsPath: '/Documents',
      deleteFile,
    };
    try {
      useDownloadStore.setState({
        tasks: {
          'p-file': downloadTask('p-file', 'paused'),
        },
      });
      useDownloadStore.setState((state) => ({
        tasks: { 'p-file': { ...state.tasks['p-file'], localPath: '/Documents/pf.mp4' } },
      }));
      resetServerScopedState();
      // S-mdata-018 (phlix-mobile-data-005): the forget is confirmation-gated
      // now, so the row leaves when the bridge answers true — one microtask
      // round later, not in the same frame. The fileless half of the cascade
      // still lands synchronously (the 'the download queue drops its old-id
      // entries' pin above proves that law); only the byte-owning rows wait.
      await flushMicrotasks();
      // The row is gone after the sweep (marked cancelled, then cleared).
      expect(useDownloadStore.getState().tasks['p-file']).toBeUndefined();
      // Its file was unlinked (best-effort; may fire once or twice across the
      // two verbs, but never left orphaned).
      expect(deleteFile).toHaveBeenCalledWith('/Documents/pf.mp4');
    } finally {
      delete (NativeModules as Record<string, unknown>).PhlixDownloader;
    }
  });

  // S-mdata-018 (phlix-mobile-data-005): the cascade's orphan arm. The
  // per-switch sweep cannot confirm the unlink (the bridge rejects), so the
  // row it would have forgotten is KEPT flagged — a visible orphan whose
  // bytes the meter still prices, instead of bytes no row names.
  it('S-mdata-018: a cascade unlink the bridge cannot confirm keeps the row flagged', async () => {
    const deleteFile = jest.fn().mockRejectedValue(new Error('EIO'));
    (NativeModules as Record<string, unknown>).PhlixDownloader = {
      documentsPath: '/Documents',
      deleteFile,
    };
    try {
      useDownloadStore.setState({
        tasks: {
          'p-file': { ...downloadTask('p-file', 'paused'), localPath: '/Documents/pf.mp4', downloadedBytes: 11 },
        },
      });
      resetServerScopedState();
      await flushMicrotasks();
      const row = useDownloadStore.getState().tasks['p-file'];
      expect(row).toBeDefined();
      expect(row.status).toBe('cancelled');
      expect(row.fileOrphaned).toBe(true);
      expect(useDownloadStore.getState().calculateTotalStorageUsed()).toBe(11);
    } finally {
      delete (NativeModules as Record<string, unknown>).PhlixDownloader;
    }
  });

  it('S-mdata-017: the cancelled census stays bounded across N simulated hub switches', async () => {
    // The finding's core claim, pinned: before this step every hub-server
    // switch's cancelUnfinishedTasks left a fresh batch of 'cancelled' rows in
    // the map forever (each embedding a full `item` copy), so the persisted
    // blob grew switches × library size. Now the row count must NOT grow per
    // switch — re-seeding a couple of queued rows between switches and sweeping
    // must return to the same steady-state census.
    const seedQueued = (n: number) => {
      const tasks: Record<string, DownloadTask> = {};
      for (let i = 0; i < n; i++) {
        tasks[`q-${i}`] = downloadTask(`q-${i}`, 'queued');
      }
      useDownloadStore.setState({ tasks });
    };
    seedQueued(5);
    resetServerScopedState();
    await flushMicrotasks();
    const censusAfterFirst = Object.keys(useDownloadStore.getState().tasks).length;
    // Fileless queued rows are dropped, so the first sweep empties them all.
    expect(censusAfterFirst).toBe(0);

    // Simulate 9 more switches, each re-adding a fresh batch of old-id queued
    // rows (as a user downloading on each server would). The census after each
    // sweep must stay at 0 — it never accumulates.
    for (let switchNo = 0; switchNo < 9; switchNo++) {
      seedQueued(5);
      resetServerScopedState();
      await flushMicrotasks();
      expect(Object.keys(useDownloadStore.getState().tasks).length).toBe(0);
    }
  });

  it('the persisted profile PIN survives in-memory reset — a foreign id rehydrates inert', () => {
    resetServerScopedState();
    expect(useProfileStore.getState().activeProfileId).toBeNull();
    expect(AsyncStorage.removeItem).not.toHaveBeenCalledWith('phlix_active_profile_id');
  });

  it('a repeat sweep is inert: no fresh cancels, no duplicate persist', async () => {
    resetServerScopedState();
    // S-data-03 r1: the first sweep's persist is chained (deferred by at
    // least a microtask), so it must LAND and be drained before mockClear —
    // otherwise a late write from the FIRST sweep could race the negative
    // assertion below, and the inertness check would pass for the wrong
    // reason (or fail for the wrong one).
    await flushMicrotasks();
    (AsyncStorage.setItem as jest.Mock).mockClear();

    resetServerScopedState();

    // Second sweep started nothing: drain again, then observe genuine silence.
    await flushMicrotasks();
    expect(AsyncStorage.setItem).not.toHaveBeenCalled(); // nothing queued left
    // S-mdata-017: the fileless queued/paused/cancelled seed rows were DROPPED
    // by the first sweep (no persist-then-retain), so they are absent, not
    // 'cancelled'. The live downloading row survives untouched.
    expect(useDownloadStore.getState().tasks['t-queued']).toBeUndefined();
    expect(useDownloadStore.getState().tasks['t-cancelled']).toBeUndefined();
    expect(useDownloadStore.getState().tasks['t-downloading'].status).toBe('downloading');
  });

  it('the syncplay ROOM a user is still in is NOT silently blanked (M-MOBILE-16 law)', () => {
    useSyncplayStore.setState({
      currentGroup: { id: 'group-old', name: 'Movie night' } as never,
      isConnected: true,
    });
    resetServerScopedState();
    // The socket is still live in the old server's room; pretending the join
    // ended would lie about the user's own state. Room lifecycle is driven by
    // the socket's reality (explicit leave / server word), not by cache sweeps.
    expect(useSyncplayStore.getState().currentGroup).not.toBeNull();
    expect(useSyncplayStore.getState().isConnected).toBe(true);
  });

  it('the swept-store set has zero drift from the cascade source (S-mdata-002)', () => {
    // The law this step extends: every read-cache store the cascade resets
    // must be enumerated here, and every enumerated store must actually be
    // reset in the source. Add a `X.getState().reset()` to serverScope.ts (or
    // drop one) without updating this list and the two sets diverge — red.
    // This is what pins the admin/webauthn addition: they cannot silently
    // leave the sweep again.
    const src = fs.readFileSync(
      path.resolve(__dirname, '../serverScope.ts'),
      'utf8'
    );
    const inSource = [
      ...new Set(
        [...src.matchAll(/(use[A-Za-z0-9]+Store)\.getState\(\)\.reset\(\)/g)].map(
          (m) => m[1]
        )
      ),
    ].sort();
    const ENUMERATED = [
      'useCollectionStore',
      'useFavoritesStore',
      'useHubRequestsStore',
      'useLibraryStore',
      'useLiveTvStore',
      'useMusicStore',
      'usePhotoStore',
      'useProfileStore',
      'useSearchStore',
      'useSharedWithMeStore',
      'useWatchHistoryStore',
      // S-mdata-002: the two that joined the sweep.
      'useAdminStore',
      'useWebAuthnStore',
    ].sort();
    // Set equality (no element only in one side).
    expect(inSource).toEqual(ENUMERATED);
  });
});
