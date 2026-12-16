/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/syncplay/SyncPlayService.test.ts
/**
 * SyncPlayService unit tests
 *
 * Tests cover:
 * - Connection lifecycle over the REAL transport law (direct `:8097` +
 *   `['bearer', <jwt>]` subprotocol carrier — phlix-server 424c14d0 flip, no
 *   query token; the relay lane dials `:8804` with `['bearer', <relay token>]`
 *   and speaks the canonical catalog since owner decision #14 / phlix-hub
 *   cc1e128 — endpoint resolution is async (token vault), so
 *   assertions pump microtasks before inspecting the constructed socket).
 * - Group-state parsing with HONEST wire shapes: `members` as a DICTIONARY
 *   keyed by member id, `group_id`/`group_name`, `your_id` identity (H2/H3/H4).
 * - Frame-TYPE dispatch for joins (top-level INFO fields) and departures
 *   (snapshot diff) — no prose sniffing (H3).
 * - `playback_sync` inbound re-anchor + outbound report shape.
 * - NTP math (t3 = t2 law, rtt < 0 rejection), reconnect ladder (capped,
 *   jittered, self-terminating), send() fail-loud, password_hash gate.
 */

import { createHash } from 'crypto';
import { syncPlayService } from '../../syncplay/SyncPlayService';
import { MAX_INBOUND_FRAME_BYTES } from '../../syncplay/frameLimits';
import { useSyncplayStore } from '../../store/syncplayStore';
import { useHubStore } from '../../store/hubStore';
import { useAuthStore } from '../../stores/useAuthStore';
import { secureStorage } from '../../services/SecureStorage';
import { createHubRelayTokenProvider } from '../../hub/RelayTokenProvider';
import { __resetRelayTokenProvidersForTests, setHubRelayIdentity } from '../../syncplay/wsEndpoint';
import {
  SYNCPLAY_HOST_MISMATCH_CODE,
  SYNCPLAY_HOST_MISMATCH_MESSAGE,
  SYNCPLAY_HOST_UNPINNED_CODE,
  SYNCPLAY_HOST_UNPINNED_MESSAGE,
} from '../../syncplay/syncplayErrors';

// ---------------------------------------------------------------------------
// Mock WebSocket
// ---------------------------------------------------------------------------

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  readyState: number = MockWebSocket.CONNECTING;
  onopen: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;

  constructor(url: string, protocols?: string | string[]) {
    this.url = url;
    this.protocols = protocols ?? null;
    MockWebSocket.builds += 1;
    MockWebSocket.instance = this;
    MockWebSocket.lastUrl = url;
    MockWebSocket.lastProtocols = protocols ?? null;
  }

  url: string;
  protocols: string | string[] | null;

  send = jest.fn();
  close = jest.fn();

  static instance: MockWebSocket | null = null;
  static lastUrl: string | null = null;
  static lastProtocols: string | string[] | null = null;
  /** Count of constructed sockets — the ladder test pins REDIALS by number. */
  static builds = 0;

  static simulateOpen(): void {
    MockWebSocket.instance!.readyState = MockWebSocket.OPEN;
    MockWebSocket.instance!.onopen?.({});
  }

  static simulateClose(): void {
    MockWebSocket.instance!.readyState = MockWebSocket.CLOSED;
    MockWebSocket.instance!.onclose?.({});
  }

  static simulateMessage(data: object): void {
    MockWebSocket.instance!.onmessage?.({ data: JSON.stringify(data) });
  }

  static reset(): void {
    MockWebSocket.instance = null;
    MockWebSocket.lastUrl = null;
    MockWebSocket.lastProtocols = null;
    MockWebSocket.builds = 0;
  }
}

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

jest.mock('../../store/hubStore');
jest.mock('../../store/syncplayStore');
jest.mock('../../services/SecureStorage', () => ({
  __esModule: true,
  default: { getAccessToken: jest.fn(), getRefreshToken: jest.fn(), getIssuedHost: jest.fn() },
  secureStorage: { getAccessToken: jest.fn(), getRefreshToken: jest.fn(), getIssuedHost: jest.fn() },
}));
// The relay-token MINT (hub REST round-trip) is another module's contract;
// this suite only pins that the endpoint builder USES it behind the bearer
// subprotocol.
jest.mock('../../hub/RelayTokenProvider', () => ({
  __esModule: true,
  createHubRelayTokenProvider: jest.fn(() => jest.fn(async () => 'relay-token-1')),
}));

const mockHubStore = useHubStore as jest.MockedObject<typeof useHubStore>;
const mockSyncplayStore = useSyncplayStore as jest.MockedObject<typeof useSyncplayStore>;
const mockSecureStorage = secureStorage as jest.MockedObject<typeof secureStorage>;
const mockCreateProvider = createHubRelayTokenProvider as unknown as jest.Mock;

const DIRECT_JWT = 'jwt-direct-token';

const hubState = (overrides: Record<string, unknown> = {}) => ({
  effectiveServerUrl: 'https://192.168.1.100:32400',
  connectionMode: 'direct' as const,
  hubUrl: null,
  session: null,
  servers: [],
  activeServerId: null,
  isLoading: false,
  error: null,
  ...overrides,
});

const storeState = (overrides: Record<string, unknown> = {}) => ({
  currentGroup: null,
  isHost: false,
  isConnected: false,
  isConnecting: false,
  timeSyncOffset: 0,
  timeSyncLatency: 0,
  timeSyncStable: false,
  showMemberList: false,
  chatTypingMembers: [],
  chatDraft: '',
  showChatComposer: false,
  error: null,
  setCurrentGroup: jest.fn(),
  setIsHost: jest.fn(),
  setIsConnected: jest.fn(),
  setIsConnecting: jest.fn(),
  setTimeSyncStatus: jest.fn(),
  setShowMemberList: jest.fn(),
  setMemberTyping: jest.fn(),
  setChatDraft: jest.fn(),
  setShowChatComposer: jest.fn(),
  setError: jest.fn(),
  updatePlaybackState: jest.fn(),
  addMember: jest.fn(),
  removeMember: jest.fn(),
  reset: jest.fn(),
  ...overrides,
});

// Helper to setup store mocks before calling disconnect
const setupMocks = (
  hubOverrides: Record<string, unknown> = {},
  syncplayOverrides: Record<string, unknown> = {}
) => {
  mockHubStore.getState = jest.fn(() =>
    hubState(hubOverrides)) as unknown as typeof mockHubStore.getState;

  mockSyncplayStore.getState = jest.fn(() =>
    storeState(syncplayOverrides)) as unknown as typeof mockSyncplayStore.getState;
  mockSyncplayStore.setState = jest.fn();
  mockSecureStorage.getAccessToken.mockResolvedValue(DIRECT_JWT);
  // Default vault state for the direct lane: the token was minted by the
  // same host the hub store suggests — the pin passes and tests dial freely.
  mockSecureStorage.getIssuedHost.mockResolvedValue('192.168.1.100');
};

// The endpoint resolve is Promise-based (token vault read on every lane);
// pump enough microtasks for `openSocket` to construct the socket.
const pump = async (): Promise<void> => {
  for (let i = 0; i < 16; i += 1) {
    await Promise.resolve();
  }
};

// Find the first sent WS message matching `type`. NOTE: handleOpen() calls
// startSyncInterval() which fires a `syncplay_time_ping` immediately on open, so
// callers MUST NOT assume the playback command is `send.mock.calls[0]` — search
// by type instead.
const findSentMessage = (type: string): Record<string, unknown> | undefined =>
  MockWebSocket.instance?.send.mock.calls
    .map((call) => JSON.parse(call[0] as string) as Record<string, unknown>)
    .find((msg) => msg.type === type);

/**
 * S-mobile-once-34: the delegated machine routes the command family
 * (play/pause/seek/sync/queue/INFO) only with a cached group — the honest
 * server shape, since commands are broadcast exclusively to members who hold
 * a group_state snapshot. Legs that feed such a frame call this first.
 */
const groupSnapshot = (extra: Record<string, unknown> = {}) => ({
  type: 'syncplay_group_state',
  your_id: 'user-2',
  group: {
    group_id: 'sp_abc123',
    group_name: 'Test',
    host_id: 'user-1',
    members: [{ id: 'user-2', name: 'You', is_host: false }],
    current_media_id: 'media-1',
    // SPEC §4.1: duration is MILLISECONDS on the wire.
    current_media_duration: 5_400_000,
    playback_position: 0,
    playback_state: 'playing',
    ...extra,
  },
});
const seedGroup = (extra: Record<string, unknown> = {}): void => {
  MockWebSocket.simulateMessage(groupSnapshot(extra));
};

// Mock global WebSocket before tests run.
//
// SyncPlayService.send() gates on `this.ws?.readyState === WebSocket.OPEN`, so
// the global shim MUST carry the same readyState constants as MockWebSocket
// (OPEN === 1). Without them `WebSocket.OPEN` is undefined and send() never
// fires even after simulateOpen(). We point the global straight at MockWebSocket
// (a real class with the static constants), and `new WebSocket(url)` then both
// constructs the instance and assigns `MockWebSocket.instance`.
beforeAll(() => {
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = MockWebSocket;
});

afterAll(() => {
  // M-MOBILE-16 venue cure: a real-timer describe leaves the singleton's
  // SYNC_INTERVAL_MS time-sync interval armed; it then fires AFTER this file
  // deletes the WebSocket global below (ReferenceError: WebSocket is not
  // defined killing the jest worker at process teardown). Quiesce the
  // singleton first — every timer it owns is cleared by disconnect().
  syncPlayService.disconnect();
  // Restore
  delete (globalThis as unknown as { WebSocket?: unknown }).WebSocket;
});

beforeEach(() => {
  __resetRelayTokenProvidersForTests();
  // Cold identity state: the committed relay resolver (0edd0fd) refuses to
  // mint while hub identity is unbound. Production binds it in the real
  // hubStore, which this suite mocks — start every test as signed-out and
  // let relay tests bind explicitly (mirrors sign-in).
  setHubRelayIdentity(null);
});

// ---------------------------------------------------------------------------
// Connection tests — transport law (audit H1/M7)
// ---------------------------------------------------------------------------

