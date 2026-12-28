/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/useQueueStore.ts
//
// S-mobile-once-07 (phlix-mobile-client__once::S-monce-007, finding
// mobile-once-005): the JS queue behind continuous album play. A track tap in
// MusicAlbumScreen builds the queue from the on-screen (already disc/track
// sorted) track list; PlayerScreen's advance seam consumes it at 'ended' —
// queue-first, ahead of the episode autoplay toggle, because the tap is an
// explicit intent to play the album — and MiniPlayerDock exposes explicit
// next/prev plus the shuffle/repeat modes outside the player screen.
//
// The index laws are exported as pure functions: shuffle is a Fisher-Yates
// permutation over the track indexes with an injectable random source, so the
// unit tests pin the LAW, not an RNG draw. End-of-queue with repeat 'off' is
// the disclosed stop — there is no next-album walk and no background-audio
// bed on either native bridge (README discloses both).

import { create } from 'zustand';

export type RepeatMode = 'off' | 'all' | 'one';

/** One queued item — display fields only; playback is driven by `id`. */
export interface QueueTrack {
  id: string;
  name: string;
  artist: string | null;
  album: string | null;
}

/** Fisher-Yates over [0, length). `rand` must return values in [0, 1). */
export function buildShuffleOrder(length: number, rand: () => number): number[] {
  const order = Array.from({ length }, (_, index) => index);
  for (let i = length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const swap = order[i];
    order[i] = order[j];
    order[j] = swap;
  }
  return order;
}

/** The dock's repeat cycle: off → all → one → off. */
export function nextRepeatMode(mode: RepeatMode): RepeatMode {
  if (mode === 'off') {
    return 'all';
  }
  return mode === 'all' ? 'one' : 'off';
}

function cursorValid(currentIndex: number, length: number): boolean {
  return length > 0 && currentIndex >= 0 && currentIndex < length;
}

/**
 * User-initiated next. In shuffle the successor is whatever follows the
 * current index in the permutation; linearly it is the next index. At the
 * tail, repeat 'all' wraps to the front (shuffle: to the permutation's first
 * slot); otherwise null — the end-of-album stop.
 */
export function nextUserIndex(
  currentIndex: number,
  length: number,
  shuffleOrder: number[] | null,
  repeat: RepeatMode,
): number | null {
  if (!cursorValid(currentIndex, length)) {
    return null;
  }
  if (shuffleOrder !== null) {
    const pos = shuffleOrder.indexOf(currentIndex);
    if (pos !== -1 && pos + 1 < shuffleOrder.length) {
      return shuffleOrder[pos + 1];
    }
    return repeat === 'all' && shuffleOrder.length > 0 ? shuffleOrder[0] : null;
  }
  if (currentIndex + 1 < length) {
    return currentIndex + 1;
  }
  return repeat === 'all' ? 0 : null;
}

/**
 * End-of-playback law: repeat 'one' re-delivers the current index (the
 * advance seam replace()s the same id, which remounts the player from 0);
 * otherwise the user-next law.
 */
export function endAdvanceIndex(
  currentIndex: number,
  length: number,
  shuffleOrder: number[] | null,
  repeat: RepeatMode,
): number | null {
  if (repeat === 'one' && cursorValid(currentIndex, length)) {
    return currentIndex;
  }
  return nextUserIndex(currentIndex, length, shuffleOrder, repeat);
}

/**
 * Explicit previous: one back in the active order. At the front it restarts
 * the front track (the every-player convention — prev never wraps backward).
 */
export function prevUserIndex(
  currentIndex: number,
  length: number,
  shuffleOrder: number[] | null,
): number | null {
  if (!cursorValid(currentIndex, length)) {
    return null;
  }
  if (shuffleOrder !== null) {
    const pos = shuffleOrder.indexOf(currentIndex);
    if (pos > 0) {
      return shuffleOrder[pos - 1];
    }
    return shuffleOrder.length > 0 ? shuffleOrder[0] : null;
  }
  return currentIndex > 0 ? currentIndex - 1 : 0;
}

interface QueueState {
  tracks: QueueTrack[];
  /** -1 = no active queue. */
  currentIndex: number;
  shuffle: boolean;
  /** Permutation of track indexes while shuffle is ON; null while OFF. */
  shuffleOrder: number[] | null;
  repeat: RepeatMode;
  /** What built the queue (album name) — the dock's disclosure label. */
  source: string | null;

