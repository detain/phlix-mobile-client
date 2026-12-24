/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/syncplay/SyncPlayService.ts
/**
 * SyncPlay Service
 *
 * WebSocket-based service for synchronized group playback.
 *
 * ## Protocol ownership (S-mobile-once-34)
 *
 * The wire protocol, the NTP time-sync machine, the roster diff and the frame
 * routing are owned by `@phlix/syncplay`'s `SyncPlayClient` — reached through
 * the RN transport adapter in `./SyncPlayTransport`. This class keeps the
 * React-Native shell the library deliberately does not own: the socket
 * lifecycle (endpoint resolution, generation guards, the capped equal-jitter
 * reconnect ladder with park-at-cap re-arm), the 30 s sync cadence with the
 * pong watchdog, background/foreground handling, the group-gate cache, and the
 * app-facing event/store surface (the decode seams below keep SECONDS law
 * S441 and the identity law H4 intact for consumers).
 *
 * ## Transport law (audit H1/M7)
 *
 * The endpoint is resolved by `syncplay/wsEndpoint.ts`: the DIRECT lane is the
 * server's dedicated `:8097` WS listener (handshake rejected pre-101 without a
 * JWT) and the RELAY lane is the hub's `:8804/syncplay/{server_id}`. Both
 * lanes carry their credential in the `Sec-WebSocket-Protocol: bearer, <jwt>`
 * subprotocol — direct per the dual-carrier TARGET law (phlix-server
 * 424c14d0, `docs/dev/WEBSOCKET_AUTH_CARRIERS.md`), relay per hub S237 — and
 * NEVER in the URL (estate policy WEBSOCKET_URL_QUERY_REFUSED). `openSocket`
 * constructs with the two-value `new WebSocket(url, protocols)` shape RN
 * supports natively (in-repo proof: hubRelay.ts dials `:8804` exactly this
 * way). Neither role plays on the HTTP API port, and nothing here
 * hand-builds those URLs a second time.
 *
 * RELAY POSTURE (owner decision #14, phlix-hub cc1e128): the hub's `:8804`
 * relay now speaks this client's canonical `syncplay_*` catalog — a connection
 * latches its dialect on its first `syncplay_*` frame and every reply comes
 * back in it, so relay mode dials for real. The interim refusal guard is
 * removed; the relay lane and the direct lane share this one state machine.
 *
 * ## Identity law (audit H4, SPEC §9)
 *
 * The server derives every member identity from the connection's JWT subject
 * and IGNORES client-claimed `member_id` fields (S289). The authoritative
 * "who am I in this group" answer arrives as `your_id` on the group_state
 * frame — the service keeps it (`yourId`) and compares host ids against it, so
 * host gating works no matter what string the screens pass in. The library
 * matches its ctor id for `isHost()`/echo suppression, which is the pre-join
 * claim; every LOCAL host decision here runs on `yourId || memberId` exactly
 * as before.
 *
 * ## TimeSync Protocol (SPEC §5, server TimeSync.php — library-owned)
 *
 * The library's `TimeSync` runs the same NTP law the server does (t3 = t2,
 * offset = t2 − t1 − rtt/2 — the θ form, S-syncplay-01; `MAX_ACCEPTABLE_RTT`
 * rejection, rolling weighted mean, stability variance), and since the v0.1.9
 * vendor it also sanity-bands pong stamps: ms epochs pass raw, seconds-band
 * values are converted, nonsense is rejected un-sampled. One strictness
 * arrives with the delegation: a
 * pong is only honored against the OUTSTANDING ping (`client_time` equality,
 * an omitted `client_time` auto-matches); bare pongs drop silently — the pong
 * watchdog arms off the actual ping egress, so the zombie-socket rail keeps
 * its full teeth.
 */

import { useSyncplayStore } from '../store/syncplayStore';
import { useHubStore } from '../store/hubStore';
import { wireMsToSeconds } from './wireUnits';
import {
  resolveSyncPlayWsEndpoint,
  SyncPlayHostPinError,
  type SyncPlayWsEndpoint,
} from './wsEndpoint';
import { hashGroupPassword } from './sha256';
import { SyncPlayTransport, type SyncPlayBridgeOptions } from './SyncPlayTransport';
import { SYNCPLAY_MESSAGE_TYPES } from '@phlix/syncplay';
import type {
  PlaybackState,
  GroupListSummaryRow,
  PlaybackSyncNudge,
  SyncPlayGroup as LibrarySyncPlayGroup,
  PlaybackQueueItem,
  TimeSyncStatus,
} from '@phlix/syncplay';

const MSG = SYNCPLAY_MESSAGE_TYPES;

// ---------------------------------------------------------------------------
// Reconnect ladder (audit M5) — mirrors the capped ladder of
// `src/syncplay/hubRelay.ts` and adds equal jitter so two clients that lost
// the same network do not stampede the listener in lockstep.
// ---------------------------------------------------------------------------

const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_BASE_DELAY_MS = 1000;
const RECONNECT_MAX_DELAY_MS = 30_000;

/**
 * Park-at-cap re-arm (review mobile__asphp M2 / mobile__exploiter Info, fix
 * shaped after the hub's Federation lane 229d3d1): once the fast ladder's
 * budget is spent the socket does NOT dead-end in 'error' until a screen
 * drives an explicit connect() — it parks at a low frequency and keeps
 * retrying, because a phone walking between LTE/Wi-Fi zones can burn the
 * 5-attempt budget in ~31 s of one outage and then sit deaf forever. The
 * next dial restarts the fast ladder. The server's `JoinPasswordThrottle`
 * remains the outer abuse backstop.
 */
const RECONNECT_PARK_DELAY_MS = 60_000;

/**
 * Pong watchdog (review mobile__asphp M10): the 30 s `time_ping` had no
 * answer-oracle, so a socket whose peer silently vanished (iOS tears the TCP
 * down on suspend; Android Doze can strand it) believed `readyState === OPEN`
 * and serialized frames into a black hole forever. An unanswered ping older
 * than this window means the socket is a zombie: kill it and let the ladder
 * re-dial.
 */
const PONG_TIMEOUT_MS = 10_000;

/**
 * Minimum spacing between `syncplay_playback_sync` state reports (SPEC §4/
 * §9.1 "periodic, all members"; review mobile__asphp C3). 2 s matches the
 * estate cadence the library client keeps — fast enough to feed the S291
 * host re-anchor and the S446 drift policy, slow enough to never be the 1 s
 * chatter the battery audit (Info 20) warns against.
 */
const POSITION_REPORT_INTERVAL_MS = 2000;

const SYNC_INTERVAL_MS = 30000;

// ---------------------------------------------------------------------------
// SyncPlayService
// ---------------------------------------------------------------------------

export interface SyncPlayMember {
  id: string;
  name: string;
  isHost: boolean;
  joinedAt: number;
}

export interface SyncPlayGroup {
  id: string;
  name: string;
  members: SyncPlayMember[];
  currentMediaId: string | null;
  /**
   * The canonical SPEC §4 union from @phlix/syncplay — `playing | paused |
   * buffering | stopped` (messages.d.ts:64). MW-011 (review mobile__crossfe):
   * this field used to be a 3-member local twin that silently erased the
   * library's `buffering` state to `stopped` on every group frame.
   */
  playbackState: PlaybackState;
  /** Playhead anchor in SECONDS — decoded from the wire's ms at this boundary (S441). */
  playbackPosition: number;
  hostId: string;
  hasPassword: boolean;
}