describe('SyncPlayService - Connection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
    MockWebSocket.reset();
    syncPlayService.disconnect();
  });

  it('should transition to connecting state when connect is called', () => {
    const stateChange = jest.fn();
    syncPlayService.on('onConnectionStateChange', stateChange as any);

    syncPlayService.connect('member-123');

    expect(stateChange).toHaveBeenCalledWith('connecting');

    syncPlayService.off('onConnectionStateChange');
  });

  it('dials the dedicated :8097 listener with the bearer subprotocol carrier (H1, 424c14d0 flip)', async () => {
    syncPlayService.connect('member-123');
    await pump();

    expect(MockWebSocket.instance).not.toBeNull();
    // Credential-free location: the JWT left the URL (dual-carrier TARGET
    // law, phlix-server 424c14d0 / docs/dev/WEBSOCKET_AUTH_CARRIERS.md).
    expect(MockWebSocket.lastUrl).toBe('wss://192.168.1.100:8097/api/v1/syncplay/ws');
    // Exact two-entry offer — marker first, credential second — the same
    // carrier law hubRelay.ts already dials :8804 with.
    expect(MockWebSocket.lastProtocols).toEqual(['bearer', DIRECT_JWT]);
  });

  it('relay mode DIALS the hub :8804 with the bearer subprotocol (owner #14)', async () => {
    setupMocks({
      connectionMode: 'relay',
      hubUrl: 'https://hub.example.com',
      activeServerId: 'srv-9',
      session: { accessToken: 'hub-jwt', refreshToken: 'r', expiresAt: 0, userId: 'u' },
    });
    // The resolver's identity guard reads module state the mocked hubStore
    // never sets — bind it as the production store would on sign-in.
    setHubRelayIdentity('u');

    const errorCallback = jest.fn();
    const stateChange = jest.fn();
    syncPlayService.on('onError', errorCallback as any);
    syncPlayService.on('onConnectionStateChange', stateChange as any);

    syncPlayService.connect('member-123');
    await pump();

    // The interim refusal guard is GONE (owner decision #14): since phlix-hub
    // cc1e128 the relay speaks this client's canonical syncplay_* catalog —
    // the connection latches its dialect on the first syncplay_* frame — so
    // relay mode resolves the endpoint (minting a relay token) and dials.
    expect(mockCreateProvider).toHaveBeenCalled();
    expect(MockWebSocket.builds).toBe(1);
    // Credential-free URL: the relay token rides the subprotocol offer, never
    // the query string (:8804 refuses ?token= by design).
    expect(MockWebSocket.lastUrl).toBe('wss://hub.example.com:8804/syncplay/srv-9');
    // Exact two-entry offer — marker first, credential second — the same
    // carrier law hubRelay.ts already dials :8804 with.
    expect(MockWebSocket.lastProtocols).toEqual(['bearer', 'relay-token-1']);
    expect(errorCallback).not.toHaveBeenCalled();
    expect(stateChange).not.toHaveBeenCalledWith('error');

    syncPlayService.off('onError');
    syncPlayService.off('onConnectionStateChange');
  });

  it('relay join path speaks the canonical catalog from the first frame (owner #14)', async () => {
    setupMocks({
      connectionMode: 'relay',
      hubUrl: 'https://hub.example.com',
      activeServerId: 'srv-9',
      session: { accessToken: 'hub-jwt', refreshToken: 'r', expiresAt: 0, userId: 'u' },
    });
    // The resolver's identity guard reads module state the mocked hubStore
    // never sets — bind it as the production store would on sign-in.
    setHubRelayIdentity('u');

    const errorCallback = jest.fn();
    syncPlayService.on('onError', errorCallback as any);

    syncPlayService.connectWithRoom('sp_room7', 'member-123');
    await pump();

    expect(MockWebSocket.builds).toBe(1);
    expect(MockWebSocket.lastUrl).toBe('wss://hub.example.com:8804/syncplay/srv-9');

    // The open event triggers the pending join — and the frame that leaves is
    // the CANONICAL syncplay_group_join (the very frame that latches the hub
    // into canonical dialect, per phlix-hub cc1e128), not a bare group_join.
    // Search by type: open also starts the sync interval, whose immediate
    // time_ping may precede the join in the send log.
    MockWebSocket.simulateOpen();
    const frame = findSentMessage('syncplay_group_join');
    expect(frame).toBeDefined();
    expect(frame!.group_id).toBe('sp_room7');
    expect(frame!.member_id).toBe('member-123');
    expect(frame!.member_name).toBe('Mobile User');

    expect(errorCallback).not.toHaveBeenCalled();

    syncPlayService.off('onError');
    syncPlayService.disconnect();
  });

  // MW-012 (review mobile__crossfe): the roster name rail. The pin above
  // stays valid — an unauthenticated suite member IS 'Mobile User' (the
  // signed-out fallback). These pin the signed-in arms of getMemberName().
  it('broadcasts the signed-in display_name as member_name (MW-012)', async () => {
    setupMocks({
      connectionMode: 'relay',
      hubUrl: 'https://hub.example.com',
      activeServerId: 'srv-9',
      session: { accessToken: 'hub-jwt', refreshToken: 'r', expiresAt: 0, userId: 'u' },
    });
    // The resolver's identity guard reads module state the mocked hubStore
    // never sets — bind it as the production store would on sign-in.
    setHubRelayIdentity('u');
    useAuthStore.setState({ user: { id: 'u', username: 'ana', display_name: 'Ana' } });

    syncPlayService.connectWithRoom('sp_room9', 'member-999');
    await pump();
    MockWebSocket.simulateOpen();
    const frame = findSentMessage('syncplay_group_join');
    expect(frame).toBeDefined();
    expect(frame!.member_name).toBe('Ana');

    useAuthStore.setState({ user: null });
    syncPlayService.disconnect();
  });

  it('falls back to the username when display_name is absent or blank (MW-012)', async () => {
    setupMocks({
      connectionMode: 'relay',
      hubUrl: 'https://hub.example.com',
      activeServerId: 'srv-9',
      session: { accessToken: 'hub-jwt', refreshToken: 'r', expiresAt: 0, userId: 'u' },
    });
    // The resolver's identity guard reads module state the mocked hubStore
    // never sets — bind it as the production store would on sign-in.
    setHubRelayIdentity('u');

    useAuthStore.setState({ user: { id: 'u', username: 'ana-lima' } });
    syncPlayService.connectWithRoom('sp_room10', 'member-999');
    await pump();
    MockWebSocket.simulateOpen();
    expect(findSentMessage('syncplay_group_join')!.member_name).toBe('ana-lima');
    syncPlayService.disconnect();
    MockWebSocket.reset();

    // Whitespace-only display_name is "blank", not a name (trim-before-use).
    useAuthStore.setState({ user: { id: 'u', username: 'ana-lima', display_name: '   ' } });
    syncPlayService.connectWithRoom('sp_room11', 'member-999');
    await pump();
    MockWebSocket.simulateOpen();
    expect(findSentMessage('syncplay_group_join')!.member_name).toBe('ana-lima');

    useAuthStore.setState({ user: null });
    syncPlayService.disconnect();
  });

  it('does NOT open a tokenless socket when the vault is empty', async () => {
    mockSecureStorage.getAccessToken.mockResolvedValueOnce(null);

    const stateChange = jest.fn();
    syncPlayService.on('onConnectionStateChange', stateChange as any);

    syncPlayService.connect('member-123');
    await pump();

    expect(MockWebSocket.instance).toBeNull();
    expect(stateChange).toHaveBeenCalledWith('error');

    syncPlayService.off('onConnectionStateChange');
  });

  it('should transition to connected when WebSocket opens', async () => {
    const stateChange = jest.fn();
    syncPlayService.on('onConnectionStateChange', stateChange as any);

    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    expect(stateChange).toHaveBeenCalledWith('connected');

    syncPlayService.off('onConnectionStateChange');
  });

  it('should transition to disconnected when disconnect is called', async () => {
    const stateChange = jest.fn();
    syncPlayService.on('onConnectionStateChange', stateChange as any);

    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();
    syncPlayService.disconnect();

    expect(stateChange).toHaveBeenCalledWith('disconnected');

    syncPlayService.off('onConnectionStateChange');
  });

  it('should emit error when no server root is configured', async () => {
    setupMocks({ effectiveServerUrl: '' });

    const stateChange = jest.fn();
    syncPlayService.on('onConnectionStateChange', stateChange as any);

    syncPlayService.connect('member-123');
    await pump();

    expect(stateChange).toHaveBeenCalledWith('error');

    syncPlayService.off('onConnectionStateChange');
  });

  // ── Minted-host pin (review mobile__exploiter M2) ───────────────────────
  // A hub-suggested host that did NOT mint the vault's server JWT must never
  // receive a dial — and the refusal must be VISIBLE (onError → Alert rail),
  // not a silent error-state drop. Fail-loud estate law.

  it('refuses a hub-suggested host mismatch with a user-visible error and never dials', async () => {
    mockSecureStorage.getIssuedHost.mockResolvedValue('home.lan');

    const errorCallback = jest.fn();
    const stateChange = jest.fn();
    syncPlayService.on('onError', errorCallback as any);
    syncPlayService.on('onConnectionStateChange', stateChange as any);

    syncPlayService.connect('member-123');
    await pump();

    expect(MockWebSocket.builds).toBe(0); // the JWT never left the process
    expect(errorCallback).toHaveBeenCalledWith(
      SYNCPLAY_HOST_MISMATCH_CODE,
      SYNCPLAY_HOST_MISMATCH_MESSAGE
    );
    expect(stateChange).toHaveBeenLastCalledWith('error');

    syncPlayService.off('onError');
    syncPlayService.off('onConnectionStateChange');
  });

  it('surfaces the re-login ask when the vault holds no minted host', async () => {
    mockSecureStorage.getIssuedHost.mockResolvedValue(null);

    const errorCallback = jest.fn();
    syncPlayService.on('onError', errorCallback as any);

    syncPlayService.connect('member-123');
    await pump();

    expect(MockWebSocket.builds).toBe(0);
    expect(errorCallback).toHaveBeenCalledWith(
      SYNCPLAY_HOST_UNPINNED_CODE,
      SYNCPLAY_HOST_UNPINNED_MESSAGE
    );

    syncPlayService.off('onError');
  });

  it('connectWithRoom joins the room on open — no caller-supplied URL', async () => {
    syncPlayService.connectWithRoom('sp_room7', 'member-123');
    await pump();
    expect(MockWebSocket.lastUrl).toBe('wss://192.168.1.100:8097/api/v1/syncplay/ws');
    expect(MockWebSocket.lastProtocols).toEqual(['bearer', DIRECT_JWT]);

    MockWebSocket.simulateOpen();

    const join = findSentMessage('syncplay_group_join');
    expect(join).toBeDefined();
    expect(join?.group_id).toBe('sp_room7');
  });
});

// ---------------------------------------------------------------------------
// Reconnect ladder (audit M5) — capped exponential with jitter, terminating
// ---------------------------------------------------------------------------

describe('SyncPlayService - Reconnect ladder', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
    MockWebSocket.reset();
    syncPlayService.disconnect();
    jest.useFakeTimers();
  });

  afterEach(() => {
    syncPlayService.disconnect();
    jest.useRealTimers();
  });

  it('reconnects with a bounded, jittered delay, then parks (never dead-ends)', async () => {
    const stateChange = jest.fn();
    syncPlayService.on('onConnectionStateChange', stateChange as any);
    // Deterministic jitter: 0.5 → delay = ceiling·¾ exactly.
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.5);

    syncPlayService.connect('member-123');
    await pump();
    expect(MockWebSocket.builds).toBe(1);

    // Drop #1 → attempt 1 ceiling 1000 ms · ¾ = 750 ms (NOT the old fixed 5 s).
    MockWebSocket.simulateClose();
    jest.advanceTimersByTime(749);
    expect(MockWebSocket.builds).toBe(1); // no premature redial
    jest.advanceTimersByTime(1);
    await pump();
    expect(MockWebSocket.builds).toBe(2);
    // The redial re-resolves the endpoint, so the bearer carrier must ride
    // EVERY attempt, not just the first (424c14d0 two-value constructor).
    expect(MockWebSocket.lastProtocols).toEqual(['bearer', DIRECT_JWT]);

    // Drop #2 → attempt 2 ceiling 2000 ms · ¾ = 1500 ms.
    MockWebSocket.simulateClose();
    jest.advanceTimersByTime(1499);
    await pump();
    expect(MockWebSocket.builds).toBe(2);
    jest.advanceTimersByTime(1);
    await pump();
    expect(MockWebSocket.builds).toBe(3);

    // Drops #3/#4/#5 burn the remaining budget (4 s / 8 s / 16 s ceilings,
    // all under the 30 s cap): builds 4, 5, 6.
    for (const wait of [3000, 6000, 12000]) {
      MockWebSocket.simulateClose();
      jest.advanceTimersByTime(wait);
      await pump();
    }
    expect(MockWebSocket.builds).toBe(6);

    // Budget spent (5 attempts). NEW LAW (review mobile__asphp M2 — this
    // replaced the self-terminating ladder the old assertion pinned): the
    // state reads 'error' for the UI, but a PARK re-arm keeps probing at
    // low frequency instead of stranding a phone whose one outage happened
    // to burn the budget (a commute between LTE/Wi-Fi zones is ~31 s).
    MockWebSocket.simulateClose();
    expect(stateChange).toHaveBeenLastCalledWith('error');
    jest.advanceTimersByTime(59_999);
    await pump();
    expect(MockWebSocket.builds).toBe(6); // the park tick has NOT fired yet

    // At the 60 s park cadence the socket dials again…
    jest.advanceTimersByTime(1);
    await pump();
    expect(MockWebSocket.builds).toBe(7);

    // …and the parked dial RESTARTED the fast ladder: the next drop redials
    // at the FIRST step (750 ms), not another 60 s park.
    MockWebSocket.simulateClose();
    jest.advanceTimersByTime(750);
    await pump();
    expect(MockWebSocket.builds).toBe(8);

    randomSpy.mockRestore();
    syncPlayService.off('onConnectionStateChange');
  });

  // ── S-data-15 (review mobile__data 015) ──────────────────────────────────
  // A null endpoint resolution is TRANSIENT state (no vault JWT, no hub
  // session, relay token not yet minted), not a verdict. The arm used to
  // dead-end in 'error' with no retry — the group never auto-joined when the
  // credential landed. Now: 'error' still shows on the rail, but the capped
  // ladder keeps re-resolving, and a credential that arrives mid-outage is
  // picked up by the next tick.
  it('null endpoint resolution keeps probing on the ladder instead of dead-ending (mobile__data 015)', async () => {
    // Empty vault for the direct lane → resolveSyncPlayWsEndpoint returns
    // null (never constructs a socket).
    mockSecureStorage.getAccessToken.mockResolvedValue(null);

    const stateChange = jest.fn();
    syncPlayService.on('onConnectionStateChange', stateChange as any);
    // Deterministic jitter: 0.5 → delay = ceiling·¾ exactly.
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.5);

    syncPlayService.connect('member-123');
    await pump();

    // The tokenless-dial law is UNCHANGED: no socket is ever constructed.
    expect(MockWebSocket.builds).toBe(0);
    // The UI rail stays honest about the failure...
    expect(stateChange).toHaveBeenLastCalledWith('error');
    // ...but each ladder tick re-reads the vault: resolution is retried.
    const vaultReads = () => mockSecureStorage.getAccessToken.mock.calls.length;
    expect(vaultReads()).toBe(1);

    // Fast ladder: attempt n ceiling 1000·2^(n-1) · ¾ → 750/1500/3000/6000/
    // 12000 ms, five retries past the initial dial.
    for (const [wait, expectedReads] of [[750, 2], [1500, 3], [3000, 4], [6000, 5], [12000, 6]] as const) {
      jest.advanceTimersByTime(wait - 1);
      await pump();
      expect(vaultReads()).toBe(expectedReads - 1); // not yet
      jest.advanceTimersByTime(1);
      await pump();
      expect(vaultReads()).toBe(expectedReads);
      expect(MockWebSocket.builds).toBe(0);
    }

    // Budget spent (5 attempts) → the parked cadence keeps probing at 60 s
    // instead of terminating: the same never-dead-end law as the drop ladder.
    jest.advanceTimersByTime(59_999);
    await pump();
    expect(vaultReads()).toBe(6); // the park tick has NOT fired yet
    jest.advanceTimersByTime(1);
    await pump();
    expect(vaultReads()).toBe(7);

    // The credential LANDS (re-login / session hydration). The parked dial
    // restarted the fast ladder (attempts reset to 0), so the next tick is
    // 750 ms away — and it DIALS with the bearer carrier.
    mockSecureStorage.getAccessToken.mockResolvedValue(DIRECT_JWT);
    jest.advanceTimersByTime(750);
    await pump();
    expect(MockWebSocket.builds).toBe(1);
    expect(MockWebSocket.lastProtocols).toEqual(['bearer', DIRECT_JWT]);

    randomSpy.mockRestore();
    syncPlayService.off('onConnectionStateChange');
  });

  // A no-server-root cold configuration (effectiveServerUrl '') resolves to
  // null the same way — and now rides the same ladder instead of a terminal
  // 'error'. This pins that the retry loop survives a config that becomes
  // valid mid-flight.
  it('null endpoint from an empty server root re-dials once the root is configured (mobile__data 015)', async () => {
    setupMocks({ effectiveServerUrl: '' });
    jest.spyOn(Math, 'random').mockReturnValue(0.5);

    syncPlayService.connect('member-123');
    await pump();
    expect(MockWebSocket.builds).toBe(0);

    // The server URL is entered in Settings while the ladder is already
    // stepping; the very next tick must pick it up and dial.
    setupMocks();
    jest.advanceTimersByTime(750);
    await pump();
    expect(MockWebSocket.builds).toBe(1);
    expect(MockWebSocket.lastUrl).toBe('wss://192.168.1.100:8097/api/v1/syncplay/ws');

    (Math.random as jest.Mock).mockRestore();
  });
});

