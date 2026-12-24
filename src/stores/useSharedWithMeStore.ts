/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/useSharedWithMeStore.ts
//
// S-mobile-once-10 (phlix-mobile-once-008): cached `incoming` rows of the
// hub's `GET /api/v1/me/shares` roster — libraries other hub members have
// granted to this account.
//
// Convention (matches useFavoritesStore): the LOADER swallows errors into
// `error` — the screen owns the ErrorView.
//
// hubUrl/session arrive as ACTION ARGS rather than a hubStore import: the
// serverScope cascade owns this store's reset (M-MOBILE-18 law — the rows a
// switch invalidates must vanish in the same frame), and serverScope must
// never reach the hub auth surface (the acyclic-dependency law in
// src/store/serverScope.ts). The screen reads hub state live off
// useHubStore and hands it in.

import { create } from 'zustand';
import {
  hubAuthService,
  type HubSession,
  type HubSharedLibrary,
} from '../hub/HubAuthService';
// S-data-21 law: error slots go through the code-first apiErrorMessage
// choke point (MW-022), never raw Error.message passthrough.
import { apiErrorMessage } from '../api/client';

interface SharedWithMeState {
  shares: HubSharedLibrary[];
  loading: boolean;
  error: string | null;

  /** Replace the roster from the hub. Errors land in `error`. */
  loadShares: (hubUrl: string, session: HubSession) => Promise<void>;

  reset: () => void;
}

const initialState = {
  shares: [] as HubSharedLibrary[],
  loading: false,
  error: null as string | null,
};

export const useSharedWithMeStore = create<SharedWithMeState>((set, get) => ({
  ...initialState,

  loadShares: async (hubUrl, session) => {
    // Reentrancy guard (useFavoritesStore idiom): a focus refetch must not
    // stack a second roster leg on an in-flight one.
    if (get().loading) {
      return;
    }
    set({ loading: true, error: null });
    try {
      const shares = await hubAuthService.listSharedWithMe(hubUrl, session);
      set({ shares, loading: false });
    } catch (error) {
      set({
        error: apiErrorMessage(error, 'Failed to load shared libraries.'),
        loading: false,
      });
    }
  },

  // S-mdata-026: fresh rail per reset — the module-level seed array must
  // never be handed out again (syncplayStore.ts law).
  reset: () => set({ ...initialState, shares: [] }),
}));
