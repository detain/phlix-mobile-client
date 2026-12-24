/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/useHubRequestsStore.ts
//
// S-mobile-once-10 (phlix-mobile-once-008): the hub's media-request queue —
// `GET /api/v1/admin/requests?status=pending` plus the approve/deny legs.
// The action arms are the hub's admin surface (RequestController is
// requireAdmin-gated hub-side); the client sends the hub bearer and renders
// whatever refusal the hub answers, never gating on a local permission
// claim the hub session envelope does not carry.
//
// Convention (matches useFavoritesStore): the LOADER swallows errors into
// `error`; the MUTATORS set `error` AND RETHROW so the screen can raise the
// failure Alert (phlix-mobile-ui-030 law: a rejected mutation over an
// intact list must still be visible).
//
// hubUrl/session arrive as ACTION ARGS rather than a hubStore import — same
// serverScope dependency law as useSharedWithMeStore.

import { create } from 'zustand';
import {
  hubAuthService,
  type HubMediaRequest,
  type HubSession,
} from '../hub/HubAuthService';
import { apiErrorMessage } from '../api/client';

interface HubRequestsState {
  requests: HubMediaRequest[];
  loading: boolean;
  error: string | null;
  /** The request id mid-mutation; the screen disables its buttons on it. */
  pendingId: string | null;

  /** Replace the queue from the hub. Errors land in `error`. */
  loadRequests: (hubUrl: string, session: HubSession) => Promise<void>;
  /** Approve one request. Drops the row on success. Rethrows on failure. */
  approve: (hubUrl: string, session: HubSession, requestId: string) => Promise<void>;
  /** Deny one request (optional hub-side reason sentence). Rethrows. */
  deny: (
    hubUrl: string,
    session: HubSession,
    requestId: string,
    reason?: string
  ) => Promise<void>;

  reset: () => void;
}

const initialState = {
  requests: [] as HubMediaRequest[],
  loading: false,
  error: null as string | null,
  pendingId: null as string | null,
};

export const useHubRequestsStore = create<HubRequestsState>((set, get) => ({
  ...initialState,

  loadRequests: async (hubUrl, session) => {
    if (get().loading) {
      return;
    }
    set({ loading: true, error: null });
    try {
      const requests = await hubAuthService.listPendingRequests(hubUrl, session);
      set({ requests, loading: false });
    } catch (error) {
      set({
        error: apiErrorMessage(error, 'Failed to load requests.'),
        loading: false,
      });
    }
  },

  approve: async (hubUrl, session, requestId) => {
    // One mutation in flight at a time: the queue is a shared admin surface
    // and a double-tap would fire two approve legs at the same row (the
    // second answers the hub's 409 "already approved or denied" frame).
    if (get().pendingId !== null) {
      return;
    }
    set({ pendingId: requestId, error: null });
    try {
      await hubAuthService.approveRequest(hubUrl, session, requestId);
      set((state) => ({
        // The row left the pending queue hub-side — drop it locally so the
        // list re-fetches only what is still actionable.
        requests: state.requests.filter((r) => r.id !== requestId),
        pendingId: null,
      }));
    } catch (error) {
      set({
        error: apiErrorMessage(error, 'Failed to approve the request.'),
        pendingId: null,
      });
      throw error;
    }
  },

  deny: async (hubUrl, session, requestId, reason = '') => {
    if (get().pendingId !== null) {
      return;
    }
    set({ pendingId: requestId, error: null });
    try {
      await hubAuthService.denyRequest(hubUrl, session, requestId, reason);
      set((state) => ({
        requests: state.requests.filter((r) => r.id !== requestId),
        pendingId: null,
      }));
    } catch (error) {
      set({
        error: apiErrorMessage(error, 'Failed to deny the request.'),
        pendingId: null,
      });
      throw error;
    }
  },

  // S-mdata-026: fresh rail per reset — the module-level seed array must
  // never be handed out again (syncplayStore.ts law).
  reset: () => set({ ...initialState, requests: [] }),
}));