// ---------------------------------------------------------------------------
// Group management tests
// ---------------------------------------------------------------------------

describe('SyncPlayService - Group management', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
    MockWebSocket.reset();
    syncPlayService.disconnect();
  });

  it('should send group create message', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    syncPlayService.createGroup('Movie Night');

    expect(MockWebSocket.instance?.send).toHaveBeenCalledWith(
      expect.stringContaining('"type":"syncplay_group_create"')
    );
    expect(MockWebSocket.instance?.send).toHaveBeenCalledWith(
      expect.stringContaining('"group_name":"Movie Night"')
    );
  });

  it('carries the group gate as SHA-256 password_hash, never plaintext (SPEC §4)', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    syncPlayService.joinGroup('sp_abc123', 'secret123');

    const join = findSentMessage('syncplay_group_join');
    expect(join).toBeDefined();
    // Pinned against Node's crypto (independent implementation of FIPS 180-4).
    expect(join?.password_hash).toBe(
      createHash('sha256').update('secret123', 'utf8').digest('hex')
    );
    expect(join).not.toHaveProperty('password');
  });

  it('sends no gate field at all when no password was given', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    syncPlayService.joinGroup('sp_abc123');

    const join = findSentMessage('syncplay_group_join');
    expect(join).toBeDefined();
    expect(join).not.toHaveProperty('password_hash');
    expect(join).not.toHaveProperty('password');
  });

  it('should not send leave when not in a group', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    syncPlayService.leaveGroup();

    // No leave message since no group
    const leaveMessages = MockWebSocket.instance?.send.mock.calls.filter(
      (call) => JSON.parse(call[0] as string).type === 'syncplay_group_leave'
    );
    expect(leaveMessages).toHaveLength(0);
  });

  it('should send leave message when in a group', async () => {
    setupMocks({}, {
      currentGroup: {
        id: 'sp_abc123',
        name: 'Test Group',
        members: [],
        currentMediaId: null,
        playbackState: 'stopped' as const,
        playbackPosition: 0,
        hostId: 'member-123',
        hasPassword: false,
      },
    });

    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    syncPlayService.leaveGroup();

    expect(MockWebSocket.instance?.send).toHaveBeenCalledWith(
      expect.stringContaining('"type":"syncplay_group_leave"')
    );
  });
});

// ---------------------------------------------------------------------------
// Inbound parsing — honest wire shapes (audit H2/H3/H4)
// ---------------------------------------------------------------------------

describe('SyncPlayService - Group state parsing (wire law)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
    MockWebSocket.reset();
    syncPlayService.disconnect();
  });

  /** Wire truth (phlix-server GroupState::getState): members is a DICTIONARY
   * keyed by member id, group fields are group_id/group_name. */
  const wireGroup = (members: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    group_id: 'sp_real1',
    group_name: 'Real Group',
    member_count: Object.keys(members).length,
    members,
    host_id: 'user-1',
    current_media_id: 'media-9',
    // S-mobile-once-34: SPEC §4.1 declares this field in MILLISECONDS, so a
    // 90-minute film is 5_400_000 (the old 5400 was a seconds-scale fixture
    // fiction). The library's §4 "Clamping law" is now enforced: a position
    // beyond the cached duration clamps to it — the honest fixture keeps the
    // 60_000 ms position inside the ceiling, same assertions.
    current_media_duration: 5_400_000,
    playback_position: 60_000,
    playback_state: 'playing',
    queue: [],
    created_at: 1_700_000_000,
    last_activity_at: 1_700_000_500,
    ...extra,
  });

  // M-MOBILE-26/54 — `playback_state` arrives from an untrusted server (or a
  // MITM on a cleartext lane). The old cast pushed ANY value into the typed
  // union; the boundary parser must land on the whitelist or 'stopped'.
  it.each([
    ['a garbage string', 'playing-fast'],
    ['a number', 7],
    ['an object', { state: 'playing' }],
    ['null', null],
    ['absent', undefined],
  ])('narrows hostile playback_state (%s) to stopped-safe group state', async (_label, hostile) => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const stateUpdate = jest.fn();
    syncPlayService.on('onGroupStateUpdate', stateUpdate as any);

    MockWebSocket.simulateMessage({
      type: 'syncplay_group_state',
      your_id: 'user-2',
      group: wireGroup(
        { 'user-1': { id: 'user-1', name: 'Alice', is_host: true } },
        { playback_state: hostile }
      ),
    });

    const group = stateUpdate.mock.calls[0][0];
    expect(['playing', 'paused', 'stopped']).toContain(group.playbackState);
    expect(group.playbackState).toBe('stopped');

    syncPlayService.off('onGroupStateUpdate');
  });

  it('passes a whitelisted playback_state through unchanged', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const stateUpdate = jest.fn();
    syncPlayService.on('onGroupStateUpdate', stateUpdate as any);

    MockWebSocket.simulateMessage({
      type: 'syncplay_group_state',
      your_id: 'user-2',
      group: wireGroup(
        { 'user-1': { id: 'user-1', name: 'Alice', is_host: true } },
        { playback_state: 'paused' }
      ),
    });

    expect(stateUpdate.mock.calls[0][0].playbackState).toBe('paused');

    syncPlayService.off('onGroupStateUpdate');
  });

  it('parses dictionary-keyed members without throwing (H2)', async () => {    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const stateUpdate = jest.fn();
    syncPlayService.on('onGroupStateUpdate', stateUpdate as any);

    // The pre-fix `for...of rawMembers` threw here (dict is not iterable) and
    // the handler error was swallowed — live state NEVER landed.
    MockWebSocket.simulateMessage({
      type: 'syncplay_group_state',
      your_id: 'user-2',
      group: wireGroup({
        'user-1': { id: 'user-1', name: 'Alice', is_host: true, joined_at: 1_700_000_000 },
        'user-2': { id: 'user-2', name: 'Bob', is_host: false, joined_at: 1_700_000_100 },
      }),
    });

    expect(stateUpdate).toHaveBeenCalledTimes(1);
    const group = stateUpdate.mock.calls[0][0];
    expect(group.id).toBe('sp_real1'); // group_id (H3)
    expect(group.name).toBe('Real Group'); // group_name (H3)
    expect(group.members).toEqual([
      { id: 'user-1', name: 'Alice', isHost: true, joinedAt: 1_700_000_000_000 },
      { id: 'user-2', name: 'Bob', isHost: false, joinedAt: 1_700_000_100_000 },
    ]);
    expect(group.playbackPosition).toBe(60);

    syncPlayService.off('onGroupStateUpdate');
  });

  it('isHost follows the server-issued your_id, not the client claim (H4)', async () => {
    const setIsHost = jest.fn();
    setupMocks({}, { setCurrentGroup: jest.fn(), setIsHost });

    syncPlayService.connect('fabricated-mobile-id');
    await pump();
    MockWebSocket.simulateOpen();
    setIsHost.mockClear();

    MockWebSocket.simulateMessage({
      type: 'syncplay_group_state',
      your_id: 'user-2',
      group: wireGroup({ 'user-2': { id: 'user-2', name: 'Bob', is_host: true } }, { host_id: 'user-2' }),
    });

    expect(setIsHost).toHaveBeenLastCalledWith(true); // JWT-subject identity wins

    MockWebSocket.simulateMessage({
      type: 'syncplay_group_state',
      your_id: 'user-2',
      group: wireGroup({ 'user-1': { id: 'user-1', name: 'Alice', is_host: true } }, { host_id: 'user-1' }),
    });

    expect(setIsHost).toHaveBeenLastCalledWith(false);
  });

  it('emits member-left from the snapshot DIFF — no INFO prose sniffing (H3)', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const left = jest.fn();
    const joined = jest.fn();
    syncPlayService.on('onMemberLeft', left as any);
    syncPlayService.on('onMemberJoined', joined as any);

    MockWebSocket.simulateMessage({
      type: 'syncplay_group_state',
      your_id: 'user-1',
      group: wireGroup({
        'user-1': { id: 'user-1', name: 'Alice', is_host: true },
        'user-2': { id: 'user-2', name: 'Bob', is_host: false },
      }),
    });
    expect(left).not.toHaveBeenCalled();

    // Bob vanishes from the next snapshot → that's the departure signal
    // (SPEC §6: there is NO member_left frame type).
    MockWebSocket.simulateMessage({
      type: 'syncplay_group_state',
      your_id: 'user-1',
      group: wireGroup({ 'user-1': { id: 'user-1', name: 'Alice', is_host: true } }),
    });
    expect(left).toHaveBeenCalledTimes(1);
    // MW-101 rotation: the departure now names WHO (from the PREVIOUS
    // snapshot's roster — Bob is already gone from the store at emit time).
    expect(left).toHaveBeenCalledWith('user-2', 'Bob');

    // The old prose sniff used to fire on message text — an unrelated INFO
    // whose sentence merely contains "left" must stay silent now.
    MockWebSocket.simulateMessage({
      type: 'syncplay_info',
      message: 'Alice left the room — wait, this is a decoy about someone else',
    });
    expect(left).toHaveBeenCalledTimes(1);

    syncPlayService.off('onMemberLeft');
    syncPlayService.off('onMemberJoined');
  });

  it('reads TOP-LEVEL member_id/member_name on INFO join frames (H3)', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const joined = jest.fn();
    syncPlayService.on('onMemberJoined', joined as any);

    // S-mobile-once-34: SPEC §6 — an INFO join announce is only meaningful
    // INSIDE a group; the library (now owning the rule) fires member-joined
    // solely with a cached group. That is exactly what the real server
    // guarantees: the room's members hold a group_state snapshot (the one
    // that carried the joiner in) before the announce lands. Preamble = the
    // snapshot two of them share:
    MockWebSocket.simulateMessage({
      type: 'syncplay_group_state',
      your_id: 'user-1',
      group: wireGroup({
        'user-1': { id: 'user-1', name: 'Alice', is_host: true },
        'user-2': { id: 'user-2', name: 'Bob', is_host: false },
      }),
    });
    joined.mockClear(); // the snapshot itself must not count as a join

    // Exactly what SyncPlayManager broadcasts on JOIN (top level, NOT data.*).
    MockWebSocket.simulateMessage({
      type: 'syncplay_info',
      message: 'Carol joined the group',
      member_id: 'user-3',
      member_name: 'Carol',
    });

    expect(joined).toHaveBeenCalledTimes(1);
    expect(joined.mock.calls[0][0]).toEqual(
      expect.objectContaining({ id: 'user-3', name: 'Carol' })
    );

    syncPlayService.off('onMemberJoined');
  });

  it('logs (fails loud at the boundary) when a handler throws or a frame is nonsense', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      syncPlayService.connect('member-123');
      await pump();
      MockWebSocket.simulateOpen();

      // group_state without the `group` payload — dropped with a log, never
      // silently swallowed (H2's swallow was the root of the outage).
      MockWebSocket.simulateMessage({ type: 'syncplay_group_state' });
      expect(errorSpy).toHaveBeenCalledWith(
        'SyncPlay: group_state frame without a group payload'
      );
    } finally {
      errorSpy.mockRestore();
    }
  });
});

// ---------------------------------------------------------------------------
// playback_sync — SPEC §4 outbound shape + §9.1 inbound re-anchor
// ---------------------------------------------------------------------------

