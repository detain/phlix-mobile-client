/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/useCollectionStore.ts
import { create } from 'zustand';
import { collectionManager } from '../api/CollectionManager';
// S-data-21 (phlix-mobile-data-006): error slots go through the code-first
// apiErrorMessage choke point (MW-022 law), never raw Error.message passthrough.
import { apiErrorMessage } from '../api/client';
import type { MediaItem } from '../types/media';
import type {
  Collection,
  CreateCollectionInput,
  UpdateCollectionInput,
} from '../types/collection';

/**
 * Collections store (slice E10a). Holds the full collection list plus the
 * currently-open collection and its items, with section-scoped loading/error.
 *
 * Convention (matches useLiveTvStore):
 *   - LOADERS (`loadCollections`, `loadCollection`) swallow errors into the
 *     section `*Error` (screens render an ErrorView).
 *   - MUTATORS (`createCollection`/`updateCollection`/`deleteCollection`/
 *     `addItem`/`removeItem`/`refresh`) set `error` AND rethrow so the calling
 *     screen can surface an Alert, then refresh the relevant state on success
 *     (create/delete reload the list; addItem/removeItem/refresh reload the
 *     currently-open collection).
 */
interface CollectionState {
  // List of all collections
  collections: Collection[];
  collectionsLoading: boolean;
  collectionsError: string | null;

  // Currently-open collection + its items
  currentCollection: Collection | null;
  currentItems: MediaItem[];
  currentLoading: boolean;
  currentError: string | null;

  // Loaders (swallow → section error)
  loadCollections: () => Promise<void>;
  loadCollection: (id: string) => Promise<void>;

  // Mutators (rethrow)
  createCollection: (input: CreateCollectionInput) => Promise<Collection>;
  updateCollection: (
    id: string,
    input: UpdateCollectionInput
  ) => Promise<Collection>;
  deleteCollection: (id: string) => Promise<void>;
  addItem: (id: string, mediaItemId: string) => Promise<void>;
  bulkAdd: (id: string, mediaItemIds: string[]) => Promise<void>;
  removeItem: (id: string, mediaItemId: string) => Promise<void>;
  refresh: (id: string) => Promise<void>;

  reset: () => void;
}

const initialState = {
  collections: [] as Collection[],
  collectionsLoading: false,
  collectionsError: null as string | null,
  currentCollection: null as Collection | null,
  currentItems: [] as MediaItem[],
  currentLoading: false,
  currentError: null as string | null,
};

/**
 * S-mdata-024 (mobile-data-021): per-slot request sequence (the MOB-5
 * ratified cure, same law as useSearchStore): every load claims a new token
 * and only the holder of the newest token may write its slot — rows, error
 * and loading alike — so a response for the previously-open entity can never
 * paint the current one: last-resolver-wins becomes latest-request-wins.
 * Two slots, two counters on purpose: a list reload must never strand the
 * detail spinner (and vice versa) the way one shared counter would.
 */
let collectionsSeq = 0;
let currentSeq = 0;

