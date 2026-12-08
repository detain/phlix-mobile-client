/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/store/syncplayStore.ts
import { create } from 'zustand';
import type { SyncPlayGroup, SyncPlayMember, SyncPlayQueueEntry } from '../syncplay/SyncPlayService';
import type { PendingPlayMediaCommand } from '../syncplay/hubRelay';

interface SyncplayState {
  // Current group
  currentGroup: SyncPlayGroup | null;
  isHost: boolean;

  // Connection
  isConnected: boolean;
  isConnecting: boolean;

  // Time sync
  timeSyncOffset: number;
  timeSyncLatency: number;
  timeSyncStable: boolean;

  // S298: a hub-relay `pending_command` / `play_media` frame awaiting the
  // player's load-a-new-title path. Cleared by consumePendingPlayMedia.
  pendingPlayMedia: PendingPlayMediaCommand | null;

  /**
   * MW-125 (review mobile__crossfe #2): the host's playback queue, replaced
   * wholesale by each `syncplay_playback_queue` snapshot. Lives HERE, beside
   * the group that owns it — not in the player screen — so a member who
   * opens the app mid-party sees the queue the moment the room does,
   * whether or not a player is mounted.
   */
  playbackQueue: SyncPlayQueueEntry[];

  /**
   * S-mobile-once-35: member ids currently typing in THIS room, fed by the
   * `syncplay_typing` receive path. Room-scoped like `playbackQueue` — the
   * `setCurrentGroup` choke wipes it so a stale "typing…" dot can never bleed
   * across rooms (the wire only broadcasts typing for the room you are in, so
   * nothing would ever clear an old one otherwise).
   */
  chatTypingMembers: string[];

  /** S-mobile-once-35: the composer's unsent text (room-scoped, see above). */
  chatDraft: string;

  // UI state
  showMemberList: boolean;
  /** S-mobile-once-35: composer sheet visibility (lives beside `showMemberList`). */
  showChatComposer: boolean;
  error: string | null;

  // Actions
  setCurrentGroup: (group: SyncPlayGroup | null) => void;
  setIsHost: (isHost: boolean) => void;
  setIsConnected: (connected: boolean) => void;
  setIsConnecting: (connecting: boolean) => void;
  setTimeSyncStatus: (status: { offset: number; latency: number; isStable: boolean }) => void;
  setShowMemberList: (show: boolean) => void;
  setError: (error: string | null) => void;
  updatePlaybackState: (state: SyncPlayGroup['playbackState'], position: number) => void;
  setCurrentMediaId: (mediaId: string) => void;
  addMember: (member: SyncPlayMember) => void;
  removeMember: (memberId: string) => void;
  applyPendingPlayMedia: (command: PendingPlayMediaCommand) => void;
  consumePendingPlayMedia: () => void;
  /**
   * MW-125: wholesale replacement of the queue rail — the wire sends full
   * snapshots per broadcast, and every writer funnels through here so the
   * "one rail, last snapshot wins" law holds.
   */
  setPlaybackQueue: (entries: SyncPlayQueueEntry[]) => void;
  /**
   * S-mobile-once-35: mirror of the room's `syncplay_typing` broadcasts —
   * member ids currently typing. The wire fan-out EXCLUDES the sender, so my
   * own composer activity never lands here; every inbound frame wholesale-
   * adds/removes one id (the library delivers edge events, not heartbeats).
   */
  setMemberTyping: (memberId: string, isTyping: boolean) => void;
  /**
   * S-mobile-once-35: the composer's unsent text. Room-scoped like the queue
   * and the typing rail — switching (or leaving) the room must never carry a
   * half-written message into the next party.
   */
  setChatDraft: (draft: string) => void;
  /** S-mobile-once-35: whether the chat composer sheet is open (UI state beside `showMemberList`). */
  setShowChatComposer: (show: boolean) => void;
  /**
   * Throw away an unconsumed `pendingPlayMedia` on a server switch
   * (M-MOBILE-18). The command carries the OLD server's media id; on the new
   * server it would either 404 or — worse for the game loop — start an
   * unrelated title that happens to share the id. Distinct from
   * `consumePendingPlayMedia` (the player took it over) on purpose: the two
   * exits must stay separately auditable.
   */
  discardPendingPlayMedia: () => void;
  reset: () => void;
}

const initialState = {
  currentGroup: null,
  isHost: false,
  isConnected: false,
  isConnecting: false,
  timeSyncOffset: 0,
  timeSyncLatency: 0,
  timeSyncStable: false,
  pendingPlayMedia: null,
  playbackQueue: [],
  chatTypingMembers: [],
  chatDraft: '',
  showMemberList: false,
  showChatComposer: false,
  error: null,
};