export type PlaybackCommand = {
  type: 'play' | 'pause' | 'seek';
  /** Playhead in SECONDS — the app-internal unit (S441: wire ms decoded once at the handlers). */
  position: number;
  serverTime: number;
  /**
   * MW-118: this frame is the server's DIRECTED out-of-sync nudge
   * (`syncplay_playback_sync` + the additive `nudge` object — phlix-server
   * SyncPlayManager::sendOutOfSyncNudge :1593-1630). It tells the consumer
   * to apply `position` unconditionally, bypassing the group-echo tolerance
   * window (`syncReanchorTargetSeconds`). Absent on every other frame,
   * including all hub-relay traffic (the relay lane never carries a nudge).
   */
  forceReanchor?: boolean;
};

/**
 * MW-125 (review mobile__crossfe #2): one entry of the host's playback
 * queue, parsed at the wire boundary from `syncplay_playback_queue`
 * (phlix-server Messages::playbackQueue, src/Session/SyncPlay/Messages.php:500
 * — `queue[].media_id` with a `media_info` projection the server normalizes
 * to an object; the broadcaster chooses its contents, so a missing `name` is
 * a normal wire shape, not a defect — consumers fall back to the id).
 */
export interface SyncPlayQueueEntry {
  mediaId: string;
  name: string | null;
}

/**
 * MW-125: a chat line from `syncplay_chat`
 * (phlix-server Messages::chatMessage (src/Session/SyncPlay/Messages.php) — {member_id, message}).
 * Decoded here so the UI never touches raw wire keys.
 */
export interface SyncPlayChatMessage {
  memberId: string;
  message: string;
}

/** Parse a wire field into a usable string at the boundary; anything else
 * (number, object, missing) becomes undefined so `??` chains fall through. */
function wireString(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * MW-118: is this frame marked as a directed S446 nudge? The server stamps
 * `nudge` as a non-null OBJECT (drift_ms/direction/suggested_rate/... —
 * SyncPlayManager::sendOutOfSyncNudge :1615-1622); anything else (string,
 * number, null, array) is costume data on a plain group echo and degrades to
 * absent. Parse-not-cast, mirroring the library's `normalizeNudge`
 * (@phlix/syncplay src/client.ts:1259-1280) — mobile keeps only the BOOLEAN
 * verdict because the native bridge exposes no rate command (S407 refusal);
 * the authoritative position the same frame carries IS the mobile answer.
 *
 * The library's normalizer admits an array literal typed as an object with
 * every field undefined (JSON `[]` is an object too); this boundary requires
 * at least one materialized field before it flips the force-reanchor verdict.
 */
function wireNudgePresent(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value as Record<string, unknown>).some((v) => v !== undefined);
}

/**
 * Narrow an untrusted `playback_state` into the typed union at the boundary.
 *
 * A rogue/compromised server (or MITM on an `http://` lane) can send ANY value
 * here; the old `as` cast let a number/object/garbage string flow into the
 * typed `SyncPlayGroup['playbackState']`, which downstream consumers compare
 * against 'playing'/'paused' to drive the native player and the outbound
 * `is_playing` flag. Anything not in the whitelist falls back to 'stopped'
 * (review M-MOBILE-26/54).
 *
 * MW-011 (review mobile__crossfe): the whitelist IS the library union —
 * typing the array `readonly PlaybackState[]` pins the parity from BOTH
 * sides at build time: forgetting a member here is a jest red in
 * wireUnits.test.ts, and any new member the library grows is a `tsc` red on
 * this literal plus on the exhaustive `Record` the test carries. `buffering`
 * is a REAL server-sent state (SPEC §4) and was collapsing to `stopped`.
 */
const PLAYBACK_STATES: readonly PlaybackState[] = [
  'playing',
  'paused',
  'buffering',
  'stopped',
];
export function wirePlaybackState(value: unknown): PlaybackState {
  return (PLAYBACK_STATES as readonly unknown[]).includes(value)
    ? (value as PlaybackState)
    : 'stopped';
}

type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

interface SyncPlayServiceEvents {
  onConnectionStateChange: (state: ConnectionState) => void;
  onGroupStateUpdate: (group: SyncPlayGroup) => void;
  onPlaybackCommand: (cmd: PlaybackCommand) => void;
  onMemberJoined: (member: SyncPlayMember) => void;
  /**
   * MW-101: the departure carries the LAST KNOWN display name — the store
   * has already been replaced with the new snapshot when this fires, so a
   * consumer reading the roster would only find "the id that vanished".
   * The name comes from the previous snapshot's roster (wire default
   * 'Unknown' when the frame never carried one). Since S-mobile-once-34 the
   * diff itself is the library's (roster comparison of successive accepted
   * group_state snapshots — same law, one implementation).
   */
  onMemberLeft: (memberId: string, memberName: string) => void;
  onHostChanged: (newHostId: string) => void;
  /**
   * MW-125 (review mobile__crossfe #2): the host's queue snapshot, replaced
   * wholesale on every `syncplay_playback_queue` frame (the wire carries the
   * full list, not a delta — an empty array means the queue is empty).
   */
  onQueueUpdate: (entries: SyncPlayQueueEntry[]) => void;
  /**
   * MW-125: one decoded chat line. Membership resolution (which roster member
   * sent it) belongs to the consumer — this lane only guarantees the
   * {memberId, message} pair parsed from the wire.
   */
  onChatMessage: (chat: SyncPlayChatMessage) => void;
  onError: (code: string, message: string) => void;
  onTimeSyncUpdate: (status: { offset: number; latency: number; isStable: boolean }) => void;
  /**
   * S-mobile-once-34: the server's reply to a `requestGroupList()` bare
   * `syncplay_group_list` — the room picker's feed. Additive; the library's
   * `GroupListSummaryRow` crosses unchanged because the wire shape is the
   * model shape.
   */
  onGroupListUpdate: (groups: GroupListSummaryRow[]) => void;
}

/**
 * Exported as a class in addition to the app-wide singleton below:
 * S-mobile-once-34's acceptance calls for a two-device (two-socket) unit
 * proof of the delegated protocol, which needs two independent machines.
 * Screens keep using `syncPlayService`.
 */
export class SyncPlayService {
  private ws: WebSocket | null = null;
  /**
   * The protocol machine (library client + RN socket adapter), rebuilt on
   * every explicit connect()/foreground re-dial: each dial starts in a fresh
   * clock and identity domain (SPEC §10.1). A plain socket close clears its
   * state through `onSocketClosed()` and the re-dial reuses the instance.
   */
  private transport: SyncPlayTransport | null = null;
  private syncInterval: ReturnType<typeof setInterval> | null = null;
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private memberId: string = '';
  /**
   * The server-issued "you are this member" id (`your_id` on group_state,
   * sourced from the JWT subject). Authoritative for host comparisons —
   * `memberId` is only the pre-join placeholder claim. (audit H4)
   */
  private yourId: string = '';
  private events: Partial<SyncPlayServiceEvents> = {};
  private connectionState: ConnectionState = 'disconnected';
  /** Bumped by every explicit connect/disconnect; stale socket callbacks drop. */
  private connectionGeneration = 0;
  /** Room to join once the socket opens (connectWithRoom); null = re-join current. */
  private pendingJoinRoomId: string | null = null;
  private reconnectAttempts = 0;
  /**
   * Cached GROUP GATE digest for the room we intend to be in (review
   * mobile__asphp C1 / exploiter M11): the wire credential for `group_join`
   * is the SHA-256 hex digest (SPEC §4), which the server accepts replayably
   * (SPEC §8.2 — the gate is a weak presence-check by design, the REST
   * boundary is where plaintext is demanded). A reconnect used to send a bare
   * join into a gated room → invalid_password → the member was silently
   * dropped from their own watch party. Keyed by groupId so a stale digest
   * can never ride into a different room; cleared on leave/disconnect.
   */
  private groupGate: { groupId: string; digest: string } | null = null;
  /** True while handleOpen's auto-rejoin arm waits for the group_state that
   * confirms it (cleared by bridgeState / disconnect / leaveGroup). */
  private awaitingAutoRejoin = false;
  /** When we last sent a position report (C3 throttle basis). */
  private lastPositionReportAt = 0;
  /** Wire-ms position carried by the last sent `playback_sync` report; null
   * once none has been sent since the last disconnect. Basis of the movement
   * gate in noteLocalPosition (phlix-mobile-data-035) — the doc law that a
   * paused viewer sends nothing only holds when this delta-checks. */
  private lastSentPositionMs: number | null = null;
  /** When the outstanding `time_ping` was sent; null = no ping awaiting a
   * pong. Basis of the zombie-socket watchdog (M10). Stamped at the SEND
   * SINK (frame actually egressed) since S-mobile-once-34 — a coalesced
   * no-op ping must not arm a watchdog for a frame that never left. */
  private pongPendingAt: number | null = null;

