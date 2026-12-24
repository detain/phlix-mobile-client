/**
 * S-mobile-once-34 acceptance rail: the delegated watch-party protocol proven
 * over TWO independent service instances on two fake sockets (the unit-level
 * stand-in for "two devices"). The finding could not be closed against a real
 * second device + server, so this suite is the executed proof of:
 *   - group_state adoption through the @phlix/syncplay client (both sides),
 *   - host-transfer offer egress + acceptance (host_elect AND group_state
 *     host flip) reaching BOTH members' rails,
 *   - the server-initiated resync: the DIRECTED nudge (`playback_sync` +
 *     `nudge`) lands forceReanchor, while the same family keeps firing for
 *     self-reports (no sync suppression) — the law that distinguishes it,
 *   - self-echo suppression on the play/pause/seek command family (library
 *     law: a member's own claimed command never re-enters as a command),
 *   - the group_list verb (bare request → rows reply → onGroupListUpdate),
 *   - the time_sync advisory verb (full-shape state → store + event),
 *   - the strict pong law (a pong only lands against the outstanding ping;
 *     an omitted client_time auto-matches).
 */

import { SyncPlayService } from '../../syncplay/SyncPlayService';
import { SyncPlayTransport } from '../../syncplay/SyncPlayTransport';
import { hashGroupPassword } from '../../syncplay/sha256';
import { useSyncplayStore } from '../../store/syncplayStore';
import { useHubStore } from '../../store/hubStore';
import { __resetRelayTokenProvidersForTests } from '../../syncplay/wsEndpoint';
import type { SyncPlayGroup } from '../../syncplay/SyncPlayService';

jest.mock('../../store/hubStore', () => ({
  useHubStore: { getState: jest.fn(), setState: jest.fn() },
}));
jest.mock('../../store/syncplayStore', () => ({
  useSyncplayStore: { getState: jest.fn(), setState: jest.fn() },
}));
jest.mock('../../stores/useAuthStore', () => ({
  useAuthStore: {
    getState: jest.fn(() => ({ user: { display_name: 'Ann', username: 'ann' } })),
  },
}));
jest.mock('../../services/SecureStorage', () => ({
  secureStorage: {
    getAccessToken: jest.fn(async () => 'jwt-direct-token'),
    getIssuedHost: jest.fn(async () => '192.168.1.100'),
  },
}));
jest.mock('../../hub/RelayTokenProvider', () => ({
  createHubRelayTokenProvider: jest.fn(() => ({
    getAccessToken: jest.fn(async () => 'relay-token'),
  })),
}));

// ---------------------------------------------------------------------------
// Fake socket layer — one registry, two live sockets (host + member).
// ---------------------------------------------------------------------------

class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeSocket[] = [];

  readyState = FakeSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  readonly sent: Record<string, unknown>[] = [];

  constructor(readonly url: string, readonly protocols?: string | string[]) {
    FakeSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(): void {
    this.readyState = FakeSocket.CLOSED;
  }

  markOpen(): void {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }

  deliver(frame: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }

  frames(type: string): Record<string, unknown>[] {
    return this.sent.filter((f) => f.type === type);
  }

  lastFrame(type: string): Record<string, unknown> | undefined {
    const hits = this.frames(type);
    return hits[hits.length - 1];
  }
}

(globalThis as Record<string, unknown>).WebSocket = FakeSocket;

const mockHubStore = useHubStore as unknown as { getState: jest.Mock; setState: jest.Mock };
const mockSyncplayStore = useSyncplayStore as unknown as {
  getState: jest.Mock;
  setState: jest.Mock;
};

