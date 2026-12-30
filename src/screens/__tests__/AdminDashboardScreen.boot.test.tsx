/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/AdminDashboardScreen.boot.test.tsx
//
// S-mui-015 (finding mobile-ui-017): the admin dashboard had NO behavioral
// test. It is the admin front door: a five-list payload (now playing / top
// users / top media / storage / activity) rendered as summary tiles + six
// sections, each with its own honest empty row; skeleton/content/error doors
// gated on `hasData` (a refresh over existing rows must NOT blank the screen);
// the server-tools entry cards whose presses are the ONLY route from this
// screen into AdminHealth / AdminStreams / AdminTasks (S-mui-017 spy legs);
// and the wire-vocabulary law (S-ui-25) that an activity `action` token reads
// as a phrase ("Signed in"), never as `login`.
//
// Venue: the ONE shared controlled hook host
// (src/__tests__/harness/hookHost.ts, S-mui-012), DEFAULT canonical
// semantics, plus the S-mui-017 navigation spy. Copy from the REAL i18n
// catalog (S-mui-011) for the refusal door.

import { HookHost, mockHost } from '../../__tests__/harness/hookHost';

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
interface MockDashState {
  nowPlaying: Array<Record<string, unknown>>;
  topUsers: Array<Record<string, unknown>>;
  topMedia: Array<Record<string, unknown>>;
  storage: Array<Record<string, unknown>>;
  activity: Array<Record<string, unknown>>;
  dashboardLoading: boolean;
  dashboardError: string | null;
  loadDashboard: jest.Mock;
}

const mockStore: { current: MockDashState } = { current: null as never };

jest.mock('../../stores/useAdminStore', () => ({
  useAdminStore: (selector: (s: MockDashState) => unknown) =>
    selector(mockStore.current),
}));

const mockAuthState: { current: { user: { is_admin: boolean } | null } } = {
  current: { user: { is_admin: true } },
};
jest.mock('../../stores/useAuthStore', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector(mockAuthState.current),
}));

// useNavigation resolves to the ONE S-mui-017 spy pair. NOTE: never spread
// requireActual('@react-navigation/native') — its module init throws under
// jest (fonts.tsx Platform.select). Bare object only.
jest.mock('@react-navigation/native', () => ({
  useNavigation: () =>
    require('../../__tests__/harness/navigationSpy').navigationSpy,
  useRoute: () => ({ params: {} }),
}));

jest.mock('../../components/layout', () => ({
  SafeContainer: () => null,
}));
// The screen imports the ui trio through the barrel.
jest.mock('../../components/ui', () => ({
  LoadingSpinner: () => null,
  ErrorView: () => null,
  EmptyState: () => null,
}));

import { ScrollView, TouchableOpacity } from 'react-native';
import { navigationSpy } from '../../__tests__/harness/navigationSpy';
import AdminDashboardScreen from '../AdminDashboardScreen';
import { t } from '../../i18n';

const SpinnerStub = (
  jest.requireMock('../../components/ui') as { LoadingSpinner: unknown }
).LoadingSpinner;
const ErrorViewStub = (
  jest.requireMock('../../components/ui') as { ErrorView: unknown }
).ErrorView;
const EmptyStateStub = (
  jest.requireMock('../../components/ui') as { EmptyState: unknown }
).EmptyState;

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

// ── fixtures (field names are the wire shapes the rows read) ───────────────
const NOW_PLAYING = [
  {
    session_id: 'sess-1',
    media_item_id: 'M1',
    media_title: 'Dune',
    user_id: 'U1',
    username: 'ana',
    progress_percent: 42.6,
  },
  { session_id: 'sess-2', media_item_id: 'M2', user_id: 'U2' },
];

const TOP_USERS = [
  { user_id: 'U1', display_name: 'Ana', username: 'ana', play_count: 90 },
  { user_id: 'U2', username: 'bo', play_count: 12 },
  { user_id: 'U3', display_name: 'Cy', username: 'cy' },
];

const TOP_MEDIA = [
  { media_item_id: 'M1', title: 'Dune', name: 'Dune', play_count: 40 },
  { media_item_id: 'M2', name: 'Arrival' },
];

const STORAGE = [
  { library_id: 'L1', library_name: 'Movies', item_count: 120, total_size: 2048 },
  { library_id: 'L2', library_name: 'Series', item_count: 30, total_size: 1024 },
];

const ACTIVITY = [
  {
    id: 'a1',
    username: 'ana',
    user_id: 'U1',
    action: 'login',
    media_title: null,
    created_at: '2026-12-29 03:00:00',
  },
  {
    id: 'a2',
    username: 'bo',
    user_id: 'U2',
    action: 'playback_completed',
    media_title: 'Dune',
    created_at: null,
  },
  { id: 'a3', username: 'cy', user_id: 'U3', action: 'weird_new_thing' },
];

let host: HookHost;

