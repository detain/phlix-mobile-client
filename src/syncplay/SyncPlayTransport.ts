/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

/**
 * SyncPlayTransport — RN WebSocket adapter over @phlix/syncplay's SyncPlayClient.
 *
 * S-mobile-once-34: the mobile SyncPlay machine was a hand-rolled reducer
 * (local TimeSync, routeMessage switch, per-type handle* methods). This module
 * owns the protocol by delegating every inbound frame to the library state
 * machine and every outbound action to its methods, while the transport shell
 * (socket lifecycle, reconnect ladder, pong watchdog, generation guards) stays
 * in SyncPlayService.
 *
 * Seams this adapter owns:
 *  - Store-truth priming: the mobile syncplayStore survives disconnects and is
 *    the session's group truth; the library cache is transport-state (cleared on
 *    onDisconnect/leaveGroup). Before an action or an inbound frame that needs a
 *    cached group (command family, queue, playback_sync) we synthesize a
 *    group_state from the store so the library's group-gates pass. In
 *    production the real join group_state fills the cache first and priming is
 *    a no-op (it only runs when client.getGroup() === null).
 *  - Egress truth: library senders return "frame was dispatched", not "the
 *    socket took it"; lastWriteSucceeded() reports the SINK outcome so the
 *    service can keep its optimistic-mirror law (phlix-mobile-data-021: store
 *    writes only on a frame that actually hit an OPEN socket).
 *  - Verbs the library has no senders for: syncplay_group_list (bare request)
 *    and syncplay_host_transfer (offer) go out through requestGroupList() /
 *    requestHostTransfer() with library-identical framing.
 *
 * Behaviour deltas accepted with the switch (law lives in the library now):
 *  - Pongs are matched against the outstanding ping (client_time equality, or
 *    an omitted client_time auto-matches); bare/mismatched pongs drop silently.
 *  - Self-claimed play/pause/seek frames (member_id === own id) are suppressed.
 *  - INFO join announces fire member-joined only with a cached group (SPEC law).
 */
import {
  SYNCPLAY_MESSAGE_TYPES,
  PROTOCOL_VERSION,
  SyncPlayClient,
} from '@phlix/syncplay';
import type { SyncPlayClientOptions, SyncPlayGroup as LibrarySyncPlayGroup } from '@phlix/syncplay';
import { MAX_INBOUND_FRAME_BYTES } from './frameLimits';
import type { SyncPlayGroup } from './SyncPlayService';

export interface SyncPlayTransportHooks {
  /** Current live socket (the one this transport was built for this dial). */
  getSocket: () => WebSocket | null;
  /** Sink outcome observer: whether the frame actually hit an OPEN socket. */
  onSendResult: (frame: Record<string, unknown>, ok: boolean) => void;
}

const PASSWORD_HASH_RE = /^([0-9a-f]{64})$/;

/**
 * Frames the library routes only when a group is cached. Inbound ones need the
 * cache guaranteed before handleIncoming; outbound ones need it before the
 * sender's group-gate runs.
 */
const GROUP_GATED_INBOUND: ReadonlySet<string> = new Set([
  SYNCPLAY_MESSAGE_TYPES.PLAYBACK_PLAY,
  SYNCPLAY_MESSAGE_TYPES.PLAYBACK_PAUSE,
  SYNCPLAY_MESSAGE_TYPES.PLAYBACK_SEEK,
  SYNCPLAY_MESSAGE_TYPES.PLAYBACK_SYNC,
  SYNCPLAY_MESSAGE_TYPES.PLAYBACK_QUEUE,
  SYNCPLAY_MESSAGE_TYPES.INFO,
]);

/** The callback bag the service hands the machine (transport/identity members
 * are owned by this adapter, not the bridge). */
export type SyncPlayBridgeOptions = Omit<
  SyncPlayClientOptions,
  'send' | 'now' | 'memberId' | 'memberName'
>;