interface SharedStore {
  currentGroup: SyncPlayGroup | null;
  isHost: boolean;
  isConnected: boolean;
  isConnecting: boolean;
  setCurrentGroup: jest.Mock;
  setIsHost: jest.Mock;
  updatePlaybackState: jest.Mock;
  setPlaybackQueue: jest.Mock;
  // S-mobile-once-35 fix1: the store contract gained the chat rails
  // (setMemberTyping et al.); the leave arm now touches this action, so the
  // fake must carry it or the guard would swallow a TypeError.
  setMemberTyping: jest.Mock;
  setTimeSyncStatus: jest.Mock;
  setIsConnected: jest.Mock;
  setIsConnecting: jest.Mock;
  reset: jest.Mock;
}

function makeSharedStore(): SharedStore {
  const store = {
    currentGroup: null,
    isHost: false,
    isConnected: false,
    isConnecting: false,
  } as SharedStore;
  store.setCurrentGroup = jest.fn((group: SyncPlayGroup | null) => {
    store.currentGroup = group;
  });
  store.setIsHost = jest.fn((value: boolean) => {
    store.isHost = value;
  });
  store.updatePlaybackState = jest.fn((state: string, position: number) => {
    if (store.currentGroup) {
      store.currentGroup = { ...store.currentGroup, playbackState: state as SyncPlayGroup['playbackState'], playbackPosition: position };
    }
  });
  store.setPlaybackQueue = jest.fn();
  store.setMemberTyping = jest.fn();
  store.setTimeSyncStatus = jest.fn();
  store.setIsConnected = jest.fn((value: boolean) => {
    store.isConnected = value;
  });
  store.setIsConnecting = jest.fn((value: boolean) => {
    store.isConnecting = value;
  });
  store.reset = jest.fn(() => {
    store.currentGroup = null;
    store.isHost = false;
  });
  return store;
}

let sharedStore: SharedStore;

function setupStores(): void {
  sharedStore = makeSharedStore();
  mockHubStore.getState = jest.fn(() => ({
    effectiveServerUrl: 'https://192.168.1.100:32400',
    connectionMode: 'direct',
    hubUrl: null,
    session: null,
    servers: [],
    activeServerId: null,
  }));
  mockSyncplayStore.getState = jest.fn(() => sharedStore);
  mockSyncplayStore.setState = jest.fn();
}

/** Let the awaited endpoint resolve inside openSocket run to socket build. */
async function pump(): Promise<void> {
  for (let i = 0; i < 16; i++) {
    await Promise.resolve();
  }
}

function groupWire(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    group_id: 'sp_abc123',
    group_name: 'Party',
    host_id: 'a',
    members: [
      { id: 'a', name: 'Ann' },
      { id: 'b', name: 'Ben' },
    ],
    current_media_id: 'm1',
    current_media_duration: 5_400_000,
    playback_position: 30_000,
    playback_state: 'playing',
    ...overrides,
  };
}

function stateFrame(groupId: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: 'syncplay_group_state',
    protocol_version: 1,
    timestamp: Date.now(),
    your_id: groupId,
    group: groupWire(overrides),
  };
}

