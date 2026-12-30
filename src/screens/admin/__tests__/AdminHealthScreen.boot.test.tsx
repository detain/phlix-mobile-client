/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/admin/__tests__/AdminHealthScreen.boot.test.tsx
//
// S-mui-015 (finding mobile-ui-017): the health/metrics screen had NO
// behavioral test. It is the operator's diagnostic surface: four cards
// (Relay / Network / Metrics / Relay control) fed by three independent store
// loaders, each with its own error rail, plus enable/disable/ping mutators
// behind a shared busy latch. None of it pinned — not the admin-hat refusal,
// not the skeleton gate, not the formatters the cards print, not the law that
// a ping result paints `Ping ok · …` and a pending one disables every button.
//
// Venue: the ONE shared controlled hook host
// (src/__tests__/harness/hookHost.ts, S-mui-012), DEFAULT canonical
// semantics. No navigation on this screen, so no S-mui-017 spy leg.

import { HookHost, mockHost } from '../../../__tests__/harness/hookHost';

// `mock`-prefixed so the jest.mock factories below may reference it (jest rule).

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) => mockHost.current!.useState(init as never),
    useRef: (init: unknown) => mockHost.current!.useRef(init),
    useCallback: (fn: unknown, deps?: unknown[]) =>
      mockHost.current!.useCallback(fn, deps),
    useMemo: (fn: () => unknown) => fn(),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  ScrollView: 'ScrollView',
  RefreshControl: 'RefreshControl',
  TouchableOpacity: 'TouchableOpacity',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
}));

// ── store doubles (house idiom: selector-applied hook over mutable state) ──
const HEALTH_ERROR_COPY = 'Administrator access is required to view server health.';

interface MockHealthState {
  relayHealth: unknown;
  networkHealth: unknown;
  healthLoading: boolean;
  healthError: string | null;
  loadHealth: jest.Mock;
  relayStatus: unknown;
  relayStatusError: string | null;
  loadRelayStatus: jest.Mock;
  enableRelay: jest.Mock;
  disableRelay: jest.Mock;
  pingRelay: jest.Mock;
  metricsSnapshot: unknown;
  metricsRoutes: unknown[];
  metricsError: string | null;
  loadMetrics: jest.Mock;
}

const mockStore: { current: MockHealthState } = { current: null as never };

jest.mock('../../../stores/useAdminStore', () => ({
  useAdminStore: (selector: (s: MockHealthState) => unknown) =>
    selector(mockStore.current),
}));

const mockAuthState: { current: { user: { is_admin: boolean } | null } } = {
  current: { user: { is_admin: true } },
};
jest.mock('../../../stores/useAuthStore', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector(mockAuthState.current),
}));

jest.mock('../../../components/layout', () => ({
  SafeContainer: () => null,
}));
// The screen imports the ui pair through the barrel.
jest.mock('../../../components/ui', () => ({
  LoadingSpinner: () => null,
  ErrorView: () => null,
  EmptyState: () => null,
}));

import { RefreshControl, ScrollView, TouchableOpacity } from 'react-native';
import AdminHealthScreen from '../AdminHealthScreen';

const SpinnerStub = (
  jest.requireMock('../../../components/ui') as { LoadingSpinner: unknown }
).LoadingSpinner;
const ErrorViewStub = (
  jest.requireMock('../../../components/ui') as { ErrorView: unknown }
).ErrorView;

// ── tree helpers (shared idiom: AdminLogsScreen.boot.test.tsx) ─────────────
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findEls(
  node: unknown,
  pred: (el: El) => boolean,
  acc: El[] = [],
): El[] {
  if (Array.isArray(node)) {
    for (const c of node) findEls(c, pred, acc);
    return acc;
  }
  if (isEl(node)) {
    if (pred(node)) acc.push(node);
    findEls(node.props.children, pred, acc);
  }
  return acc;
}

const collectPieces = (node: unknown, acc: string[] = []): string[] => {
  if (typeof node === 'string' || typeof node === 'number') {
    acc.push(String(node));
  } else if (Array.isArray(node)) {
    for (const child of node) collectPieces(child, acc);
  } else if (isEl(node)) {
    collectPieces(node.props.children, acc);
  }
  return acc;
};

const flush = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
};

