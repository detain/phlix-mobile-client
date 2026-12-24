/**
 * S-mobile-once-54 — the library header bar really drives the grid.
 *
 * Finding phlix-mobile-once-055: sort/filter controls lived ONLY in
 * SearchScreen, so a browsing user had no way to order a library at all.
 * The fix reuses the extracted Search controls (MediaFilterControls) behind
 * useLibraryStore.filters. These tests pin the full user-visible loop in
 * the shared hook-host venue (mirrors LibraryScreen.loadMore.test.tsx):
 *
 *   header bar renders the Filters button (grid ListHeaderComponent);
 *   opening mounts the sheet LAZILY (the S-ui-43 late-mount law travels
 *   with the extracted controls — children stay null while closed);
 *   Apply writes the STORE and a fresh page-1 load carries the chosen
 *   sort/filter params to GET /media (libraryId-scoped);
 *   Cancel closes without writing the store;
 *   switching library tabs keeps the filters (offset resets).
 */

// ── controlled hook host (verbatim from LibraryScreen.loadMore.test.tsx) ──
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

// ── collaborator mocks ─────────────────────────────────────────────────────
const mockGetLibraries = jest.fn();
const mockBrowseMedia = jest.fn();
jest.mock('../../api/LibraryManager', () => ({
  libraryManager: {
    getLibraries: (...a: unknown[]) => mockGetLibraries(...a),
    browseMedia: (...a: unknown[]) => mockBrowseMedia(...a),
  },
}));
jest.mock('../../api/client', () => ({
  apiErrorMessage: (err: unknown, fallback: string) => {
    const thrown = (err as { message?: unknown } | undefined)?.message;
    return typeof thrown === 'string' && thrown !== '' ? thrown : fallback;
  },
}));
const mockNavigation = { navigate: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
}));
jest.mock('../../utils/useFocusRefetch', () => ({
  useFocusRefetch: () => undefined,
}));
jest.mock('../../components/layout', () => ({
  SafeContainer: () => null,
}));
jest.mock('../../components/media/MediaCard', () => ({
  MediaCard: () => null,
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

import { FlatList, Modal, TextInput, TouchableOpacity } from 'react-native';
import LibraryScreen from '../LibraryScreen';

// S-mobile-once-54: the filter half of the screen's state is the LIBRARY
// store (filters + setFilters). The hook-host venue cannot run zustand, so
// the seam is mocked as a write-through selector over a plain state object
// (same shape SearchScreen.test.tsx uses for useSearchStore). This file
// owns its OWN store copy; the sibling venues keep theirs.
const mockLibraryStoreState = {
  filters: {} as Record<string, unknown>,
  setFilters: jest.fn((next: Record<string, unknown>) => {
    mockLibraryStoreState.filters = next;
  }),
};
jest.mock('../../stores/useLibraryStore', () => ({
  useLibraryStore: (sel: (s: typeof mockLibraryStoreState) => unknown) =>
    sel(mockLibraryStoreState),
}));

// ── tree helpers ───────────────────────────────────────────────────────────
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

const page = (from: number, n: number): unknown[] =>
  Array.from({ length: n }, (_, i) => ({ id: `m${from + i}`, title: `M ${from + i}` }));

const LIMIT = 20;

let host: HookHost;

/** The items grid (the only 2-column FlatList the screen builds). */
const grid = (): El => {
  const g = findEls(host.tree, (el) => el.type === FlatList && el.props.numColumns === 2)[0];
  if (!g) throw new Error('items grid not rendered');
  return g;
};
/** The Filters button lives INSIDE the grid's header bar. */
const filterButton = (): El => {
  const header = grid().props.ListHeaderComponent as El;
  const btn = findEls(
    header,
    (el) =>
      el.type === TouchableOpacity &&
      typeof (el.props.children as El | undefined)?.props?.children === 'string' &&
      ((el.props.children as El).props.children as string).startsWith('⚙ Filters')
  )[0];
  if (!btn) throw new Error('filter button not rendered in the grid header');
  return btn;
};
const modal = (): El | undefined =>
  findEls(host.tree, (el) => el.type === Modal)[0];
/** A chip (TouchableOpacity) carrying the cured selected-state and the
 *  given Text label (S-mui-021: chips now wear accessibilityRole="button" +
 *  accessibilityState.selected, so role-undefined no longer identifies them). */
const chip = (label: string): El => {
  const c = findEls(host.tree, (el) =>
    el.type === TouchableOpacity &&
    el.props.accessibilityRole === 'button' &&
    !!el.props.accessibilityState &&
    'selected' in (el.props.accessibilityState as object) &&
    typeof (el.props.children as El | undefined)?.props?.children === 'string' &&
    (el.props.children as El).props.children === label
  )[0];
  if (!c) throw new Error(`chip not rendered: ${label}`);
  return c;
};
const footerButton = (label: 'Cancel' | 'Apply'): El => {
  const b = findEls(host.tree, (el) =>
    el.type === TouchableOpacity &&
    (el.props.children as El | undefined)?.props?.children === label
  )[0];
  if (!b) throw new Error(`sheet button not rendered: ${label}`);
  return b;
};
const genreInput = (): El => {
  const i = findEls(host.tree, (el) => el.type === TextInput && el.props.placeholder === 'Action, Drama')[0];
  if (!i) throw new Error('genre input not rendered');
  return i;
};
/** Press a prop-carrying element and settle the screen (state → effect → fetch). */
async function press(el: El): Promise<void> {
  (el.props.onPress as () => void)();
  host.rerender();
  await flush();
  host.rerender();
  await flush();
}

/** Mount with two movie libraries and a full first page of L1. */
async function mountWithTwoLibraries() {
  mockGetLibraries.mockResolvedValue([
    { id: 'L1', name: 'Movies', type: 'movie' },
    { id: 'L2', name: 'Shows', type: 'tv' },
  ]);
  mockBrowseMedia.mockResolvedValueOnce({ items: page(0, LIMIT) });
  host = new HookHost();
  host.render(() => (LibraryScreen as unknown as () => unknown)());
  await flush();
  host.rerender(); // selectedLibrary landed → page-1 effect fires
  await flush();
  host.rerender();
}

beforeEach(() => {
  mockGetLibraries.mockReset();
  mockBrowseMedia.mockReset();
  mockBrowseMedia.mockResolvedValue({ items: page(0, 5) });
  mockLibraryStoreState.filters = {};
  mockLibraryStoreState.setFilters.mockClear();
  mockLibraryStoreState.setFilters.mockImplementation((next: Record<string, unknown>) => {
    mockLibraryStoreState.filters = next;
  });
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  (console.error as jest.Mock).mockRestore();
});

describe('S-mobile-once-54 — library header bar drives store filters', () => {
  it('renders the Filters button in the grid header bar (no more search-only controls)', async () => {
    await mountWithTwoLibraries();
    expect(filterButton().props.onPress).toBeDefined();
    // Closed state: the sheet stays unmounted children-wise (S-ui-43 late-
    // mount law travels with the extracted controls).
    const m = modal();
    expect(m).toBeDefined();
    expect(m!.props.children).toBeNull();
  });

  it('opening mounts the sheet body; Cancel closes without touching the store', async () => {
    await mountWithTwoLibraries();
    const callsAtMount = mockBrowseMedia.mock.calls.length;

    await press(filterButton());
    const m = modal()!;
    expect(m.props.visible).toBe(true);
    expect(genreInput()).toBeDefined();

    await press(footerButton('Cancel'));
    expect(modal()!.props.visible).toBe(false);
    expect(modal()!.props.children).toBeNull();
    expect(mockLibraryStoreState.setFilters).not.toHaveBeenCalled();
    expect(mockBrowseMedia).toHaveBeenCalledTimes(callsAtMount);
  });

  it('Apply writes the store and the next load carries ratings+sort to /media', async () => {
    await mountWithTwoLibraries();

    await press(filterButton());
    await press(chip('PG'));
    await press(chip('year'));
    await press(footerButton('Apply'));

    expect(mockLibraryStoreState.setFilters).toHaveBeenCalledWith({
      ratings: ['PG'],
      sort: 'year',
    });
    // Filters changed → fresh page 1 with the chosen params server-side.
    expect(mockBrowseMedia).toHaveBeenLastCalledWith({
      libraryId: 'L1',
      ratings: ['PG'],
      sort: 'year',
      limit: LIMIT,
      offset: 0,
    });
  });

  it('later load-more pages keep the chosen filters (params ride active)', async () => {
    await mountWithTwoLibraries();

    // The Apply-triggered page-1 reset must land a FULL page, or the page-
    // fullness inference ends pagination and the load-more leg of this law
    // could never fire. (Mount consumed the first full-page Once; the
    // beforeEach default short page would otherwise end pagination.)
    mockBrowseMedia.mockResolvedValueOnce({ items: page(0, LIMIT) });
    await press(filterButton());
    await press(chip('PG'));
    await press(chip('year'));
    await press(footerButton('Apply'));
    expect(mockBrowseMedia).toHaveBeenLastCalledWith({
      libraryId: 'L1',
      ratings: ['PG'],
      sort: 'year',
      limit: LIMIT,
      offset: 0,
    });

    (grid().props.onEndReached as () => void)();
    await flush();
    host.rerender();

    expect(mockBrowseMedia).toHaveBeenLastCalledWith({
      libraryId: 'L1',
      ratings: ['PG'],
      sort: 'year',
      limit: LIMIT,
      offset: LIMIT,
    });
  });

  it('switching library tabs keeps the filters; load-more after the tab carries genres', async () => {
    await mountWithTwoLibraries();

    await press(filterButton());
    const genreField = genreInput().props as unknown as { onChangeText: (t: string) => void };
    genreField.onChangeText('action, drama');
    host.rerender();
    await press(footerButton('Apply'));
    expect(mockLibraryStoreState.setFilters).toHaveBeenCalledWith({ genres: ['action', 'drama'] });
    expect(mockBrowseMedia).toHaveBeenLastCalledWith({
      libraryId: 'L1',
      genres: ['action', 'drama'],
      limit: LIMIT,
      offset: 0,
    });

    // Tab L2 → reset load for the NEW library, same filters. The horizontal
    // strip is a VIRTUALIZED FlatList: under the jsdom venue it mounts zero
    // cells (no layout metrics), so walking host.tree for the row can never
    // find it. Drive the strip's real cell renderer instead — renderItem
    // closes over handleLibraryTabPress, so the pressed row executes the same
    // press path production uses — and select the row BY NAME (picking the
    // wrong row silently no-ops the switch).
    const tabsList = findEls(host.tree, (el) => el.type === FlatList && el.props.horizontal === true)[0];
    if (!tabsList) throw new Error('library tab strip not rendered');
    const rows = (tabsList.props.data as El[]).map(
      (item, index) => (tabsList.props.renderItem as (a: { item: El; index: number }) => El)({ item, index })
    );
    const l2Tab: El | undefined = rows.find(
      (el) => ((el.props.children as El | undefined)?.props?.children ?? el.props.children) === 'Shows'
    );
    if (!l2Tab) throw new Error('L2 tab row not rendered');
    // L2's page-1 answer must be a FULL page: mounting queued the ONCE value
    // for L1 only, so the beforeEach default short page would leave L2 with
    // hasMore=false and no-op the load-more below.
    mockBrowseMedia.mockResolvedValueOnce({ items: page(LIMIT, LIMIT) });
    await press(l2Tab);
    expect(mockBrowseMedia).toHaveBeenLastCalledWith({
      libraryId: 'L2',
      genres: ['action', 'drama'],
      limit: LIMIT,
      offset: 0,
    });

    (grid().props.onEndReached as () => void)();
    await flush();
    host.rerender();
    expect(mockBrowseMedia).toHaveBeenLastCalledWith({
      libraryId: 'L2',
      genres: ['action', 'drama'],
      limit: LIMIT,
      offset: LIMIT,
    });
  });
});