describe('SyncPlayService - playback_sync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks({}, {
      currentGroup: {
        id: 'sp_abc123',
        name: 'Test',
        members: [],
        currentMediaId: null,
        playbackState: 'playing' as const,
        playbackPosition: 10,
        hostId: 'member-123',
        hasPassword: false,
      },
      isHost: false,
    });
    MockWebSocket.reset();
    syncPlayService.disconnect();
  });

  it('reportPosition sends a SPEC §4 playback_sync frame (ms + is_playing)', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    syncPlayService.reportPosition(42_500);

    const frame = findSentMessage('syncplay_playback_sync');
    expect(frame).toBeDefined();
    expect(frame?.group_id).toBe('sp_abc123');
    expect(frame?.position).toBe(42_500);
    expect(frame?.is_playing).toBe(true);
    // @phlix/syncplay v0.1.10 vendor law: server_time is stamped ONLY once the
    // clock is synced (isSyncReady gate) — a cold client's sync frame omits it.
    expect(frame?.server_time).toBeUndefined();

    // Seed one honest ms-band pong (strict match against the open-fired ping),
    // then report again — the synced frame carries the stamp.
    const ping = findSentMessage('syncplay_time_ping');
    expect(typeof ping?.client_time).toBe('number');
    MockWebSocket.simulateMessage({
      type: 'syncplay_time_pong',
      client_time: ping!.client_time as number,
      server_time: Date.now(),
    });
    syncPlayService.reportPosition(43_000);
    const syncedFrames = MockWebSocket.instance!.send.mock.calls
      .map((call) => JSON.parse(call[0] as string) as Record<string, unknown>)
      .filter((msg) => msg.type === 'syncplay_playback_sync');
    expect(syncedFrames.length).toBe(2);
    expect(syncedFrames[1].position).toBe(43_000);
    expect(syncedFrames[1].server_time).toBeGreaterThan(0);
  });

  it('consumes the host-stamped rebroadcast as a re-anchor command (S291/§9.1)', async () => {
    const updatePlaybackState = jest.fn();
    setupMocks({}, {
      currentGroup: {
        id: 'sp_abc123',
        name: 'Test',
        members: [],
        currentMediaId: null,
        playbackState: 'paused' as const,
        playbackPosition: 0,
        hostId: 'host-1',
        hasPassword: false,
      },
      isHost: false,
      updatePlaybackState,
    });

    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();
    updatePlaybackState.mockClear();

    const command = jest.fn();
    syncPlayService.on('onPlaybackCommand', command as any);

    // Server rebroadcast shape: member_id = HOST, position in wire MS.
    MockWebSocket.simulateMessage({
      type: 'syncplay_playback_sync',
      member_id: 'host-1',
      group_id: 'sp_abc123',
      current_media_id: 'media-9',
      position: 33_000,
      is_playing: true,
      server_time: 1_700_000_000,
    });

    expect(updatePlaybackState).toHaveBeenCalledWith('playing', 33);
    // R-MOBILE-01: this fixture's server_time 1_700_000_000 is the HONEST
    // :8097 seconds shape (was inert before the decode normalization landed —
    // the command now must speak ms like every other consumer path).
    expect(command).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'play', position: 33, serverTime: 1_700_000_000_000 })
    );

    syncPlayService.off('onPlaybackCommand');
  });

  // ── MW-118 (review mobile__crossfe Critical): the S446 nudge marker ──────
  // The server's out-of-sync verdict aimed at THIS member rides the SAME
  // playback_sync family with an additive `nudge` object
  // (phlix-server SyncPlayManager::sendOutOfSyncNudge :1593-1630, marker
  // stamped at :1615-1622). The web client answers it with `suggested_rate`;
  // the mobile native bridge exposes no rate command at all (S407 refusal),
  // so the mobile answer is a FORCED re-anchor to the position this same
  // frame already carries — the parser's job is to mark the command; the
  // consumer (PlayerScreen) decides the seek.
  const echoFrame = (extra: Record<string, unknown>) => ({
    type: 'syncplay_playback_sync',
    member_id: 'host-1',
    group_id: 'sp_abc123',
    current_media_id: 'media-9',
    position: 21_500,
    is_playing: false,
    server_time: 1_700_000_000,
    ...extra,
  });

  async function emitPlaybackSync(frame: Record<string, unknown>) {
    syncPlayService.disconnect();
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();
    const command = jest.fn();
    syncPlayService.on('onPlaybackCommand', command as any);
    MockWebSocket.simulateMessage(frame);
    syncPlayService.off('onPlaybackCommand');
    return command;
  }

  it('a nudge frame marks the command forceReanchor (MW-118)', async () => {
    const command = await emitPlaybackSync(
      echoFrame({
        nudge: {
          drift_ms: 2600,
          direction: 'behind',
          suggested_rate: 1.1,
          tolerance_ms: 2000,
          cooldown_ms: 1000,
        },
      })
    );

    // Whole-shape on purpose (body-shape law): the nudge must NOT distort
    // the position decode or the state machine — pause, 21.5 s, ms serverTime.
    expect(command).toHaveBeenCalledTimes(1);
    expect(command.mock.calls[0][0]).toEqual({
      type: 'pause',
      position: 21.5,
      serverTime: 1_700_000_000_000,
      forceReanchor: true,
    });
  });

  it('the plain group echo carries no marker (forceReanchor absent)', async () => {
    const command = await emitPlaybackSync(echoFrame({}));

    expect(command).toHaveBeenCalledTimes(1);
    expect(command.mock.calls[0][0].forceReanchor).toBeUndefined();
  });

  it('a malformed nudge degrades to absent — parse-not-cast (MW-118)', async () => {
    // Mirrors the library's normalizeNudge law (client.ts:1259-1280): only a
    // non-null, non-array OBJECT is a nudge. Everything else is the group
    // echo wearing a costume, and the echo must stay inert on the marker.
    for (const junk of ['nudge', 1, null, [{ drift_ms: 9999 }]]) {
      const command = await emitPlaybackSync(echoFrame({ nudge: junk }));
      expect(command).toHaveBeenCalledTimes(1);
      expect(command.mock.calls[0][0].forceReanchor).toBeUndefined();
    }
  });
});

// ---------------------------------------------------------------------------
// Playback command tests
// ---------------------------------------------------------------------------

describe('SyncPlayService - Playback commands', () => {
  const hostGroup = {
    id: 'sp_abc123',
    name: 'Test',
    members: [],
    currentMediaId: null,
    playbackState: 'paused' as const,
    playbackPosition: 10000,
    hostId: 'member-123',
    hasPassword: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    MockWebSocket.reset();
    // The store mock must be in place before disconnect() touches getState()
    // (phlix-mobile-data-021 isolation fix: this describe previously depended
    // on an earlier describe's setupMocks call to survive its own beforeEach).
    setupMocks();
    syncPlayService.disconnect();
  });

  it('should send play command when host', async () => {
    setupMocks({}, { currentGroup: hostGroup, isHost: true });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    syncPlayService.sendPlay(15000);

    const msg = findSentMessage('syncplay_playback_play');

    expect(msg).toBeDefined();
    expect(msg?.position).toBe(15000);
    expect(msg?.group_id).toBe('sp_abc123');
  });

  it('should not send play command when not host', async () => {
    setupMocks({}, {
      currentGroup: { ...hostGroup, hostId: 'other-member' },
      isHost: false,
    });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    syncPlayService.sendPlay(15000);

    // A time_ping fires on open, so send() IS called — assert specifically that
    // no PLAY command was emitted (non-host must not drive playback).
    expect(findSentMessage('syncplay_playback_play')).toBeUndefined();
  });

  it('should send pause command when host', async () => {
    setupMocks({}, {
      currentGroup: { ...hostGroup, playbackState: 'playing' as const, playbackPosition: 20000 },
      isHost: true,
    });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    syncPlayService.sendPause(20000);

    const msg = findSentMessage('syncplay_playback_pause');

    expect(msg).toBeDefined();
    expect(msg?.position).toBe(20000);
  });

  it('should send seek command when host', async () => {
    setupMocks({}, {
      currentGroup: { ...hostGroup, playbackState: 'playing' as const },
      isHost: true,
    });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    syncPlayService.sendSeek(10000, 30000);

    const msg = findSentMessage('syncplay_playback_seek');

    expect(msg).toBeDefined();
    expect(msg?.from_position).toBe(10000);
    expect(msg?.to_position).toBe(30000);
  });

  // phlix-mobile-data-021: the optimistic host-side mirror write is gated on a
  // CONFIRMED send. A dropped or failed send must leave playback state exactly
  // where it was — the SEND_FAILED onError is the loud half of that contract.
  it('phlix-mobile-data-021: sendPlay keeps local state at its pre-command value when the socket is not open', async () => {
    const updatePlaybackState = jest.fn();
    const onError = jest.fn();
    setupMocks({}, { currentGroup: hostGroup, isHost: true, updatePlaybackState });
    syncPlayService.on('onError', onError as any);
    syncPlayService.connect('member-123');
    await pump();
    // No simulateOpen: readyState stays CONNECTING, so every send is dropped.

    syncPlayService.sendPlay(15000);

    expect(updatePlaybackState).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(
      'SEND_FAILED',
      expect.stringContaining('syncplay_playback_play')
    );
    syncPlayService.off('onError', onError as any);
  });

  it('phlix-mobile-data-021: a throwing ws.send blocks the optimistic write for play, pause and seek', async () => {
    const updatePlaybackState = jest.fn();
    const onError = jest.fn();
    setupMocks({}, {
      currentGroup: { ...hostGroup, playbackState: 'playing' as const },
      isHost: true,
      updatePlaybackState,
    });
    syncPlayService.on('onError', onError as any);
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();
    // From now on every ws.send call throws, simulating a broken socket.
    MockWebSocket.instance!.send.mockImplementation(() => {
      throw new Error('socket exploded');
    });

    expect(() => syncPlayService.sendPlay(15000)).not.toThrow();
    expect(() => syncPlayService.sendPause(20000)).not.toThrow();
    expect(() => syncPlayService.sendSeek(20000, 30000)).not.toThrow();

    expect(updatePlaybackState).not.toHaveBeenCalled();
    for (const type of [
      'syncplay_playback_play',
      'syncplay_playback_pause',
      'syncplay_playback_seek',
    ]) {
      expect(onError).toHaveBeenCalledWith(
        'SEND_FAILED',
        expect.stringContaining(type)
      );
    }
    syncPlayService.off('onError', onError as any);
  });

  it('phlix-mobile-data-021: commands after the socket died keep local state frozen at the last confirmed value', async () => {
    const updatePlaybackState = jest.fn();
    const onError = jest.fn();
    setupMocks({}, { currentGroup: hostGroup, isHost: true, updatePlaybackState });
    syncPlayService.on('onError', onError as any);
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    // Baseline: while the socket is alive the confirmed send lands the write.
    syncPlayService.sendPlay(15000);
    expect(updatePlaybackState).toHaveBeenLastCalledWith('playing', 15);

    // The socket then dies (onClose nulls the connection).
    MockWebSocket.simulateClose();
    updatePlaybackState.mockClear();

    syncPlayService.sendPause(20000);
    syncPlayService.sendSeek(20000, 30000);

    // Pre-command value stands: no further writes after the death.
    expect(updatePlaybackState).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(
      'SEND_FAILED',
      expect.stringContaining('syncplay_playback_pause')
    );
    expect(onError).toHaveBeenCalledWith(
      'SEND_FAILED',
      expect.stringContaining('syncplay_playback_seek')
    );
    syncPlayService.off('onError', onError as any);
  });

  it('phlix-mobile-data-021: positive control — a confirmed send still lands the optimistic write', async () => {
    const updatePlaybackState = jest.fn();
    setupMocks({}, {
      currentGroup: { ...hostGroup, playbackState: 'playing' as const },
      isHost: true,
      updatePlaybackState,
    });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    syncPlayService.sendPlay(15000);
    expect(updatePlaybackState).toHaveBeenLastCalledWith('playing', 15);

    syncPlayService.sendPause(20000);
    expect(updatePlaybackState).toHaveBeenLastCalledWith('paused', 20);

    syncPlayService.sendSeek(20000, 30000);
    expect(updatePlaybackState).toHaveBeenLastCalledWith('playing', 30);
  });
});

// ---------------------------------------------------------------------------
// Playback command receipt tests
// ---------------------------------------------------------------------------

