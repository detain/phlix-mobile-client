/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/admin/__tests__/AdminFsBrowseScreen.boot.test.tsx
//
// S-mui-015 (finding mobile-ui-017): the filesystem browser/picker had NO
// behavioral test. It is one FlatList with three navigation doors (breadcrumb
// crumb, "Up one level" row, entry row — all of them `goTo(path)`), its own
// skeleton/error legs, and a second personality: mode:'pick' adds a
// "Select “{path}”" button whose press is a store hand-off
// (setFsPickedPath) plus a goBack through the S-mui-017 spy — the exact pair
// AdminLibraries depends on. The no-path (root) disabled arm is pinned too:
// pressing a disabled picker must write nothing and pop nothing.
//
// Venue: the ONE shared controlled hook host
// (src/__tests__/harness/hookHost.ts, S-mui-012), DEFAULT canonical
// semantics, plus the S-mui-017 navigation spy. Copy from the REAL i18n
// catalog (S-mui-011).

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
    useMemo: (fn: () => unknown, deps?: unknown[]) =>
      mockHost.current!.useMemo(fn, deps),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  FlatList: 'FlatList',
  ScrollView: 'ScrollView',
  TouchableOpacity: 'TouchableOpacity',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
}));

// ── store doubles (house idiom: selector-applied hook over mutable state) ──
interface MockFsEntry {
  name: string;
  path: string;
  is_dir: boolean;
}

interface MockFsListing {
  path: string | null;
  parent: string | null;
  entries: MockFsEntry[];
}

interface MockFsState {
  fsListing: MockFsListing | null;
  fsLoading: boolean;
  fsError: string | null;
  browseFs: jest.Mock;
  setFsPickedPath: jest.Mock;
}

const mockStore: { current: MockFsState } = { current: null as never };

jest.mock('../../../stores/useAdminStore', () => ({
  useAdminStore: (selector: (s: MockFsState) => unknown) =>
    selector(mockStore.current),
}));

const mockAuthState: { current: { user: { is_admin: boolean } | null } } = {
  current: { user: { is_admin: true } },
};
jest.mock('../../../stores/useAuthStore', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector(mockAuthState.current),
}));

// Route params need overriding (the global setup mock hands out `params: {}`,
// but the mode arm needs a value), while useNavigation stays the ONE
// S-mui-017 spy pair — press→goBack is read off the shared handle.
// NOTE: never spread requireActual('@react-navigation/native') here — its
// module init throws under jest (fonts.tsx Platform.select). Bare object only.
const mockRouteParams: { current: Record<string, unknown> } = { current: {} };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () =>
    require('../../../__tests__/harness/navigationSpy').navigationSpy,
  useRoute: () => ({ params: mockRouteParams.current }),
}));

jest.mock('../../../components/layout', () => ({
  SafeContainer: () => null,
}));
// The screen imports the ui trio through the barrel.
jest.mock('../../../components/ui', () => ({
  LoadingSpinner: () => null,
  ErrorView: () => null,
  EmptyState: () => null,
}));

import { FlatList, TouchableOpacity } from 'react-native';
import { navigationSpy } from '../../../__tests__/harness/navigationSpy';
import AdminFsBrowseScreen from '../AdminFsBrowseScreen';
import { t } from '../../../i18n';

