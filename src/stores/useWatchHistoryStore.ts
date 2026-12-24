/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/useWatchHistoryStore.ts
//
// Watch history store (P4-S6). Holds the list of recently watched items
// plus actions to delete individual items or clear all history.

import { create } from 'zustand';
import { userManager } from '../api/UserManager';
// S-data-21 (phlix-mobile-data-006): error slots go through the code-first
// apiErrorMessage choke point (MW-022 law), never raw Error.message passthrough.
import { apiErrorMessage } from '../api/client';
import type { MediaItem } from '../types/media';

interface WatchHistoryState {
  items: MediaItem[];
  loading: boolean;
  error: string | null;

  /** Load watch history (replace list). */
  loadHistory: () => Promise<void>;
  /** Delete a single item from history. */
  deleteItem: (mediaItemId: string) => Promise<void>;
  /** Clear all watch history. */
  clearHistory: () => Promise<void>;
  /**
   * Drop the loaded list WITHOUT any server call (M-MOBILE-18): the rows
   * belong to the previous active server — a hub server switch invalidates
   * them. `clearHistory` is the user's DELETE (writes to the server); this
   * is the local cache eviction.
   */
  reset: () => void;
}

const initialState = {
  items: [] as MediaItem[],
  loading: false,
  error: null as string | null,
};

/**
 * S-mdata-021 (phlix-mobile-data-011): module-level epoch disarming the
 * in-flight load (M-MOBILE-18 async-writer law, src/store/serverScope.ts).
 * The hub server switch calls reset() while a loadHistory is still awaiting
 * the wire; unguarded, the OLD server's promise then repopulates the cache
 * the sweep just dropped — the old rows present as new-server truth. reset()
 * bumps the epoch; a writer that captured an older value skips every
 * post-await set().
 */
let resetEpoch = 0;

export const useWatchHistoryStore = create<WatchHistoryState>((set, get) => ({
  ...initialState,

  loadHistory: async () => {
    if (get().loading) {
      return;
    }
    const epoch = resetEpoch;
    set({ loading: true, error: null });
    try {
      const items = await userManager.getRecentlyWatched();
      if (epoch !== resetEpoch) {
        // The server switched mid-flight: these rows belong to the previous
        // server and reset() already dropped them — do not repopulate.
        return;
      }
      set({ items, loading: false });
    } catch (error) {
      if (epoch !== resetEpoch) {
        return;
      }
      set({
        error: apiErrorMessage(error, 'Failed to load watch history'),
        loading: false,
      });
    }
  },

  deleteItem: async (mediaItemId) => {
    try {
      await userManager.deleteHistoryItem(mediaItemId);
      set((state) => ({
        items: state.items.filter((i) => i.id !== mediaItemId),
      }));
    } catch (error) {
      set({ error: apiErrorMessage(error, 'Failed to delete item') });
      throw error;
    }
  },

  clearHistory: async () => {
    try {
      await userManager.clearHistory();
      set({ items: [] });
    } catch (error) {
      set({ error: apiErrorMessage(error, 'Failed to clear history') });
      throw error;
    }
  },

  reset: () => {
    // Arm the disarm BEFORE the sweep: any loadHistory still awaiting the
    // wire captured the previous epoch and must not write back (S-mdata-021).
    resetEpoch += 1;
    // S-mdata-026: fresh rail per reset — the module-level seed array must
    // never be handed out again (syncplayStore.ts law).
    set({ ...initialState, items: [] });
  },
}));