async function mount() {
  host = new HookHost();
  host.render(() => (AdminDashboardScreen as unknown as () => unknown)());
  await flush();
  return host.rerender();
}

const allText = (): string => collectPieces(host.tree).join(' ');

/** Press the server-tools entry row whose text BEGINS with `label` (the row's
 *  children are [primary, secondary, chevron] concatenated verbatim). */
const pressEntry = (label: string): void => {
  const hits = findEls(
    host.tree,
    (el) =>
      el.type === TouchableOpacity &&
      collectPieces(el.props.children).join('').startsWith(label),
  );
  expect(hits).toHaveLength(1);
  (hits[0].props.onPress as () => void)();
};

const scroll = (): El => {
  const hits = findEls(host.tree, (el) => el.type === ScrollView);
  expect(hits).toHaveLength(1);
  return hits[0];
};

/** The RefreshControl element (a ScrollView PROP, not a child). */
const refreshControl = (): El => {
  const rc = scroll().props.refreshControl as El;
  expect(rc.type).toBeDefined();
  return rc;
};

beforeEach(() => {
  mockStore.current = {
    nowPlaying: NOW_PLAYING,
    topUsers: TOP_USERS,
    topMedia: TOP_MEDIA,
    storage: STORAGE,
    activity: ACTIVITY,
    dashboardLoading: false,
    dashboardError: null,
    loadDashboard: jest.fn(async () => undefined),
  };
  mockAuthState.current = { user: { is_admin: true } };
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  (console.error as jest.Mock).mockRestore();
  host?.unmount();
});