// ── fixtures (field names are the wire shapes the cards read) ──────────────
const RELAY_HEALTH = {
  relay: {
    connected: true,
    stale: false,
    active: true,
    reconnectAttempts: 3,
    activeSessions: 2,
    lastDisconnectTime: null,
    lastConnectError: null,
  },
  hub: {
    lastSuccessfulHeartbeat: '2026-12-29 04:00:00',
    stale: false,
    lastLatencyMs: 42,
    isEnrolled: true,
    consecutiveFailures: 0,
  },
};

const NETWORK_HEALTH = {
  status: 'healthy',
  latencyMs: 17.4,
  measuredAt: '2026-12-29 04:01:00',
  error: null,
};

const METRICS_SNAPSHOT = {
  bytes_in_per_sec: 2048,
  bytes_out_per_sec: 5120,
  requests_per_sec: 12.34,
  active_connections: 7,
  error_rate: 0.012,
  p50_ms: 8,
  p95_ms: 25,
  p99_ms: 90,
};

const ROUTE = (n: number): Record<string, unknown> => ({
  method: 'GET',
  route: `/api/v1/route-${n}`,
  request_count: 100 + n,
  error_count: 0,
  avg_ms: 5,
});

const RELAY_STATUS = { disabled: false, connected: true, active: true };

let host: HookHost;

async function mount() {
  host = new HookHost();
  host.render(() => (AdminHealthScreen as unknown as () => unknown)());
  await flush();
  return host.rerender();
}

const allText = (): string => collectPieces(host.tree).join('');

const buttons = (): El[] =>
  findEls(host.tree, (el) => el.type === TouchableOpacity);

/** Press the TouchableOpacity whose whole label is `label`. */
const pressByLabel = (label: string): void => {
  const hits = buttons().filter(
    (el) => collectPieces(el.props.children).join('') === label,
  );
  expect(hits).toHaveLength(1);
  (hits[0].props.onPress as () => void)();
};

/** The RefreshControl element (a ScrollView PROP — the tree walker never
 *  descends into props, so it is read off the scroll element itself). */
const refreshControl = (): El => {
  const hits = findEls(host.tree, (el) => el.type === ScrollView);
  expect(hits).toHaveLength(1);
  const rc = hits[0].props.refreshControl as El;
  expect(rc.type).toBe(RefreshControl);
  return rc;
};

function deferred<T = unknown>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  mockStore.current = {
    relayHealth: RELAY_HEALTH,
    networkHealth: NETWORK_HEALTH,
    healthLoading: false,
    healthError: null,
    loadHealth: jest.fn(async () => undefined),
    relayStatus: RELAY_STATUS,
    relayStatusError: null,
    loadRelayStatus: jest.fn(async () => undefined),
    enableRelay: jest.fn(async () => undefined),
    disableRelay: jest.fn(async () => undefined),
    pingRelay: jest.fn(async () => ({ latencyMs: 42 })),
    metricsSnapshot: METRICS_SNAPSHOT,
    metricsRoutes: [],
    metricsError: null,
    loadMetrics: jest.fn(async () => undefined),
  };
  mockAuthState.current = { user: { is_admin: true } };
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  (console.error as jest.Mock).mockRestore();
  host?.unmount();
});