  /**
   * Connect to the SyncPlay WebSocket endpoint.
   * The endpoint (direct `:8097` or hub relay `:8804`, both with the bearer
   * subprotocol carrier) is resolved by `wsEndpoint.ts` from the hub store
   * state. Both lanes speak the canonical `syncplay_*` catalog (relay: since
   * phlix-hub cc1e128, owner decision #14).
   */
  connect(memberId: string): void {
    this.memberId = memberId;
    this.pendingJoinRoomId = null;
    this.reconnectAttempts = 0;
    this.startConnection();
  }

  /**
   * Connect and join a specific SyncPlay room (created/joined over REST).
   *
   * The endpoint is resolved internally — callers MUST NOT hand in a URL:
   * the transport law (port, token carrier) lives in `wsEndpoint.ts` alone
   * (audit H1 — the old signature took a `{apiHost}/api/v1/syncplay/ws` URL
   * built against the HTTP port, which no listener serves).
   *
   * `gateDigest` (review mobile__asphp C1): the SHA-256 hex of the room gate
   * the caller already proved knowledge of over REST. The WS `group_join`
   * frame after socket-open needs it too for gated rooms — without it the
   * join is refused and the viewer sits in a room the server says they never
   * entered. Held process-locally (never persisted), keyed to `roomId`.
   */
  connectWithRoom(roomId: string, sessionId: string, gateDigest?: string): void {
    this.memberId = sessionId;
    this.pendingJoinRoomId = roomId;
    this.groupGate = gateDigest !== undefined && gateDigest !== '' ? { groupId: roomId, digest: gateDigest } : null;
    this.awaitingAutoRejoin = false;
    this.reconnectAttempts = 0;
    this.startConnection();
  }

  /**
   * Cache the group gate digest supplied in plaintext by a caller that just
   * proved it (create-with-gate / join-by-id-with-gate). Empty gate clears
   * any stale cache.
   */
  rememberGroupGate(groupId: string, password: string | undefined): void {
    if (password === undefined || password === '') {
      if (this.groupGate?.groupId === groupId) {
        this.groupGate = null;
      }
      return;
    }
    this.groupGate = { groupId, digest: hashGroupPassword(password) };
  }

  /**
   * Disconnect from the SyncPlay WebSocket.
   */
  disconnect(): void {
    this.connectionGeneration++;
    this.stopSyncInterval();
    this.stopReconnect();

    this.closeSocketQuietly();
    this.destroyTransport();

    this.setConnectionState('disconnected');
    this.yourId = '';
    this.pendingJoinRoomId = null;
    this.reconnectAttempts = 0;
    this.groupGate = null;
    this.awaitingAutoRejoin = false;
    this.pongPendingAt = null;
    this.lastPositionReportAt = 0;
    // The group stopped seeing our position when this socket died; the first
    // note after a re-dial must re-anchor, never be swallowed as "unchanged".
    this.lastSentPositionMs = null;
    useSyncplayStore.getState().reset();
  }

  /**
   * Register event handlers.
   *
   * Slots are single-occupancy (successor-wins — the identity-guarded off()
   * below is built on that law). A SECOND, DIFFERENT handler on the same
   * event silently stealing the slot was the hazard (phlix-mobile-data-034):
   * it is now loud. Re-registering the identical function is a harmless
   * no-op rewrite and stays quiet.
   */
  on<K extends keyof SyncPlayServiceEvents>(event: K, handler: SyncPlayServiceEvents[K]): void {
    const incumbent = this.events[event];
    if (incumbent !== undefined && incumbent !== handler) {
      console.warn(
        `SyncPlay: on('${event}') replaces an already-registered handler — ` +
          'event slots are single-occupancy, the previous registrant stops receiving events'
      );
    }
    this.events[event] = handler;
  }

  /**
   * Remove an event handler (review mobile__asphp C4). With a handler
   * argument the removal is identity-guarded: a screen unmounting while a
   * newer screen already owns the slot must not silently unregister the
   * successor's handler (React double-invocation / re-mount races). Without
   * an argument the slot is cleared unconditionally — the documented
   * "remove whatever is there" behaviour callers rely on.
   */
  off<K extends keyof SyncPlayServiceEvents>(
    event: K,
    handler?: SyncPlayServiceEvents[K]
  ): void {
    if (handler === undefined || this.events[event] === handler) {
      delete this.events[event];
    }
  }

  /**
   * Create a new SyncPlay group.
   *
   * The group gate goes on the wire as SPEC §4's `password_hash` — the
   * SHA-256 hex digest — never the plaintext (audit LOW; the server keeps a
   * legacy plaintext arm, but the hash is the canonical precedence arm and
   * interoperates with either spelling).
   */
  createGroup(groupName: string, password?: string): void {
    let digest: string | undefined;

    // Absent/empty gate = the field is OMITTED entirely: the server would read
    // a hash-of-empty-string as a SET (empty) group gate. This call site owns
    // the omission decision; `hashGroupPassword` carries the matching
    // fail-loud tripwire for any future caller that skips this guard.
    if (password !== undefined && password !== '') {
      digest = hashGroupPassword(password);
      // A group you just created over WS is the group you will rejoin on
      // every reconnect — cache the gate UNBOUND (the server has not named
      // the group yet; bridgeState binds it on the first snapshot) so
      // the replay arm never sends a bare join into a gated room (C1).
      this.groupGate = { groupId: '', digest };
    }

    this.transport?.createGroup(groupName, digest);
  }

  /**
   * Join an existing SyncPlay group (see {@link createGroup} on the gate field).
   */
  joinGroup(groupId: string, password?: string): void {
    let digest: string | undefined;

    // Same gate-omission law as createGroup (no hash-of-empty on the wire;
    // the tripwire lives in hashGroupPassword). A caller that supplies the
    // plaintext proves knowledge and refreshes the cache; a caller that
    // supplies nothing (the reconnect arms) rides the cached digest when it
    // belongs to THIS group — the C1 cure for "auto-rejoin drops you from a
    // gated room".
    if (password !== undefined && password !== '') {
      digest = hashGroupPassword(password);
      this.groupGate = { groupId, digest };
    } else if (this.groupGate?.groupId === groupId) {
      digest = this.groupGate.digest;
    }

    this.transport?.joinGroup(groupId, digest);
  }

  /**
   * Leave the current SyncPlay group.
   */
  leaveGroup(): void {
    const store = useSyncplayStore.getState();
    if (!store.currentGroup) {
      return;
    }

    this.transport?.leaveGroup(store.currentGroup, this.yourId);

    useSyncplayStore.getState().setCurrentGroup(null);
    this.stopSyncInterval();
    // Leaving is a decision to not come back — the cached gate dies with the
    // membership so a later auto-rejoin can't sneak back in (C1) and nothing
    // keeps the digest in memory once the user is out (M11 hygiene). Cleared
    // unconditionally: the store id is '' until the first group_state, and
    // "I am leaving this room" outranks any key-matching cleverness.
    this.groupGate = null;
    this.awaitingAutoRejoin = false;
  }