describe('SyncPlayTransport — two-socket delegated protocol (S-mobile-once-34)', () => {
  let host: SyncPlayService;
  let member: SyncPlayService;
  let hostSocket: FakeSocket;
  let memberSocket: FakeSocket;

  const hostEvents = {
    groupState: jest.fn(),
    command: jest.fn(),
    hostChanged: jest.fn(),
    memberLeft: jest.fn(),
    groupList: jest.fn(),
    timeSync: jest.fn(),
  };
  const memberEvents = {
    groupState: jest.fn(),
    command: jest.fn(),
    hostChanged: jest.fn(),
    memberLeft: jest.fn(),
    groupList: jest.fn(),
    timeSync: jest.fn(),
  };

  beforeAll(() => {
    FakeSocket.instances = [];
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    FakeSocket.instances = [];
    setupStores();
    __resetRelayTokenProvidersForTests();

    host = new SyncPlayService();
    member = new SyncPlayService();

    host.on('onGroupStateUpdate', hostEvents.groupState);
    host.on('onPlaybackCommand', hostEvents.command);
    host.on('onHostChanged', hostEvents.hostChanged);
    host.on('onMemberLeft', hostEvents.memberLeft);
    host.on('onGroupListUpdate', hostEvents.groupList);
    host.on('onTimeSyncUpdate', hostEvents.timeSync);
    member.on('onGroupStateUpdate', memberEvents.groupState);
    member.on('onPlaybackCommand', memberEvents.command);
    member.on('onHostChanged', memberEvents.hostChanged);
    member.on('onMemberLeft', memberEvents.memberLeft);
    member.on('onGroupListUpdate', memberEvents.groupList);
    member.on('onTimeSyncUpdate', memberEvents.timeSync);

    host.connect('a');
    await pump();
    member.connect('b');
    await pump();

    expect(FakeSocket.instances).toHaveLength(2);
    hostSocket = FakeSocket.instances[0];
    memberSocket = FakeSocket.instances[1];
    hostSocket.markOpen();
    memberSocket.markOpen();

    // Both members are in the room; the server answers each join with the
    // authoritative snapshot carrying that connection's own `your_id`.
    hostSocket.deliver(stateFrame('a'));
    memberSocket.deliver(stateFrame('b'));
  });

  // S-mobile-once-34b (teardown law): quiesce the pair AFTER EACH TEST, not in
  // an afterAll. beforeEach builds a fresh real-timer instance pair every
  // test, and an afterAll can only ever see the LAST pair — every earlier pair
  // leaks its 30 s SYNC_INTERVAL_MS watchdog past the file boundary, where the
  // zombie-socket rail fires (the fake peer never pongs) as "Cannot log after
  // tests are done" for the remainder of the run. disconnect() clears every
  // timer the instance owns (the M-MOBILE-16 law already binding this suite's
  // singleton sibling).
  afterEach(() => {
    host?.disconnect();
    member?.disconnect();
  });

  it('adopts the group through the library client on BOTH devices', () => {
    expect(hostEvents.groupState).toHaveBeenCalled();
    const hostGroup = hostEvents.groupState.mock.calls[0][0] as SyncPlayGroup;
    expect(hostGroup.id).toBe('sp_abc123');
    expect(hostGroup.members.map((m) => m.id)).toEqual(['a', 'b']);
    // SECONDS law survives the delegation (S441): 30_000 ms wire → 30 s.
    expect(hostGroup.playbackPosition).toBe(30);
    expect(hostGroup.playbackState).toBe('playing');
    // Identity law (H4): both folds see host 'a' while neither snapshot's
    // own `your_id` was used to fake the other's view.
    const memberGroup = memberEvents.groupState.mock.calls[0][0] as SyncPlayGroup;
    expect(memberGroup.hostId).toBe('a');
    expect(hostGroup.hostId).toBe('a');
  });

  it('host-transfer: offer egresses, acceptance lands on BOTH rails', () => {
    // The store truth at this instant is member b's fold (not host) — the
    // offer is host-gated, so drive the host-side snapshot last.
    sharedStore.isHost = true;
    hostSocket.sent.length = 0;

    host.requestHostTransfer('b');

    const offer = hostSocket.lastFrame('syncplay_host_transfer');
    expect(offer).toBeDefined();
    expect(offer).toMatchObject({
      type: 'syncplay_host_transfer',
      protocol_version: 1,
      group_id: 'sp_abc123',
      current_host_id: 'a',
      new_host_id: 'b',
    });

    // Server accepts: host_elect broadcast + the host-flipped snapshot.
    const elect = {
      type: 'syncplay_host_elect',
      protocol_version: 1,
      group_id: 'sp_abc123',
      elected_id: 'b',
      elected_by: 'a',
      timestamp: Date.now(),
    };
    hostSocket.deliver(elect);
    memberSocket.deliver(elect);
    hostSocket.deliver(stateFrame('a', { host_id: 'b' }));
    memberSocket.deliver(stateFrame('b', { host_id: 'b' }));

    expect(hostEvents.hostChanged).toHaveBeenCalledWith('b');
    expect(memberEvents.hostChanged).toHaveBeenCalledWith('b');
    // The flipped snapshot: neither side keeps a stale host, and the NEW
    // host's own device now believes it is host (your_id comparison).
    const lastMemberFold = memberEvents.groupState.mock.calls.at(-1)?.[0] as SyncPlayGroup;
    expect(lastMemberFold.hostId).toBe('b');
    expect(lastMemberFold.members.find((m) => m.id === 'b')?.isHost).toBe(true);
  });

  it('server-initiated resync: the DIRECTED nudge forces reanchor on the member', () => {
    memberSocket.sent.length = 0;
    memberEvents.command.mockClear();

    memberSocket.deliver({
      type: 'syncplay_playback_sync',
      protocol_version: 1,
      group_id: 'sp_abc123',
      member_id: 'a',
      position: 21_500,
      is_playing: true,
      server_time: Date.now(),
      nudge: { drift_ms: -3000, direction: 'behind', suggested_rate: 1.05 },
      timestamp: Date.now(),
    });

    const command = memberEvents.command.mock.calls[0][0] as {
      type: string;
      position: number;
      serverTime: number;
      forceReanchor?: boolean;
    };
    expect(command.type).toBe('play');
    expect(command.position).toBe(21.5);
    expect(command.forceReanchor).toBe(true);
    // The mirrored store moved with it (SECONDS).
    expect(sharedStore.currentGroup?.playbackPosition).toBe(21.5);
  });

  it('playback_sync is NOT echo-suppressed (S291) while play/pause/seek ARE', () => {
    // Self-claimed COMMAND frame: the library drops the echo the hand-rolled
    // reducer used to accept (disclosed delta).
    hostEvents.command.mockClear();
    hostSocket.deliver({
      type: 'syncplay_playback_play',
      protocol_version: 1,
      group_id: 'sp_abc123',
      member_id: 'a',
      position: 40_000,
      timestamp: Date.now(),
    });
    expect(hostEvents.command).not.toHaveBeenCalled();

    // Another member's command frame lands.
    hostSocket.deliver({
      type: 'syncplay_playback_play',
      protocol_version: 1,
      group_id: 'sp_abc123',
      member_id: 'b',
      position: 40_000,
      timestamp: Date.now(),
    });
    expect(hostEvents.command).toHaveBeenCalledTimes(1);
    expect(hostEvents.command.mock.calls[0][0]).toMatchObject({ type: 'play', position: 40 });

    // The member's OWN position report, rebroadcast by the server, keeps
    // re-anchoring it (S291): playback_sync has no suppression lane.
    memberEvents.command.mockClear();
    memberSocket.deliver({
      type: 'syncplay_playback_sync',
      protocol_version: 1,
      group_id: 'sp_abc123',
      member_id: 'b',
      position: 12_000,
      is_playing: true,
      server_time: Date.now(),
      timestamp: Date.now(),
    });
    expect(memberEvents.command).toHaveBeenCalledTimes(1);
    expect(memberEvents.command.mock.calls[0][0]).toMatchObject({
      type: 'play',
      position: 12,
    });
    // A plain group echo carries no nudge: forceReanchor stays ABSENT
    // (undefined-valued keys would break exhaustive consumers).
    expect('forceReanchor' in (memberEvents.command.mock.calls[0][0] as object)).toBe(false);
  });

  it('group_list: bare request egresses, the server summary reaches the picker rail', () => {
    hostSocket.sent.length = 0;

    host.requestGroupList();

    expect(hostSocket.lastFrame('syncplay_group_list')).toMatchObject({
      type: 'syncplay_group_list',
      protocol_version: 1,
    });

    hostSocket.deliver({
      type: 'syncplay_group_list',
      protocol_version: 1,
      timestamp: Date.now(),
      groups: [
        {
          id: 'sp_abc123',
          name: 'Party',
          member_count: 2,
          has_password: false,
          current_media: 'm1',
          is_playing: true,
        },
      ],
    });

    expect(hostEvents.groupList).toHaveBeenCalledWith([
      {
        id: 'sp_abc123',
        name: 'Party',
        member_count: 2,
        has_password: false,
        current_media: 'm1',
        is_playing: true,
      },
    ]);
  });

  it('time_sync: the full-shape advisory frame mirrors to store and event', () => {
    memberEvents.timeSync.mockClear();

    memberSocket.deliver({
      type: 'syncplay_time_sync',
      protocol_version: 1,
      member_id: 's',
      group_id: 'sp_abc123',
      server_time: 1_700_000_000,
      offset_ms: 900,
      latency_ms: 200,
      drift_rate: 1,
      is_stable: true,
      timestamp: Date.now(),
    });

    expect(memberEvents.timeSync).toHaveBeenCalledWith({ offset: 900, latency: 200, isStable: true });
    expect(sharedStore.setTimeSyncStatus).toHaveBeenCalledWith({ offset: 900, latency: 200, isStable: true });
  });

  it('pong law: a bare pong drops silently, the outstanding-ping match lands', () => {
    // The open dial already sent its first ping (handleOpen → immediate
    // requestTimeSync); its client_time is on the wire.
    const ping = memberSocket.lastFrame('syncplay_time_ping') as { client_time: number };
    expect(ping).toBeDefined();

    memberEvents.timeSync.mockClear();

    // A pong answering a ping that never happened: silently dropped by the
    // library, and the watchdog stays armed for the REAL outstanding ping.
    memberSocket.deliver({
      type: 'syncplay_time_pong',
      protocol_version: 1,
      client_time: ping.client_time + 999_999,
      server_time: Date.now(),
      timestamp: Date.now(),
    });
    expect(memberEvents.timeSync).not.toHaveBeenCalled();

    // The matching pong (client_time omitted = auto-match law): lands.
    memberSocket.deliver({
      type: 'syncplay_time_pong',
      protocol_version: 1,
      server_time: Date.now() + 40,
      timestamp: Date.now(),
    });
    expect(memberEvents.timeSync).toHaveBeenCalledTimes(1);
    const status = memberEvents.timeSync.mock.calls[0][0] as { offset: number; latency: number };
    expect(status.offset).toBeGreaterThan(0);
    expect(status.latency).toBeLessThanOrEqual(200); // rtt ≈ pump distance, not 999s
  });

  it('member roster churn rides the library diff (departure with last-known name)', () => {
    hostEvents.memberLeft.mockClear();
    memberEvents.memberLeft.mockClear();

    // Ben leaves: the next snapshot no longer carries him.
    const withoutBen = groupWire({
      members: [{ id: 'a', name: 'Ann' }],
    });
    hostSocket.deliver({
      type: 'syncplay_group_state',
      protocol_version: 1,
      your_id: 'a',
      group: withoutBen,
      timestamp: Date.now(),
    });

    expect(hostEvents.memberLeft).toHaveBeenCalledWith('b', 'Ben');
    // The member that left still sees its own snapshot arrive (the server
    // broadcast precedes its close); when it receives the Ann-only snapshot
    // it learns of its OWN removal through the same rail — the app closes
    // that case store-side, the event is the honest signal.
    memberSocket.deliver({
      type: 'syncplay_group_state',
      protocol_version: 1,
      your_id: 'b',
      group: withoutBen,
      timestamp: Date.now(),
    });
    expect(memberEvents.memberLeft).toHaveBeenCalledWith('b', 'Ben');
  });
});