describe('SyncPlayService - Playback command receipt', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
    MockWebSocket.reset();
    syncPlayService.disconnect();
  });

  // S-mobile-once-34: the protocol machine (library handlePlayback*) refuses
  // command frames while no group is cached — the real server only ever
  // broadcasts commands to members, who always hold a group_state snapshot
  // first. Every command leg below therefore opens with that snapshot.
  const groupPreamble = () =>
    MockWebSocket.simulateMessage({
      type: 'syncplay_group_state',
      your_id: 'user-2',
      group: {
        group_id: 'sp_abc123',
        group_name: 'Test',
        host_id: 'user-1',
        members: [{ id: 'user-2', name: 'You', is_host: false }],
        current_media_id: 'media-1',
        current_media_duration: 5_400_000,
        playback_position: 0,
        playback_state: 'playing',
      },
    });

  it('should handle play command from server and call store update', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const playbackCallback = jest.fn();
    syncPlayService.on('onPlaybackCommand', playbackCallback as any);

    groupPreamble();

    // S441 — WIRE frame in MILLISECONDS; the event (and everything below it)
    // speaks SECONDS. 25 000 ms must land as 25 s: raw passthrough (25 000) or
    // a double decode (0.025) both go red.
    MockWebSocket.simulateMessage({
      type: 'syncplay_playback_play',
      position: 25_000,
      server_time: Date.now(),
    });

    expect(playbackCallback).toHaveBeenCalled();
    const call = playbackCallback.mock.calls[0][0];
    expect(call.type).toBe('play');
    expect(call.position).toBe(25);

    syncPlayService.off('onPlaybackCommand');
  });

  it('should handle pause command from server', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const playbackCallback = jest.fn();
    syncPlayService.on('onPlaybackCommand', playbackCallback as any);

    groupPreamble();

    // S441 — 30 000 ms on the wire, 30 s out of the boundary.
    MockWebSocket.simulateMessage({
      type: 'syncplay_playback_pause',
      position: 30_000,
      server_time: Date.now(),
    });

    expect(playbackCallback).toHaveBeenCalled();
    const call = playbackCallback.mock.calls[0][0];
    expect(call.type).toBe('pause');
    expect(call.position).toBe(30);

    syncPlayService.off('onPlaybackCommand');
  });

  it('should handle seek command from server', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const playbackCallback = jest.fn();
    syncPlayService.on('onPlaybackCommand', playbackCallback as any);

    groupPreamble();

    // S441 — `to_position` 35 000 ms on the wire becomes a 35 s command.
    MockWebSocket.simulateMessage({
      type: 'syncplay_playback_seek',
      from_position: 20_000,
      to_position: 35_000,
      server_time: Date.now(),
    });

    expect(playbackCallback).toHaveBeenCalled();
    const call = playbackCallback.mock.calls[0][0];
    expect(call.type).toBe('seek');
    expect(call.position).toBe(35);

    syncPlayService.off('onPlaybackCommand');
  });

  /**
   * S441 — the whole inbound scale contract in one frame-per-leg test.
   * Each leg is fed a 1000×-sensitive WIRE value and must surface SECONDS
   * both on the event the screens listen to AND on the store write the
   * overlay reads: a missing decode lands the raw ms (1000× too far), a
   * double decode lands 0.0425 — both go red on every assertion below.
   */
  it('S441 — ms→s is decoded exactly once at the service boundary (S441MSBOUNDARYX7J3)', async () => {
    const updatePlaybackState = jest.fn();
    const setCurrentGroup = jest.fn();
    setupMocks({}, {
      currentGroup: {
        id: 'sp_abc123',
        name: 'Test',
        members: [],
        currentMediaId: null,
        playbackState: 'playing' as const,
        playbackPosition: 0,
        hostId: 'member-123',
        hasPassword: false,
      },
      isHost: true,
      setCurrentGroup,
      updatePlaybackState,
    });

    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const playbackCallback = jest.fn();
    syncPlayService.on('onPlaybackCommand', playbackCallback as any);

    updatePlaybackState.mockClear();

    MockWebSocket.simulateMessage({ type: 'syncplay_playback_play', position: 42_500, server_time: Date.now() });
    expect(playbackCallback.mock.calls[0][0].position).toBe(42.5);
    expect(updatePlaybackState).toHaveBeenLastCalledWith('playing', 42.5);

    MockWebSocket.simulateMessage({ type: 'syncplay_playback_pause', position: 120_000, server_time: Date.now() });
    expect(playbackCallback.mock.calls[1][0].position).toBe(120);
    expect(updatePlaybackState).toHaveBeenLastCalledWith('paused', 120);

    MockWebSocket.simulateMessage({ type: 'syncplay_playback_seek', from_position: 1, to_position: 90_000, server_time: Date.now() });
    expect(playbackCallback.mock.calls[2][0].position).toBe(90);
    expect(updatePlaybackState).toHaveBeenLastCalledWith('playing', 90);

    // The group-state snapshot leg: 60 000 ms of anchor → a 60 s group.
    const groupCallback = jest.fn();
    syncPlayService.on('onGroupStateUpdate', groupCallback as any);
    MockWebSocket.simulateMessage({
      type: 'syncplay_group_state',
      your_id: 'member-123',
      group: {
        group_id: 'sp_abc123',
        group_name: 'Test',
        // HONEST wire shape (H2): members is a dict keyed by member id —
        // the array fixture here is what MASKED the for...of crash in prod.
        members: {
          'member-123': { id: 'member-123', name: 'You', is_host: true, joined_at: 1_700_000_000 },
        },
        host_id: 'member-123',
        current_media_id: null,
        playback_state: 'playing',
        playback_position: 60_000,
      },
    });
    expect(setCurrentGroup).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'sp_abc123', name: 'Test', playbackPosition: 60 })
    );
    expect(groupCallback).toHaveBeenLastCalledWith(
      expect.objectContaining({ playbackPosition: 60 })
    );
    syncPlayService.off('onGroupStateUpdate');

    syncPlayService.off('onPlaybackCommand');
  });

  it('should handle host election', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const hostCallback = jest.fn();
    syncPlayService.on('onHostChanged', hostCallback as any);

    MockWebSocket.simulateMessage({
      type: 'syncplay_host_elect',
      elected_id: 'member-456',
      elected_by: 'old-host',
    });

    expect(hostCallback).toHaveBeenCalledWith('member-456');

    syncPlayService.off('onHostChanged');
  });
});

// ---------------------------------------------------------------------------
// R-MOBILE-01 — server_time unit law at the mobile decode boundary
// ---------------------------------------------------------------------------

describe('SyncPlayService - server_time unit normalization (R-MOBILE-01)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
    MockWebSocket.reset();
    syncPlayService.disconnect();
  });

  // Wire law (phlix-syncplay SPEC §4/§8.4, cured upstream by M-SYNCPLAY-04):
  // `server_time` is the ONE mixed-unit inbound stamp — UNIX seconds from the
  // :8097 server worker (SyncPlayManager `time()` echoes and `?? time()`
  // fallbacks), milliseconds from the hub relay (`nowMs()`). The library
  // normalizes at decode in `SyncPlayClient.serverTimeToMs` (threshold 1e12);
  // that export postdates the pin frozen when this mirror was written (the
  // v0.1.5-era pin; historical reference, not a current claim), so the
  // service's local `wireServerTimeMs` mirror carries the law here — the
  // v0.1.7 cascade made the export live at the pin but the wave stayed
  // pin-scoped (RESULT: "Pin bump only"), so the retirement remains an open
  // follow-up (helper docblock owns the swap note). Pre-fix mobile
  // delivered the raw mixed value on `onPlaybackCommand.serverTime` — the
  // event signature declares ms, so the :8097 carrier leaked a 1000x-small
  // stamp past the boundary.

  it('normalizes a :8097 seconds echo to ms on the play leg (server carrier vector)', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const command = jest.fn();
    syncPlayService.on('onPlaybackCommand', command as any);

    // S-mobile-once-34: commands need a cached group (SPEC: members only) —
    // the machine that owns the decode now enforces that; snapshot preamble:
    MockWebSocket.simulateMessage({
      type: 'syncplay_group_state',
      your_id: 'user-2',
      group: {
        group_id: 'sp_abc123',
        group_name: 'Test',
        host_id: 'user-1',
        members: [{ id: 'user-2', name: 'You', is_host: false }],
        current_media_id: 'media-1',
        current_media_duration: 5_400_000,
        playback_position: 0,
        playback_state: 'playing',
      },
    });

    MockWebSocket.simulateMessage({
      type: 'syncplay_playback_play',
      position: 25_000,
      server_time: 1_700_000_000,
    });

    const call = command.mock.calls[0][0];
    expect(call.position).toBe(25); // position law untouched (S441: wire ms)
    expect(call.serverTime).toBe(1_700_000_000_000); // raw leak reads 1.7e9 — red
    syncPlayService.off('onPlaybackCommand');
  });

  it('passes a hub ms stamp through untouched on the pause leg (hub carrier vector)', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const command = jest.fn();
    syncPlayService.on('onPlaybackCommand', command as any);

    seedGroup();

    MockWebSocket.simulateMessage({
      type: 'syncplay_playback_pause',
      position: 30_000,
      server_time: 1_700_000_000_000,
    });

    const call = command.mock.calls[0][0];
    expect(call.serverTime).toBe(1_700_000_000_000); // an unconditional x1000 reads 1.7e15 — red
    syncPlayService.off('onPlaybackCommand');
  });

  it('pins the discrimination boundary pair on the seek leg (1e12-1 scales, 1e12 passes)', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const command = jest.fn();
    syncPlayService.on('onPlaybackCommand', command as any);

    seedGroup();

    // Largest value the DELEGATED discriminator still believes is seconds:
    // S-mobile-once-34 honest re-anchor — the library's serverTimeOrNow maps
    // UNIX-seconds only inside [1e9, 4e9) plus true-ms ≥ 1e12; 999_999_999_999
    // (year 33658 in seconds, 336 ms in micros) sits in the gap and is NOT
    // x1000'd — the M-SYNCPLAY-19 fallback (synchronized clock) is the
    // truthful answer for an ambiguous stamp. The old local mirror scaled
    // everything < 1e12; SPEC §4 keeps both carriers inside the mapped bands,
    // so the gap vector is hostile-only and degrades safely.
    MockWebSocket.simulateMessage({
      type: 'syncplay_playback_seek',
      from_position: 1,
      to_position: 35_000,
      server_time: 999_999_999_999,
    });
    // Smallest value already believed to be ms: must pass through.
    MockWebSocket.simulateMessage({
      type: 'syncplay_playback_seek',
      from_position: 1,
      to_position: 36_000,
      server_time: 1_000_000_000_000,
    });

    const before = Date.now() - 10;
    const after = Date.now() + 10;
    expect(command.mock.calls[0][0].serverTime).toBeGreaterThanOrEqual(before);
    expect(command.mock.calls[0][0].serverTime).toBeLessThanOrEqual(after);
    expect(command.mock.calls[1][0].serverTime).toBe(1_000_000_000_000);
    syncPlayService.off('onPlaybackCommand');
  });

  it('falls back to the synchronized clock for an absent or non-numeric stamp (M-SYNCPLAY-19 law)', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const command = jest.fn();
    syncPlayService.on('onPlaybackCommand', command as any);

    seedGroup();

    const before = Date.now();
    MockWebSocket.simulateMessage({ type: 'syncplay_playback_play', position: 25_000 });
    MockWebSocket.simulateMessage({
      type: 'syncplay_playback_play',
      position: 25_000,
      server_time: '1700000000', // string on the wire is not a number — parse, don't cast
    });
    const after = Date.now();

    // No samples yet ⇒ the synchronized clock is the Date.now() domain; both
    // legs must fall back there, never to a fabricated stamp.
    expect(command.mock.calls[0][0].serverTime).toBeGreaterThanOrEqual(before);
    expect(command.mock.calls[0][0].serverTime).toBeLessThanOrEqual(after);
    expect(command.mock.calls[1][0].serverTime).toBeGreaterThanOrEqual(before);
    expect(command.mock.calls[1][0].serverTime).toBeLessThanOrEqual(after);
    syncPlayService.off('onPlaybackCommand');
  });

  it('normalizes a seconds-band time_pong server_time — library sanity band (@phlix/syncplay v0.1.10)', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    // S-mobile-once-34 strict-pong law: a pong only counts against the
    // OUTSTANDING ping (handleTimePong requires client_time equality — bare
    // pongs drop silently). handleOpen fired the first ping; capture the
    // client_time the wire actually carried instead of inventing one.
    const ping = findSentMessage('syncplay_time_ping');
    expect(typeof ping?.client_time).toBe('number');
    const t1 = ping!.client_time as number;

    // v0.1.9-era vendor law change: the library itself sanity-bands pong
    // stamps — ms epochs pass raw, seconds-band values (1e9..4e9) are
    // converted with serverTimeToMs, nonsense (finite <1e3 or 4e9..<1e13) is
    // rejected un-sampled. The pre-v0.1.9 RAW-jurisdiction pin this test used
    // to hold is retired UPSTREAM, not here: a 1_700_000_000 s stamp must now
    // land as 1_700_000_000_000 ms, putting the offset at t2ms − t1 − oneWay
    // (oneWay = trunc(rtt/2), the few-ms pump distance since the open ping),
    // NOT the old raw t2 − t1 ≈ −1.795e12.
    const t2ms = 1_700_000_000_000;

    MockWebSocket.simulateMessage({
      type: 'syncplay_time_pong',
      client_time: t1,
      server_time: t2ms / 1000,
    });

    const status = syncPlayService.getTimeSyncStatus();
    // Bracket the θ law generously (an un-normalized raw seconds vector would
    // sit ≈ −1.7e12, orders below this window).
    expect(status.offset).toBeGreaterThanOrEqual(t2ms - t1 - 5);
    expect(status.offset).toBeLessThanOrEqual(t2ms - t1 + 100);
  });
});

// ---------------------------------------------------------------------------
// Error handling tests
// ---------------------------------------------------------------------------

