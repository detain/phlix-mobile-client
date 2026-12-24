/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/__tests__/resetFreshArrays.test.ts
import { usePlayerStore } from '../usePlayerStore';
import { useLibraryStore } from '../useLibraryStore';
import { useWatchHistoryStore } from '../useWatchHistoryStore';
import { useFavoritesStore } from '../useFavoritesStore';
import { useQueueStore } from '../useQueueStore';
import { useCollectionStore } from '../useCollectionStore';
import { useWebAuthnStore } from '../useWebAuthnStore';
import { useMusicStore } from '../useMusicStore';
import { useHubRequestsStore } from '../useHubRequestsStore';
import { useLiveTvStore } from '../useLiveTvStore';
import { usePhotoStore } from '../usePhotoStore';
import { useSearchStore } from '../useSearchStore';
import { useSharedWithMeStore } from '../useSharedWithMeStore';
import { useSyncplayStore } from '../../store/syncplayStore';

/**
 * S-mdata-026 (mobile-data-047) guard: every reset()-style wipe must
 * re-allocate each array/object seed with a fresh literal, per the
 * syncplayStore.ts law (S-mobile-once-35). `initialState` is module-level,
 * and `{ ...initialState }` copies the seed SLOTS — handing the SAME
 * reference to every session — so one consumer's in-place sort/push would
 * bleed into the next session. These tests pin the closed trap: after a
 * wipe the rail is never the reference a previous wipe handed out, and an
 * in-place mutation of the handed-out array does not survive the next wipe.
 * The wholesale-replace setters are the cure's counterpart and stay as-is.
 */

const expectFreshArray = (reset: () => void, read: () => readonly unknown[]) => {
  reset();
  const first = read();
  expect(first).toEqual([]);
  (first as unknown[]).push('sentinel'); // the in-place bleed the trap allowed
  reset();
  const second = read();
  expect(second).not.toBe(first); // never the module-level seed reference again
  expect(second).toEqual([]);
};

const expectFreshObject = (reset: () => void, read: () => Record<string, unknown>) => {
  reset();
  const first = read();
  expect(first).toEqual({});
  first.sentinel = 1; // the in-place bleed the trap allowed
  reset();
  const second = read();
  expect(second).not.toBe(first); // never the module-level seed reference again
  expect(second).toEqual({});
};

describe('reset() reallocates array state in the store family (S-mdata-026)', () => {
  const playerReset = () => usePlayerStore.getState().reset();
  const libraryReset = () => useLibraryStore.getState().reset();
  const watchHistoryReset = () => useWatchHistoryStore.getState().reset();
  const favoritesReset = () => useFavoritesStore.getState().reset();
  const queueClear = () => useQueueStore.getState().clear();
  const collectionReset = () => useCollectionStore.getState().reset();
  const webAuthnReset = () => useWebAuthnStore.getState().reset();
  const musicReset = () => useMusicStore.getState().reset();
  const hubRequestsReset = () => useHubRequestsStore.getState().reset();
  const liveTvReset = () => useLiveTvStore.getState().reset();
  const photoReset = () => usePhotoStore.getState().reset();
  const searchReset = () => useSearchStore.getState().reset();
  const sharedReset = () => useSharedWithMeStore.getState().reset();
  const syncplayReset = () => useSyncplayStore.getState().reset();

  const rails: Array<readonly [string, () => void, () => readonly unknown[]]> = [
    ['usePlayerStore.subtitleTracks', playerReset, () => usePlayerStore.getState().subtitleTracks],
    ['usePlayerStore.audioTracks', playerReset, () => usePlayerStore.getState().audioTracks],
    ['useLibraryStore.libraries', libraryReset, () => useLibraryStore.getState().libraries],
    ['useLibraryStore.recentlyAdded', libraryReset, () => useLibraryStore.getState().recentlyAdded],
    ['useLibraryStore.continueWatching', libraryReset, () => useLibraryStore.getState().continueWatching],
    ['useLibraryStore.searchResults', libraryReset, () => useLibraryStore.getState().searchResults],
    ['useWatchHistoryStore.items', watchHistoryReset, () => useWatchHistoryStore.getState().items],
    ['useFavoritesStore.items', favoritesReset, () => useFavoritesStore.getState().items],
    ['useQueueStore.tracks', queueClear, () => useQueueStore.getState().tracks],
    ['useCollectionStore.collections', collectionReset, () => useCollectionStore.getState().collections],
    ['useCollectionStore.currentItems', collectionReset, () => useCollectionStore.getState().currentItems],
    ['useWebAuthnStore.credentials', webAuthnReset, () => useWebAuthnStore.getState().credentials],
    ['useMusicStore.artists', musicReset, () => useMusicStore.getState().artists],
    ['useMusicStore.albums', musicReset, () => useMusicStore.getState().albums],
    ['useMusicStore.tracks', musicReset, () => useMusicStore.getState().tracks],
    ['useHubRequestsStore.requests', hubRequestsReset, () => useHubRequestsStore.getState().requests],
    ['useLiveTvStore.channels', liveTvReset, () => useLiveTvStore.getState().channels],
    ['useLiveTvStore.guide', liveTvReset, () => useLiveTvStore.getState().guide],
    ['useLiveTvStore.recordings', liveTvReset, () => useLiveTvStore.getState().recordings],
    ['useLiveTvStore.upcoming', liveTvReset, () => useLiveTvStore.getState().upcoming],
    ['useLiveTvStore.seriesRules', liveTvReset, () => useLiveTvStore.getState().seriesRules],
    ['usePhotoStore.photoLibraries', photoReset, () => usePhotoStore.getState().photoLibraries],
    ['usePhotoStore.albums', photoReset, () => usePhotoStore.getState().albums],
    ['useSearchStore.results', searchReset, () => useSearchStore.getState().results],
    ['useSharedWithMeStore.shares', sharedReset, () => useSharedWithMeStore.getState().shares],
    ['useSyncplayStore.playbackQueue', syncplayReset, () => useSyncplayStore.getState().playbackQueue],
    ['useSyncplayStore.chatTypingMembers', syncplayReset, () => useSyncplayStore.getState().chatTypingMembers],
  ];

  it.each(rails)('%s hands out a fresh array on every wipe', (_label, reset, read) => {
    expectFreshArray(reset, read);
  });

  const objectSeeds: Array<readonly [string, () => void, () => Record<string, unknown>]> = [
    ['useLibraryStore.libraryItems', libraryReset, () => useLibraryStore.getState().libraryItems],
    [
      'useLibraryStore.filters',
      libraryReset,
      () => useLibraryStore.getState().filters as unknown as Record<string, unknown>,
    ],
    [
      'useSearchStore.filters',
      searchReset,
      () => useSearchStore.getState().filters as unknown as Record<string, unknown>,
    ],
  ];

  it.each(objectSeeds)('%s hands out a fresh object on every wipe', (_label, reset, read) => {
    expectFreshObject(reset, read);
  });
});
