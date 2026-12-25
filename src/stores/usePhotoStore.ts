/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/usePhotoStore.ts
import { create } from 'zustand';
import { photoManager } from '../api/PhotoManager';
// S-data-21 (phlix-mobile-data-006): error slots go through the code-first
// apiErrorMessage choke point (MW-022 law), never raw Error.message passthrough.
import { apiErrorMessage } from '../api/client';
import { libraryManager } from '../api/LibraryManager';
import type { Library } from '../types/media';
import type { PhotoAlbum } from '../types/photo';

/**
 * Photo store (slice E9b). Holds the discovered photo libraries, the selected
 * library, that library's albums and the currently-open album, each with
 * section-scoped loading/error flags.
 *
 * Convention (matches useMusicStore): LOADERS swallow errors into the section
 * `*Error` (screens render an ErrorView). Photos have NO mutators.
 *
 * Photo libraries are discovered via `libraryManager.getLibraries()` filtered to
 * `type === 'photo'`; when exactly one exists it is auto-selected.
 */
interface PhotoState {
  photoLibraries: Library[];
  librariesLoading: boolean;
  librariesError: string | null;
  selectedLibraryId: string | null;

  albums: PhotoAlbum[];
  albumsLoading: boolean;
  albumsError: string | null;

  currentAlbum: PhotoAlbum | null;
  currentAlbumLoading: boolean;
  currentAlbumError: string | null;

  setSelectedLibraryId: (libraryId: string | null) => void;

  // Loaders (swallow → section error)
  loadPhotoLibraries: () => Promise<void>;
  loadAlbums: (libraryId: string) => Promise<void>;
  loadAlbum: (albumId: string, libraryId: string) => Promise<void>;

  reset: () => void;
}

const initialState = {
  photoLibraries: [] as Library[],
  librariesLoading: false,
  librariesError: null as string | null,
  selectedLibraryId: null as string | null,
  albums: [] as PhotoAlbum[],
  albumsLoading: false,
  albumsError: null as string | null,
  currentAlbum: null as PhotoAlbum | null,
  currentAlbumLoading: false,
  currentAlbumError: null as string | null,
};

/**
 * S-mdata-024 (mobile-data-021): per-slot request sequence (the MOB-5
 * ratified cure, same law as useSearchStore): every load claims a new token
 * and only the holder of the newest token may write its slot — rows, error
 * and loading alike — so a response for the previously-open entity can never
 * paint the current one: last-resolver-wins becomes latest-request-wins.
 * Two slots, two counters on purpose: a library switch reloading albums must
 * never strand the open-album spinner (and vice versa).
 */
let albumsSeq = 0;
let albumSeq = 0;

export const usePhotoStore = create<PhotoState>((set) => ({
  ...initialState,

  setSelectedLibraryId: (libraryId) => {
    // S-mdata-024: switching library orphans an in-flight albums load — the
    // old library's rows must not paint the new selection's rail.
    albumsSeq += 1;
    set({ selectedLibraryId: libraryId });
  },

  loadPhotoLibraries: async () => {
    set({ librariesLoading: true, librariesError: null });
    try {
      const libs = await libraryManager.getLibraries();
      const photoLibraries = libs.filter((lib) => lib.type === 'photo');
      set((state) => ({
        photoLibraries,
        librariesLoading: false,
        // Auto-select when exactly one photo library exists; otherwise keep
        // any existing selection (don't clobber a deep-link choice).
        selectedLibraryId:
          photoLibraries.length === 1
            ? photoLibraries[0].id
            : state.selectedLibraryId,
      }));
    } catch (error) {
      set({
        librariesError: apiErrorMessage(error, 'Failed to load photo libraries'),
        librariesLoading: false,
      });
    }
  },

  loadAlbums: async (libraryId) => {
    const seq = ++albumsSeq;
    set({ albumsLoading: true, albumsError: null });
    try {
      const albums = await photoManager.getAlbums(libraryId);
      if (seq !== albumsSeq) {
        return;
      }
      set({ albums, albumsLoading: false });
    } catch (error) {
      if (seq !== albumsSeq) {
        return;
      }
      set({
        albumsError: apiErrorMessage(error, 'Failed to load albums'),
        albumsLoading: false,
      });
    }
  },

  loadAlbum: async (albumId, libraryId) => {
    const seq = ++albumSeq;
    set({ currentAlbumLoading: true, currentAlbumError: null });
    try {
      const currentAlbum = await photoManager.getAlbum(albumId, libraryId);
      if (seq !== albumSeq) {
        return;
      }
      set({ currentAlbum, currentAlbumLoading: false });
    } catch (error) {
      if (seq !== albumSeq) {
        return;
      }
      set({
        currentAlbumError: apiErrorMessage(error, 'Failed to load album'),
        currentAlbumLoading: false,
      });
    }
  },

  // S-mdata-026: fresh rails per reset — the module-level seed arrays must
  // never be handed out again (syncplayStore.ts law).
  // S-mdata-024: bumping both tokens orphans any in-flight load so a stale
  // response can never repaint a reset rail (useSearchStore reset law).
  reset: () => {
    albumsSeq += 1;
    albumSeq += 1;
    set({ ...initialState, photoLibraries: [], albums: [] });
  },
}));