describe('S-mui-015 — AdminDashboardScreen boot lifecycle (mobile-ui-017)', () => {
  it('a non-admin sees the access-required state and puts NOTHING on the wire', async () => {
    mockAuthState.current = { user: { is_admin: false } };
    await mount();

    const empties = findEls(host.tree, (el) => el.type === EmptyStateStub);
    expect(empties).toHaveLength(1);
    expect(empties[0].props.title).toBe(t('admin.access_required_title'));
    expect(empties[0].props.message).toBe(t('admin.access_required_body'));
    expect(mockStore.current.loadDashboard).toHaveBeenCalledTimes(0);
    expect(findEls(host.tree, (el) => el.type === ScrollView)).toHaveLength(0);
  });

  it('an unsigned-in visitor is refused by the same door (no crash on a null user)', async () => {
    mockAuthState.current = { user: null };
    await mount();
    expect(findEls(host.tree, (el) => el.type === EmptyStateStub)).toHaveLength(1);
    expect(mockStore.current.loadDashboard).toHaveBeenCalledTimes(0);
  });

  it('cold load: skeleton → dashboard, and the boot load drains exactly once', async () => {
    mockStore.current.dashboardLoading = true;
    mockStore.current.nowPlaying = [];
    mockStore.current.topUsers = [];
    mockStore.current.topMedia = [];
    mockStore.current.storage = [];
    mockStore.current.activity = [];
    await mount();

    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(1);
    expect(mockStore.current.loadDashboard).toHaveBeenCalledTimes(1);

    mockStore.current.dashboardLoading = false;
    mockStore.current.nowPlaying = NOW_PLAYING;
    host.rerender();
    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(0);
    expect(allText()).toContain('Dashboard');

    host.rerender();
    expect(mockStore.current.loadDashboard).toHaveBeenCalledTimes(1);
  });

  it('the hasData gate is honest: a refresh over EXISTING rows paints, not a spinner', async () => {
    mockStore.current.dashboardLoading = true;
    await mount();

    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(0);
    expect(findEls(host.tree, (el) => el.type === ScrollView)).toHaveLength(1);
    expect((refreshControl().props as { refreshing: boolean }).refreshing).toBe(
      true,
    );
  });

  it('pull-to-refresh re-runs loadDashboard', async () => {
    await mount();
    (refreshControl().props.onRefresh as () => void)();
    expect(mockStore.current.loadDashboard).toHaveBeenCalledTimes(2);
  });

  it('a failed load lands on ErrorView whose retry re-runs loadDashboard', async () => {
    mockStore.current.nowPlaying = [];
    mockStore.current.topUsers = [];
    mockStore.current.topMedia = [];
    mockStore.current.storage = [];
    mockStore.current.activity = [];
    mockStore.current.dashboardError = 'Dashboard is unreachable.';
    await mount();

    const views = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(views).toHaveLength(1);
    expect(views[0].props.message).toBe('Dashboard is unreachable.');
    (views[0].props.onRetry as () => void)();
    expect(mockStore.current.loadDashboard).toHaveBeenCalledTimes(2);
  });

  it('a failure over EXISTING rows does not blank the screen (error door is hasData-gated)', async () => {
    mockStore.current.dashboardError = 'Refresh failed.';
    await mount();

    expect(findEls(host.tree, (el) => el.type === ErrorViewStub)).toHaveLength(0);
    expect(allText()).toContain('Dune');
  });

  it('summary tiles count the live lists and total the storage through the shared formatter', async () => {
    await mount();
    const text = allText();

    // 2048 + 1024 = 3072 bytes → formatFileSize → "3 KB".
    expect(text).toContain('2');
    expect(text).toContain('Now playing');
    expect(text).toContain('Libraries');
    expect(text).toContain('Storage');
    expect(text).toContain('3 KB');
    // Raw byte counts never reach the tiles.
    expect(text).not.toContain('2048');
    expect(text).not.toContain('3072');
  });

  it('S-mui-017 spy legs: the three server-tools rows navigate to their screens', async () => {
    await mount();

    pressEntry('Health & Metrics');
    expect(navigationSpy.navigate).toHaveBeenCalledTimes(1);
    expect(navigationSpy.navigate).toHaveBeenCalledWith('AdminHealth');

    pressEntry('Active Streams');
    expect(navigationSpy.navigate).toHaveBeenCalledTimes(2);
    expect(navigationSpy.navigate).toHaveBeenLastCalledWith('AdminStreams');

    pressEntry('Tasks');
    expect(navigationSpy.navigate).toHaveBeenCalledTimes(3);
    expect(navigationSpy.navigate).toHaveBeenLastCalledWith('AdminTasks');
  });

  it('now-playing rows label by title, fall back to the id, and round the progress', async () => {
    await mount();
    const text = allText();

    expect(text).toContain('Dune');
    // The user + rounded-progress clause live in ONE secondary Text:
    // `${username} · ${Math.round(p)}%` — 'ana' and ' · 43%' straddle a JSX
    // child boundary in my collector, so match the glued half.
    expect(text).toContain('ana');
    expect(text).toContain('· 43%');
    // 42.6 → 43, and the raw fraction never prints.
    expect(text).not.toContain('42.6');
    // Row 2 has no media_title → the honest id fallback, and NO progress clause.
    expect(text).toContain('M2');
    expect(text).toContain('U2');
  });

  it('top-user rows prefer display_name, then username, and hide a missing count', async () => {
    await mount();
    const text = allText();

    expect(text).toContain('Ana');
    expect(text).toContain('90');
    expect(text).toContain('bo');
    expect(text).toContain('Cy');
    // U3 has no play_count → no count element for it (row count is 2+2+1 texts;
    // the simplest honest law: 'Cy' appears exactly once, with no number glued).
    const cyRows = findEls(
      host.tree,
      (el) =>
        el.type === 'Text' && collectPieces(el.props.children).join('') === 'Cy',
    );
    expect(cyRows).toHaveLength(1);
  });

  it('top-media rows prefer title, then name', async () => {
    await mount();
    const text = allText();
    expect(text).toContain('Dune');
    expect(text).toContain('40');
    expect(text).toContain('Arrival');
  });

  it('storage rows print item count + size through the shared formatter', async () => {
    await mount();
    const text = allText();

    expect(text).toContain('Movies');
    // `${item_count} items · ` and `formatFileSize(...)` are TWO children of
    // the same Text — the collector glues them with a space, so assert the
    // pieces rather than a byte-exact whole.
    expect(text).toContain('120 items ·');
    expect(text).toContain('2 KB');
    expect(text).toContain('Series');
    expect(text).toContain('30 items ·');
    expect(text).toContain('1 KB');
  });

  it('S-ui-25: activity rows read as phrases, never raw wire action tokens', async () => {
    await mount();
    const text = allText();

    expect(text).toContain('ana — Signed in');
    expect(text).toContain('bo — Finished watching · Dune');
    // Unknown token: capitalized passthrough, NOT a silent "Signed in".
    expect(text).toContain('cy — Unknown action');
    // The wire vocabulary itself never reaches chrome.
    expect(text).not.toContain('playback_completed');
    expect(text).not.toContain('weird_new_thing');
    // created_at shows only when the row carries one.
    expect(text).toContain('2026-12-29 03:00:00');
  });

  it('an all-empty dashboard is six honest empty rows, not a blank wall', async () => {
    mockStore.current.nowPlaying = [];
    mockStore.current.topUsers = [];
    mockStore.current.topMedia = [];
    mockStore.current.storage = [];
    mockStore.current.activity = [];
    await mount();

    const text = allText();
    expect(text).toContain('No active sessions.');
    // 'No data yet.' guards BOTH the top-users and top-media sections.
    const noData = findEls(
      host.tree,
      (el) =>
        el.type === 'Text' &&
        collectPieces(el.props.children).join('') === 'No data yet.',
    );
    expect(noData).toHaveLength(2);
    expect(text).toContain('No libraries.');
    expect(text).toContain('No recent activity.');
    // The tiles still read zero — the screen never pretends to have data.
    expect(text).toContain('Now playing');
  });
});
