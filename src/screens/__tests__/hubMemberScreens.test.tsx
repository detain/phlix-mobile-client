/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/hubMemberScreens.test.tsx
//
// S-mobile-once-10 (phlix-mobile-once-008): per-screen coverage for the hub
// member surfaces — SharedWithMe, Requests, AcceptInvite.
//
// Venue law: the repo's controlled hook host (watchHistoryFailures.test.tsx
// precedent — no React renderer in test deps). The REAL screens' hooks,
// branches and render run; only collaborators are stubbed. The store doubles
// mimic the REAL stores' contracts (selector-applied hooks over a swappable
// state object; mutation doubles reject/resolve as pinned).

// ── controlled hook host (ported from watchHistoryFailures.test.tsx) ────────
interface EffectSlot {
  deps?: unknown[];
  cleanup?: void | (() => void);
}

class HookHost {
  private slots: unknown[] = [];
  private cursor = 0;
  private pending: Array<() => void> = [];
  private renderFn: (() => unknown) | null = null;
  tree: unknown = null;

  useState<T>(init: T | (() => T)): [T, (v: T | ((p: T) => T)) => void] {
    const i = this.cursor++;
    if (this.slots[i] === undefined) {
      const value = typeof init === 'function' ? (init as () => T)() : init;
      this.slots[i] = { value };
    }
    const slot = this.slots[i] as { value: T };
    const setter = (v: T | ((p: T) => T)) => {
      slot.value = typeof v === 'function' ? (v as (p: T) => T)(slot.value) : v;
    };
    return [slot.value, setter];
  }

  useRef<T>(init: T): { current: T } {
    const i = this.cursor++;
    if (this.slots[i] === undefined) this.slots[i] = { ref: { current: init } };
    return (this.slots[i] as { ref: { current: T } }).ref;
  }

  useCallback<F>(fn: F, deps?: unknown[]): F {
    const i = this.cursor++;
    const prev = this.slots[i] as { fn: F; deps?: unknown[] } | undefined;
    const same =
      !!prev &&
      !!deps &&
      !!prev.deps &&
      deps.length === prev.deps.length &&
      deps.every((d, j) => Object.is(d, (prev.deps as unknown[])[j]));
    if (same) return prev!.fn;
    this.slots[i] = { fn, deps };
    return fn;
  }

  useEffect(fn: () => void | (() => void), deps?: unknown[]): void {
    const i = this.cursor++;
    const prev = this.slots[i] as EffectSlot | undefined;
    const changed =
      !prev ||
      !deps ||
      !prev.deps ||
      deps.length !== prev.deps.length ||
      deps.some((d, j) => !Object.is(d, (prev.deps as unknown[])[j]));
    if (!prev) this.slots[i] = { deps, cleanup: undefined };
    else prev.deps = deps;
    if (changed) {
      const slot = this.slots[i] as EffectSlot;
      this.pending.push(() => {
        if (typeof slot.cleanup === 'function') slot.cleanup();
        const c = fn();
        slot.cleanup = typeof c === 'function' ? c : undefined;
      });
    }
  }

  render(fn: () => unknown): unknown {
    this.renderFn = fn;
    return this.commit();
  }

  rerender(): unknown {
    return this.commit();
  }

  private commit(): unknown {
    this.cursor = 0;
    this.pending = [];
    mockHost.current = this;
    try {
      this.tree = this.renderFn!();
    } finally {
      mockHost.current = null;
    }
    const effects = this.pending;
    this.pending = [];
    for (const run of effects) run();
    return this.tree;
  }
}

// `mock`-prefixed so the jest.mock factories below may reference it.
const mockHost: { current: HookHost | null } = { current: null };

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

// ── hub session + store doubles ─────────────────────────────────────────────
interface MockHubState {
  hubUrl: string | null;
  session: unknown;
}

const mockHub: { current: MockHubState } = { current: { hubUrl: null, session: null } };

jest.mock('../../store/hubStore', () => ({
  useHubStore: (selector: (s: MockHubState) => unknown) => selector(mockHub.current),
}));

interface MockSharesState {
  shares: Array<{
    shareId: string;
    serverId: string;
    libraryId: string;
    ownerName: string;
    serverName: string;
    libraryName: string;
    permissionLevel: string;
    itemCount: number | null;
    expiresAt: number | null;
    serverLiveness: string;
  }>;
  loading: boolean;
  error: string | null;
  loadShares: jest.Mock;
}

const mockShares: { current: MockSharesState } = { current: null as never };

jest.mock('../../stores/useSharedWithMeStore', () => ({
  useSharedWithMeStore: (selector: (s: MockSharesState) => unknown) =>
    selector(mockShares.current),
}));