describe('SyncPlayService - Error handling', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
    MockWebSocket.reset();
    syncPlayService.disconnect();
  });

  it('should handle error messages from server', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const errorCallback = jest.fn();
    syncPlayService.on('onError', errorCallback as any);

    MockWebSocket.simulateMessage({
      type: 'syncplay_error',
      error_code: 'GROUP_FULL',
      message: 'Cannot join: group is full',
    });

    expect(errorCallback).toHaveBeenCalledWith('GROUP_FULL', 'Cannot join: group is full');

    syncPlayService.off('onError');
  });

  // W5 — SPEC read order: `error_code` (Messages::error) first, then the
  // legacy `code` (SyncPlayManager::sendError), then the 'UNKNOWN' sentinel.
  it('reads error_code ahead of a present legacy code field', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const errorCallback = jest.fn();
    syncPlayService.on('onError', errorCallback as any);

    MockWebSocket.simulateMessage({
      type: 'syncplay_error',
      error_code: 'syncplay.group_full',
      code: 'JOIN_FAILED',
      message: 'Group is full',
    });

    expect(errorCallback).toHaveBeenCalledWith('syncplay.group_full', 'Group is full');

    syncPlayService.off('onError');
  });

  it('falls back to the legacy code field when error_code is absent', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const errorCallback = jest.fn();
    syncPlayService.on('onError', errorCallback as any);

    MockWebSocket.simulateMessage({
      type: 'syncplay_error',
      code: 'NOT_HOST',
      message: 'Only the host can control playback',
    });

    expect(errorCallback).toHaveBeenCalledWith('NOT_HOST', 'Only the host can control playback');

    syncPlayService.off('onError');
  });

  it("uses the 'UNKNOWN' sentinel when neither code field carries a string", async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const errorCallback = jest.fn();
    syncPlayService.on('onError', errorCallback as any);

    // Non-string junk must not poison the (code: string) event signature —
    // the boundary parses, it does not cast.
    MockWebSocket.simulateMessage({
      type: 'syncplay_error',
      error_code: 422,
      code: { nested: true },
      message: 'transport hiccup',
    });

    expect(errorCallback).toHaveBeenCalledWith('UNKNOWN', 'transport hiccup');

    syncPlayService.off('onError');
  });

  it('should ignore malformed JSON messages without throwing', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      syncPlayService.connect('member-123');
      await pump();
      MockWebSocket.simulateOpen();

      expect(() => {
        MockWebSocket.instance?.onmessage?.({ data: 'not valid json' } as any);
      }).not.toThrow();
      // H2 doctrine: the drop must be LOGGED, not silently swallowed.
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  // M-MOBILE-28 (review mobile__exploiter m3): an oversize frame never
  // reaches JSON.parse (the cap guards the parser, not the router) and the
  // socket keeps running — frames after the drop still route.
  it('drops an oversize frame before parsing, socket stays usable', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      syncPlayService.connect('member-123');
      await pump();
      MockWebSocket.simulateOpen();

      MockWebSocket.instance?.onmessage?.({
        data: 'x'.repeat(MAX_INBOUND_FRAME_BYTES + 10),
      } as any);
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('oversize'));

      // Still alive: a well-formed group_state after the oversize frame routes.
      const stateUpdate = jest.fn();
      syncPlayService.on('onGroupStateUpdate', stateUpdate as any);
      MockWebSocket.simulateMessage({
        type: 'syncplay_group_state',
        your_id: 'user-2',
        group: {
          group_id: 'sp_alive1',
          group_name: 'Post-Cap Group',
          member_count: 1,
          members: { 'user-1': { id: 'user-1', name: 'Alice', is_host: true } },
          host_id: 'user-1',
          current_media_id: 'media-9',
          // SPEC §4.1: duration is MILLISECONDS on the wire (S441 law) —
          // same fixture-fiction class the step's groupSnapshot factory fixed.
          current_media_duration: 5_400_000,
          playback_position: 60_000,
          playback_state: 'playing',
          queue: [],
          created_at: 1_700_000_000,
          last_activity_at: 1_700_000_500,
        },
      });
      expect(stateUpdate).toHaveBeenCalledTimes(1);
      syncPlayService.off('onGroupStateUpdate');
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('reports SEND_FAILED instead of silently dropping frames while closed', async () => {
    const errorCallback = jest.fn();
    syncPlayService.on('onError', errorCallback as any);

    syncPlayService.connect('member-123');
    await pump();
    syncPlayService.disconnect(); // socket gone

    syncPlayService.requestTimeSync();

    expect(errorCallback).toHaveBeenCalledWith(
      'SEND_FAILED',
      expect.stringContaining('syncplay_time_ping')
    );

    syncPlayService.off('onError');
  });
});

// ---------------------------------------------------------------------------
// TimeSync tests — server compute law (t3 = t2) + SPEC §5 rejection
// ---------------------------------------------------------------------------

describe('SyncPlayService - TimeSync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
    MockWebSocket.reset();
    syncPlayService.disconnect();
  });

  it('should send time ping message', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    syncPlayService.requestTimeSync();

    expect(MockWebSocket.instance?.send).toHaveBeenCalledWith(
      expect.stringContaining('"type":"syncplay_time_ping"')
    );
  });

  it('computes offset per the θ law t3=t2: offset = t2 − t1 − rtt/2 (S-syncplay-01)', async () => {
    // S-mobile-once-34: pongs are strictly matched against the OUTSTANDING
    // ping (library handleTimePong), so the sample's t1 must be the client_time
    // actually sent. Fake timers make the round trip DETERMINISTIC: t1 = the
    // open ping's stamp, the clock then moves exactly 100 ms before the pong
    // — rtt = 100 by construction, no wall-clock luck.
    jest.useFakeTimers();
    try {
      syncPlayService.connect('member-123');
      await pump();
      MockWebSocket.simulateOpen();

      const ping = findSentMessage('syncplay_time_ping');
      expect(typeof ping?.client_time).toBe('number');
      const t1 = ping!.client_time as number;

      jest.advanceTimersByTime(100); // pong lands 100 ms after the ping left
      const t2 = t1 + 40; // server received/replied at t2 (t3 = t2)

      MockWebSocket.simulateMessage({
        type: 'syncplay_time_pong',
        client_time: t1,
        server_time: t2,
      });

      const status = syncPlayService.getTimeSyncStatus();
      // Wire law: rtt = t4 − t1 − (t3 − t2) with t3 = t2 ⇒ rtt = 100 ms.
      // θ law (S-syncplay-01, @phlix/syncplay v0.1.9 vendor): offset =
      // server_time − client_time − rtt/2 = 40 − 50 = −10 ms.
      // (Pre-fix `t3 = server_time + latency` halved the term twice; the
      // pre-fix getOffset() divisor additionally crushed it to ~1 ms.)
      expect(status.offset).toBe(-10);
      expect(status.latency).toBe(50);
    } finally {
      jest.useRealTimers();
    }
  });

  it('rejects a negative-rtt sample (clock step) instead of averaging it in', async () => {
    // Same strict-match discipline: the honest sample is built on the REAL
    // outstanding ping (fake-timer determinism), the clock-step vector then
    // moves the wall clock BACKWARD between ping and pong — exactly the
    // t4 < t1 shape SPEC §5 refuses.
    jest.useFakeTimers();
    try {
      syncPlayService.connect('member-123');
      await pump();
      MockWebSocket.simulateOpen();

      const openPing = findSentMessage('syncplay_time_ping');
      expect(typeof openPing?.client_time).toBe('number');
      const t1 = openPing!.client_time as number;

      jest.advanceTimersByTime(100);
      MockWebSocket.simulateMessage({
        type: 'syncplay_time_pong',
        client_time: t1,
        server_time: t1 + 40,
      });
      const before = syncPlayService.getTimeSyncStatus().offset;
      expect(before).toBe(-10); // θ law: 40 − rtt/2 (see the S-syncplay-01 test above)

      // One honest sample first (above); now a step-back under a live ping.
      jest.advanceTimersByTime(2000); // clear the 1 s single-flight window
      syncPlayService.requestTimeSync();
      const pings = MockWebSocket.instance?.send.mock.calls
        .map((call) => JSON.parse(call[0] as string) as Record<string, unknown>)
        .filter((msg) => msg.type === 'syncplay_time_ping');
      const second = pings![pings!.length - 1];
      expect(typeof second.client_time).toBe('number');
      const t1b = second.client_time as number;

      jest.setSystemTime(t1b - 1000); // wall clock steps backward under the ping
      MockWebSocket.simulateMessage({
        type: 'syncplay_time_pong',
        client_time: t1b,
        server_time: t1b,
      });

      // rtt = t4 − t1 − (t3 − t2) = −1000 ⇒ SPEC §5 rejection, offset unmoved.
      expect(syncPlayService.getTimeSyncStatus().offset).toBe(before);
    } finally {
      jest.useRealTimers();
    }
  });

  it('resets the clock domain on every (re)open — SPEC §10.1', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    // S-mobile-once-34: the pong must carry the real outstanding client_time
    // (strict match) — an offset of ≈ −60 ms still proves the domain is DIRTY.
    const ping = findSentMessage('syncplay_time_ping');
    expect(typeof ping?.client_time).toBe('number');
    const t1 = ping!.client_time as number;

    MockWebSocket.simulateMessage({
      type: 'syncplay_time_pong',
      client_time: t1,
      server_time: t1 - 60,
    });
    const dirtyOffset = syncPlayService.getTimeSyncStatus().offset;
    expect(dirtyOffset).not.toBe(0);

    // Second connection (auto-reconnect path): the ping on open must start
    // from a FRESH domain — a stale offset surviving from the dead socket
    // would skew the new one immediately. The per-dial machine rebuild carries
    // that reset; the re-open timeSync.reset() covers plain re-dials.
    MockWebSocket.simulateClose();
    syncPlayService.disconnect();
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    expect(syncPlayService.getTimeSyncStatus().offset).toBe(0);
    expect(syncPlayService.getTimeSyncStatus().offset).not.toBe(dirtyOffset);
  });

  it('should return synchronized time close to Date.now() when no samples', async () => {
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const before = Date.now();
    const syncTime = syncPlayService.getSynchronizedTime();
    const after = Date.now();

    // Without samples, offset is 0 so syncTime ≈ Date.now()
    expect(syncTime).toBeGreaterThanOrEqual(before);
    expect(syncTime).toBeLessThanOrEqual(after);
  });
});

// ---------------------------------------------------------------------------
// Membership continuity — review mobile__asphp C1/C3/C4 + M9/M10 law-pins
// ---------------------------------------------------------------------------

