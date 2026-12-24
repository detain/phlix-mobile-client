/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/useSearchStore.ts
//
// Advanced-search store (slice E10b). Holds the text query, advanced filters,
// paginated results, the A–Z letter index, and section-scoped loading/error.
//
// Convention (matches useMusicStore/useLiveTvStore): LOADERS swallow errors into
// the section `*Error` (screens render an ErrorView). The text query + filters
// are plain setters; `search`/`loadLetterIndex`/`jumpToLetter` perform I/O.
//
// `search(reset)` paginates via `libraryManager.browseMedia`: on `reset` it
// replaces results from offset 0; otherwise it appends the next page. The page
// size is fixed; `jumpToLetter` re-anchors the result window at a letter's
// cumulative offset (from the letter index).

import { create } from 'zustand';
import { libraryManager } from '../api/LibraryManager';
// S-data-21 (phlix-mobile-data-006): error slots go through the code-first
// apiErrorMessage choke point (MW-022 law), never raw Error.message passthrough.
import { apiErrorMessage } from '../api/client';
import type { MediaItem } from '../types/media';
import type { MediaFilters, LetterIndex } from '../types/search';
import { buildBrowseParams } from '../types/search';
import { offsetForLetter } from '../screens/search/searchScreenHelpers';

/** Items fetched per page (server clamps `limit` to 1–100). */
export const SEARCH_PAGE_SIZE = 50;

interface SearchState {
  query: string;
  filters: MediaFilters;

  results: MediaItem[];
  total: number;
  offset: number;
  loading: boolean;
  error: string | null;

  letterIndex: LetterIndex | null;
  letterIndexLoading: boolean;
  letterIndexError: string | null;

  // Setters
  setQuery: (query: string) => void;
  setFilters: (filters: MediaFilters) => void;

  // I/O
  /** Run the query+filters. `reset` (default true) replaces from offset 0; false appends the next page. */
  search: (reset?: boolean) => Promise<void>;
  /** Load the A–Z letter index for the current filters (no text query). */
  loadLetterIndex: () => Promise<void>;
  /** Jump the result window to a letter's cumulative offset (from the index). */
  jumpToLetter: (letter: string) => Promise<void>;

  reset: () => void;
}

const initialState = {
  query: '',
  filters: {} as MediaFilters,
  results: [] as MediaItem[],
  total: 0,
  offset: 0,
  loading: false,
  error: null as string | null,
  letterIndex: null as LetterIndex | null,
  letterIndexLoading: false,
  letterIndexError: null as string | null,
};

/**
 * Request sequence (MOB-5): every search/jumpToLetter claims a new token; only
 * the holder of the latest token may write results/error/loading, so the latest
 * query supersedes any in-flight one instead of being dropped or overwritten.
 *
 * S-mdata-023 (mobile-data-020): the letter-index rail carries the SAME
 * latest-wins law — every loadLetterIndex claims a token and only the latest
 * holder may write letterIndex/letterIndexError/letterIndexLoading, so an
 * overlapping older-filters response can never win. The token stays
 * rail-scoped (a counter of its own) on purpose: each rail's latest holder
 * clears its own loading flag, so a superseded results write can never strand
 * the index spinner (and vice versa) the way one shared counter would.
 */
let requestSeq = 0;
let letterIndexSeq = 0;

export const useSearchStore = create<SearchState>((set, get) => ({
  ...initialState,

  // S-mdata-023 (mobile-data-020): a query/filter change invalidates the
  // cached letter index — its offsets are a distribution of the PREVIOUS
  // filters, and a pagination cursor must never be computed from another
  // query's distribution. Bumping letterIndexSeq also orphans an in-flight
  // load so an older-filters response can't resurrect the stale cache.
  setQuery: (query) => {
    letterIndexSeq += 1;
    set({ query, letterIndex: null, letterIndexLoading: false });
  },
  setFilters: (filters) => {
    letterIndexSeq += 1;
    set({ filters, letterIndex: null, letterIndexLoading: false });
  },

  search: async (reset = true) => {
    // Load-more must not stack on an in-flight request; a fresh search supersedes.
    if (!reset && get().loading) {
      return;
    }
    const seq = ++requestSeq;
    set({ loading: true, error: null });
    try {
      const { query, filters } = get();
      const startOffset = reset ? 0 : get().offset;
      const params = buildBrowseParams(query, filters);
      const res = await libraryManager.browseMedia({
        ...params,
        limit: SEARCH_PAGE_SIZE,
        offset: startOffset,
      });
      if (seq !== requestSeq) {
        return;
      }
      set((s) => ({
        results: reset ? res.items : [...s.results, ...res.items],
        total: res.total ?? res.items.length,
        offset: startOffset + res.items.length,
        loading: false,
      }));
    } catch (error) {
      if (seq !== requestSeq) {
        return;
      }
      set({
        error: apiErrorMessage(error, 'Search failed'),
        loading: false,
        ...(reset ? { results: [], total: 0, offset: 0 } : {}),
      });
    }
  },

  loadLetterIndex: async () => {
    // S-mdata-023 (mobile-data-020): the rail obeys the same latest-wins law
    // as search/jumpToLetter — only the holder of the newest token may write
    // the index, so an overlapping older-filters response can never win.
    const seq = ++letterIndexSeq;
    set({ letterIndexLoading: true, letterIndexError: null });
    try {
      const { query, filters } = get();
      const params = buildBrowseParams(query, filters);
      const letterIndex = await libraryManager.getLetterIndex(params);
      if (seq !== letterIndexSeq) {
        return;
      }
      set({ letterIndex, letterIndexLoading: false });
    } catch (error) {
      if (seq !== letterIndexSeq) {
        return;
      }
      set({
        letterIndexError: apiErrorMessage(error, 'Failed to load index'),
        letterIndexLoading: false,
      });
    }
  },

  jumpToLetter: async (letter) => {
    const startOffset = offsetForLetter(get().letterIndex, letter);
    if (startOffset === null) {
      return;
    }
    const seq = ++requestSeq;
    set({ loading: true, error: null, offset: startOffset });
    try {
      const { query, filters } = get();
      const params = buildBrowseParams(query, filters);
      const res = await libraryManager.browseMedia({
        ...params,
        limit: SEARCH_PAGE_SIZE,
        offset: startOffset,
      });
      if (seq !== requestSeq) {
        return;
      }
      set({
        results: res.items,
        total: res.total ?? res.items.length,
        offset: startOffset + res.items.length,
        loading: false,
      });
    } catch (error) {
      if (seq !== requestSeq) {
        return;
      }
      set({
        error: apiErrorMessage(error, 'Jump failed'),
        loading: false,
        results: [],
        total: 0,
        offset: 0,
      });
    }
  },

  reset: () => {
    requestSeq += 1; // orphan any in-flight request
    letterIndexSeq += 1; // S-mdata-023: ...and any in-flight index load
    // S-mdata-026: the filters override predates this law; the results rail
    // also needs a fresh literal — the module-level seed must never be
    // handed out again (syncplayStore.ts law).
    set({ ...initialState, filters: {}, results: [] });
  },
}));