describe('S-mui-015 — AdminHealthScreen boot lifecycle (mobile-ui-017)', () => {
  it('a non-admin lands on the access-required ErrorView and puts NOTHING on the wire', async () => {
    mockAuthState.current = { user: { is_admin: false } };
    await mount();

    const views = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(views).toHaveLength(1);
    expect(views[0].props.message).toBe(HEALTH_ERROR_COPY);
    expect(mockStore.current.loadHealth).toHaveBeenCalledTimes(0);
    expect(mockStore.current.loadRelayStatus).toHaveBeenCalledTimes(0);
    expect(mockStore.current.loadMetrics).toHaveBeenCalledTimes(0);
    expect(findEls(host.tree, (el) => el.type === ScrollView)).toHaveLength(0);
  });

  it('an unsigned-in visitor is refused by the same door (no crash on a null user)', async () => {
    mockAuthState.current = { user: null };
    await mount();
    expect(findEls(host.tree, (el) => el.type === ErrorViewStub)).toHaveLength(1);
    expect(mockStore.current.loadHealth).toHaveBeenCalledTimes(0);
  });

  it('cold load: skeleton while nothing has landed, then the cards — and the boot trio drains exactly once', async () => {
    mockStore.current.healthLoading = true;
    mockStore.current.relayHealth = null;
    mockStore.current.networkHealth = null;
    await mount();

    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(1);
    expect(findEls(host.tree, (el) => el.type === ScrollView)).toHaveLength(0);
    expect(mockStore.current.loadHealth).toHaveBeenCalledTimes(1);
    expect(mockStore.current.loadRelayStatus).toHaveBeenCalledTimes(1);
    expect(mockStore.current.loadMetrics).toHaveBeenCalledTimes(1);

    mockStore.current.healthLoading = false;
    mockStore.current.relayHealth = RELAY_HEALTH;
    mockStore.current.networkHealth = NETWORK_HEALTH;
    host.rerender();
    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(0);
    expect(allText()).toContain('Relay');

    // Drain law: a plain re-render fires no second boot trio.
    host.rerender();
    expect(mockStore.current.loadHealth).toHaveBeenCalledTimes(1);
    expect(mockStore.current.loadRelayStatus).toHaveBeenCalledTimes(1);
    expect(mockStore.current.loadMetrics).toHaveBeenCalledTimes(1);
  });

  it('the skeleton gate is honest: a refresh over ALREADY-loaded health paints the cards, not a spinner', async () => {
    mockStore.current.healthLoading = true;
    await mount();

    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(0);
    expect(findEls(host.tree, (el) => el.type === ScrollView)).toHaveLength(1);
    expect(refreshControl().props.refreshing).toBe(true);
  });

  it('pull-to-refresh drives all three loaders again', async () => {
    await mount();
    (refreshControl().props.onRefresh as () => void)();

    expect(mockStore.current.loadHealth).toHaveBeenCalledTimes(2);
    expect(mockStore.current.loadRelayStatus).toHaveBeenCalledTimes(2);
    expect(mockStore.current.loadMetrics).toHaveBeenCalledTimes(2);
  });

  it('the Relay card prints the snapshot through the shared formatters', async () => {
    await mount();
    const text = allText();

    expect(text).toContain('Connected: yes');
    expect(text).toContain('Active: yes');
    expect(text).toContain('Reconnect attempts: 3');
    expect(text).toContain('Active sessions: 2');
    // A never-disconnected relay reads an em-dash, not an empty slot.
    expect(text).toContain('Last disconnect: —');
    expect(text).not.toContain('Last error:');
    expect(text).toContain('Hub heartbeat: 2026-12-29 04:00:00');
    expect(text).toContain('Hub latency: 42 ms');
    expect(text).toContain('Enrollment: enrolled');
    // Zero failed heartbeats adds no failure clause to the enrollment row.
    expect(text).not.toContain('failed heartbeats');
  });

  it('the Relay card discloses staleness, a last error and failed heartbeats', async () => {
    mockStore.current.relayHealth = {
      relay: {
        ...RELAY_HEALTH.relay,
        connected: false,
        stale: true,
        lastDisconnectTime: '2026-12-28 22:10:00',
        lastConnectError: 'connection refused',
      },
      hub: { ...RELAY_HEALTH.hub, consecutiveFailures: 2 },
    };
    await mount();
    const text = allText();

    expect(text).toContain('Connected: no (stale)');
    expect(text).toContain('Last disconnect: 2026-12-28 22:10:00');
    expect(text).toContain('Last error: connection refused');
    expect(text).toContain('Enrollment: enrolled · 2 failed heartbeats');
  });

  it('the Network card prints status, rounded latency and the measurement stamp', async () => {
    await mount();
    const text = allText();

    expect(text).toContain('Status: healthy');
    // formatLatency rounds: 17.4ms reads 17 ms, never 17.4.
    expect(text).toContain('Latency: 17 ms');
    expect(text).toContain('Measured: 2026-12-29 04:01:00');
    expect(text).not.toContain('17.4');
  });

  it('the Metrics card formats throughput, rate and percentiles, and caps Top routes at five', async () => {
    mockStore.current.metricsRoutes = [1, 2, 3, 4, 5, 6].map(ROUTE);
    await mount();
    const text = allText();

    expect(text).toContain('In 2 KB/s · Out 5 KB/s');
    expect(text).toContain('12.3 req/s · 7 connections');
    expect(text).toContain('Errors: 1.2% · p50 8ms · p95 25ms · p99 90ms');
    expect(text).toContain('GET /api/v1/route-1 · 101 req · 0 err · 5ms avg');
    expect(text).toContain('GET /api/v1/route-5');
    // The 6th route exists server-side but the card slices it away.
    expect(text).not.toContain('route-6');
  });

  it('with nothing loaded, every card says so honestly instead of rendering blanks', async () => {
    mockStore.current.relayHealth = null;
    mockStore.current.networkHealth = null;
    mockStore.current.metricsSnapshot = null;
    mockStore.current.relayStatus = null;
    await mount();
    const text = allText();

    expect(text).toContain('No relay snapshot loaded.');
    expect(text).toContain('No network measurement loaded.');
    expect(text).toContain('No metrics snapshot loaded.');
    // No relayStatus row, but the control buttons are always there.
    expect(text).not.toContain('Enabled · connected · active');
    expect(buttons()).toHaveLength(3);
  });

  it('the relay-status line reads the setting state in human words', async () => {
    mockStore.current.relayStatus = {
      disabled: true,
      connected: false,
      active: false,
    };
    await mount();
    expect(allText()).toContain('Disabled by setting · not connected · idle');
  });

  it('a health failure opens the ErrorView door whose retry re-runs ALL THREE loaders', async () => {
    mockStore.current.relayHealth = null;
    mockStore.current.networkHealth = null;
    mockStore.current.healthError = 'Failed to load server health';
    await mount();

    const views = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(views).toHaveLength(1);
    expect(views[0].props.message).toBe('Failed to load server health');

    (views[0].props.onRetry as () => void)();
    expect(mockStore.current.loadHealth).toHaveBeenCalledTimes(2);
    expect(mockStore.current.loadRelayStatus).toHaveBeenCalledTimes(2);
    expect(mockStore.current.loadMetrics).toHaveBeenCalledTimes(2);
    // The error rail lives INSIDE the scroll tree — the cards still render.
    expect(findEls(host.tree, (el) => el.type === ScrollView)).toHaveLength(1);
    expect(allText()).toContain('No relay snapshot loaded.');
  });

  it('relay-status and metrics failures surface as their own inline rails', async () => {
    mockStore.current.relayStatusError = 'Failed to load relay status';
    mockStore.current.metricsError = 'Failed to load metrics';
    await mount();
    const text = allText();

    expect(text).toContain('Failed to load relay status');
    expect(text).toContain('Failed to load metrics');
    // Neither is the health door — ErrorView stays closed.
    expect(findEls(host.tree, (el) => el.type === ErrorViewStub)).toHaveLength(0);
  });

  it('Enable and Disable drive their mutators exactly once and clear a stale ping message', async () => {
    await mount();
    pressByLabel('Ping');
    await flush();
    host.rerender();
    expect(allText()).toContain('Ping ok · 42 ms');

    pressByLabel('Enable');
    await flush();
    host.rerender();
    expect(mockStore.current.enableRelay).toHaveBeenCalledTimes(1);
    expect(mockStore.current.disableRelay).toHaveBeenCalledTimes(0);
    expect(allText()).not.toContain('Ping ok');

    pressByLabel('Disable');
    await flush();
    host.rerender();
    expect(mockStore.current.disableRelay).toHaveBeenCalledTimes(1);
  });

  it('a pending ping latches every control button busy, and the latch releases on settle', async () => {
    const gate = deferred<{ latencyMs: number }>();
    mockStore.current.pingRelay = jest.fn(() => gate.promise);
    await mount();

    pressByLabel('Ping');
    host.rerender();

    const pending = buttons();
    expect(pending).toHaveLength(3);
    for (const b of pending) expect(b.props.disabled).toBe(true);

    gate.resolve({ latencyMs: 7 });
    await flush();
    host.rerender();

    for (const b of buttons()) expect(b.props.disabled).toBe(false);
    expect(allText()).toContain('Ping ok · 7 ms');
  });

  it('a rejected ping never escapes the button handler and releases the busy latch', async () => {
    mockStore.current.pingRelay = jest.fn(async () => {
      throw new Error('relay down');
    });
    await mount();

    pressByLabel('Ping');
    await flush();
    host.rerender();

    expect(mockStore.current.pingRelay).toHaveBeenCalledTimes(1);
    // withBusy swallows it — the store's error rail is the disclosure path.
    expect(allText()).not.toContain('Ping ok');
    for (const b of buttons()) expect(b.props.disabled).toBe(false);

    // The screen is still operable: Enable works after the failed ping.
    pressByLabel('Enable');
    await flush();
    expect(mockStore.current.enableRelay).toHaveBeenCalledTimes(1);
  });
});