export const useSyncplayStore = create<SyncplayState>((set, get) => ({
  ...initialState,

  // MW-125 pairing law: the queue is the ROOM's, not the app's. Leaving (or
  // being dropped from) the last group must not leave a ghost playlist on the
  // rail — both fields move through this one choke so they can never diverge.
  // S-mobile-once-35 widens the same choke to the chat rails (typing + draft):
  // they belong to the room exactly like the queue does. A non-null snapshot of
  // the SAME room only advances `currentGroup` — typing dots must survive the
  // per-broadcast state pump; a room-ID CHANGE (jump party without a leave)
  // wipes them, because the wire never clears another room's typing for us.
  setCurrentGroup: (group) => {
    if (group === null) {
      set({ currentGroup: null, playbackQueue: [], chatTypingMembers: [], chatDraft: '' });
      return;
    }

    const previous = get().currentGroup;
    if (previous && previous.id !== group.id) {
      set({ currentGroup: group, chatTypingMembers: [], chatDraft: '' });
      return;
    }

    set({ currentGroup: group });
  },

  setIsHost: (isHost) => set({ isHost }),

  setIsConnected: (isConnected) => set({ isConnected }),

  setIsConnecting: (isConnecting) => set({ isConnecting }),

  setTimeSyncStatus: (status) =>
    set({
      timeSyncOffset: status.offset,
      timeSyncLatency: status.latency,
      timeSyncStable: status.isStable,
    }),

  setShowMemberList: (showMemberList) => set({ showMemberList }),

  setError: (error) => set({ error }),

  updatePlaybackState: (playbackState, playbackPosition) => {
    const { currentGroup } = get();
    if (!currentGroup) {
      return;
    }

    set({
      currentGroup: {
        ...currentGroup,
        playbackState,
        playbackPosition,
      },
    });
  },

  setCurrentMediaId: (mediaId) => {
    const { currentGroup } = get();
    if (!currentGroup) {
      return;
    }

    set({
      currentGroup: {
        ...currentGroup,
        currentMediaId: mediaId,
      },
    });
  },

  /**
   * Adopt a hub-relay `pending_command` / `play_media` frame (S298).
   *
   * The hub's SyncPlay relay delivers "Alexa, play X" to the app's open
   * `:8804` socket (see `src/syncplay/hubRelay.ts`) REGARDLESS of SyncPlay
   * room membership — the primary case has no room at all. This action is the
   * store-side consumer:
   *
   * - `pendingPlayMedia` holds the command for the player's load-a-new-title
   *   path (the ONLY place that can start playback from a bare media id).
   * - When a group exists, `currentMediaId` is written into it — the paired
   *   caller for the `current_media_id` carry-through in
   *   `SyncPlayService.bridgeState()` (`?? null` at the wire boundary,
   *   produced here by the hub consumer), so the field is not dead wiring.
   */
  applyPendingPlayMedia: (command) => {
    set({ pendingPlayMedia: command });
    // The paired caller for the current_media_id carry-through — single writer
    // via setCurrentMediaId so the live group never forks from it.
    get().setCurrentMediaId(command.mediaId);
  },

  /**
   * Mark the pending play-media command as handled (the player's load path
   * took it over). Clears the store slot so a later session update cannot
   * re-trigger the load.
   */
  consumePendingPlayMedia: () => {
    set({ pendingPlayMedia: null });
  },

  discardPendingPlayMedia: () => {
    set({ pendingPlayMedia: null });
  },

  setPlaybackQueue: (entries) => {
    set({ playbackQueue: entries });
  },

  // S-mobile-once-35: edge-add/edge-remove on a wholesale-replaced array —
  // the same "one rail, last write wins" shape as the queue. Idempotent in
  // both directions: a duplicate typing edge never doubles the rail, a
  // timeout-clear for an already-quiet member never spams a new array.
  setMemberTyping: (memberId, isTyping) => {
    const { chatTypingMembers } = get();
    const present = chatTypingMembers.includes(memberId);
    if (isTyping === present) {
      return;
    }

    set({
      chatTypingMembers: isTyping
        ? [...chatTypingMembers, memberId]
        : chatTypingMembers.filter((id) => id !== memberId),
    });
  },

  setChatDraft: (chatDraft) => {
    set({ chatDraft });
  },

  setShowChatComposer: (showChatComposer) => {
    set({ showChatComposer });
  },

  addMember: (member) => {
    const { currentGroup } = get();
    if (!currentGroup) {
      return;
    }

    // Avoid duplicates
    const existing = currentGroup.members.some((m) => m.id === member.id);
    if (existing) {
      return;
    }

    set({
      currentGroup: {
        ...currentGroup,
        members: [...currentGroup.members, member],
      },
    });
  },

  removeMember: (memberId) => {
    const { currentGroup } = get();
    if (!currentGroup) {
      return;
    }

    set({
      currentGroup: {
        ...currentGroup,
        members: currentGroup.members.filter((m) => m.id !== memberId),
      },
    });
  },

  // The queue seed is re-allocated per reset: `initialState.playbackQueue` is
  // one module-level array, and handing the same reference to every session
  // would let one consumer's in-place sort bleed across rooms. Every writer
  // replaces wholesale today — this keeps the law from becoming a trap.
  // S-mobile-once-35: same reasoning for the typing rail (also a module-level
  // array seed); the draft is a fresh primitive either way.
  reset: () => set({ ...initialState, playbackQueue: [], chatTypingMembers: [], chatDraft: '' }),
}));

export default useSyncplayStore;