  /**
   * Send a playback play command (host only).
   *
   * `position` is WIRE MILLISECONDS (S293: callers convert once via
   * `toSyncPlayPositionMs`); the frame passes through untouched. The
   * optimistic store write below records the app-internal SECONDS (S441).
   */
  sendPlay(position: number): void {
    const store = useSyncplayStore.getState();
    if (!store.currentGroup || !store.isHost) {
      return;
    }

    const sent = this.transport?.sendPlay(position, store.currentGroup, this.yourId) ?? false;

    // phlix-mobile-data-021: the local mirror moves only on a confirmed send
    // (the SEND_FAILED onError at the sink is the loud half of that contract).
    if (!sent) {
      return;
    }

    // Optimistically update local state — the store keeps SECONDS (S441).
    useSyncplayStore.getState().updatePlaybackState('playing', wireMsToSeconds(position) ?? 0);
  }

  /**
   * Send a playback pause command (host only).
   *
   * `position` is WIRE MILLISECONDS; the optimistic store write keeps SECONDS (S441).
   */
  sendPause(position: number): void {
    const store = useSyncplayStore.getState();
    if (!store.currentGroup || !store.isHost) {
      return;
    }

    const sent = this.transport?.sendPause(position, store.currentGroup, this.yourId) ?? false;

    // phlix-mobile-data-021: no local mirror movement without a confirmed send.
    if (!sent) {
      return;
    }

    // Optimistically update local state — the store keeps SECONDS (S441).
    useSyncplayStore.getState().updatePlaybackState('paused', wireMsToSeconds(position) ?? 0);
  }

  /**
   * Send a playback seek command (host only).
   *
   * Both positions are WIRE MILLISECONDS; the optimistic store write keeps SECONDS (S441).
   */
  sendSeek(fromPosition: number, toPosition: number): void {
    const store = useSyncplayStore.getState();
    if (!store.currentGroup || !store.isHost) {
      return;
    }

    const sent = this.transport?.sendSeek(fromPosition, toPosition, store.currentGroup, this.yourId) ?? false;

    // phlix-mobile-data-021: no local mirror movement without a confirmed send.
    if (!sent) {
      return;
    }

    // Optimistically update local state — the store keeps SECONDS (S441).
    useSyncplayStore.getState().updatePlaybackState(
      store.currentGroup.playbackState,
      wireMsToSeconds(toPosition) ?? 0
    );
  }

  /**
   * Report current playback position to the group (periodic, all members).
   *
   * SPEC §4/§9.1 shape: a `playback_sync` state report — `position` in WIRE
   * MILLISECONDS plus the playing flag. The server answers every playback_sync
   * with a host-stamped rebroadcast (S291), so this frame doubles as the
   * re-anchor request; the old invented `info { position_report }` payload was
   * unread by the server.
   */
  reportPosition(position: number): void {
    const store = useSyncplayStore.getState();
    if (!store.currentGroup) {
      return;
    }

    // The one true send site: whatever reaches the wire becomes the baseline
    // the movement gate (phlix-mobile-data-035) compares the next note to.
    this.lastSentPositionMs = position;
    this.transport?.reportPosition(
      position,
      store.currentGroup.playbackState === 'playing',
      store.currentGroup,
      this.yourId,
    );
  }

  /**
   * Feed the periodic member position report (review mobile__asphp C3):
   * PlayerScreen's progress callback is the ONLY place the phone knows where
   * its video is, and until now that knowledge never reached the group —
   * `reportPosition` had zero callers, so this member's drift was invisible
   * to the host re-anchor (S291) and the S446 drift policy.
   *
   * Throttle: at most one frame per POSITION_REPORT_INTERVAL_MS, and only
   * when the position actually moved since the last SEND (phlix-mobile-data-035
   * — the gate now matches this law: a paused viewer sends nothing). A
   * movement-skip deliberately does NOT stamp the throttle, so the frame that
   * answers the first real move leaves on the next tick, not one window later.
   * `ms` is the WIRE-milliseconds position (callers convert once, S293 law).
   */
  noteLocalPosition(positionMs: number): void {
    if (this.connectionState !== 'connected' || this.ws === null) {
      return;
    }
    if (!useSyncplayStore.getState().currentGroup) {
      return;
    }
    const now = Date.now();
    if (now - this.lastPositionReportAt < POSITION_REPORT_INTERVAL_MS) {
      return;
    }
    // Movement gate (phlix-mobile-data-035): unchanged since the last send =
    // nothing new for the group to learn; skip (see ordering note above).
    if (this.lastSentPositionMs === positionMs) {
      return;
    }
    this.lastPositionReportAt = now;
    this.reportPosition(positionMs);
  }

  /**
   * App went to background (review mobile__asphp M10 — iOS jetsams a socket
   * mid-stream and Android Doze can strand one silently): stop all timers and
   * close the socket on OUR terms instead of letting the OS do it at an
   * unpredictable moment. Membership intent (group, gate, member id) is kept
   * — the foreground arm re-dials.
   *
   * MW-010 (review mobile__exploiter #4): the close is paired with a
   * connectionGeneration bump. Backgrounding while openSocket still awaits
   * resolveSyncPlayWsEndpoint used to let that pending leg pass its generation
   * re-check and construct a WebSocket (with its 30s ping interval) WHILE
   * backgrounded — violating the law stated above. The bump supersedes every
   * in-flight dial: a leg that resolves after it sees a stale generation and
   * drops on the floor. The foreground arm re-dials with a fresh generation.
   */
  handleAppBackground(): void {
    if (this.connectionState === 'disconnected' && this.ws === null && this.reconnectTimeout === null) {
      return; // nothing running — stay inert
    }
    this.connectionGeneration++;
    this.stopReconnect();
    this.stopSyncInterval();
    this.pongPendingAt = null;
    this.closeSocketQuietly();
    this.setConnectionState('disconnected');
  }

  /**
   * App returned to the foreground: if the viewer still intends to be in a
   * group (store says so, or a gate cache/join is pending) and nothing is
   * already dialing, restart the FAST ladder from attempt 0 — a background
   * gap is not the socket's fault.
   */
  handleAppForeground(): void {
    if (this.ws !== null || this.reconnectTimeout !== null) {
      return; // already connected or already re-dialing
    }
    const intendsGroup =
      this.memberId !== '' &&
      (useSyncplayStore.getState().currentGroup !== null || this.pendingJoinRoomId !== null);
    if (!intendsGroup) {
      return;
    }
    this.reconnectAttempts = 0;
    this.startConnection();
  }

  /**
   * Request time synchronization with the server.
   *
   * The library ping is single-flight (M-SYNCPLAY-13): a ping already in the
   * air within the last second is not re-sent. The watchdog stamp lands at
   * the SEND SINK (onSendResult), so a coalesced no-op never arms a timeout
   * for a frame that did not leave.
   */
  requestTimeSync(): void {
    if (this.transport === null) {
      this.events.onError?.('SEND_FAILED', `Socket not open — dropped ${String(MSG.TIME_PING)}`);
      return;
    }
    this.transport.pingTime();
  }

  /**
   * Ask the server for the open-room list (bare `syncplay_group_list`; the
   * answer arrives as onGroupListUpdate). S-sp-019: this is the library's
   * `listGroups()` sender, reached through the transport's egress-truth
   * wrapper — the retired hand-rolled framing stood on a false "the library
   * has no sender" premise.
   */
  requestGroupList(): void {
    this.transport?.requestGroupList();
  }