export class SyncPlayTransport {
  private readonly client: SyncPlayClient;
  private readonly hooks: SyncPlayTransportHooks;
  private lastSinkOk = false;

  constructor(memberId: string, memberName: string, hooks: SyncPlayTransportHooks, callbacks: SyncPlayBridgeOptions) {
    this.hooks = hooks;
    this.client = new SyncPlayClient({
      memberId,
      memberName,
      seekThrottleMs: 0, // passthrough: the service owns its report rhythm (noteLocalPosition).
      now: () => Date.now(),
      send: (frame) => {
        // Library-issued frame (already enveloped): write it and report the
        // real socket outcome to the service.
        const ok = this.write(frame as Record<string, unknown>);
        hooks.onSendResult(frame as Record<string, unknown>, ok);
      },
      ...callbacks,
    });
  }

  /** Expose the library machine for getTimeSync()/getGroup()/isHost() reads. */
  getLibrary(): SyncPlayClient {
    return this.client;
  }

  /** Whether the most recent send's frame actually hit an OPEN socket. */
  lastWriteSucceeded(): boolean {
    return this.lastSinkOk;
  }

  /**
   * Prime the library's group cache from the store's session truth. No-op when
   * the cache already holds a group (production join path fills it first).
   */
  private primeFromStore(storeGroup: SyncPlayGroup | null, yourId: string): void {
    if (storeGroup === null || this.client.getGroup() !== null) {
      return;
    }
    const synthesized: Record<string, unknown> = {
      type: SYNCPLAY_MESSAGE_TYPES.GROUP_STATE,
      protocol_version: PROTOCOL_VERSION,
      timestamp: Date.now(),
      your_id: yourId === '' ? undefined : yourId,
      group: {
        group_id: storeGroup.id,
        group_name: storeGroup.name,
        host_id: storeGroup.hostId,
        members: storeGroup.members.map((m) => ({
          id: m.id,
          name: m.name,
          is_host: m.isHost,
          joined_at: Math.floor(m.joinedAt / 1000),
        })),
        current_media_id: storeGroup.currentMediaId,
        playback_position: Math.max(0, storeGroup.playbackPosition * 1000),
        playback_state: storeGroup.playbackState,
      },
    };
    this.client.handleIncoming(synthesized);
  }

  /** Deliver a raw inbound frame (string) to the library with size cap + parse. */
  handleInbound(raw: string, storeGroup: SyncPlayGroup | null, yourId: string): void {
    if (raw.length > MAX_INBOUND_FRAME_BYTES) {
      console.error(
        `SyncPlay: dropping oversize frame (${raw.length} chars > ${MAX_INBOUND_FRAME_BYTES} cap)`,
      );
      return;
    }
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch (error) {
      console.error('SyncPlay: dropping malformed frame', error);
      return;
    }
    const type = typeof parsed.type === 'string' ? parsed.type : '';
    if (GROUP_GATED_INBOUND.has(type)) {
      this.primeFromStore(storeGroup, yourId);
    }
    this.client.handleIncoming(parsed);
  }

  // --- outbound actions (each ensures the group cache before delegating) ---

  createGroup(groupName: string, passwordHash: string | undefined): void {
    if (passwordHash !== undefined && !PASSWORD_HASH_RE.test(passwordHash)) {
      console.warn('SyncPlay: password hash is not a 64-hex digest — creating group without a password');
      this.client.createGroup(groupName);
      return;
    }
    this.client.createGroup(groupName, passwordHash);
  }

  joinGroup(groupId: string, passwordHash: string | undefined): void {
    if (passwordHash !== undefined && !PASSWORD_HASH_RE.test(passwordHash)) {
      console.warn('SyncPlay: password hash is not a 64-hex digest — joining without a password');
      this.client.joinGroup(groupId);
      return;
    }
    this.client.joinGroup(groupId, passwordHash);
  }