export const useCollectionStore = create<CollectionState>((set, get) => ({
  ...initialState,

  // ── Loaders ──
  loadCollections: async () => {
    const seq = ++collectionsSeq;
    set({ collectionsLoading: true, collectionsError: null });
    try {
      const collections = await collectionManager.getCollections();
      if (seq !== collectionsSeq) {
        return;
      }
      set({ collections, collectionsLoading: false });
    } catch (error) {
      if (seq !== collectionsSeq) {
        return;
      }
      set({
        collectionsError: apiErrorMessage(error, 'Failed to load collections'),
        collectionsLoading: false,
      });
    }
  },

  loadCollection: async (id: string) => {
    const seq = ++currentSeq;
    set({ currentLoading: true, currentError: null });
    try {
      const { collection, items } = await collectionManager.getCollection(id);
      if (seq !== currentSeq) {
        return;
      }
      set({
        currentCollection: collection,
        currentItems: items,
        currentLoading: false,
      });
    } catch (error) {
      if (seq !== currentSeq) {
        return;
      }
      set({
        currentError: apiErrorMessage(error, 'Failed to load collection'),
        currentLoading: false,
      });
    }
  },

  // ── Mutators (rethrow) ──
  createCollection: async (input: CreateCollectionInput) => {
    set({ collectionsError: null });
    try {
      const collection = await collectionManager.createCollection(input);
      // Reload the list so the new collection appears in order.
      await get().loadCollections();
      return collection;
    } catch (error) {
      set({ collectionsError: apiErrorMessage(error, 'Failed to create collection') });
      throw error;
    }
  },

  updateCollection: async (id: string, input: UpdateCollectionInput) => {
    set({ collectionsError: null });
    try {
      const collection = await collectionManager.updateCollection(id, input);
      set((state) => ({
        collections: state.collections.map((c) =>
          c.id === id ? collection : c
        ),
        currentCollection:
          state.currentCollection?.id === id
            ? collection
            : state.currentCollection,
      }));
      return collection;
    } catch (error) {
      set({ collectionsError: apiErrorMessage(error, 'Failed to update collection') });
      throw error;
    }
  },

  deleteCollection: async (id: string) => {
    set({ collectionsError: null });
    try {
      await collectionManager.deleteCollection(id);
      set((state) => ({
        collections: state.collections.filter((c) => c.id !== id),
        currentCollection:
          state.currentCollection?.id === id ? null : state.currentCollection,
        currentItems:
          state.currentCollection?.id === id ? [] : state.currentItems,
      }));
    } catch (error) {
      set({ collectionsError: apiErrorMessage(error, 'Failed to delete collection') });
      throw error;
    }
  },

  addItem: async (id: string, mediaItemId: string) => {
    set({ currentError: null });
    try {
      await collectionManager.addItem(id, mediaItemId);
      // Reload the open collection so its items reflect the change.
      if (get().currentCollection?.id === id) {
        await get().loadCollection(id);
      }
    } catch (error) {
      set({ currentError: apiErrorMessage(error, 'Failed to add item') });
      throw error;
    }
  },

  // S-mobile-once-11: batch fill of one collection (POST /collections/{id}/
  // bulk-add). Same mutator law as addItem: set currentError AND rethrow;
  // reload the open collection so its items reflect the change.
  bulkAdd: async (id: string, mediaItemIds: string[]) => {
    set({ currentError: null });
    try {
      await collectionManager.bulkAdd(id, mediaItemIds);
      if (get().currentCollection?.id === id) {
        await get().loadCollection(id);
      }
    } catch (error) {
      set({ currentError: apiErrorMessage(error, 'Failed to add items') });
      throw error;
    }
  },

  removeItem: async (id: string, mediaItemId: string) => {
    set({ currentError: null });
    try {
      await collectionManager.removeItem(id, mediaItemId);
      if (get().currentCollection?.id === id) {
        await get().loadCollection(id);
      } else {
        set((state) => ({
          currentItems: state.currentItems.filter(
            (item) => item.id !== mediaItemId
          ),
        }));
      }
    } catch (error) {
      set({ currentError: apiErrorMessage(error, 'Failed to remove item') });
      throw error;
    }
  },

  refresh: async (id: string) => {
    set({ currentError: null });
    try {
      await collectionManager.refresh(id);
      // Re-pull the open collection so refreshed smart-playlist items appear.
      if (get().currentCollection?.id === id) {
        await get().loadCollection(id);
      }
    } catch (error) {
      set({ currentError: apiErrorMessage(error, 'Failed to refresh collection') });
      throw error;
    }
  },

  // S-mdata-026: fresh rails per reset — the module-level seed arrays must
  // never be handed out again (syncplayStore.ts law).
  // S-mdata-024: bumping both tokens orphans any in-flight load so a stale
  // response can never repaint a reset rail (useSearchStore reset law).
  reset: () => {
    collectionsSeq += 1;
    currentSeq += 1;
    set({ ...initialState, collections: [], currentItems: [] });
  },
}));