  /**
   * Host handoff offer (S-mobile-once-34 acceptance): ask the server to elect
   * `targetMemberId` as the new host. The server answers with host_elect and
   * a host-flipped group_state — the CURRENT host stays host until then, so
   * no local state moves here.
   */
  requestHostTransfer(targetMemberId: string): void {
    const store = useSyncplayStore.getState();
    if (!store.currentGroup || !store.isHost) {
      return;
    }
    // Ensure the library cache exists (the offer frame carries the group id).
    this.transport?.requestHostTransfer(targetMemberId, store.currentGroup, this.yourId);
  }

  /**
   * S-mobile-once-35: broadcast a chat message to the room (SPEC §4.3 — every
   * member may talk; no host gate). The return is EGRESS truth: the library
   * dispatch verdict AND the write-sink observation, the same law the command
   * family keeps (phlix-mobile-data-021: callers must not claim a send the
   * socket never saw).
   *
   * Deliberately NO local store append on success: the server's chat fan-out
   * INCLUDES the sender, so the transcript arrives through `onChatMessage`
   * exactly once, from the same rail everyone else's messages use. Appending
   * locally as well would render every message I send twice.
   */
  sendChat(message: string): boolean {
    const store = useSyncplayStore.getState();
    if (!store.currentGroup) {
      // Outside a room there is nothing to broadcast to — the composer keeps
      // the rail unreachable, so this is the defensive gate, not a user path.
      return false;
    }

    const transport = this.transport;
    if (transport === null) {
      // Same bridge `requestTimeSync` keeps: a dropped user-visible send must
      // not die silent — name the frame type on the error rail.
      this.events.onError?.('SEND_FAILED', `Socket not open — dropped ${String(MSG.CHAT)}`);
      return false;
    }

    // The transport priming leg matters here: after a mid-party reconnect the
    // library cache is cold until the next group_state lands, while the store
    // already holds the room — `sendChat` synthesizes the cache from it.
    const dispatched = transport.sendChat(message, store.currentGroup, this.yourId);
    if (!dispatched) {
      return false;
    }

    return transport.lastWriteSucceeded();
  }

  /**
   * S-mobile-once-35: announce a typing EDGE on `syncplay_typing` — the
   * composer sends true on the empty→non-empty crossing and false on
   * non-empty→empty, on send, and on composer close; NEVER per keystroke
   * (the per-frame cost MW-125 refused over is designed out at the call site).
   *
   * The wire fan-out EXCLUDES the sender, so no echo can pollute the local
   * rail. Returns egress truth like `sendChat`, but stays off the error rail:
   * typing is background chatter with no user-facing claim, and a cold-cache
   * false self-heals on the next edge once the group_state lands.
   */
  sendTyping(isTyping: boolean): boolean {
    const store = useSyncplayStore.getState();
    if (!store.currentGroup) {
      return false;
    }

    const transport = this.transport;
    if (transport === null) {
      return false;
    }

    // No priming leg for typing: the library cache is populated by the join /
    // every group_state the room broadcasts, and a cold cache during a
    // transient reconnect drops the (edge-triggered) announcement without
    // side effects — unlike a chat send, nothing user-visible depends on it.
    // (Review r1 INFO-1: `getLibrary()` is the transport's public typed
    // accessor — a dedicated sendTyping verb would live in SyncPlayTransport,
    // outside this step's locks; the sink law is still honored below.)
    const dispatched = transport.getLibrary().sendTyping(isTyping);
    if (!dispatched) {
      return false;
    }

    return transport.lastWriteSucceeded();
  }

  /**
   * Get current synchronized time (local time + offset).
   */
  getSynchronizedTime(): number {
    const client = this.transport?.getLibrary();
    return client ? client.getSynchronizedTime() : Date.now();
  }

  /**
   * Get TimeSync status.
   */
  getTimeSyncStatus(): { offset: number; latency: number; isStable: boolean } {
    const ts = this.transport?.getLibrary().getTimeSync();
    if (!ts) {
      return { offset: 0, latency: 0, isStable: false };
    }
    return {
      offset: ts.getOffset(),
      latency: ts.getLatency(),
      isStable: ts.isStable(),
    };
  }

  // -------------------------------------------------------------------------
  // Private methods
  // -------------------------------------------------------------------------

  /**
   * Begin (or restart) a connection: cancel any armed ladder, replace the
   * live socket AND the protocol machine (fresh clock/identity domain per
   * SPEC §10.1), and open asynchronously — the endpoint resolve reads the
   * token vault, which is a Promise API on both lanes.
   */
  private startConnection(): void {
    this.connectionGeneration++;
    this.stopSyncInterval();
    this.stopReconnect();
    this.closeSocketQuietly();
    this.destroyTransport();
    this.buildTransport();
    this.setConnectionState('connecting');

    const generation = this.connectionGeneration;
    this.openSocket(generation);
  }

  /**
   * Build the per-dial protocol machine. The member name is read at build
   * time (one auth-store touch per dial; the create/join frames stamp it).
   */
  private buildTransport(): void {
    const transport = new SyncPlayTransport(
      this.memberId,
      this.getMemberName(),
      {
        getSocket: () => this.ws,
        onSendResult: (frame, ok) => {
          if (!ok) {
            const detail = String(frame.type ?? 'frame');
            this.events.onError?.('SEND_FAILED', `Socket not open — dropped ${detail}`);
            return;
          }
          if (frame.type === MSG.TIME_PING) {
            // Watchdog arm: only an egressed ping may time out (M10).
            this.pongPendingAt = Date.now();
          }
        },
      },
      this.clientCallbacks(),
    );
    this.transport = transport;
  }

  private destroyTransport(): void {
    if (this.transport !== null) {
      const dying = this.transport;
      this.transport = null;
      dying.destroy();
    }
  }

  private clientCallbacks(): SyncPlayBridgeOptions {
    return {
      onState: (group, yourId) => this.guard('group_state', () => this.bridgeState(group, yourId)),
      onSync: (status) => this.guard('time_pong', () => this.bridgeSync(status)),
      onSyncDegraded: (rejections) =>
        this.guard('time_pong(rejected)', () => this.bridgeSyncDegraded(rejections)),
      onPlaybackCommand: (command) => this.guard('playback_command', () => this.bridgeCommand(command)),
      onMemberJoined: (member) =>
        this.guard('info', () =>
          this.events.onMemberJoined?.({
            id: member.id,
            name: member.name,
            isHost: false,
            joinedAt: Date.now(),
          }),
        ),
      onMemberLeft: (member) =>
        this.guard('member_left', () => {
          // S-mobile-once-35 fix1 (SPEC §4.3 consumer-MUST): a departure is
          // the one edge that PROVES the typer can never send their false —
          // retract it here so the rail itself expires, not just the render
          // (the overlay additionally binds the line to roster presence).
          // setMemberTyping is idempotent same-ref when the id is absent, so
          // this cannot churn the rail for the 99% of leaves that never typed.
          useSyncplayStore.getState().setMemberTyping(member.id, false);
          this.events.onMemberLeft?.(member.id, member.name);
        }),
      onHostChanged: (newHostId) => this.guard('host_elect', () => this.bridgeHostChanged(newHostId)),
      onHostTransfer: (_currentHostId, newHostId) =>
        this.guard('host_transfer', () => this.bridgeHostChanged(newHostId)),
      onError: (code, message) => this.guard('error', () => this.bridgeError(code, message)),
      // SPEC §6: the INFO human-event rail; the join announce crosses through
      // onMemberJoined above, the bare message has no mobile surface.
      onInfo: () => {},
      // S-mobile-once-35 DISCHARGES the MW-125 refusal here (the arm was
      // refused BY NAME, with a pointer to this day): the composer's
      // "…is typing" rail is the mobile surface, fed by inbound edges into
      // `setMemberTyping`. The SERVER's fan-out excludes the sender, so my
      // own keystrokes never echo back; the belt below keeps a hypothetical
      // self-edge from ever painting "You are typing…" — the library itself
      // passes any string member_id through unguarded (disk-proven), so the
      // client is the only place that law can be enforced.
      onMemberTyping: (memberId, isTyping) =>
        this.guard('typing', () => {
          if (memberId === this.yourId) {
            return;
          }
          useSyncplayStore.getState().setMemberTyping(memberId, isTyping);
        }),
      onChat: (memberId, _memberName, message) =>
        this.guard('chat', () => this.events.onChatMessage?.({ memberId, message })),
      onPlaybackSync: (memberId, position, isPlaying, serverTime, nudge) =>
        this.guard('playback_sync', () => this.bridgePlaybackSync(memberId, position, isPlaying, serverTime, nudge)),
      onTimeSync: (state) =>
        this.guard('time_sync', () => {
          const status = { offset: state.offsetMs, latency: state.latencyMs, isStable: state.isStable };
          useSyncplayStore.getState().setTimeSyncStatus(status);
          this.events.onTimeSyncUpdate?.(status);
        }),
      onGroupList: (groups) => this.guard('group_list', () => this.events.onGroupListUpdate?.(groups)),
      onQueueChanged: (queue) => this.guard('playback_queue', () => this.bridgeQueue(queue)),
      onUnknownFrame: (frame) =>
        // MW-125: the silent `break` that swallowed the queue/chat rails for
        // the client's whole life. A frame we cannot route is a gap in this
        // file — name it so the gap is loud in the console and the next
        // register audit finds a statement, not an absence.
        console.warn(`SyncPlay: frame type '${String(frame.type)}' has no mobile handler — dropped`),
      onFrameDropped: (reason, frame) => this.guard('frame_dropped', () => this.bridgeDrop(reason, frame)),
      // The library transport-exception path (send throw on the coalesced-seek
      // timer flush) cannot happen: seekThrottleMs=0 schedules no timers.
    };
  }