describe('SyncPlayService - Membership continuity (C1/C3/C4/M9/M10)', () => {
  const GROUP = {
    id: 'sp_room1',
    name: 'Party',
    members: [],
    currentMediaId: null,
    playbackState: 'playing' as const,
    playbackPosition: 5,
    hostId: 'other-1',
    hasPassword: true,
  };
  const GATE_DIGEST = createHash('sha256').update('gate-pass', 'utf8').digest('hex');

  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
    MockWebSocket.reset();
    syncPlayService.disconnect();
  });

  it('C1: the post-open join carries the gate digest handed to connectWithRoom', async () => {
    setupMocks({}, { currentGroup: null });
    syncPlayService.connectWithRoom('sp_room1', 'sess-1', GATE_DIGEST);
    await pump();
    MockWebSocket.simulateOpen();

    const join = findSentMessage('syncplay_group_join');
    expect(join).toBeDefined();
    expect(join?.password_hash).toBe(GATE_DIGEST);
  });

  it('C1: auto-rejoin replays the cached digest — a gated room stays joined', async () => {
    setupMocks({}, { currentGroup: GROUP });
    syncPlayService.connectWithRoom('sp_room1', 'sess-1', GATE_DIGEST);
    await pump();
    MockWebSocket.simulateOpen();

    // Drop and let the ladder redial + open: handleOpen's rejoin arm must
    // ride the cached digest, not send a bare join (the C1 defect).
    jest.useFakeTimers();
    MockWebSocket.simulateClose();
    jest.advanceTimersByTime(1000);
    await pump();
    jest.useRealTimers();
    MockWebSocket.simulateOpen();

    const joins = MockWebSocket.instance?.send.mock.calls
      .map((call) => JSON.parse(call[0] as string) as Record<string, unknown>)
      .filter((msg) => msg.type === 'syncplay_group_join');
    expect(joins).toHaveLength(1); // fresh socket — its own send log
    expect(joins?.[0].password_hash).toBe(GATE_DIGEST);
  });

  it('C1 tail: invalid_password during the auto-rejoin wipes the stale group', async () => {
    const setCurrentGroup = jest.fn();
    const setIsHost = jest.fn();
    setupMocks({}, { currentGroup: GROUP, setCurrentGroup, setIsHost });
    syncPlayService.connectWithRoom('sp_room1', 'sess-1', GATE_DIGEST);
    await pump();
    MockWebSocket.simulateOpen();

    // Rejoin arm: drop → redial → open → awaitingAutoRejoin = true.
    jest.useFakeTimers();
    MockWebSocket.simulateClose();
    jest.advanceTimersByTime(1000);
    await pump();
    jest.useRealTimers();
    MockWebSocket.simulateOpen();

    MockWebSocket.simulateMessage({
      type: 'syncplay_error',
      error_code: 'syncplay.invalid_password',
      message: 'Invalid group password',
    });

    // The UI must stop presenting a party this phone is no longer in, and
    // the refused digest must not be retried forever.
    expect(setCurrentGroup).toHaveBeenCalledWith(null);
    expect(setIsHost).toHaveBeenCalledWith(false);
  });

  it('C1 hygiene: leaveGroup drops the cached gate', async () => {
    setupMocks({}, { currentGroup: GROUP });
    syncPlayService.connectWithRoom('sp_room1', 'sess-1', GATE_DIGEST);
    await pump();
    MockWebSocket.simulateOpen();

    syncPlayService.leaveGroup();
    MockWebSocket.instance?.send.mockClear();

    // A subsequent rejoin attempt (same process) must go bare again — the
    // user opted out; sneaking the old key back would re-add them.
    syncPlayService.joinGroup('sp_room1');
    const join = findSentMessage('syncplay_group_join');
    expect(join).toBeDefined();
    expect(join).not.toHaveProperty('password_hash');
  });

  it('C3: noteLocalPosition reports wire-ms, throttled to one frame per 2 s', async () => {
    jest.useFakeTimers();
    try {
      setupMocks({}, { currentGroup: GROUP });
      syncPlayService.connect('member-123');
      await pump(); // socket constructs on the vault microtask chain
      MockWebSocket.simulateOpen();

      const syncFrames = () =>
        MockWebSocket.instance?.send.mock.calls
          .map((call) => JSON.parse(call[0] as string) as Record<string, unknown>)
          .filter((msg) => msg.type === 'syncplay_playback_sync').length ?? 0;

      syncPlayService.noteLocalPosition(10_000);
      expect(syncFrames()).toBe(1);

      // Throttle: rapid progress ticks inside the window send nothing more.
      syncPlayService.noteLocalPosition(10_500);
      syncPlayService.noteLocalPosition(11_000);
      expect(syncFrames()).toBe(1);

      jest.advanceTimersByTime(2001);
      syncPlayService.noteLocalPosition(13_000);
      expect(syncFrames()).toBe(2);

      syncPlayService.disconnect();
    } finally {
      jest.useRealTimers();
    }
  });

  it('C3 gate: no group, no socket → noteLocalPosition is silent', () => {
    setupMocks(); // currentGroup null
    expect(() => syncPlayService.noteLocalPosition(5_000)).not.toThrow();
    expect(MockWebSocket.builds).toBe(0);
  });

  it('data-035: movement gate — unchanged position since last send emits nothing, a real move leaves immediately', async () => {
    jest.useFakeTimers();
    try {
      setupMocks({}, { currentGroup: GROUP });
      syncPlayService.connect('member-123');
      await pump();
      MockWebSocket.simulateOpen();

      const syncFrames = () =>
        MockWebSocket.instance?.send.mock.calls
          .map((call) => JSON.parse(call[0] as string) as Record<string, unknown>)
          .filter((msg) => msg.type === 'syncplay_playback_sync').length ?? 0;

      syncPlayService.noteLocalPosition(10_000);
      expect(syncFrames()).toBe(1);

      // Paused viewer: every window tick carries the SAME position — the doc
      // law now holds, nothing reaches the wire (pre-fix the time-throttle
      // alone let a frame escape every 2 s while parked).
      jest.advanceTimersByTime(2001);
      syncPlayService.noteLocalPosition(10_000);
      jest.advanceTimersByTime(2001);
      syncPlayService.noteLocalPosition(10_000);
      expect(syncFrames()).toBe(1);

      // A skipped note must NOT stamp the throttle: the first real move
      // leaves on the very next call, not one window later.
      syncPlayService.noteLocalPosition(10_050);
      expect(syncFrames()).toBe(2);

      // disconnect() clears the baseline: a redialed member re-anchors with
      // the group even at the position the old socket last carried (a fresh
      // socket starts its own send log, so the expected frame is #1 there).
      syncPlayService.disconnect();
      syncPlayService.connect('member-123');
      await pump();
      MockWebSocket.simulateOpen();
      syncPlayService.noteLocalPosition(10_050);
      expect(syncFrames()).toBe(1);

      // Socket-CLOSE arm (review S-data-18 r1): the auto-reconnect path
      // (handleClose → scheduleReconnect → open — a network switch, a
      // killZombieSocket, a background/foreground re-dial) is the OTHER
      // socket-death route, and the server's onConnectionClose →
      // removeMember forgets this member's position there too. The
      // movement-gate baseline must therefore be cleared by handleClose as
      // well: after the re-dial, the first same-position note must EMIT
      // (red without `lastSentPositionMs = null` in handleClose()).
      const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.5);
      try {
        MockWebSocket.simulateClose(); // dies on its own — no disconnect()
        jest.advanceTimersByTime(750); // attempt-1 ceiling 1000 · ¾ (ladder law)
        await pump();
        expect(MockWebSocket.builds).toBe(3); // the auto-redial constructed a fresh socket
        MockWebSocket.simulateOpen();

        // Past the 2 s throttle window so the movement gate — not the
        // time-throttle — is what the assertion exercises.
        jest.advanceTimersByTime(2001);
        syncPlayService.noteLocalPosition(10_050);
        expect(syncFrames()).toBe(1); // same position, yet it re-anchors on the new socket
      } finally {
        randomSpy.mockRestore();
      }

      syncPlayService.disconnect();
    } finally {
      jest.useRealTimers();
    }
  });

  it('data-035 gate: direct reportPosition advances the baseline (next same-position note is silent)', async () => {
    jest.useFakeTimers();
    try {
      setupMocks({}, { currentGroup: GROUP });
      syncPlayService.connect('member-123');
      await pump();
      MockWebSocket.simulateOpen();

      const syncFrames = () =>
        MockWebSocket.instance?.send.mock.calls
          .map((call) => JSON.parse(call[0] as string) as Record<string, unknown>)
          .filter((msg) => msg.type === 'syncplay_playback_sync').length ?? 0;

      syncPlayService.reportPosition(20_000);
      expect(syncFrames()).toBe(1);

      jest.advanceTimersByTime(2001);
      // The gate compares against the last SEND (reportPosition is a send),
      // not the last note — a direct frame counts as "already told them".
      syncPlayService.noteLocalPosition(20_000);
      expect(syncFrames()).toBe(1);

      jest.advanceTimersByTime(2001);
      syncPlayService.noteLocalPosition(20_500);
      expect(syncFrames()).toBe(2);

      syncPlayService.disconnect();
    } finally {
      jest.useRealTimers();
    }
  });

  it('C4: off(event, handler) is identity-guarded — a stale unmount cannot evict the successor', async () => {
    setupMocks();
    const stale = jest.fn();
    const current = jest.fn();
    syncPlayService.on('onConnectionStateChange', stale as any);
    syncPlayService.on('onConnectionStateChange', current as any);

    // The OLD screen unmounts late and removes ITS handler only.
    syncPlayService.off('onConnectionStateChange', stale as any);

    syncPlayService.connect('member-123');
    await pump();

    expect(current).toHaveBeenCalledWith('connecting');
    expect(stale).not.toHaveBeenCalled();

    syncPlayService.off('onConnectionStateChange');
  });

  it('data-034: a colliding on() is loud, a same-handler re-register is quiet (single-occupancy law)', async () => {
    setupMocks();
    syncPlayService.off('onConnectionStateChange'); // cold slot regardless of order
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const stale = jest.fn();
      const current = jest.fn();

      syncPlayService.on('onConnectionStateChange', stale as any);
      expect(warnSpy).not.toHaveBeenCalled();

      // Second, DIFFERENT handler on the same slot: successor still wins
      // (the C4 identity-guard law), but the theft is no longer silent.
      syncPlayService.on('onConnectionStateChange', current as any);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0][0]).toContain('onConnectionStateChange');

      // Re-registering the SAME function is a harmless no-op rewrite.
      syncPlayService.on('onConnectionStateChange', current as any);
      expect(warnSpy).toHaveBeenCalledTimes(1);

      syncPlayService.connect('member-123');
      await pump();
      expect(current).toHaveBeenCalledWith('connecting');
      expect(stale).not.toHaveBeenCalled();
    } finally {
      syncPlayService.off('onConnectionStateChange');
      warnSpy.mockRestore();
    }
  });

  it('M9: connection-state rail mirrors into the store', async () => {
    const setIsConnected = jest.fn();
    const setIsConnecting = jest.fn();
    setupMocks({}, { setIsConnected, setIsConnecting });

    syncPlayService.connect('member-123');
    await pump();
    expect(setIsConnecting).toHaveBeenLastCalledWith(true);
    expect(setIsConnected).toHaveBeenLastCalledWith(false);

    MockWebSocket.simulateOpen();
    expect(setIsConnected).toHaveBeenLastCalledWith(true);
    expect(setIsConnecting).toHaveBeenLastCalledWith(false);

    syncPlayService.disconnect();
    expect(setIsConnected).toHaveBeenLastCalledWith(false);
  });

  it('M9: the pong mirrors time-sync status into the store', async () => {
    const setTimeSyncStatus = jest.fn();
    setupMocks({}, { setTimeSyncStatus });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    // S-mobile-once-34: strict-pong law — the library only honours a pong
    // against the OUTSTANDING ping (client_time equality). The open-handshake
    // ping is in flight; answer it with its own stamp.
    const ping = findSentMessage('syncplay_time_ping') as { client_time: number };
    MockWebSocket.simulateMessage({
      type: 'syncplay_time_pong',
      client_time: ping.client_time,
      server_time: Date.now() - 60,
    });

    expect(setTimeSyncStatus).toHaveBeenCalledWith(
      expect.objectContaining({ offset: expect.any(Number), latency: expect.any(Number) })
    );
  });

  it('M10 watchdog: an unanswered ping kills the zombie socket and re-dials', async () => {
    jest.useFakeTimers();
    try {
      setupMocks();
      syncPlayService.connect('member-123');
      await pump();
      MockWebSocket.simulateOpen();
      expect(MockWebSocket.builds).toBe(1);

      // 30 s later the interval pings; NO pong ever arrives. The following
      // tick finds the pending ping older than the 10 s window and declares
      // the (readyState-OPEN) socket dead instead of trusting it.
      jest.advanceTimersByTime(30_000); // tick 1: pings (pong answered by nobody)
      jest.advanceTimersByTime(30_000); // tick 2: stale pending → zombie kill
      await pump();
      expect(MockWebSocket.builds).toBe(2); // ladder re-dialed

      // And the next pong-healthy connection behaves: keep answering and no
      // further dials happen.
      MockWebSocket.simulateOpen();
      const afterOpen = MockWebSocket.builds;
      for (let i = 0; i < 4; i += 1) {
        jest.advanceTimersByTime(30_000);
        MockWebSocket.simulateMessage({
          type: 'syncplay_time_pong',
          client_time: Date.now(),
          server_time: Date.now(),
        });
      }
      expect(MockWebSocket.builds).toBe(afterOpen);
    } finally {
      jest.useRealTimers();
      syncPlayService.disconnect();
    }
  });

  // S-mobile-once-34 fix1 (review S-mobile-once-34-r1 MAJOR-2): M10 above pins the FIRE
  // side of the pong watchdog (unanswered pong → zombie kill). These two pin the DISARM
  // side: an ANSWERED pong clears the pending stamp (bridgeSync / bridgeSyncDegraded in
  // SyncPlayService.ts) so the 10 s stale window never opens on a healthy connection.
  // Without the clear, the first tick after an answered pong would kill the live socket
  // and re-dial — a mutation that previously survived the whole suite.
  it('M10 disarm: an answered pong keeps the healthy socket alive across later 30 s ticks', async () => {
    jest.useFakeTimers();
    try {
      setupMocks();
      syncPlayService.connect('member-123');
      await pump();
      MockWebSocket.simulateOpen();
      expect(MockWebSocket.builds).toBe(1);

      // The open ping is answered; client_time omitted — the auto-match arm against the
      // single outstanding ping (strict-match law, S-mobile-once-34).
      expect(findSentMessage('syncplay_time_ping')).toBeDefined();
      MockWebSocket.simulateMessage({
        type: 'syncplay_time_pong',
        server_time: Date.now(),
      });
      await pump();

      // Several intervals on: every tick pings, every pong is answered within the same
      // fake millisecond — the watchdog must never see a stale unanswered stamp.
      for (let i = 0; i < 3; i += 1) {
        jest.advanceTimersByTime(30_000);
        MockWebSocket.simulateMessage({
          type: 'syncplay_time_pong',
          server_time: Date.now(),
        });
        await pump();
      }

      expect(MockWebSocket.builds).toBe(1); // no zombie kill, no re-dial
      expect(MockWebSocket.instance?.close).not.toHaveBeenCalled(); // socket never killed
    } finally {
      jest.useRealTimers();
      syncPlayService.disconnect();
    }
  });

  it('M10 disarm (degraded): a rejected-but-answered pong also clears the stamp', async () => {
    jest.useFakeTimers();
    try {
      setupMocks();
      syncPlayService.connect('member-123');
      await pump();
      MockWebSocket.simulateOpen();
      expect(MockWebSocket.builds).toBe(1);

      // The open ping is answered immediately (same law as the test above).
      expect(findSentMessage('syncplay_time_ping')).toBeDefined();
      MockWebSocket.simulateMessage({ type: 'syncplay_time_pong' });
      await pump();

      // Pongs WITHOUT server_time: the library matches the outstanding ping then
      // REJECTS the sample (onSyncDegraded) — a noisy-but-alive round trip still
      // disarms the watchdog (only a deaf socket is a kill candidate).
      for (let i = 0; i < 3; i += 1) {
        jest.advanceTimersByTime(30_000);
        MockWebSocket.simulateMessage({
          type: 'syncplay_time_pong',
        });
        await pump();
      }

      expect(MockWebSocket.builds).toBe(1);
      expect(MockWebSocket.instance?.close).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
      syncPlayService.disconnect();
    }
  });

  it('M10 AppState pair: background closes on our terms; foreground re-dials an intended group', async () => {
    setupMocks({}, { currentGroup: GROUP });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();
    expect(MockWebSocket.builds).toBe(1);

    syncPlayService.handleAppBackground();
    expect(MockWebSocket.instance?.close).toHaveBeenCalled();
    expect(MockWebSocket.builds).toBe(1); // no ladder armed by our own close

    // Back in the foreground while still intending to watch together:
    // immediate fast re-dial (not a 5 s crawl).
    syncPlayService.handleAppForeground();
    await pump();
    expect(MockWebSocket.builds).toBe(2);

    syncPlayService.disconnect();
  });

  // MW-010 (review mobile__crossfe #5 + mobile__exploiter #4): the stated
  // background law at SyncPlayService.ts:737-741 is "stop all timers and
  // close the socket on OUR terms". Closing is real, but the dial leg is
  // ASYNC (endpoint resolve reads the token vault); with no generation bump
  // in handleAppBackground, backgrounding mid-dial let the pending leg pass
  // its `generation !== this.connectionGeneration` check (openSocket :859)
  // and CONSTRUCT the WebSocket — with the 30 s ping interval on its heels —
  // while the app sits in background. The bump makes the superseded leg
  // provably drop instead.
  it('MW-010: backgrounding mid-dial bumps the generation — the pending socket never materialises', async () => {
    setupMocks({}, { currentGroup: GROUP });
    syncPlayService.connect('member-123'); // 'connecting'; openSocket is awaiting the vault leg
    syncPlayService.handleAppBackground(); // must supersede the in-flight dial
    await pump();

    expect(MockWebSocket.builds).toBe(0); // no zombie socket behind the background guard

    // The foreground arm still owns recovery: it re-dials from scratch.
    syncPlayService.handleAppForeground();
    await pump();
    expect(MockWebSocket.builds).toBe(1);

    syncPlayService.disconnect();
  });
});