// ---------------------------------------------------------------------------
// phlix-mobile-data-022 (S-mdata-030): the malformed-gate fail-loud rail,
// proven at the transport directly — junk hash → ZERO library dispatch +
// onError received. The retired arm warned and created the room gate-less
// (a silently OPEN password room) / joined without the gate (a confusing
// invalid_password refusal).
// ---------------------------------------------------------------------------

describe('SyncPlayTransport — malformed password hash is a hard refusal (phlix-mobile-data-022)', () => {
  const VALID_DIGEST = hashGroupPassword('movie-night');

  function makeTransport(): { transport: SyncPlayTransport; socket: FakeSocket; errors: jest.Mock } {
    const socket = new FakeSocket('wss://example.test/syncplay');
    socket.markOpen();
    const errors = jest.fn();
    const transport = new SyncPlayTransport(
      'a',
      'Ann',
      { getSocket: () => socket as unknown as WebSocket, onSendResult: () => {} },
      { onError: errors },
    );
    return { transport, socket, errors };
  }

  beforeAll(() => {
    FakeSocket.instances = [];
  });

  beforeEach(() => {
    jest.clearAllMocks();
    FakeSocket.instances = [];
  });

  it('createGroup with a junk hash: no frame on the wire, onError fired', () => {
    const { transport, socket, errors } = makeTransport();

    transport.createGroup('Party', 'not-a-digest');

    expect(socket.sent).toHaveLength(0);
    expect(errors).toHaveBeenCalledTimes(1);
    const [code, sentence] = errors.mock.calls[0] as [string, string];
    expect(code).toBe('INVALID_PASSWORD_HASH');
    expect(sentence).toContain('createGroup');
    // The gate-less create must not have adopted a group either.
    expect(transport.getLibrary().getGroup()).toBeNull();
    transport.destroy();
  });

  it('joinGroup with a junk hash: no frame on the wire, onError fired', () => {
    const { transport, socket, errors } = makeTransport();

    transport.joinGroup('sp_abc123', 'ZZZ upper and short');

    expect(socket.sent).toHaveLength(0);
    expect(errors).toHaveBeenCalledTimes(1);
    const [code, sentence] = errors.mock.calls[0] as [string, string];
    expect(code).toBe('INVALID_PASSWORD_HASH');
    expect(sentence).toContain('joinGroup');
    transport.destroy();
  });

  it('a 63-hex digest is still junk (anchored regex, not a loose match)', () => {
    const { transport, socket, errors } = makeTransport();

    transport.createGroup('Party', VALID_DIGEST.slice(0, 63));

    expect(socket.sent).toHaveLength(0);
    expect(errors).toHaveBeenCalledTimes(1);
    transport.destroy();
  });

  it('a valid digest still dispatches, gate on the wire', () => {
    const { transport, socket } = makeTransport();

    transport.createGroup('Party', VALID_DIGEST);

    const frame = socket.lastFrame('syncplay_group_create');
    expect(frame).toBeDefined();
    expect(frame).toMatchObject({ group_name: 'Party', password_hash: VALID_DIGEST });
    transport.destroy();
  });

  it('undefined hash still means "omit the gate" — bare dispatch, no refusal', () => {
    const { transport, socket, errors } = makeTransport();

    transport.joinGroup('sp_abc123', undefined);

    expect(errors).not.toHaveBeenCalled();
    const frame = socket.lastFrame('syncplay_group_join');
    expect(frame).toBeDefined();
    expect('password_hash' in (frame as object)).toBe(false);
    transport.destroy();
  });
});

