/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/syncplay/HubRelayConsumer.test.ts
/**
 * S298 — hub-relay pending-command consumer (mobile half): app-level wiring.
 *
 * `startHubRelayConsumer` is the "open-whenever" boot: with hub auth present it
 * opens the `:8804` relay socket (fake WebSocket swapped into the global) and
 * routes delivered `pending_command` frames into the player via the injected
 * `navigateToPlayer` — the load-a-new-title path. The token mint itself is
 * mocked here (covered by RelayTokenProvider.test.ts).
 */
import {
  startHubRelayConsumer,
  stopHubRelayConsumer,
} from '../../syncplay/HubRelayConsumer';
import { useHubStore } from '../../store/hubStore';
import { useSyncplayStore } from '../../store/syncplayStore';
import { getHubRelaySocket } from '../../syncplay/hubRelay';
import type { HubSession } from '../../hub/HubAuthService';

jest.mock('../../hub/RelayTokenProvider', () => ({
  createHubRelayTokenProvider: () => () => 'relay-token-1',
}));

// ── fake WebSocket swapped into the global ────────────────────────────────────

class FakeWebSocket {
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  readonly url: string;
  readonly protocols: string[] | null;
  readyState = FakeWebSocket.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((event?: unknown) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;

  constructor(url: string, protocols?: string | string[] | null) {
    this.url = url;
    this.protocols = protocols ? (Array.isArray(protocols) ? protocols : [protocols]) : null;
    FakeWebSocket.instances.push(this);
  }

  send(_data: string): void {}

  close(): void {
    this.closed = true;
    this.readyState = FakeWebSocket.CLOSED;
  }

  deliver(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

const realWebSocket = globalThis.WebSocket;

const SESSION: HubSession = {
  accessToken: 'hub-session-jwt',
  refreshToken: 'refresh-jwt',
  expiresAt: 4_000_000_000,
  userId: 'user-1',
};

const HUB_STATE = {
  hubUrl: 'http://127.0.0.1:8800',
  session: SESSION,
  activeServerId: 'srv-1',
};

// NOTE: these are the WIRE keys (`server_id`, `media_id`, `issued_at`) — the
// hub's `PendingCommandDispatcher` frame shape, NOT the client-side camelCase
// `PendingPlayMediaCommand` (the parse boundary converts). Default issued_at
// is seconds-fresh: the M-MOBILE-55 replay window drops stale stamps at the
// parse, so a hardcoded epoch here would silently un-route every test.
const hubCommand = (over: Partial<{ media_id: string; title: string; issued_at: number }> = {}) => ({
  type: 'pending_command' as const,
  command: 'play_media' as const,
  server_id: 'srv-1',
  media_id: 'media-9',
  title: 'Inception',
  issued_at: Math.floor(Date.now() / 1000),
  source: 'alexa',
  ...over,
});

const socket = (): FakeWebSocket => FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;

beforeEach(() => {
  FakeWebSocket.instances = [];
  globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;
  useHubStore.setState({
    hubUrl: null,
    session: null,
    servers: [],
    activeServerId: null,
    connectionMode: 'direct',
    effectiveServerUrl: '',
  });
  useSyncplayStore.setState({ pendingPlayMedia: null, currentGroup: null });
});

afterEach(() => {
  stopHubRelayConsumer();
  globalThis.WebSocket = realWebSocket;
});

describe('startHubRelayConsumer — socket lifecycle', () => {
  it('opens the relay socket with the :8804 /syncplay/{server_id} URL and bearer subprotocol when hub auth exists', () => {
    useHubStore.setState(HUB_STATE);
    const navigateToPlayer = jest.fn();
    startHubRelayConsumer({ navigateToPlayer });

    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(socket().url).toBe('ws://127.0.0.1:8804/syncplay/srv-1');
    // S237/S355 carrier: token in the SUBPROTOCOL, never the query string.
    expect(socket().url).not.toContain('token');
    expect(socket().protocols).toEqual(['bearer', 'relay-token-1']);
  });

  it('keeps the socket closed when there is no hub auth', () => {
    startHubRelayConsumer({ navigateToPlayer: jest.fn() });
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(getHubRelaySocket()).toBeNull();
  });

  it('opens the socket when hub auth arrives after boot', () => {
    startHubRelayConsumer({ navigateToPlayer: jest.fn() });
    expect(FakeWebSocket.instances).toHaveLength(0);

    useHubStore.setState(HUB_STATE);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(socket().url).toBe('ws://127.0.0.1:8804/syncplay/srv-1');
  });

  it('closes the socket when the hub session is signed out', () => {
    useHubStore.setState(HUB_STATE);
    startHubRelayConsumer({ navigateToPlayer: jest.fn() });
    expect(FakeWebSocket.instances).toHaveLength(1);

    useHubStore.setState({ session: null });
    expect(socket().closed).toBe(true);
    expect(getHubRelaySocket()).toBeNull();
  });

  it('re-binds to the new server when the active server switches', () => {
    useHubStore.setState(HUB_STATE);
    startHubRelayConsumer({ navigateToPlayer: jest.fn() });
    const first = socket();

    useHubStore.setState({ activeServerId: 'srv-2' });
    expect(first.closed).toBe(true);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(socket().url).toBe('ws://127.0.0.1:8804/syncplay/srv-2');
  });

  it('stopHubRelayConsumer closes the socket and stops further opens', () => {
    useHubStore.setState(HUB_STATE);
    startHubRelayConsumer({ navigateToPlayer: jest.fn() });
    const ws = socket();

    stopHubRelayConsumer();
    expect(ws.closed).toBe(true);
    expect(getHubRelaySocket()).toBeNull();

    // A later hub-store change must not re-open (subscriptions are torn down).
    useHubStore.setState({ activeServerId: 'srv-3' });
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});

describe('startHubRelayConsumer — command router (load-a-new-title path)', () => {
  it('routes a delivered frame into the player and consumes the store slot', () => {
    useHubStore.setState(HUB_STATE);
    const navigateToPlayer = jest.fn();
    startHubRelayConsumer({ navigateToPlayer });

    socket().deliver(hubCommand({ media_id: 'media-9', title: 'Inception' }));
    expect(navigateToPlayer).toHaveBeenCalledTimes(1);
    expect(navigateToPlayer).toHaveBeenCalledWith('media-9');
    // The slot is consumed so a later session update cannot re-trigger the load.
    expect(useSyncplayStore.getState().pendingPlayMedia).toBeNull();
  });

  it('the same frame delivered twice is consumed but routed only once', () => {
    useHubStore.setState(HUB_STATE);
    const navigateToPlayer = jest.fn();
    startHubRelayConsumer({ navigateToPlayer });

    // Shared explicit stamp: the dedupe key is `mediaId@issuedAt`, so both
    // deliveries MUST carry the same second (wall-clock default could tick
    // between the two calls — never rely on it for key equality).
    const stamp = Math.floor(Date.now() / 1000);
    socket().deliver(hubCommand({ media_id: 'media-9', issued_at: stamp }));
    socket().deliver(hubCommand({ media_id: 'media-9', issued_at: stamp }));
    expect(navigateToPlayer).toHaveBeenCalledTimes(1);
    expect(useSyncplayStore.getState().pendingPlayMedia).toBeNull();
  });

  it('a NEW frame (different media id) is routed again', () => {
    useHubStore.setState(HUB_STATE);
    const navigateToPlayer = jest.fn();
    startHubRelayConsumer({ navigateToPlayer });

    socket().deliver(hubCommand({ media_id: 'media-9' }));
    socket().deliver(hubCommand({ media_id: 'media-10', title: 'Dune' }));
    expect(navigateToPlayer).toHaveBeenCalledTimes(2);
    expect(navigateToPlayer.mock.calls.map((c) => c[0])).toEqual(['media-9', 'media-10']);
  });

  it('writes currentMediaId into the live group — the paired caller for the carry-through', () => {
    useHubStore.setState(HUB_STATE);
    useSyncplayStore.getState().setCurrentGroup({
      id: 'sp_abc123',
      name: 'Movie Night',
      members: [],
      currentMediaId: null,
      playbackState: 'paused',
      playbackPosition: 0,
      hostId: 'member-1',
      hasPassword: false,
    });
    startHubRelayConsumer({ navigateToPlayer: jest.fn() });

    socket().deliver(hubCommand({ media_id: 'media-9' }));
    expect(useSyncplayStore.getState().currentGroup?.currentMediaId).toBe('media-9');
  });

  it('routes even with NO group — the primary "Alexa, play X" case has no room', () => {
    useHubStore.setState(HUB_STATE);
    const navigateToPlayer = jest.fn();
    startHubRelayConsumer({ navigateToPlayer });

    socket().deliver(hubCommand({ media_id: 'media-9' }));
    expect(navigateToPlayer).toHaveBeenCalledWith('media-9');
    expect(useSyncplayStore.getState().currentGroup).toBeNull();
  });

  it('does not route non-play_media frames', () => {
    useHubStore.setState(HUB_STATE);
    const navigateToPlayer = jest.fn();
    startHubRelayConsumer({ navigateToPlayer });

    socket().deliver({ type: 'room_state', room: 'x' });
    socket().deliver({ type: 'pending_command', command: 'queue' });
    expect(navigateToPlayer).not.toHaveBeenCalled();
  });

  // S-mdata-028 (finding mobile-data-044): the acceptance leg — a throwing
  // navigateToPlayer (the full app path through the store and the router)
  // must leave the socket OPEN *and* set the user-visible error slot. The
  // route-once dedupe key is spent before the throw, so without the rail the
  // casting user would learn nothing at all.
  it('a throwing navigateToPlayer keeps the socket open and sets the error rail', () => {
    useHubStore.setState(HUB_STATE);
    useSyncplayStore.getState().setError(null);
    try {
      const navigateToPlayer = jest.fn(() => {
        throw new Error('navigation refused');
      });
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        startHubRelayConsumer({ navigateToPlayer });
        expect(() => socket().deliver(hubCommand({ media_id: 'media-doomed' }))).not.toThrow();
        expect(navigateToPlayer).toHaveBeenCalledWith('media-doomed');
        // User-visible rail carries the delivery failure.
        expect(useSyncplayStore.getState().error).toBe(
          'the play command could not be delivered'
        );
        // The socket survived: still the module's live pipe, not closed.
        expect(getHubRelaySocket()).toBe(socket());
        expect(socket().closed).toBe(false);
      } finally {
        errorSpy.mockRestore();
      }
    } finally {
      useSyncplayStore.getState().setError(null);
    }
  });
});
// ── MW-122 (review mobile__crossfe #3): the consumer owns the OS rail ────────
// App.tsx routes AppState change to the :8097 SyncPlay lane; the relay lane's
// lifecycle lives HERE (this module is the app-level wiring seam for the
// consumer — keeping the subscription next to the hub-store subscription makes
// the whole lifecycle testable, which a one-line add to App.tsx's effect
// would not be). The law is the sibling lane's: close-on-background keeping
// the dial intent, re-dial-on-foreground, 'inactive' deliberately NOT a
// teardown trigger.
describe('MW-122 — AppState routing', () => {
  // Imported lazily so the module identity matches what the consumer binds.
  const { AppState } = require('react-native') as typeof import('react-native');
  const hubRelayModule = require('../../syncplay/hubRelay');

  let changeHandler: ((status: string) => void) | null = null;
  let removeSpy: jest.Mock;
  let addSpy: jest.SpyInstance;
  let bgSpy: jest.SpyInstance;
  let fgSpy: jest.SpyInstance;

  beforeEach(() => {
    changeHandler = null;
    removeSpy = jest.fn();
    addSpy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation(((type: string, handler: (status: string) => void) => {
        if (type === 'change') {
          changeHandler = handler;
        }
        return { remove: removeSpy };
      }) as unknown as typeof AppState.addEventListener);
    bgSpy = jest
      .spyOn(hubRelayModule, 'handleHubRelayBackground')
      .mockImplementation(() => undefined);
    fgSpy = jest
      .spyOn(hubRelayModule, 'handleHubRelayForeground')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    addSpy.mockRestore();
    bgSpy.mockRestore();
    fgSpy.mockRestore();
  });

  it('subscribes on start, routes background/active to the relay lane, unsubscribes on stop', () => {
    useHubStore.setState(HUB_STATE);
    startHubRelayConsumer({ navigateToPlayer: jest.fn() });
    expect(addSpy).toHaveBeenCalledWith('change', expect.any(Function));

    changeHandler?.('background');
    expect(bgSpy).toHaveBeenCalledTimes(1);
    expect(fgSpy).not.toHaveBeenCalled();

    changeHandler?.('active');
    expect(fgSpy).toHaveBeenCalledTimes(1);

    // 'inactive' is transient interruption (shade, permission dialog) — the
    // sibling lane's law: NEVER a teardown trigger.
    changeHandler?.('inactive');
    expect(bgSpy).toHaveBeenCalledTimes(1);
    expect(fgSpy).toHaveBeenCalledTimes(1);

    stopHubRelayConsumer();
    expect(removeSpy).toHaveBeenCalledTimes(1);
  });

  it('a stopped consumer no longer reacts to state changes', () => {
    startHubRelayConsumer({ navigateToPlayer: jest.fn() });
    const handler = changeHandler;
    stopHubRelayConsumer();
    handler?.('background');
    handler?.('active');
    expect(bgSpy).not.toHaveBeenCalled();
    expect(fgSpy).not.toHaveBeenCalled();
  });

  it('start is idempotent — a second start does not double-subscribe the OS rail', () => {
    startHubRelayConsumer({ navigateToPlayer: jest.fn() });
    startHubRelayConsumer({ navigateToPlayer: jest.fn() });
    expect(addSpy).toHaveBeenCalledTimes(1);
  });
});