// ── MW-125 (review mobile__crossfe #2): queue/chat rails + loud refusal ───────
// The server really broadcasts `syncplay_playback_queue` (SyncPlayManager
// :1296-era queue fan-out) and `syncplay_chat` (:1347-era chat fan-out); the
// old switch had no arm for either, and its `default:` broke SILENTLY — every
// unhandled frame evaporated without a log line. These tests pin the two new
// typed rails and the refusal law: known-but-not-rendered (`syncplay_typing`,
// a per-keystroke signal no mobile surface shows) gets its own documented
// arm; anything else is dropped LOUD with its type named.
describe('SyncPlayService - MW-125 queue/chat rails and the loud default arm', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
    MockWebSocket.reset();
    syncPlayService.disconnect();
  });

  it('parses syncplay_playback_queue into typed entries, writes the store rail, emits onQueueUpdate', async () => {
    const setPlaybackQueue = jest.fn();
    setupMocks({}, { setPlaybackQueue });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const queueUpdate = jest.fn();
    syncPlayService.on('onQueueUpdate', queueUpdate as any);

    // S-mobile-once-34: the queue broadcast is group-gated at the library
    // (a snapshot for a room you are not in is costume data) — land the
    // group_state first, as the server always does on the wire.
    seedGroup();

    // Wire truth (phlix-server Messages::playbackQueue): {group_id, queue:
    // [{media_id, media_info?}]}. The trailing 7 is a hostile entry — the
    // boundary parser drops it, the two good ones survive typed.
    MockWebSocket.simulateMessage({
      type: 'syncplay_playback_queue',
      group_id: 'sp_room1',
      queue: [
        { media_id: 'm1', media_info: { name: 'Movie One' } },
        { media_id: 'm2' },
        7,
      ],
    });

    expect(queueUpdate).toHaveBeenCalledTimes(1);
    expect(queueUpdate.mock.calls[0][0]).toEqual([
      { mediaId: 'm1', name: 'Movie One' },
      { mediaId: 'm2', name: null },
    ]);
    // Store rail: the same entries reach setPlaybackQueue (single writer).
    expect(setPlaybackQueue).toHaveBeenCalledWith([
      { mediaId: 'm1', name: 'Movie One' },
      { mediaId: 'm2', name: null },
    ]);

    syncPlayService.off('onQueueUpdate');
    syncPlayService.disconnect();
  });

  it('drops a queue frame whose queue field is not an array — loudly, no partial write', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const setPlaybackQueue = jest.fn();
    setupMocks({}, { setPlaybackQueue });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const queueUpdate = jest.fn();
    syncPlayService.on('onQueueUpdate', queueUpdate as any);
    MockWebSocket.simulateMessage({
      type: 'syncplay_playback_queue',
      group_id: 'sp_room1',
      queue: { not: 'an array' },
    });

    expect(setPlaybackQueue).not.toHaveBeenCalled();
    expect(queueUpdate).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('playback_queue'));

    errorSpy.mockRestore();
    syncPlayService.off('onQueueUpdate');
    syncPlayService.disconnect();
  });

  it('emits onChatMessage with the parsed member id and text; malformed chats drop loudly', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    const chat = jest.fn();
    syncPlayService.on('onChatMessage', chat as any);

    // Wire truth (phlix-server Messages::chatMessage): top-level member_id + message.
    MockWebSocket.simulateMessage({
      type: 'syncplay_chat',
      group_id: 'sp_room1',
      member_id: 'user-1',
      message: 'hello everyone',
    });
    expect(chat).toHaveBeenCalledWith({ memberId: 'user-1', message: 'hello everyone' });

    // A chat without text (or sender) is malformed — dropped, logged, NO event.
    MockWebSocket.simulateMessage({ type: 'syncplay_chat', group_id: 'sp_room1', member_id: 'user-1' });
    expect(chat).toHaveBeenCalledTimes(1);

    chat.mockClear();
    syncPlayService.off('onChatMessage');
    warnSpy.mockRestore();
    syncPlayService.disconnect();
  });

  // S-mobile-once-35 FLIPS the MW-125 "refused by name" test: the arm is no
  // longer a documented refusal — the composer's typing rail is a real mobile
  // surface. What the flip KEEPS is the second half of the old law: a
  // per-keystroke signal must still never produce warn/log spam, and the fan-
  // out-excludes-sender guard means only OTHER members' edges reach the rail.
  it('syncplay_typing lands on the store typing rail (edge add), no warn spam', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const setMemberTyping = jest.fn();
    setupMocks({}, { setMemberTyping });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    // Library membership guard: typing for a room you are not in is costume
    // data — land the group_state first, as the server always does.
    seedGroup();

    MockWebSocket.simulateMessage({
      type: 'syncplay_typing',
      group_id: 'sp_abc123',
      member_id: 'user-9',
      is_typing: true,
    });
    expect(setMemberTyping).toHaveBeenCalledWith('user-9', true);
    setMemberTyping.mockClear();

    MockWebSocket.simulateMessage({
      type: 'syncplay_typing',
      group_id: 'sp_abc123',
      member_id: 'user-9',
      is_typing: false,
    });
    expect(setMemberTyping).toHaveBeenCalledWith('user-9', false);

    // The half of the old law that survives the flip: silence is BY DESIGN,
    // not the old silent break — the arm handled everything without noise.
    expect(warnSpy).not.toHaveBeenCalled();

    warnSpy.mockRestore();
    syncPlayService.disconnect();
  });

  it('a self-edge typing frame never paints my own rail (client-side belt)', async () => {
    const setMemberTyping = jest.fn();
    setupMocks({}, { setMemberTyping });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();
    // seedGroup stamps this.yourId = 'user-2' (bridgeState) — the belt below
    // the service arm must swallow an inbound edge carrying MY user id.
    seedGroup();

    MockWebSocket.simulateMessage({
      type: 'syncplay_typing',
      group_id: 'sp_abc123',
      member_id: 'user-2',
      is_typing: true,
    });
    expect(setMemberTyping).not.toHaveBeenCalled();

    syncPlayService.disconnect();
  });

  it('a departure clears that typer off the typing rail (S-mobile-once-35 fix1 — consumer expiry floor)', async () => {
    // SPEC §4.3: typing has NO protocol-level cleanup floor — the server
    // relays edges statelessly and a member who crashes mid-keystroke never
    // sends their false. The consumer MUST clear on departure; the roster-diff
    // emit (H3 law) is where that edge exists, so the leave arm carries the
    // clear before forwarding the event.
    const setMemberTyping = jest.fn();
    setupMocks({}, { setMemberTyping });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    MockWebSocket.simulateMessage({
      type: 'syncplay_group_state',
      your_id: 'user-2',
      group: {
        group_id: 'sp_abc123',
        group_name: 'Test',
        host_id: 'user-1',
        members: {
          'user-1': { id: 'user-1', name: 'Alice', is_host: true },
          'user-2': { id: 'user-2', name: 'You', is_host: false },
        },
        current_media_id: 'media-1',
        current_media_duration: 5_400_000,
        playback_position: 0,
        playback_state: 'playing',
      },
    });

    MockWebSocket.simulateMessage({
      type: 'syncplay_typing',
      group_id: 'sp_abc123',
      member_id: 'user-1',
      is_typing: true,
    });
    expect(setMemberTyping).toHaveBeenLastCalledWith('user-1', true);
    setMemberTyping.mockClear();

    // Alice vanishes from the next snapshot — the departure signal (H3 law) —
    // and with it her outstanding typing edge must be retracted locally.
    MockWebSocket.simulateMessage({
      type: 'syncplay_group_state',
      your_id: 'user-2',
      group: {
        group_id: 'sp_abc123',
        group_name: 'Test',
        host_id: 'user-2',
        members: {
          'user-2': { id: 'user-2', name: 'You', is_host: true },
        },
        current_media_id: 'media-1',
        current_media_duration: 5_400_000,
        playback_position: 0,
        playback_state: 'playing',
      },
    });
    expect(setMemberTyping).toHaveBeenCalledWith('user-1', false);

    syncPlayService.disconnect();
  });

  it('an unknown frame type is dropped LOUD with its name (the default arm no longer breaks silently)', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    MockWebSocket.simulateMessage({ type: 'syncplay_mystery_frame', foo: 1 });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('syncplay_mystery_frame'));

    warnSpy.mockRestore();
    syncPlayService.disconnect();
  });
});

// ---------------------------------------------------------------------------
// S-mobile-once-35 — chat + typing SEND paths (outbound wire-shape law).
// The receive rails shipped with MW-125-era code; this closes the other half
// of phlix-mobile-once-035: outbound MSG.CHAT / MSG.TYPING frames asserted at
// the socket, the egress-truth return law (phlix-mobile-data-021 family), the
// no-local-append self-echo law, and the cold-cache typing design.
// ---------------------------------------------------------------------------

describe('SyncPlayService - chat + typing send paths (S-mobile-once-35)', () => {
  const chatGroup = {
    id: 'sp_abc123',
    name: 'Test',
    members: [{ id: 'user-2', name: 'You', isHost: false }],
    currentMediaId: null,
    playbackState: 'playing' as const,
    playbackPosition: 0,
    hostId: 'user-1',
    hasPassword: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    MockWebSocket.reset();
    setupMocks();
    syncPlayService.disconnect();
  });

  it('sendChat frames syncplay_chat with the exact wire shape and returns egress truth', async () => {
    setupMocks({}, { currentGroup: chatGroup });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();

    expect(syncPlayService.sendChat('hello there')).toBe(true);

    // The library owns the envelope (type/protocol_version/timestamp); the
    // mobile payload must match the server parser verbatim (phlix-server
    // Messages::chatMessage: group_id + member_id + message, top level).
    const frame = findSentMessage('syncplay_chat');
    expect(frame).toEqual({
      type: 'syncplay_chat',
      protocol_version: expect.any(Number),
      timestamp: expect.any(Number),
      group_id: 'sp_abc123',
      member_id: 'member-123',
      message: 'hello there',
    });
  });

  it('sendChat success appends NOTHING locally — the transcript arrives on the echo rail only', async () => {
    const chatEvents = jest.fn();
    setupMocks({}, { currentGroup: chatGroup });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();
    syncPlayService.on('onChatMessage', chatEvents as any);

    expect(syncPlayService.sendChat('echo law')).toBe(true);
    // Self-echo law (library-documented): the server fans chat back to the
    // SENDER, so the service that just sent must not also render — a local
    // fire here would double every message I send.
    expect(chatEvents).not.toHaveBeenCalled();

    syncPlayService.off('onChatMessage', chatEvents as any);
  });

  it('sendChat outside a group returns false with no frame and no error-rail noise', async () => {
    const onError = jest.fn();
    // store default: currentGroup null.
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();
    syncPlayService.on('onError', onError as any);

    expect(syncPlayService.sendChat('nowhere to say it')).toBe(false);
    expect(findSentMessage('syncplay_chat')).toBeUndefined();
    expect(onError).not.toHaveBeenCalled();

    syncPlayService.off('onError', onError as any);
  });

  it('sendChat on a not-open socket returns false and names the frame on the error rail', async () => {
    const onError = jest.fn();
    setupMocks({}, { currentGroup: chatGroup });
    syncPlayService.on('onError', onError as any);
    syncPlayService.connect('member-123');
    await pump();
    // No simulateOpen: the write sink drops every frame (CONNECTING).

    expect(syncPlayService.sendChat('lost in the wire')).toBe(false);
    expect(onError).toHaveBeenCalledWith(
      'SEND_FAILED',
      expect.stringContaining('syncplay_chat'),
    );

    syncPlayService.off('onError', onError as any);
  });

  it('sendTyping frames syncplay_typing {group_id, member_id, is_typing} and returns egress truth', async () => {
    setupMocks({}, { currentGroup: chatGroup });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();
    // Production shape: the room's group_state populated the library cache
    // through the join path — typing rides it, no synthesis (cold-cache law
    // pinned below).
    seedGroup();

    expect(syncPlayService.sendTyping(true)).toBe(true);

    const frame = findSentMessage('syncplay_typing');
    expect(frame).toEqual({
      type: 'syncplay_typing',
      protocol_version: expect.any(Number),
      timestamp: expect.any(Number),
      group_id: 'sp_abc123',
      member_id: 'member-123',
      is_typing: true,
    });

    expect(syncPlayService.sendTyping(false)).toBe(true);
    // Edge-off frame: the composer emits this on empty-crossing / send / close.
    const offFrame = MockWebSocket.instance!.send.mock.calls
      .map((call) => JSON.parse(call[0] as string) as Record<string, unknown>)
      .filter((msg) => msg.type === 'syncplay_typing' && msg.is_typing === false);
    expect(offFrame).toHaveLength(1);
  });

  it('sendTyping outside a group returns false with no frame, silently', async () => {
    const onError = jest.fn();
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();
    syncPlayService.on('onError', onError as any);

    expect(syncPlayService.sendTyping(true)).toBe(false);
    expect(findSentMessage('syncplay_typing')).toBeUndefined();
    expect(onError).not.toHaveBeenCalled();

    syncPlayService.off('onError', onError as any);
  });

  it('sendTyping with a cold library cache says false WITHOUT synthesizing (no-prime design law)', async () => {
    setupMocks({}, { currentGroup: chatGroup });
    syncPlayService.connect('member-123');
    await pump();
    MockWebSocket.simulateOpen();
    // Group in the STORE but no group_state has landed (mid-party reconnect
    // window): unlike chat (primed by transport), typing deliberately does not
    // synthesize — an edge drops silently and self-heals on the next edge.
    expect(syncPlayService.sendTyping(true)).toBe(false);
    expect(findSentMessage('syncplay_typing')).toBeUndefined();
    expect(findSentMessage('syncplay_group_state')).toBeUndefined();
  });
});
