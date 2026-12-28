/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/__tests__/useQueueStore.test.ts
//
// S-mobile-once-07 (finding mobile-once-005): the queue store's index laws —
// shuffle is a Fisher-Yates PERMUTATION (pinned against an injected rand, so
// the LAW is tested, not an RNG draw), repeat has the three documented
// semantics, and the end-of-queue stop is explicit. The pure functions carry
// the law; the store methods are thin cursor mutators over them, pinned here
// end-to-end.

import {
  buildShuffleOrder,
  endAdvanceIndex,
  nextRepeatMode,
  nextUserIndex,
  prevUserIndex,
  useQueueStore,
  type QueueTrack,
} from '../useQueueStore';

const qt = (id: string): QueueTrack => ({
  id,
  name: `Track ${id}`,
  artist: 'Artist',
  album: 'Album',
});

const three = [qt('a'), qt('b'), qt('c')];

beforeEach(() => {
  useQueueStore.getState().clear();
});

describe('buildShuffleOrder — the permutation law', () => {
  it('is a permutation: every index exactly once', () => {
    const order = buildShuffleOrder(10, Math.random);
    expect([...order].sort((x, y) => x - y)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('length 0 and 1 degenerate to themselves', () => {
    expect(buildShuffleOrder(0, () => 0)).toEqual([]);
    expect(buildShuffleOrder(1, () => 0)).toEqual([0]);
  });

  it('a rand pinned to 0 rotates the front index to the back (each pass swaps i with 0)', () => {
    // i=3: swap(3,0) → [3,1,2,0]; i=2: swap(2,0) → [2,1,3,0]; i=1: swap(1,0)
    // → [1,2,3,0]. Pinned against the exact trace, not a vibe.
    expect(buildShuffleOrder(4, () => 0)).toEqual([1, 2, 3, 0]);
  });

  it('a rand pinned just under 1 leaves the order untouched', () => {
    expect(buildShuffleOrder(4, () => 0.999999)).toEqual([0, 1, 2, 3]);
  });
});

describe('nextRepeatMode — the dock cycle', () => {
  it('off → all → one → off', () => {
    expect(nextRepeatMode('off')).toBe('all');
    expect(nextRepeatMode('all')).toBe('one');
    expect(nextRepeatMode('one')).toBe('off');
  });
});

describe('nextUserIndex / endAdvanceIndex / prevUserIndex — the cursor law', () => {
  it('linear next walks forward and stops at the tail (repeat off)', () => {
    expect(nextUserIndex(0, 3, null, 'off')).toBe(1);
    expect(nextUserIndex(2, 3, null, 'off')).toBeNull();
  });

  it('repeat all wraps linearly at the tail', () => {
    expect(nextUserIndex(2, 3, null, 'all')).toBe(0);
  });

  it('shuffle next follows the PERMUTATION, not the array', () => {
    const order = [2, 0, 1]; // a=1, b=2, c=0 in playback slots
    expect(nextUserIndex(2, 3, order, 'off')).toBe(0); // c → a
    expect(nextUserIndex(0, 3, order, 'off')).toBe(1); // a → b
    expect(nextUserIndex(1, 3, order, 'off')).toBeNull(); // b is the shuffled tail
  });

  it('shuffle tail wraps to the permutation front on repeat all', () => {
    expect(nextUserIndex(1, 3, [2, 0, 1], 'all')).toBe(2);
  });

  it('end advance re-delivers the current index on repeat one', () => {
    expect(endAdvanceIndex(1, 3, null, 'one')).toBe(1);
    expect(endAdvanceIndex(1, 3, [2, 0, 1], 'one')).toBe(1);
  });

  it('end advance without repeat one is the user-next law', () => {
    expect(endAdvanceIndex(0, 3, null, 'all')).toBe(1);
    expect(endAdvanceIndex(2, 3, null, 'all')).toBe(0);
    expect(endAdvanceIndex(2, 3, null, 'off')).toBeNull();
  });

  it('prev steps back in the active order; the front restarts, never wraps', () => {
    expect(prevUserIndex(2, 3, null)).toBe(1);
    expect(prevUserIndex(0, 3, null)).toBe(0);
    const order = [2, 0, 1];
    expect(prevUserIndex(0, 3, order)).toBe(2); // a's shuffled predecessor is c
    expect(prevUserIndex(2, 3, order)).toBe(2); // the front of the permutation restarts
  });

  it('an invalid cursor answers null everywhere (no active queue)', () => {
    expect(nextUserIndex(-1, 3, null, 'all')).toBeNull();
    expect(prevUserIndex(0, 0, null)).toBeNull();
    expect(endAdvanceIndex(5, 3, null, 'one')).toBeNull();
  });
});

describe('useQueueStore — cursor mutators over the law', () => {
  it('setQueue clamps the start index and discloses the source', () => {
    useQueueStore.getState().setQueue(three, 99, 'Album');
    let state = useQueueStore.getState();
    expect(state.currentIndex).toBe(2);
    expect(state.source).toBe('Album');
    expect(state.currentTrack()?.id).toBe('c');

    useQueueStore.getState().setQueue(three, -5, 'Album');
    state = useQueueStore.getState();
    expect(state.currentIndex).toBe(0);
  });

  it('setQueue with an empty list clears the queue', () => {
    useQueueStore.getState().setQueue(three, 0, 'Album');
    useQueueStore.getState().setQueue([], 0);
    const state = useQueueStore.getState();
    expect(state.tracks).toEqual([]);
    expect(state.currentIndex).toBe(-1);
    expect(state.ownsItem('a')).toBe(false);
  });

  it('setQueue PRESERVES the user modes but rebuilds the permutation', () => {
    useQueueStore.getState().setQueue(three, 0);
    useQueueStore.getState().toggleShuffle();
    useQueueStore.getState().setRepeat('all');
    const firstOrder = useQueueStore.getState().shuffleOrder;
    useQueueStore.getState().setQueue([qt('a'), qt('b')], 1, 'Other');
    const state = useQueueStore.getState();
    expect(state.shuffle).toBe(true);
    expect(state.repeat).toBe('all');
    expect(state.shuffleOrder).not.toBe(firstOrder);
    expect(state.shuffleOrder).toHaveLength(2);
  });

  it('advanceAtEnd walks the queue and stops at the tail (repeat off)', () => {
    useQueueStore.getState().setQueue(three, 0);
    expect(useQueueStore.getState().advanceAtEnd()?.id).toBe('b');
    expect(useQueueStore.getState().advanceAtEnd()?.id).toBe('c');
    expect(useQueueStore.getState().advanceAtEnd()).toBeNull();
    // The stop never moved the cursor.
    expect(useQueueStore.getState().currentIndex).toBe(2);
  });

  it('peekNextAtEnd is the end law READ, never written (S-monce-045)', () => {
    useQueueStore.getState().setQueue(three, 0);
    // Same successor advanceAtEnd would deliver, same repeat/shuffle law…
    expect(useQueueStore.getState().peekNextAtEnd()?.id).toBe('b');
    // …but the cursor is UNTOUCHED: a countdown cancel leaves the queue where
    // it was, and the real advance still lands on the peeked row.
    expect(useQueueStore.getState().currentIndex).toBe(0);
    useQueueStore.getState().setRepeat('one');
    expect(useQueueStore.getState().peekNextAtEnd()?.id).toBe('a');
    useQueueStore.getState().setRepeat('off');
    expect(useQueueStore.getState().advanceAtEnd()?.id).toBe('b');
    // At the tail (repeat off) the disclosed stop peeks null too.
    useQueueStore.getState().advanceAtEnd();
    expect(useQueueStore.getState().peekNextAtEnd()).toBeNull();
    expect(useQueueStore.getState().currentIndex).toBe(2);
  });

  it('advanceAtEnd on repeat one re-delivers the current track', () => {
    useQueueStore.getState().setQueue(three, 1);
    useQueueStore.getState().setRepeat('one');
    expect(useQueueStore.getState().advanceAtEnd()?.id).toBe('b');
    expect(useQueueStore.getState().currentIndex).toBe(1);
  });

  it('nextTrack/previousTrack move the cursor both ways; next stops at the tail', () => {
    useQueueStore.getState().setQueue(three, 1);
    expect(useQueueStore.getState().nextTrack()?.id).toBe('c');
    expect(useQueueStore.getState().nextTrack()).toBeNull();
    expect(useQueueStore.getState().previousTrack()?.id).toBe('b');
  });

  it('toggleShuffle reorders subsequent nexts through the permutation', () => {
    useQueueStore.getState().setQueue([qt('a'), qt('b'), qt('c'), qt('d')], 0);
    useQueueStore.getState().toggleShuffle();
    const state = useQueueStore.getState();
    expect(state.shuffle).toBe(true);
    expect(state.shuffleOrder).toHaveLength(4);
    // The successor of the CURRENT index is whatever the permutation puts
    // after it — pin it against the order the store itself holds.
    const order = state.shuffleOrder as number[];
    const pos = order.indexOf(0);
    const expectedNext = pos + 1 < order.length ? ['a', 'b', 'c', 'd'][order[pos + 1]] : null;
    expect(useQueueStore.getState().nextTrack()?.id ?? null).toBe(expectedNext);
    useQueueStore.getState().toggleShuffle();
    expect(useQueueStore.getState().shuffleOrder).toBeNull();
  });

  it('ownsItem is the advance seam gate: true only for queued ids', () => {
    useQueueStore.getState().setQueue(three, 0, 'Album');
    expect(useQueueStore.getState().ownsItem('b')).toBe(true);
    expect(useQueueStore.getState().ownsItem('zzz')).toBe(false);
    useQueueStore.getState().clear();
    expect(useQueueStore.getState().ownsItem('b')).toBe(false);
  });

  it('clear resets every slot to the initial state', () => {
    useQueueStore.getState().setQueue(three, 1, 'Album');
    useQueueStore.getState().toggleShuffle();
    useQueueStore.getState().setRepeat('one');
    useQueueStore.getState().clear();
    const state = useQueueStore.getState();
    expect(state.tracks).toEqual([]);
    expect(state.currentIndex).toBe(-1);
    expect(state.shuffle).toBe(false);
    expect(state.shuffleOrder).toBeNull();
    expect(state.repeat).toBe('off');
    expect(state.source).toBeNull();
  });
});
