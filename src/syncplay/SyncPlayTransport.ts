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
 *  - Egress truth (ONE contract, S-mdata-031): library senders return "frame
 *    was dispatched", not "the socket took it", and the sink outcome lives in
 *    lastWriteSucceeded(). EVERY boolean verb of this adapter therefore returns
 *    the two legs FOLDED — `dispatched && this.lastSinkOk` — never one of them
 *    alone, so the service can keep its optimistic-mirror law
 *    (phlix-mobile-data-021: store writes only on a frame that actually hit an
 *    OPEN socket). The per-verb docblock above the command family states why
 *    the fold, not either leg, is the only honest answer.
 *  - Every outbound verb is the library's. requestGroupList() /
 *    requestHostTransfer() are thin egress-truth wrappers over its own
 *    listGroups() / transferHost() senders; S-sp-019 retired the hand-rolled
 *    framing that stood on the false premise that the library had no sender
 *    for syncplay_group_list / syncplay_host_transfer. This module builds no
 *    wire frame any more — primeFromStore()'s synthesized group_state is the
 *    only one, and it is inbound-only (it never leaves the socket).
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
import type { SyncPlayClientOptions } from '@phlix/syncplay';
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
  /** The service's callback bag (kept for the onError rail on refusal arms). */
  private readonly bridge: SyncPlayBridgeOptions;
  private lastSinkOk = false;

  constructor(memberId: string, memberName: string, hooks: SyncPlayTransportHooks, callbacks: SyncPlayBridgeOptions) {
    this.hooks = hooks;
    this.bridge = callbacks;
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
  //
  // EGRESS-TRUTH CONTRACT (phlix-mobile-data-035/048, S-mdata-031): every
  // boolean verb below returns the library dispatch verdict FOLDED with the
  // sink latch — `dispatched && this.lastSinkOk` — never either leg alone.
  // The dispatch verdict says "a frame was handed to the send sink"; the
  // latch says "the last frame the sink saw actually hit an OPEN socket".
  // Either leg in isolation can report a send that never happened: dispatch
  // true over a CLOSED socket, or — the mobile-data-048 bug — a no-group
  // false dispatch reading a STALE latch true left by the previous verb's
  // successful write. Only the fold is egress truth, and it is the premise
  // of the service's optimistic-mirror law (phlix-mobile-data-021): the
  // store moves only on a frame that hit the wire.

  /**
   * Fail-loud law (phlix-mobile-data-022): a DEFINED `passwordHash` that is
   * not a 64-hex digest cannot have come from `hashGroupPassword` — it is a
   * caller bug. The retired arm console.warned and dispatched to the library
   * WITHOUT the gate, which silently opened a password room on create and
   * produced a confusing invalid_password refusal on join. Now the gate that
   * could not be applied stops the dispatch entirely (zero frames leave) and
   * the refusal rides the bridge's own onError rail — the SEND_FAILED
   * precedent for client-local codes (never on the wire, sentence at the site).
   */
  private refuseMalformedGate(verb: string): void {
    this.bridge.onError?.(
      'INVALID_PASSWORD_HASH',
      `SyncPlay: ${verb} refused — the group password gate could not be applied (not a 64-hex digest)`,
    );
  }

  createGroup(groupName: string, passwordHash: string | undefined): void {
    if (passwordHash !== undefined && !PASSWORD_HASH_RE.test(passwordHash)) {
      this.refuseMalformedGate('createGroup');
      return;
    }
    this.client.createGroup(groupName, passwordHash);
  }

  joinGroup(groupId: string, passwordHash: string | undefined): void {
    if (passwordHash !== undefined && !PASSWORD_HASH_RE.test(passwordHash)) {
      this.refuseMalformedGate('joinGroup');
      return;
    }
    this.client.joinGroup(groupId, passwordHash);
  }

  /** Leave: ensure a cache exists (store seam) so the frame can carry group_id. */
  leaveGroup(storeGroup: SyncPlayGroup | null, yourId: string): boolean {
    this.primeFromStore(storeGroup, yourId);
    const dispatched = this.client.leaveGroup();
    return dispatched && this.lastSinkOk;
  }

  sendPlay(positionMs: number, storeGroup: SyncPlayGroup | null, yourId: string): boolean {
    this.primeFromStore(storeGroup, yourId);
    const dispatched = this.client.sendPlay(positionMs);
    return dispatched && this.lastSinkOk;
  }

  sendPause(positionMs: number, storeGroup: SyncPlayGroup | null, yourId: string): boolean {
    this.primeFromStore(storeGroup, yourId);
    const dispatched = this.client.sendPause(positionMs);
    return dispatched && this.lastSinkOk;
  }

  sendSeek(fromMs: number, toMs: number, storeGroup: SyncPlayGroup | null, yourId: string): boolean {
    this.primeFromStore(storeGroup, yourId);
    const dispatched = this.client.sendSeek(fromMs, toMs);
    return dispatched && this.lastSinkOk;
  }

  reportPosition(positionMs: number, isPlaying: boolean, storeGroup: SyncPlayGroup | null, yourId: string): boolean {
    this.primeFromStore(storeGroup, yourId);
    const dispatched = this.client.reportPosition(positionMs, isPlaying);
    return dispatched && this.lastSinkOk;
  }

  /**
   * Chat shares the egress-truth contract stated above the command family
   * (S-mdata-031): the retired arm returned the bare dispatch verdict, which
   * reports true over a CLOSED socket — the mirror image of the stale-latch
   * bug the fold closes. `true` here means the frame hit an OPEN socket.
   */
  sendChat(message: string, storeGroup: SyncPlayGroup | null, yourId: string): boolean {
    this.primeFromStore(storeGroup, yourId);
    const dispatched = this.client.sendChat(message);
    return dispatched && this.lastSinkOk;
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
   * Bare group_list request (server answers with syncplay_group_list) — the
   * library's own `listGroups()` sender (S-sp-019; it shipped in the v0.1.9
   * era, src/client.ts:1241). The return is EGRESS truth: the dispatch verdict
   * AND the sink outcome, so a frame the socket never took reports false.
   */
  requestGroupList(): boolean {
    const dispatched = this.client.listGroups();
    return dispatched && this.lastSinkOk;
  }

  /**
   * Host-transfer offer: ask the server to elect targetMemberId as host — the
   * library's own `transferHost()` sender (S-sp-019; src/client.ts:1303).
   *
   * The priming leg stays: `transferHost()` is group-gated (it answers false
   * with no cached group), and after a mid-party reconnect the cache is cold
   * until the next group_state lands while the store already holds the room.
   *
   * `current_host_id` law (S-sp-019 verification): the library stamps it with
   * this client's self-asserted `memberId`, and that is authoritative. Neither
   * carrier reads the field to decide the transfer — the server
   * (`SyncPlayManager::handleHostTransfer`) and the hub relay
   * (`handleCanonicalHostTransfer`) both authorize from the authenticated
   * connection's own id and consume only `new_host_id` — and both reject a
   * non-host sender with NOT_HOST before the stamp is ever looked at. So on
   * every ACCEPTED frame the sender is the host and its memberId IS the
   * current host id: the two stamps can only differ on a frame the server
   * discards. The retired hand-rolled `group.host_id ?? memberId` was the
   * second semantics for one verb on one wire, and it is gone.
   */
  requestHostTransfer(targetMemberId: string, storeGroup: SyncPlayGroup | null, yourId: string): boolean {
    this.primeFromStore(storeGroup, yourId);
    const dispatched = this.client.transferHost(targetMemberId);
    return dispatched && this.lastSinkOk;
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