  /** Leave: ensure a cache exists (store seam) so the frame can carry group_id. */
  leaveGroup(storeGroup: SyncPlayGroup | null, yourId: string): boolean {
    this.primeFromStore(storeGroup, yourId);
    return this.client.leaveGroup();
  }

  sendPlay(positionMs: number, storeGroup: SyncPlayGroup | null, yourId: string): boolean {
    this.primeFromStore(storeGroup, yourId);
    this.client.sendPlay(positionMs);
    return this.lastSinkOk;
  }

  sendPause(positionMs: number, storeGroup: SyncPlayGroup | null, yourId: string): boolean {
    this.primeFromStore(storeGroup, yourId);
    this.client.sendPause(positionMs);
    return this.lastSinkOk;
  }

  sendSeek(fromMs: number, toMs: number, storeGroup: SyncPlayGroup | null, yourId: string): boolean {
    this.primeFromStore(storeGroup, yourId);
    this.client.sendSeek(fromMs, toMs);
    return this.lastSinkOk;
  }

  reportPosition(positionMs: number, isPlaying: boolean, storeGroup: SyncPlayGroup | null, yourId: string): boolean {
    this.primeFromStore(storeGroup, yourId);
    this.client.reportPosition(positionMs, isPlaying);
    return this.lastSinkOk;
  }

  sendChat(message: string, storeGroup: SyncPlayGroup | null, yourId: string): boolean {
    this.primeFromStore(storeGroup, yourId);
    return this.client.sendChat(message);
  }

  /** Library ping (single-flight; no-ops within 1 s of an unresolved ping). */
  pingTime(): void {
    this.client.pingTime();
  }

  /** Clear the library's group/time-sync/ping state on socket close. */
  onSocketClosed(): void {
    this.client.onDisconnect();
  }

  /** Terminal teardown. */
  destroy(): void {
    this.client.destroy();
  }

  /**
   * Bare group_list request (server answers with syncplay_group_list). The
   * library has no sender; framing matches its encode() byte-shape.
   */
  requestGroupList(): boolean {
    return this.writeRaw({
      type: SYNCPLAY_MESSAGE_TYPES.GROUP_LIST,
      protocol_version: PROTOCOL_VERSION,
      timestamp: Date.now(),
    });
  }

  /**
   * Host-transfer offer: ask the server to elect targetMemberId as host. The
   * library owns the inbound side (host_transfer fold); it has no sender.
   */
  requestHostTransfer(targetMemberId: string, storeGroup: SyncPlayGroup | null, yourId: string): boolean {
    this.primeFromStore(storeGroup, yourId);
    const group: LibrarySyncPlayGroup | null = this.client.getGroup();
    if (group === null) {
      return false;
    }
    return this.writeRaw({
      type: SYNCPLAY_MESSAGE_TYPES.HOST_TRANSFER,
      protocol_version: PROTOCOL_VERSION,
      timestamp: Date.now(),
      group_id: group.group_id,
      // SPEC §host_transfer request triple. Both ids are self-asserted on the
      // wire (SPEC §9 law) — the server authorizes by the authenticated
      // connection and rejects non-host senders (SyncPlayManager.php:1505).
      current_host_id: group.host_id ?? this.client.getMemberId(),
      new_host_id: targetMemberId,
    });
  }

  /** Direct service-issued write with sink-outcome reporting. */
  writeRaw(frame: Record<string, unknown>): boolean {
    const ok = this.write(frame);
    this.hooks.onSendResult(frame, ok);
    return ok;
  }

  private write(frame: Record<string, unknown>): boolean {
    const ws = this.hooks.getSocket();
    if (ws === null || ws.readyState !== WebSocket.OPEN) {
      this.lastSinkOk = false;
      return false;
    }
    try {
      ws.send(JSON.stringify(frame));
      this.lastSinkOk = true;
      return true;
    } catch {
      this.lastSinkOk = false;
      return false;
    }
  }
}