  /** Replace the whole queue; `startIndex` clamps into range. */
  setQueue: (tracks: QueueTrack[], startIndex: number, source?: string | null) => void;
  clear: () => void;
  /** Does the active queue own this media id (the advance seam's gate)? */
  ownsItem: (itemId: string) => boolean;
  currentTrack: () => QueueTrack | null;
  /** Player end-of-track seam: end-law advance, mutating the cursor. */
  advanceAtEnd: () => QueueTrack | null;
  /**
   * S-monce-045 (finding mobile-once-062): the END-LAW PEEK — the row
   * `advanceAtEnd` WOULD deliver, without moving the cursor. The autoplay
   * countdown sheet announces this row; the cursor only moves when the
   * countdown confirms (a cancel must leave the queue exactly where it was).
   */
  peekNextAtEnd: () => QueueTrack | null;
  /** Dock explicit next. */
  nextTrack: () => QueueTrack | null;
  /** Dock explicit previous. */
  previousTrack: () => QueueTrack | null;
  toggleShuffle: () => void;
  setRepeat: (mode: RepeatMode) => void;
}

const initialState = {
  tracks: [] as QueueTrack[],
  currentIndex: -1,
  shuffle: false,
  shuffleOrder: null as number[] | null,
  repeat: 'off' as RepeatMode,
  source: null as string | null,
};

export const useQueueStore = create<QueueState>((set, get) => ({
  ...initialState,

  setQueue: (tracks, startIndex, source = null) => {
    if (tracks.length === 0) {
      // S-mdata-026: fresh rail per wipe — the module-level seed array must
      // never be handed out again (syncplayStore.ts law).
      set({ ...initialState, tracks: [] });
      return;
    }
    // The modes are USER state — shuffle/repeat survive a re-tap into the
    // same album; only the permutation is rebuilt for the new length.
    const { shuffle } = get();
    const clamped = Math.min(Math.max(startIndex, 0), tracks.length - 1);
    set({
      tracks,
      currentIndex: clamped,
      shuffleOrder: shuffle ? buildShuffleOrder(tracks.length, Math.random) : null,
      source,
    });
  },

  // S-mdata-026: fresh rail per clear (syncplayStore.ts law).
  clear: () => set({ ...initialState, tracks: [] }),

  ownsItem: (itemId) => get().tracks.some((track) => track.id === itemId),

  currentTrack: () => {
    const { tracks, currentIndex } = get();
    return cursorValid(currentIndex, tracks.length) ? tracks[currentIndex] : null;
  },

  advanceAtEnd: () => {
    const { tracks, currentIndex, shuffleOrder, repeat } = get();
    const next = endAdvanceIndex(currentIndex, tracks.length, shuffleOrder, repeat);
    if (next === null) {
      return null; // exhausted with repeat 'off': the disclosed stop
    }
    set({ currentIndex: next });
    return tracks[next];
  },

  // S-monce-045: the same end law read, never written (see the interface
  // comment). Deliberately NOT `advanceAtEnd` + rollback — the cursor is the
  // single mutable truth and only the real advance touches it.
  peekNextAtEnd: () => {
    const { tracks, currentIndex, shuffleOrder, repeat } = get();
    const next = endAdvanceIndex(currentIndex, tracks.length, shuffleOrder, repeat);
    return next === null ? null : tracks[next];
  },

  nextTrack: () => {
    const { tracks, currentIndex, shuffleOrder, repeat } = get();
    const next = nextUserIndex(currentIndex, tracks.length, shuffleOrder, repeat);
    if (next === null) {
      return null;
    }
    set({ currentIndex: next });
    return tracks[next];
  },

  previousTrack: () => {
    const { tracks, currentIndex, shuffleOrder } = get();
    const prev = prevUserIndex(currentIndex, tracks.length, shuffleOrder);
    if (prev === null) {
      return null;
    }
    set({ currentIndex: prev });
    return tracks[prev];
  },

  toggleShuffle: () => {
    const { shuffle, tracks } = get();
    if (shuffle) {
      set({ shuffle: false, shuffleOrder: null });
    } else {
      set({
        shuffle: true,
        shuffleOrder: tracks.length > 0 ? buildShuffleOrder(tracks.length, Math.random) : null,
      });
    }
  },

  setRepeat: (mode) => set({ repeat: mode }),
}));