  /**
   * Consumer handlers are third-party code; a throwing screen used to be
   * contained by the old routeMessage catch. The library forbids throwing
   * callbacks, so every bridge leg runs through this trap with the SAME
   * boundary log wording the reducer switch used (audit H2: handler failures
   * are loud, and the socket keeps running).
   */
  private guard(label: string, fn: () => void): void {
    try {
      fn();
    } catch (error) {
      console.error(`SyncPlay: handler for '${label}' threw`, error);
    }
  }

  // --- bridge: library model → app store/events (SECONDS law S441) ---------

  /**
   * Apply one authoritative group snapshot (library-normalized model).
   *
   * The library has already run the wire law this file used to own: members
   * dict-or-array normalization onto an array model, position clamping at the
   * duration ceiling (M-MOBILE-27), playback_state whitelist degradation, and
   * the SPEC §6 roster diff that emits onMemberLeft with LAST KNOWN names
   * (MW-101). What stays HERE: the `your_id` adoption (audit H4), the gate
   * bind (C1), the auto-rejoin confirmation, and the store/event mirrors.
   */
  private bridgeState(group: LibrarySyncPlayGroup, rawYourId: string | undefined): void {
    const groupData = group;
    const yourId = wireString(rawYourId);
    if (yourId !== undefined) {
      this.yourId = yourId;
    }
    // Pre-first-snapshot fallback: the id we claimed (real user id per H4).
    const you = this.yourId !== '' ? this.yourId : this.memberId;

    const members: SyncPlayMember[] = groupData.members.map((m) => ({
      id: m.id,
      // The library model defaults a nameless member to '' (parse-not-cast);
      // the app surface kept its 'Unknown' wire convention for the roster.
      name: wireString(m.name) ?? 'Unknown',
      isHost: m.is_host,
      // Wire joined_at is Unix SECONDS; the app model keeps epoch ms. The
      // library's normalizer defaults an absent stamp to 0 — keep the old
      // "as if now" fallback for that case.
      joinedAt: (m.joined_at > 0 ? m.joined_at : Math.floor(Date.now() / 1000)) * 1000,
    }));

    const groupOut: SyncPlayGroup = {
      id: groupData.group_id,
      name: groupData.group_name,
      members,
      currentMediaId: groupData.current_media_id ?? null,
      playbackState: wirePlaybackState(groupData.playback_state),
      // S441 — the snapshot anchor arrives in WIRE ms; the group (and every
      // consumer below it) speaks SECONDS. M-MOBILE-27: floored at the decode
      // like the command handlers.
      playbackPosition: Math.max(0, wireMsToSeconds(groupData.playback_position) ?? 0),
      hostId: groupData.host_id ?? '',
      hasPassword: groupData.has_password === true,
    };

    // A WS-created group learns its server-assigned id only here; bind the
    // unbound gate cache so reconnects can replay it (createGroup, C1).
    if (this.groupGate !== null && this.groupGate.groupId === '' && groupOut.id !== '') {
      this.groupGate = { groupId: groupOut.id, digest: this.groupGate.digest };
    }
    // The snapshot is the proof the (auto-)join succeeded — the error arm
    // stops treating failures as "membership lost" from here (C1).
    this.awaitingAutoRejoin = false;

    useSyncplayStore.getState().setCurrentGroup(groupOut);
    useSyncplayStore.getState().setIsHost(you !== '' && you === groupOut.hostId);

    this.events.onGroupStateUpdate?.(groupOut);
  }

  private bridgeCommand(command: { type: 'play' | 'pause' | 'seek'; position: number; serverTime: number }): void {
    // S441 — the frame carried MILLISECONDS; the store and the event speak
    // SECONDS. M-MOBILE-27: floored at the decode (the library clamps at the
    // duration ceiling before it ever reaches this boundary).
    const position = Math.max(0, wireMsToSeconds(command.position) ?? 0);
    const serverTime = command.serverTime;

    if (command.type === 'play') {
      useSyncplayStore.getState().updatePlaybackState('playing', position);
    } else if (command.type === 'pause') {
      useSyncplayStore.getState().updatePlaybackState('paused', position);
    } else {
      useSyncplayStore.getState().updatePlaybackState(
        useSyncplayStore.getState().currentGroup?.playbackState ?? 'paused',
        position,
      );
    }
    this.events.onPlaybackCommand?.({ type: command.type, position, serverTime });
  }

  /**
   * Handle the host-stamped `playback_sync` rebroadcast (SPEC §9.1, audit LOW).
   *
   * The server answers EVERY playback_sync — including the sender's own
   * request — with the host's current media, position (WIRE ms) and playing
   * flag (S291). Followers treat it as a re-anchor command.
   *
   * MW-118: the same family also carries the server's DIRECTED out-of-sync
   * nudge — the mobile answer is the authoritative position this frame
   * carries, marked `forceReanchor` (the S407 refusal stands: the native
   * bridge has no rate command). Self-echo suppression of the PLAY/PAUSE/SEEK
   * family (member_id === own id) is library law since S-mobile-once-34;
   * playback_sync deliberately has NO suppression — every member's report
   * must keep landing, this member's own included (S291 re-anchor semantics).
   */
  private bridgePlaybackSync(
    _memberId: string,
    position: number,
    isPlaying: boolean,
    serverTime: number,
    nudge?: PlaybackSyncNudge,
  ): void {
    // M-MOBILE-27: floored at the decode (see bridgeCommand).
    const positionSeconds = Math.max(0, wireMsToSeconds(position) ?? 0);

    useSyncplayStore.getState().updatePlaybackState(isPlaying ? 'playing' : 'paused', positionSeconds);
    const command: PlaybackCommand = {
      type: isPlaying ? 'play' : 'pause',
      position: positionSeconds,
      serverTime,
    };
    if (wireNudgePresent(nudge)) {
      command.forceReanchor = true;
    }
    this.events.onPlaybackCommand?.(command);
  }