interface MockRequestsState {
  requests: Array<{
    id: string;
    title: string;
    type: string;
    status: string;
    season: number | null;
    episode: number | null;
  }>;
  loading: boolean;
  error: string | null;
  pendingId: string | null;
  loadRequests: jest.Mock;
  approve: jest.Mock;
  deny: jest.Mock;
}

const mockRequests: { current: MockRequestsState } = { current: null as never };

jest.mock('../../stores/useHubRequestsStore', () => ({
  useHubRequestsStore: (selector: (s: MockRequestsState) => unknown) =>
    selector(mockRequests.current),
}));

// AcceptInvite speaks hubAuthService directly (it is a one-shot action, not a
// cached list) — the rail double stands in for the wire leg.
const mockRedeem = jest.fn();
jest.mock('../../hub/HubAuthService', () => ({
  hubAuthService: { redeemInviteLink: (...args: unknown[]) => mockRedeem(...args) },
}));

// The REST error door: fallback copy only (its catalog is pinned in
// src/api/__tests__/client.test.ts — watchHistoryFailures simplification).
jest.mock('../../api/client', () => ({
  apiErrorMessage: (_err: unknown, fallback: string) => fallback,
}));

jest.mock('../../utils/useFocusRefetch', () => ({
  useFocusRefetch: (_fn: () => unknown) => undefined,
}));
jest.mock('../../utils/haptics', () => ({
  fireHaptic: jest.fn(),
}));
jest.mock('../../components/layout', () => ({
  SafeContainer: () => null,
}));
jest.mock('../../components/ui/EmptyState', () => ({
  EmptyState: () => null,
}));
jest.mock('../../components/ui/LoadingSpinner', () => ({
  LoadingSpinner: () => null,
}));
jest.mock('../../components/ui/ErrorView', () => ({
  ErrorView: () => null,
}));

// Route params double for the deep-link screen (the token arrives through
// the path in production; here it is whatever the linking resolver produced).
let mockRouteParams: Record<string, string> = {};
jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ params: mockRouteParams }),
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
}));

import { Alert, FlatList, Text, TouchableOpacity } from 'react-native';
import SharedWithMeScreen from '../SharedWithMeScreen';
import RequestsScreen from '../RequestsScreen';
import AcceptInviteScreen from '../AcceptInviteScreen';

const EmptyStateStub = (
  jest.requireMock('../../components/ui/EmptyState') as { EmptyState: unknown }
).EmptyState;
const ErrorViewStub = (
  jest.requireMock('../../components/ui/ErrorView') as { ErrorView: unknown }
).ErrorView;
const SpinnerStub = (
  jest.requireMock('../../components/ui/LoadingSpinner') as { LoadingSpinner: unknown }
).LoadingSpinner;

// ── tree helpers ────────────────────────────────────────────────────────────
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findEls(node: unknown, pred: (el: El) => boolean, acc: El[] = []): El[] {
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

const flush = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
};

const SESSION = {
  accessToken: 'hub-access',
  refreshToken: 'hub-refresh',
  expiresAt: 2 ** 40,
  userId: 'user-123',
};

const shareRow = (over: Partial<MockSharesState['shares'][number]> = {}) => ({
  shareId: 'share-1',
  serverId: 'srv-1',
  libraryId: 'lib-1',
  ownerName: 'Ada',
  serverName: 'Ada Server',
  libraryName: 'Movies',
  permissionLevel: 'read',
  // The hub's incoming arm hardcodes 0 (LibrarySharingHandler.php:685) and
  // server_liveness speaks ShareServerLiveness (`reachable`), not the
  // roster's `online` — the fixture carries the wire truth, not a fiction.
  itemCount: 0,
  expiresAt: null,
  serverLiveness: 'reachable',
  ...over,
});

const requestRow = (id: string) => ({
  id,
  title: `Request ${id}`,
  type: 'movie',
  status: 'pending',
  season: null,
  episode: null,
});

function freshShares() {
  mockShares.current = {
    shares: [],
    loading: false,
    error: null,
    loadShares: jest.fn().mockResolvedValue(undefined),
  };
}

function freshRequests() {
  mockRequests.current = {
    requests: [],
    loading: false,
    error: null,
    pendingId: null,
    loadRequests: jest.fn().mockResolvedValue(undefined),
    approve: jest.fn().mockResolvedValue(undefined),
    deny: jest.fn().mockResolvedValue(undefined),
  };
}

let host: HookHost;
let alertSpy: jest.SpyInstance;