const SpinnerStub = (
  jest.requireMock('../../../components/ui') as { LoadingSpinner: unknown }
).LoadingSpinner;
const ErrorViewStub = (
  jest.requireMock('../../../components/ui') as { ErrorView: unknown }
).ErrorView;
const EmptyStateStub = (
  jest.requireMock('../../../components/ui') as { EmptyState: unknown }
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

// ── fixtures ───────────────────────────────────────────────────────────────
const ROOT_LISTING: MockFsListing = {
  path: '/',
  parent: null,
  entries: [
    { name: 'movies', path: '/movies', is_dir: true },
    { name: 'series', path: '/series', is_dir: true },
  ],
};

const DEEP_LISTING: MockFsListing = {
  path: '/movies/sci-fi',
  parent: '/movies',
  entries: [{ name: '2026', path: '/movies/sci-fi/2026', is_dir: true }],
};

let host: HookHost;

/** Boot the screen; `params` is the route params object it mounts with. */
async function mount(params: Record<string, unknown> = {}) {
  mockRouteParams.current = params;
  host = new HookHost();
  host.render(() => (AdminFsBrowseScreen as unknown as () => unknown)());
  await flush();
  return host.rerender();
}

const grid = (): El => {
  const hits = findEls(host.tree, (el) => el.type === FlatList);
  expect(hits).toHaveLength(1);
  return hits[0];
};

/** Fire an entry row's real onPress through the live renderItem. */
const pressEntry = (entry: MockFsEntry): void => {
  const cell = (grid().props.renderItem as (o: { item: unknown }) => El)({
    item: entry,
  });
  (cell.props.onPress as () => void)();
};

/** Press a TouchableOpacity whose whole label is `label` (chevron-stripped;
 *  the '/' crumb SEPARATOR is a sibling Text, never a child, so the label
 *  itself needs no slash-stripping). */
const pressByLabel = (label: string): void => {
  const hits = findEls(
    host.tree,
    (el) =>
      el.type === TouchableOpacity &&
      typeof el.props.onPress === 'function' &&
      collectPieces(el.props.children).join('').replace(/›/g, '') === label,
  );
  expect(hits).toHaveLength(1);
  (hits[0].props.onPress as () => void)();
};

/** The bottom action button, if this mode renders one. */
const selectButton = (): El | null => {
  const hits = findEls(
    host.tree,
    (el) =>
      el.type === TouchableOpacity &&
      collectPieces(el.props.children).join('').startsWith('Select '),
  );
  return hits[0] ?? null;
};

beforeEach(() => {
  mockStore.current = {
    fsListing: ROOT_LISTING,
    fsLoading: false,
    fsError: null,
    browseFs: jest.fn(async () => undefined),
    setFsPickedPath: jest.fn(),
  };
  mockAuthState.current = { user: { is_admin: true } };
  mockRouteParams.current = {};
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  (console.error as jest.Mock).mockRestore();
  host?.unmount();
});

describe('S-mui-015 — AdminFsBrowseScreen boot lifecycle (mobile-ui-017)', () => {
  it('a non-admin sees the access-required state and browseFs is NEVER called', async () => {
    mockAuthState.current = { user: { is_admin: false } };
    await mount();

    const empties = findEls(host.tree, (el) => el.type === EmptyStateStub);
    expect(empties).toHaveLength(1);
    expect(empties[0].props.title).toBe(t('admin.access_required_title'));
    expect(empties[0].props.message).toBe(t('admin.access_required_body'));
    expect(mockStore.current.browseFs).toHaveBeenCalledTimes(0);
    expect(findEls(host.tree, (el) => el.type === FlatList)).toHaveLength(0);
  });

  it('an unsigned-in visitor is refused by the same door (no crash on a null user)', async () => {
    mockAuthState.current = { user: null };
    await mount();
    expect(findEls(host.tree, (el) => el.type === EmptyStateStub)).toHaveLength(1);
    expect(mockStore.current.browseFs).toHaveBeenCalledTimes(0);
  });

  it('cold load: skeleton while the roots are outstanding, then the list — and the boot browse drains exactly once', async () => {
    mockStore.current.fsListing = null;
    mockStore.current.fsLoading = true;
    await mount();

    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(1);
    // The mount browse is the ROOTS call: goTo(undefined), not goTo('/').
    expect(mockStore.current.browseFs).toHaveBeenCalledTimes(1);
    expect(mockStore.current.browseFs).toHaveBeenCalledWith(undefined);

    mockStore.current.fsLoading = false;
    mockStore.current.fsListing = ROOT_LISTING;
    host.rerender();
    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(0);
    expect((grid().props.data as unknown[]).length).toBe(2);

    host.rerender();
    expect(mockStore.current.browseFs).toHaveBeenCalledTimes(1);
  });

  it('a failed roots load lands on ErrorView whose retry re-browses the ROOTS, not the last path', async () => {
    mockStore.current.fsListing = null;
    mockStore.current.fsError = 'Filesystem browse failed.';
    await mount();

    const views = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(views).toHaveLength(1);
    expect(views[0].props.message).toBe('Filesystem browse failed.');

    (views[0].props.onRetry as () => void)();
    expect(mockStore.current.browseFs).toHaveBeenCalledTimes(2);
    expect(mockStore.current.browseFs).toHaveBeenLastCalledWith(undefined);
  });

  it('the breadcrumb bar shows the trail for the current path, and a crumb press browses THAT path', async () => {
    mockStore.current.fsListing = DEEP_LISTING;
    await mount();

    const text = collectPieces(host.tree).join(' ');
    // breadcrumbs('/movies/sci-fi') → / · movies · sci-fi
    expect(text).toContain('movies');
    expect(text).toContain('sci-fi');

    // Press the root crumb. The crumb buttons' labels are the raw crumb
    // labels; '/' is unique to the root crumb.
    pressByLabel('/');
    expect(mockStore.current.browseFs).toHaveBeenCalledTimes(2);
    expect(mockStore.current.browseFs).toHaveBeenLastCalledWith('/');
  });

  it('an entry row press browses into THAT entry path', async () => {
    await mount();
    pressEntry(ROOT_LISTING.entries[1]);

    expect(mockStore.current.browseFs).toHaveBeenCalledTimes(2);
    expect(mockStore.current.browseFs).toHaveBeenLastCalledWith('/series');
  });

  it('the "Up one level" row appears only when the listing has a parent, and browses to it', async () => {
    await mount();
    // Root listing: parent === null → no up row.
    expect(
      findEls(
        host.tree,
        (el) =>
          el.type === TouchableOpacity &&
          collectPieces(el.props.children).join('') ===
            t('admin.fsbrowse.up_one_level'),
      ),
    ).toHaveLength(0);

    mockStore.current.fsListing = DEEP_LISTING;
    host.rerender();
    pressByLabel(t('admin.fsbrowse.up_one_level'));

    expect(mockStore.current.browseFs).toHaveBeenCalledTimes(2);
    expect(mockStore.current.browseFs).toHaveBeenLastCalledWith('/movies');
  });

  it('a directory with no sub-folders is an honest empty state', async () => {
    mockStore.current.fsListing = { path: '/movies', parent: '/', entries: [] };
    await mount();

    const empty = grid().props.ListEmptyComponent as El;
    expect(empty.props.title).toBe(t('admin.fsbrowse.empty_title'));
    expect(empty.props.message).toBe(t('admin.fsbrowse.empty_body'));
  });

  it('browse mode (the default) has NO select button at all', async () => {
    await mount();
    expect(selectButton()).toBeNull();
    expect(mockStore.current.setFsPickedPath).toHaveBeenCalledTimes(0);
    expect(navigationSpy.goBack).toHaveBeenCalledTimes(0);
  });

  it('pick mode: the button names the CURRENT folder and its press hands off the path + pops', async () => {
    await mount({ mode: 'pick' });
    const btn = selectButton();
    expect(btn).not.toBeNull();
    expect(collectPieces((btn as El).props.children).join('')).toBe(
      t('admin.fsbrowse.select_folder', { path: '/' }),
    );
    expect((btn as El).props.disabled).toBe(false);

    ((btn as El).props.onPress as () => void)();

    expect(mockStore.current.setFsPickedPath).toHaveBeenCalledTimes(1);
    expect(mockStore.current.setFsPickedPath).toHaveBeenCalledWith('/');
    // S-mui-017 spy leg: the pop is a real goBack on the shared handle.
    expect(navigationSpy.goBack).toHaveBeenCalledTimes(1);
  });

  it('pick mode over a deep folder selects THAT folder, not the roots', async () => {
    mockStore.current.fsListing = DEEP_LISTING;
    await mount({ mode: 'pick' });

    const btn = selectButton() as El;
    expect(collectPieces(btn.props.children).join('')).toBe(
      t('admin.fsbrowse.select_folder', { path: '/movies/sci-fi' }),
    );
    ((btn.props.onPress as () => void)());
    expect(mockStore.current.setFsPickedPath).toHaveBeenCalledWith(
      '/movies/sci-fi',
    );
  });

  it('pick mode with a path-less listing is disabled, says "open a folder", and its guard writes nothing', async () => {
    mockStore.current.fsListing = { path: null, parent: null, entries: [] };
    await mount({ mode: 'pick' });

    const btn = selectButton();
    expect(btn).toBeNull(); // label starts with the hint, not "Select "
    // The hint button is the same slot — find it by its hint copy:
    const hits = findEls(
      host.tree,
      (el) =>
        el.type === TouchableOpacity &&
        collectPieces(el.props.children).join('') ===
          t('admin.fsbrowse.select_hint'),
    );
    expect(hits).toHaveLength(1);
    expect(hits[0].props.disabled).toBe(true);

    // Even fired straight at the handler, a null path writes + pops nothing.
    (hits[0].props.onPress as () => void)();
    expect(mockStore.current.setFsPickedPath).toHaveBeenCalledTimes(0);
    expect(navigationSpy.goBack).toHaveBeenCalledTimes(0);
  });
});