  /**
   * Host change (host_elect broadcast or the defensive host_transfer fold).
   *
   * Old mobile parity: only a NAMED new host moves the local rails (a null
   * election under a cached group keeps the library's own host-id fold; the UI
   * follows the next group_state anyway).
   */
  private bridgeHostChanged(newHostId: string | null): void {
    if (newHostId === null || newHostId === '') {
      return;
    }
    const you = this.yourId !== '' ? this.yourId : this.memberId;
    useSyncplayStore.getState().setIsHost(newHostId === you);
    this.events.onHostChanged?.(newHostId);
  }

  private bridgeError(code: string, message: string): void {
    // C1 tail: if the refused moment is the auto-rejoin, the room no longer
    // accepts our (possibly expired) membership — wipe the group so the UI
    // stops presenting a watch party we are not in, and drop the gate cache
    // so we cannot hammer a dead key. The onError emit below still alerts.
    if (code === 'syncplay.invalid_password' && this.awaitingAutoRejoin) {
      this.awaitingAutoRejoin = false;
      this.groupGate = null;
      const store = useSyncplayStore.getState();
      if (store.currentGroup) {
        store.setCurrentGroup(null);
        store.setIsHost(false);
      }
    }

    this.events.onError?.(code, message);
  }

  /**
   * A matched, accepted pong completed its round trip: the library hands the
   * recomputed status here. Mirror it into the store (M9: the modal's "Time
   * sync: …" row reads these fields) and disarm the watchdog.
   */
  private bridgeSync(status: TimeSyncStatus): void {
    this.pongPendingAt = null;
    useSyncplayStore.getState().setTimeSyncStatus(status);
    this.events.onTimeSyncUpdate?.(status);
  }

  /**
   * A matched pong whose sample was REJECTED (rtt window, SPEC §5): the round
   * trip still happened, so the watchdog must still disarm — a deaf socket and
   * a noisy-but-alive one are different failures and only the first is a kill
   * candidate. The streak is named in the log; the library's `onSync` will
   * carry a healthy sample again the moment one passes.
   */
  private bridgeSyncDegraded(rejections: number): void {
    this.pongPendingAt = null;
    console.warn(
      `SyncPlay: time_pong sample rejected (rtt outside the SPEC §5 window) — streak ${rejections}`,
    );
  }

  private bridgeQueue(queue: readonly PlaybackQueueItem[]): void {
    const entries: SyncPlayQueueEntry[] = [];
    for (const item of queue as readonly unknown[]) {
      // An entry without a media_id cannot be resolved or played — it is not
      // a queue line, whatever the host's DB held when the frame was built.
      if (typeof item !== 'object' || item === null) {
        continue;
      }
      const record = item as { media_id?: unknown; media_info?: unknown };
      const mediaId = wireString(record.media_id);
      if (mediaId === undefined) {
        continue;
      }
      const info = record.media_info;
      const name =
        typeof info === 'object' && info !== null
          ? wireString((info as { name?: unknown }).name) ?? null
          : null;
      entries.push({ mediaId, name });
    }
    useSyncplayStore.getState().setPlaybackQueue(entries);
    this.events.onQueueUpdate?.(entries);
  }

  /**
   * A frame the library refused. Keep the boundary's legacy wording at the
   * sites the old reducer logged loudly (a register audit reads the phrases):
   * the group_state-without-payload line and the queue/chat pair lines.
   */
  private bridgeDrop(reason: string, frame: unknown): void {
    const type =
      typeof frame === 'object' && frame !== null
        ? String((frame as { type?: unknown }).type ?? '')
        : '';
    if (reason === 'malformed' && type === String(MSG.GROUP_STATE)) {
      console.error('SyncPlay: group_state frame without a group payload');
      return;
    }
    if (reason === 'malformed' && type === String(MSG.PLAYBACK_QUEUE)) {
      console.error('SyncPlay: syncplay_playback_queue frame carries a non-array `queue` — dropped whole');
      return;
    }
    if (reason === 'malformed' && type === String(MSG.CHAT)) {
      console.error('SyncPlay: syncplay_chat frame without a usable member_id/message pair — dropped');
      return;
    }
    console.error(`SyncPlay: dropped frame (reason '${reason}', type '${type || 'unknown'}')`);
  }

  // --- transport shell (unchanged laws) ------------------------------------

  /**
   * Resolve the endpoint and construct the socket.
   *
   * Every await boundary re-checks `generation`: a disconnect() or a newer
   * connect() during the async resolve must drop this attempt, not open a
   * zombie socket whose callbacks would then drive the shared state machine.
   */
  private async openSocket(generation: number): Promise<void> {
    const { connectionMode, effectiveServerUrl, hubUrl, activeServerId } =
      useHubStore.getState();

    let endpoint: SyncPlayWsEndpoint | null = null;
    let hostPinError: SyncPlayHostPinError | null = null;
    try {
      endpoint = await resolveSyncPlayWsEndpoint({
        connectionMode,
        effectiveServerUrl,
        hubUrl,
        activeServerId,
        getHubAccessToken: () => useHubStore.getState().session?.accessToken ?? null,
      });
    } catch (error) {
      if (error instanceof SyncPlayHostPinError) {
        hostPinError = error;
      }
      console.error('SyncPlay: endpoint resolution failed', error);
    }
    if (generation !== this.connectionGeneration) {
      return; // superseded by disconnect()/a newer connect()
    }
    if (hostPinError) {
      // The minted-host pin blocked a credential ride (review
      // mobile__exploiter M2). That is not a quiet "nothing to dial" — the
      // viewer is told, through the SAME onError → Alert rail every other
      // SyncPlay failure uses (estate fail-loud law: no silent drops), and
      // the socket is never constructed.
      this.events.onError?.(hostPinError.refusalCode, hostPinError.message);
      this.setConnectionState('error');
      return;
    }
    if (!endpoint) {
      // No lane without a credential — both listeners reject unauthenticated
      // upgrades, so there is nothing to "try anyway" with. But EVERY null
      // cause is transient (relay token not yet minted, hub session not yet
      // hydrated, empty vault before a re-login), and the arm that abandons
      // this dial used to abandon the ladder with it — a terminal 'error'
      // with no auto-join when the condition cleared (review mobile__data
      // 015). Now the UI still reads 'error' while scheduleReconnect's
      // capped backoff keeps re-resolving — worst case the parked probe
      // cadence, the same shape the budget-exhaustion arm already ratified
      // (mobile__asphp M2). When the credential lands, the next tick dials.
      this.setConnectionState('error');
      this.scheduleReconnect();
      return;
    }

    try {
      const ws = endpoint.protocols
        ? new WebSocket(endpoint.url, endpoint.protocols)
        : new WebSocket(endpoint.url);
      ws.onopen = () => this.handleOpen(generation);
      ws.onclose = () => this.handleClose(generation);
      ws.onerror = () => this.handleError(generation);
      ws.onmessage = (event) => this.handleMessage(event);
      this.ws = ws;
    } catch {
      this.setConnectionState('error');
    }
  }

