/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/useLibraryStore.ts
import { create } from 'zustand';
import { MediaItem, Library } from '../types/media';
import type { MediaFilters } from '../types/search';

interface LibraryState {
  // Libraries
  libraries: Library[];
  libraryItems: Record<string, MediaItem[]>;

  // Home content
  recentlyAdded: MediaItem[];
  continueWatching: MediaItem[];

  // Search
  searchResults: MediaItem[];
  searchQuery: string;
  isSearching: boolean;

  // Loading states
  isLoadingLibraries: boolean;
  isLoadingItems: boolean;
  isLoadingHome: boolean;

  // S-mobile-once-54: active sort/filter set for the library browse surface
  // — same shape useSearchStore carries, owned here so the library grid and
  // the shared filter sheet round-trip without touching the search store.
  filters: MediaFilters;

  // Error
  error: string | null;

  // Actions
  setLibraries: (libraries: Library[]) => void;
  setLibraryItems: (libraryId: string, items: MediaItem[]) => void;
  setRecentlyAdded: (items: MediaItem[]) => void;
  setContinueWatching: (items: MediaItem[]) => void;
  setSearchResults: (results: MediaItem[]) => void;
  setSearchQuery: (query: string) => void;
  setIsSearching: (isSearching: boolean) => void;
  setLoadingLibraries: (loading: boolean) => void;
  setLoadingItems: (loading: boolean) => void;
  setLoadingHome: (loading: boolean) => void;
  setError: (error: string | null) => void;
  setFilters: (filters: MediaFilters) => void;
  clearSearch: () => void;
  /**
   * Drop every server-backed row (M-MOBILE-18, review mobile__gameux M-G):
   * libraries, grid caches, home rails and search state are all addressed
   * by the CURRENT server's ids — a hub server switch invalidates them all
   * at once. Loading/error flags return to their cold-boot shape so a
   * following load starts from an honest "nothing yet".
   */
  reset: () => void;
}

const initialState = {
  libraries: [] as Library[],
  libraryItems: {} as Record<string, MediaItem[]>,
  recentlyAdded: [] as MediaItem[],
  continueWatching: [] as MediaItem[],
  searchResults: [] as MediaItem[],
  searchQuery: '',
  isSearching: false,
  isLoadingLibraries: false,
  isLoadingItems: false,
  isLoadingHome: false,
  filters: {} as MediaFilters,
  error: null as string | null,
};

export const useLibraryStore = create<LibraryState>((set) => ({
  ...initialState,

  setLibraries: (libraries) => set({ libraries }),
  setLibraryItems: (libraryId, items) =>
    set((state) => ({
      libraryItems: { ...state.libraryItems, [libraryId]: items },
    })),
  setRecentlyAdded: (items) => set({ recentlyAdded: items }),
  setContinueWatching: (items) => set({ continueWatching: items }),
  setSearchResults: (results) => set({ searchResults: results }),
  setSearchQuery: (query) => set({ searchQuery: query }),
  setIsSearching: (isSearching) => set({ isSearching }),
  setLoadingLibraries: (loading) => set({ isLoadingLibraries: loading }),
  setLoadingItems: (loading) => set({ isLoadingItems: loading }),
  setLoadingHome: (loading) => set({ isLoadingHome: loading }),
  setError: (error) => set({ error }),
  setFilters: (filters) => set({ filters }),
  clearSearch: () => set({ searchResults: [], searchQuery: '' }),
  // S-mdata-026: the spread copies the seed SLOTS, not the seed CONTENTS —
  // every array/object field would still be the one module-level reference.
  // Re-allocate each of them so a reset hands out fresh state (syncplayStore
  // law); the setters keep replacing wholesale.
  reset: () =>
    set({
      ...initialState,
      libraries: [],
      libraryItems: {},
      recentlyAdded: [],
      continueWatching: [],
      searchResults: [],
      filters: {},
    }),
}));