// ---------------------------------------------------------------------------
// phlix-mobile-data-035/048 (S-mdata-031): the unified egress-truth contract.
// Every boolean verb of SyncPlayTransport returns the library dispatch verdict
// FOLDED with the sink latch (`dispatched && lastSinkOk`) — never either leg
// alone. The retired arms each carried one half: the command family
// (`return this.lastSinkOk`) reported a STALE latch true on the no-group
// false-without-send path, and `sendChat`/`leaveGroup` (bare dispatch)
// reported true for a frame the CLOSED socket never took. Either way the
// service's optimistic-mirror law (phlix-mobile-data-021) could move the store
// on a frame that never hit the wire. These tests pin both failure directions
// plus the happy path, verb by verb.
// ---------------------------------------------------------------------------

describe('SyncPlayTransport — egress truth is dispatch AND latch, folded (phlix-mobile-data-035/048)', () => {
  function storeGroupFixture(): SyncPlayGroup {
    return {
      id: 'sp_abc123',
      name: 'Party',
      members: [{ id: 'a', name: 'Ann', isHost: true, joinedAt: 1_700_000_000_000 }],
      currentMediaId: 'm1',
      playbackState: 'playing',
      playbackPosition: 30,
      hostId: 'a',
      hasPassword: false,
    };
  }

  function makeTransport(): { transport: SyncPlayTransport; socket: FakeSocket } {
    const socket = new FakeSocket('wss://example.test/syncplay');
    socket.markOpen();
    const transport = new SyncPlayTransport(
      'a',
      'Ann',
      { getSocket: () => socket as unknown as WebSocket, onSendResult: () => {} },
      {},
    );
    return { transport, socket };
  }

  type Verb = (t: SyncPlayTransport, g: SyncPlayGroup | null, id: string) => boolean;
  const VERBS: ReadonlyArray<readonly [string, Verb]> = [
    ['sendPlay', (t, g, id) => t.sendPlay(40_000, g, id)],
    ['sendPause', (t, g, id) => t.sendPause(40_000, g, id)],
    ['sendSeek', (t, g, id) => t.sendSeek(30_000, 40_000, g, id)],
    ['reportPosition', (t, g, id) => t.reportPosition(40_000, true, g, id)],
    ['sendChat', (t, g, id) => t.sendChat('hello', g, id)],
    ['leaveGroup', (t, g, id) => t.leaveGroup(g, id)],
  ];

  beforeAll(() => {
    FakeSocket.instances = [];
  });

  beforeEach(() => {
    jest.clearAllMocks();
    FakeSocket.instances = [];
  });

  it.each(VERBS)('%s: true only on a confirmed send (warm cache, OPEN socket)', (_name, call) => {
    const { transport, socket } = makeTransport();

    expect(call(transport, storeGroupFixture(), 'a')).toBe(true);
    expect(socket.sent.length).toBeGreaterThan(0);
    transport.destroy();
  });

  it.each(VERBS)('%s: false when the socket never took the frame (dispatch true, sink false)', (_name, call) => {
    const { transport, socket } = makeTransport();
    // Warm the cache through the INBOUND rail (the join path's own lane) so
    // the group-gate passes without any verb having touched the socket yet.
    transport.handleInbound(JSON.stringify(stateFrame('a')), null, 'a');
    socket.close();
    socket.sent.length = 0;

    // The library dispatches (cache holds the group) but write() refuses:
    // the retired bare-dispatch arms (sendChat/leaveGroup) returned TRUE here.
    expect(call(transport, null, 'a')).toBe(false);
    expect(socket.sent).toHaveLength(0);
    transport.destroy();
  });

  it.each(VERBS)('%s: false on no-dispatch even with a stale latch true (cold cache after a real send)', (_name, call) => {
    const { transport, socket } = makeTransport();
    // A confirmed send first: the latch is now true — the state the retired
    // command-family arms (`return this.lastSinkOk`) misread as success.
    expect(call(transport, storeGroupFixture(), 'a')).toBe(true);
    // Cold transport-state cache (onDisconnect clears the group; the store
    // truth is null too, so priming cannot refill it) while the latch stays
    // stale true.
    transport.onSocketClosed();
    socket.sent.length = 0;

    // The retired mobile-data-048 path: no group → library false → the fold
    // must report false, not the stale latch.
    expect(call(transport, null, 'a')).toBe(false);
    expect(socket.sent).toHaveLength(0);
    transport.destroy();
  });
});