  /** Close the current socket WITHOUT touching store/timers/state. */
  private closeSocketQuietly(): void {
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      socket.onopen = null;
      socket.onclose = null;
      socket.onerror = null;
      socket.onmessage = null;
      socket.close();
    }
  }

  /**
   * The display name this member broadcasts on the join/create frames.
   *
   * MW-012 (review mobile__crossfe): was a hardcoded 'Mobile User', leaving
   * the phone anonymous in every shared roster while other clients show
   * profile names. Now reads the signed-in user — profile display name,
   * then username — and reserves the 'Mobile User' fallback for the
   * signed-out state.
   *
   * The auth store statically imports THIS module (signOut → disconnect),
   * so the reverse edge is resolved lazily at call time; a module-scope
   * import would create a load cycle (PlayerScreen.tsx:91 lazy-require
   * precedent). The `getState?.()` guard mirrors the hermetic-suite idiom
   * authStore.ts:232 itself uses against mocked stores.
   */
  private getMemberName(): string {
    const { useAuthStore } = require('../stores/useAuthStore') as
      typeof import('../stores/useAuthStore');
    const user = useAuthStore?.getState?.().user ?? null;
    const displayName = user?.display_name?.trim();
    if (displayName) {
      return displayName;
    }
    const username = user?.username?.trim();
    if (username) {
      return username;
    }
    return 'Mobile User';
  }

  private setConnectionState(state: ConnectionState): void {
    this.connectionState = state;
    // M9 (review mobile__asphp): mirror the liveness rail into the store so
    // every screen — not just event subscribers — reads an honest
    // connected/connecting flag. The event keeps its own subscribers.
    const store = useSyncplayStore.getState();
    store.setIsConnected(state === 'connected');
    store.setIsConnecting(state === 'connecting');
    this.events.onConnectionStateChange?.(state);
  }

  private startSyncInterval(): void {
    this.stopSyncInterval();
    this.requestTimeSync();
    this.syncInterval = setInterval(() => {
      if (this.connectionState !== 'connected') {
        return;
      }
      // M10: a ping with no pong inside the window means the socket is a
      // zombie (silent peer death keeps readyState OPEN on both RN engines).
      // Declare it dead and let the ladder re-dial instead of serializing
      // frames into a black hole.
      if (this.pongPendingAt !== null && Date.now() - this.pongPendingAt > PONG_TIMEOUT_MS) {
        this.killZombieSocket();
        return;
      }
      this.requestTimeSync();
    }, SYNC_INTERVAL_MS);
  }

  /**
   * Force-close a socket the watchdog proved deaf: detach its handlers first
   * (the close event must not double-drive the state machine through the old
   * wiring), then run the standard closed-connection path so the reconnect
   * ladder, interval stop and store mirrors behave exactly as on a real drop.
   */
  private killZombieSocket(): void {
    console.warn('SyncPlay: time_ping unanswered — treating the socket as dead and re-dialing');
    this.pongPendingAt = null;
    const socket = this.ws;
    this.ws = null;
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      try {
        socket.close();
      } catch {
        // A dead socket refusing close() changes nothing: we have already
        // unbound it from this state machine.
      }
    }
    this.handleClose(this.connectionGeneration);
  }

  private stopSyncInterval(): void {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
  }

  /**
   * Capped exponential backoff with equal jitter (mirrors the hubRelay.ts
   * ladder, ceiling at RECONNECT_MAX_DELAY_MS). The previous fixed 5s uncapped
   * retry hammered the listener forever behind an outage (audit M5); the
   * previous capped version then DEAD-ENDED at 5 attempts, which strands a
   * phone that burned the budget during one commute (review mobile__asphp
   * M2/exploiter Info — hub Federation 229d3d1 shape): after the budget the
   * state reads 'error' for the UI, but a low-frequency PARK re-arm keeps
   * probing and restarts the fast ladder when a dial finally lands.
   *
   * Two legs share it (mobile__data 015): a socket close (handleClose) and a
   * dial abandoned because endpoint resolution returned null — every null
   * cause is transient state, so it must not dead-end the connection.
   */
  private scheduleReconnect(): void {
    this.stopReconnect();
    if (this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      console.warn(
        `SyncPlay: fast reconnect budget (${MAX_RECONNECT_ATTEMPTS} attempts) spent — parking at one retry per ${RECONNECT_PARK_DELAY_MS / 1000}s`
      );
      this.setConnectionState('error');
      this.reconnectTimeout = setTimeout(() => {
        this.reconnectTimeout = null;
        this.reconnectAttempts = 0;
        this.openSocket(this.connectionGeneration);
      }, RECONNECT_PARK_DELAY_MS);
      return;
    }
    const ceiling = Math.min(
      RECONNECT_BASE_DELAY_MS * 2 ** this.reconnectAttempts,
      RECONNECT_MAX_DELAY_MS
    );
    const delay = Math.round(ceiling / 2 + Math.random() * (ceiling / 2));
    this.reconnectAttempts += 1;
    this.reconnectTimeout = setTimeout(() => {
      this.reconnectTimeout = null;
      this.openSocket(this.connectionGeneration);
    }, delay);
  }

  private stopReconnect(): void {
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
  }

  private handleOpen(generation: number): void {
    if (generation !== this.connectionGeneration) {
      return;
    }
    this.setConnectionState('connected');
    this.reconnectAttempts = 0;
    this.pongPendingAt = null;
    // SPEC §10.1 (audit M5): every established connection — first or
    // auto-reconnect — starts in a fresh clock domain. Old offsets measured
    // against a dead process must not skew the new one.
    this.transport?.getLibrary().getTimeSync().reset();
    this.startSyncInterval();

    if (this.pendingJoinRoomId !== null) {
      const roomId = this.pendingJoinRoomId;
      this.pendingJoinRoomId = null;
      this.awaitingAutoRejoin = false;
      this.joinGroup(roomId);
      return;
    }

    // Re-join group if we had one. `joinGroup` replays the cached gate digest
    // (C1) — and `awaitingAutoRejoin` lets the error arm tell "the room moved
    // on without us" apart from a mid-session command failure: an
    // invalid_password here means membership is gone, and the UI must say so
    // instead of rendering a group we are no longer part of.
    const { currentGroup } = useSyncplayStore.getState();
    if (currentGroup) {
      this.awaitingAutoRejoin = true;
      this.joinGroup(currentGroup.id);
    }
  }

  private handleClose(generation: number): void {
    if (generation !== this.connectionGeneration) {
      return;
    }
    this.ws = null;
    this.setConnectionState('disconnected');
    this.stopSyncInterval();
    // The protocol machine clears its transport state with the socket: the
    // group cache, the pong clock, and the outstanding-ping bookkeeping all
    // belong to a dead connection (the store keeps the session truth; the
    // adapter re-primes the cache when frames start landing again).
    this.transport?.onSocketClosed();
    // Same re-anchor law as disconnect() (phlix-mobile-data-035): the server's
    // onConnectionClose → removeMember drops our membership record on EVERY
    // socket death, not just the explicit disconnect() — and auto-reconnect
    // (network switch, killZombieSocket, background/foreground re-dial) all
    // route through here. Without this line a paused viewer whose position
    // equals the last frame sent on the DEAD socket would be swallowed by the
    // movement gate forever after the re-dial, so the group never re-learns
    // where this member is. (The time-throttle field needs no change; it
    // self-expires.)
    this.lastSentPositionMs = null;
    this.scheduleReconnect();
  }

  private handleError(generation: number): void {
    if (generation !== this.connectionGeneration) {
      return;
    }
    this.setConnectionState('error');
  }

  /**
   * Deliver one inbound frame to the protocol machine.
   *
   * The size cap before the parse (M-MOBILE-28), the JSON boundary, the
   * routing switch, and the per-type handlers moved into
   * `SyncPlayTransport.handleInbound` + `SyncPlayClient` (S-mobile-once-34);
   * handler failures stay contained by the bridge's own guard traps and the
   * socket keeps running.
   */
  private handleMessage(event: { data?: unknown }): void {
    this.transport?.handleInbound(
      String(event.data),
      useSyncplayStore.getState().currentGroup,
      this.yourId,
    );
  }
}

export const syncPlayService = new SyncPlayService();
export default syncPlayService;