beforeEach(() => {
  mockHub.current = { hubUrl: 'https://hub.invalid', session: SESSION };
  freshShares();
  freshRequests();
  mockRouteParams = {};
  mockRedeem.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

afterEach(() => {
  alertSpy.mockRestore();
  (console.error as jest.Mock).mockRestore();
});

// ── SharedWithMeScreen ──────────────────────────────────────────────────────
describe('SharedWithMeScreen (S-mobile-once-10)', () => {
  async function mountShares() {
    host = new HookHost();
    host.render(() => (SharedWithMeScreen as unknown as () => unknown)());
    await flush();
    return host.rerender();
  }

  /** The Texts the screen's own renderItem produces for the current rows —
   *  the hook host does not run FlatList's cell internals, so the row
   *  product is invoked directly (watchHistoryFailures rowPressable idiom). */
  function shareRowTexts(): string[] {
    const list = findEls(host.tree, (el) => el.type === FlatList)[0];
    const renderItem = list.props.renderItem as (arg: { item: unknown }) => El;
    return mockShares.current.shares.flatMap((item) =>
      findEls(renderItem({ item }), (el) => el.type === Text).map(
        (el) => String(el.props.children)
      )
    );
  }

  it('with a hub session, loads the roster through the store with (hubUrl, session)', async () => {
    mockShares.current.shares = [shareRow()];
    await mountShares();

    expect(mockShares.current.loadShares).toHaveBeenCalledWith(
      'https://hub.invalid',
      SESSION
    );
    // The row renders the library + server labels (hub truth, no invention).
    // The hook host does not run FlatList's internals, so the row product
    // comes from the screen's own renderItem (watchHistoryFailures idiom).
    const texts = shareRowTexts();
    expect(texts).toContain('Movies');
    expect(texts.some((t) => t.includes('Ada Server'))).toBe(true);
  });

  it('renders NO item count — the hub hardcodes library_item_count 0 for the incoming arm', async () => {
    // phlix-hub LibrarySharingHandler.php:685 passes the literal 0 for every
    // getSharedWithMe() row, so "0 items" on a real hub would be a fabricated
    // fact about someone else's library. The estate legislated the same field
    // in web-ui/src/utils/shareLiveness.ts:46-47 ("NOT displayed"). Pin it
    // with the wire-truth count (0) AND a foreign non-zero: the screen must
    // print neither.
    mockShares.current.shares = [shareRow(), shareRow({ shareId: 'share-2', itemCount: 42 })];
    await mountShares();

    const texts = shareRowTexts();
    expect(texts.some((t) => /\d+ items?/.test(t))).toBe(false);
  });

  it('the tunnel-033 sentinel renders the wildcard copy, never an empty label', async () => {
    mockShares.current.shares = [shareRow({ libraryId: '', libraryName: '' })];
    await mountShares();

    expect(shareRowTexts()).toContain('All libraries');
  });

  it('no hub session: honest EmptyState, no wire leg', async () => {
    mockHub.current = { hubUrl: null, session: null };
    await mountShares();

    expect(mockShares.current.loadShares).not.toHaveBeenCalled();
    const empties = findEls(host.tree, (el) => el.type === EmptyStateStub);
    expect(empties).toHaveLength(1);
    expect(String(empties[0].props.title)).toContain('Not signed in to Hub');
  });

  it('error over an empty roster renders ErrorView with a retry', async () => {
    mockShares.current.error = 'Hub exploded';
    await mountShares();

    const errs = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(errs).toHaveLength(1);
    expect(typeof errs[0].props.onRetry).toBe('function');
  });
});

// ── RequestsScreen ──────────────────────────────────────────────────────────
describe('RequestsScreen (S-mobile-once-10)', () => {
  async function mountRequests() {
    host = new HookHost();
    host.render(() => (RequestsScreen as unknown as () => unknown)());
    await flush();
    return host.rerender();
  }

  function actionButtons(item: ReturnType<typeof requestRow>): El[] {
    const list = findEls(host.tree, (el) => el.type === FlatList)[0];
    const renderItem = list.props.renderItem as (arg: { item: unknown }) => El;
    const row = renderItem({ item });
    return findEls(row, (el) => el.type === TouchableOpacity);
  }

  it('lists the queue and approves directly (no confirm on the additive arm)', async () => {
    mockRequests.current.requests = [requestRow('r1')];
    await mountRequests();

    expect(mockRequests.current.loadRequests).toHaveBeenCalledWith(
      'https://hub.invalid',
      SESSION
    );

    const [approveBtn] = actionButtons(requestRow('r1'));
    (approveBtn.props.onPress as () => unknown)();
    await flush();

    expect(mockRequests.current.approve).toHaveBeenCalledWith(
      'https://hub.invalid',
      SESSION,
      'r1'
    );
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('deny is destructive: confirm dialog first, hub leg only on the Deny arm', async () => {
    mockRequests.current.requests = [requestRow('r1')];
    await mountRequests();

    const [, denyBtn] = actionButtons(requestRow('r1'));
    (denyBtn.props.onPress as () => unknown)();
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(mockRequests.current.deny).not.toHaveBeenCalled();

    const buttons = alertSpy.mock.calls[0][2] as Array<{
      text: string;
      onPress?: () => unknown;
    }>;
    await buttons[1].onPress!();
    await flush();

    expect(mockRequests.current.deny).toHaveBeenCalledWith(
      'https://hub.invalid',
      SESSION,
      'r1'
    );
  });

  it('phlix-mobile-ui-030 law: a rejected approve over an intact list raises a failure Alert', async () => {
    mockRequests.current.requests = [requestRow('r1')];
    mockRequests.current.approve = jest.fn(async () => {
      throw new Error('403');
    });
    await mountRequests();

    const [approveBtn] = actionButtons(requestRow('r1'));
    (approveBtn.props.onPress as () => unknown)();
    await flush();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][0]).toBe('Approve Failed');
    // The row stays (the failure is disclosed, not papered over).
    expect(mockRequests.current.requests).toHaveLength(1);
  });

  it('no hub session: honest EmptyState, no wire leg', async () => {
    mockHub.current = { hubUrl: null, session: null };
    await mountRequests();

    expect(mockRequests.current.loadRequests).not.toHaveBeenCalled();
    expect(findEls(host.tree, (el) => el.type === EmptyStateStub)).toHaveLength(1);
  });
});

// ── AcceptInviteScreen ──────────────────────────────────────────────────────
describe('AcceptInviteScreen (S-mobile-once-10)', () => {
  async function mountInvite() {
    host = new HookHost();
    host.render(() => (AcceptInviteScreen as unknown as () => unknown)());
    await flush();
    return host.rerender();
  }

  it('redeems the path token exactly once through the hub rail (one-shot law)', async () => {
    mockRouteParams = { token: 'SECRET-tok-42' };
    mockRedeem.mockResolvedValue({
      shareId: 'share-new',
      serverId: 'srv-1',
      libraryId: 'lib-1',
      libraryName: 'Movies',
      permissionLevel: 'read',
    });

    await mountInvite();
    host.rerender();
    await flush();

    expect(mockRedeem).toHaveBeenCalledTimes(1);
    expect(mockRedeem).toHaveBeenCalledWith('https://hub.invalid', SESSION, 'SECRET-tok-42');
  });

  it('success renders the accepted card — and the token never appears in any text', async () => {
    mockRouteParams = { token: 'SECRET-tok-42' };
    mockRedeem.mockResolvedValue({
      shareId: 'share-new',
      serverId: 'srv-1',
      libraryId: 'lib-1',
      libraryName: 'Movies',
      permissionLevel: 'read',
    });

    await mountInvite();

    const texts = findEls(host.tree, (el) => el.type === Text).map(
      (el) => String(el.props.children)
    );
    expect(texts).toContain('Invite accepted');
    expect(texts).toContain('Movies');
    // THE TOKEN IS A ONE-TIME SECRET: rendered copy must never carry it.
    expect(texts.some((t) => t.includes('SECRET-tok-42'))).toBe(false);
  });

  it('a hub refusal renders the ErrorView arm with the hub copy; no auto-redeem loop', async () => {
    mockRouteParams = { token: 'tok' };
    mockRedeem.mockRejectedValue(new Error('invite_expired_or_exhausted'));

    await mountInvite();

    const errs = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(errs).toHaveLength(1);
    expect(String(errs[0].props.message)).toContain('Could not accept that invite.');
    expect(mockRedeem).toHaveBeenCalledTimes(1);
  });

  it('a redeemed all-libraries grant shows the wildcard copy, not an empty label', async () => {
    mockRouteParams = { token: 'tok' };
    mockRedeem.mockResolvedValue({
      shareId: 'share-new',
      serverId: 'srv-1',
      libraryId: '',
      libraryName: '',
      permissionLevel: 'read',
    });

    await mountInvite();

    const texts = findEls(host.tree, (el) => el.type === Text).map(
      (el) => String(el.props.children)
    );
    expect(texts).toContain('All libraries');
  });

  it('no hub session: honest EmptyState and NO redeem leg (never dials bearer-less)', async () => {
    mockRouteParams = { token: 'tok' };
    mockHub.current = { hubUrl: null, session: null };

    await mountInvite();

    expect(mockRedeem).not.toHaveBeenCalled();
    expect(findEls(host.tree, (el) => el.type === EmptyStateStub)).toHaveLength(1);
    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(0);
  });

  it('a route without its token fails loud locally — no redeem leg', async () => {
    mockRouteParams = {};

    await mountInvite();

    expect(mockRedeem).not.toHaveBeenCalled();
    const errs = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(errs).toHaveLength(1);
    expect(String(errs[0].props.message)).toContain('missing its token');
    // No token → no retry arm either (a retry could never fix a missing path param).
    expect(errs[0].props.onRetry).toBeUndefined();
  });
});
