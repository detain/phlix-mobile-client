/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/screens/mediaCardMemoSurvival.test.tsx
//
// S-ui-33 (phlix-mobile-ui-039 / phlix-mobile-ui-073) — grid referential
// stability, pinned as a RENDER COUNT. MediaCard is exported React.memo(...)
// (its real-module memo identity is pinned below), but a memo is inert unless
// the card element's PROPS survive a parent re-render: a per-cell
// `onPress={() => handle(item)}` arrow hands the reconciler a new prop
// reference on every commit, the bailout fails, and every visible card
// re-renders on every tick — the memo theater this step removes. The law:
// Favorites / CollectionDetail / WatchHistory pass the card seam as
// `item` + the useCallback-stable `onPressItem` (item-taking, the
// M-MOBILE-69 Library/Search exemplar), and every grid here extracts keys
// through a MODULE-SCOPE keyExtractor, not a fresh inline closure.
//
// How the count is honest without a renderer (repo convention: no
// react-test-renderer/RNTL — see watchHistoryFailures.test.tsx for the
// hook-host venue): every VirtualizedList commit re-invokes `renderItem`
// once per visible data row; the element that comes out then either does or
// does not re-render the component per React's DOCUMENTED React.memo
// contract: same element type && shallow Object.is-equal props => bailout,
// the wrapped function is not called. The venue commits cells exactly that
// way against a MediaCard double built with the REAL React.memo around a
// counting, hook-free inner — so the counter is the framework's own branch.
// A control convicts the oracle: the pre-S-ui-33 shape (fresh per-cell
// arrow prop) re-renders every cell on every tick.
//
// The "parent state tick" per screen is real, not a re-call: the pull-to-
// refresh handlers flip the screen's own useState (isRefreshing / the store
// loading flag) mid-await — the commit while a state flip is in flight is
// the tick the cards must survive.

// ── controlled hook host (shared idiom: watchHistoryFailures.test.tsx) ─────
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

// ── MediaCard double: REAL React.memo around a counting hook-free inner ───
// The inner is a plain function (no hooks), so the commit oracle below may
// call it directly — that call is exactly what React skips on a memo
// bailout. Counting it counts renders, honestly.
const mockCardRenders: { value: number } = { value: 0 };
jest.mock('../../components/media/MediaCard', () => {
  const actual = jest.requireActual('react');
  const inner = (_props: Record<string, unknown>) => {
    mockCardRenders.value += 1;
    return actual.createElement('MediaCardCountingCell', null);
  };
  return { MediaCard: actual.memo(inner) };
});

// ── store doubles (selector-applied hooks over mutable state, house idiom) ─
import type { MediaItem } from '../../types/media';
import type { Collection } from '../../types/collection';

const mockFavoritesStore: { current: Record<string, unknown> } = {
  current: null as never,
};
jest.mock('../../stores/useFavoritesStore', () => ({
  useFavoritesStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockFavoritesStore.current),
}));

const mockHistoryStore: { current: Record<string, unknown> } = {
  current: null as never,
};
jest.mock('../../stores/useWatchHistoryStore', () => ({
  useWatchHistoryStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockHistoryStore.current),
}));

const mockCollectionStore: { current: Record<string, unknown> } = {
  current: null as never,
};
jest.mock('../../stores/useCollectionStore', () => ({
  useCollectionStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockCollectionStore.current),
}));

// CI-sweep-1208: LibraryScreen's filter era grew the library-store seam
// (:100-101 `useLibraryStore((s) => s.filters / s.setFilters)`, feeding
// useMediaFilterControls + buildBrowseParams). A REAL zustand hook cannot run
// inside the HookHost — the host's jest.mock('react') provides no
// useSyncExternalStore, so the real one dies on the null dispatcher. The
// store enters as a selector-applied double per the Favorites/History/
// Collection idiom above; `filters: {}` mirrors the store's own seed
// (useLibraryStore.ts:75 `filters: {} as MediaFilters`), so hasActiveFilters
// is false and the memo-suvival law is exercised on the same tree it was
// authored against — no assertion weakens.
const mockLibraryStore: { current: Record<string, unknown> } = {
  current: { filters: {}, setFilters: jest.fn() },
};
jest.mock('../../stores/useLibraryStore', () => ({
  useLibraryStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockLibraryStore.current),
}));

// REST error door: fallback copy only (catalog pinned in api tests).
jest.mock('../../api/client', () => ({
  apiErrorMessage: (_err: unknown, fallback: string) => fallback,
}));

const mockGetLibraries = jest.fn();
const mockGetLibraryItems = jest.fn();
jest.mock('../../api/LibraryManager', () => ({
  libraryManager: {
    getLibraries: (...a: unknown[]) => mockGetLibraries(...a),
    getLibraryItems: (...a: unknown[]) => mockGetLibraryItems(...a),
    // CI-sweep-1208: the S-mobile-once-54 filter wave moved LibraryScreen's
    // grid load from getLibraryItems to the browse surface (browseMedia with
    // server-side filter params; src/screens/LibraryScreen.tsx:177). The
    // memo-survival law is about the RENDER path, not the transport, so the
    // double serves the same seeded {items,total} response through the new
    // method — the seeding at :402 and every assertion stay untouched.
    browseMedia: (...a: unknown[]) => mockGetLibraryItems(...a),
  },
}));

const mockNavigation = { navigate: jest.fn() };
const mockRoute = { params: { collectionId: 'C1' } };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => mockRoute,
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

import { createElement } from 'react';
import { FlatList, RefreshControl } from 'react-native';
import FavoritesScreen from '../../screens/FavoritesScreen';
import WatchHistoryScreen from '../../screens/WatchHistoryScreen';
import CollectionDetailScreen from '../../screens/CollectionDetailScreen';
import LibraryScreen from '../../screens/LibraryScreen';

// ── tree helpers (shared idiom) ─────────────────────────────────────────────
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

/** The stubbed MediaCard element type (the React.memo object) in this venue. */
const CardMemo = (
  jest.requireMock('../../components/media/MediaCard') as { MediaCard: unknown }
).MediaCard as { type: (props: Record<string, unknown>) => unknown };

// ── the commit oracle ───────────────────────────────────────────────────────
// React.memo's documented bailout contract: the wrapped component is NOT
// called when consecutive commits produce the same element type with
// shallow Object.is-equal props. Implementing THAT (and only that) is what
// lets this file count renders with no reconciler.
function shallowEqualProps(
  a: Record<string, unknown>,
  b: Record<string, unknown>
): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.is(a[k], b[k]));
}

/** Fiber memory: the last COMMITTED card element per list cell key. */
type Fibers = Map<string, El>;

/**
 * Re-invoke renderItem for every visible row (what VirtualizedList's
 * CellRenderer does each commit) and run the memo contract on the MediaCard
 * element produced. Returns how many cells React would render.
 */
function commitCells(list: El, fibers: Fibers): number {
  const renderItem = list.props.renderItem as (arg: {
    item: MediaItem;
  }) => unknown;
  const keyExtractor = list.props.keyExtractor as (item: MediaItem) => string;
  const data = list.props.data as MediaItem[];
  let renders = 0;
  for (const item of data) {
    const key = keyExtractor(item);
    const produced = renderItem({ item });
    // The card may sit under a wrapper (WatchHistory's Pressable,
    // CollectionDetail's remove-button View) — dive to the card element.
    const card =
      (isEl(produced) && produced.type === CardMemo && produced) ||
      findEls(produced, (el) => el.type === CardMemo)[0];
    expect(card).toBeTruthy();
    const prev = fibers.get(key);
    if (
      !prev ||
      prev.type !== card!.type ||
      !shallowEqualProps(prev.props, card!.props)
    ) {
      CardMemo.type(card!.props); // React calls the wrapped component
      renders += 1;
    }
    fibers.set(key, card!);
  }
  return renders;
}

const MOVIE: MediaItem = { id: 'M1', name: 'Big Movie', type: 'movie' };
const SHOW: MediaItem = { id: 'S1', name: 'Fine Show', type: 'series' };
const ROWS: MediaItem[] = [MOVIE, SHOW];

const COLLECTION: Collection = {
  id: 'C1',
  name: 'Road Trip',
  library_id: 'L1',
  smart_playlist_id: null,
  parent_id: null,
  sort_order: 0,
  is_smart: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const LIBRARY = { id: 'L1', name: 'Movies', type: 'video' };

function gridList(host: HookHost, opts: { numColumns?: number; horizontal?: boolean } = {}): El {
  const lists = findEls(host.tree, (el) => el.type === FlatList).filter(
    (el) =>
      (opts.horizontal === true) === (el.props.horizontal === true) &&
      (opts.numColumns === undefined || el.props.numColumns === opts.numColumns)
  );
  expect(lists).toHaveLength(1);
  return lists[0];
}

function refreshControlOf(): El {
  // RefreshControl is passed as a FlatList PROP, not children — pluck it off
  // the list element itself and pin the single-instance premise per screen.
  const rcs = findEls(host.tree, (el) => el.type === FlatList)
    .map((el) => el.props.refreshControl)
    .filter((rc: unknown) => isEl(rc) && rc.type === RefreshControl);
  expect(rcs).toHaveLength(1);
  return rcs[0] as El;
}

let host: HookHost;

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockCardRenders.value = 0;
  mockNavigation.navigate.mockClear();
  mockFavoritesStore.current = {
    items: ROWS,
    loading: false,
    error: null,
    hasMore: false,
    loadFavorites: jest.fn().mockResolvedValue(undefined),
  };
  mockHistoryStore.current = {
    items: ROWS,
    loading: false,
    error: null,
    loadHistory: jest.fn().mockResolvedValue(undefined),
    deleteItem: jest.fn().mockResolvedValue(undefined),
    clearHistory: jest.fn().mockResolvedValue(undefined),
  };
  mockCollectionStore.current = {
    currentCollection: COLLECTION,
    currentItems: ROWS,
    currentLoading: false,
    currentError: null,
    loadCollection: jest.fn().mockResolvedValue(undefined),
    removeItem: jest.fn().mockResolvedValue(undefined),
    refresh: jest.fn().mockResolvedValue(undefined),
  };
  mockGetLibraries.mockResolvedValue([LIBRARY]);
  mockGetLibraryItems.mockResolvedValue({ items: ROWS });
});

afterEach(() => {
  (console.error as jest.Mock).mockRestore();
});

async function mount(screen: () => unknown, settleCommits = 1): Promise<HookHost> {
  host = new HookHost();
  host.render(() => (screen as unknown as () => unknown)());
  await flush();
  for (let i = 0; i < settleCommits; i++) {
    host.rerender();
    await flush();
  }
  return host;
}

describe('S-ui-33 — MediaCard memo survives a parent state tick (render count)', () => {
  it('Favorites: 2 cells render on mount, ZERO re-render across two isRefreshing ticks', async () => {
    await mount(FavoritesScreen as unknown as () => unknown);
    const list = gridList(host);
    const fibers: Fibers = new Map();

    expect(commitCells(list, fibers)).toBe(2); // first commit renders cells
    expect(mockCardRenders.value).toBe(2);

    // A REAL parent state tick: pull-to-refresh flips isRefreshing (screen
    // useState) while the store fetch is in flight — the render body re-runs
    // with mid-tick state, exactly the case the stable seam must survive.
    const rc = refreshControlOf();
    (rc.props.onRefresh as () => void)();
    host.rerender();
    expect(commitCells(gridList(host), fibers)).toBe(0);

    await flush(); // loadFavorites resolves; isRefreshing flips back
    host.rerender();
    expect(commitCells(gridList(host), fibers)).toBe(0);
    expect(mockCardRenders.value).toBe(2); // count NEVER grew past mount
  });

  it('WatchHistory: the Pressable-wrapped card survives the refresh tick', async () => {
    await mount(WatchHistoryScreen as unknown as () => unknown);
    const list = gridList(host);
    const fibers: Fibers = new Map();

    expect(commitCells(list, fibers)).toBe(2);

    const rc = refreshControlOf();
    (rc.props.onRefresh as () => void)();
    host.rerender();
    expect(commitCells(gridList(host), fibers)).toBe(0);

    await flush();
    host.rerender();
    expect(commitCells(gridList(host), fibers)).toBe(0);
    expect(mockCardRenders.value).toBe(2);

    // The Pressable hold law is intact INSIDE the memoized seam: quick tap
    // navigates via the item-taking seam (S-ui-47 owns the hold arm).
    const card = findEls(
      (list.props.renderItem as (a: { item: MediaItem }) => El)({ item: SHOW }),
      (el) => el.type === CardMemo
    )[0];
    expect(card.props.onPress).toBeUndefined();
    (card.props.onPressItem as (i: MediaItem) => void)(SHOW);
    expect(mockNavigation.navigate).toHaveBeenCalledWith('MediaDetail', { itemId: 'S1' });
  });

  it('CollectionDetail: survives a store-driven loading tick, editable row shape stable', async () => {
    await mount(CollectionDetailScreen as unknown as () => unknown);
    const list = gridList(host);
    const fibers: Fibers = new Map();

    expect(commitCells(list, fibers)).toBe(2);

    // This screen has no local refresh flag; its parent re-render arrives as
    // store-snapshot churn — same rows, loading selector flips.
    mockCollectionStore.current.currentLoading = true;
    host.rerender();
    expect(commitCells(gridList(host), fibers)).toBe(0);
    mockCollectionStore.current.currentLoading = false;
    host.rerender();
    expect(commitCells(gridList(host), fibers)).toBe(0);
    expect(mockCardRenders.value).toBe(2);
  });

  it('Library (M-MOBILE-69 exemplar): grid cells + BOTH extractors stable across the tick', async () => {
    await mount(LibraryScreen as unknown as () => unknown, 2);
    const grid = gridList(host, { numColumns: 2 });
    const fibers: Fibers = new Map();

    expect(commitCells(grid, fibers)).toBe(2);

    const rc = refreshControlOf();
    (rc.props.onRefresh as () => void)();
    host.rerender();
    expect(commitCells(gridList(host, { numColumns: 2 }), fibers)).toBe(0);
    await flush();
    host.rerender();
    expect(commitCells(gridList(host, { numColumns: 2 }), fibers)).toBe(0);
    expect(mockCardRenders.value).toBe(2);
  });

  it('two-sided: every patched grid carries module-scope (non-inline) keyExtractors with stable identity', async () => {
    await mount(FavoritesScreen as unknown as () => unknown);
    const favExtractor = gridList(host).props.keyExtractor;
    host.rerender();
    expect(gridList(host).props.keyExtractor).toBe(favExtractor);

    await mount(WatchHistoryScreen as unknown as () => unknown);
    const histExtractor = gridList(host).props.keyExtractor;
    host.rerender();
    expect(gridList(host).props.keyExtractor).toBe(histExtractor);
    expect(histExtractor).not.toBe(favExtractor); // module-scope per file, not one shared monster

    await mount(CollectionDetailScreen as unknown as () => unknown);
    const colExtractor = gridList(host).props.keyExtractor;
    host.rerender();
    expect(gridList(host).props.keyExtractor).toBe(colExtractor);

    // LibraryScreen: both the tabs rail AND the grid.
    await mount(LibraryScreen as unknown as () => unknown, 2);
    const tabs = gridList(host, { horizontal: true });
    const grid = gridList(host, { numColumns: 2 });
    const tabsK = tabs.props.keyExtractor;
    const gridK = grid.props.keyExtractor;
    host.rerender();
    expect(gridList(host, { horizontal: true }).props.keyExtractor).toBe(tabsK);
    expect(gridList(host, { numColumns: 2 }).props.keyExtractor).toBe(gridK);
    // Both extract keys by id (the identity the grid needs to survive).
    expect((tabsK as (i: { id: string }) => string)(LIBRARY)).toBe('L1');
    expect((gridK as (i: MediaItem) => string)(MOVIE)).toBe('M1');

    // Convict the inline-arrow era at the element level: an extractor is
    // only stable if hoisted — a fresh closure fails Object.is, which is why
    // the screens above must (and do) pass module consts.
    const inline = (item: MediaItem) => item.id;
    expect(inline === ((i: MediaItem) => i.id)).toBe(false); // fresh refs never compare equal
  });

  it('control (oracle teeth): a fresh per-cell arrow prop defeats the memo', () => {
    // The pre-S-ui-33 shape, driving the SAME oracle the screens above use.
    // If this ever "bails", the harness is broken and the law above is a lie.
    const renderCells = () =>
      ROWS.map((item) =>
        createElement(CardMemo as never, {
          item,
          onPress: () => undefined, // fresh arrow every commit
        })
      );
    const fibers: Fibers = new Map();
    const first = renderCells();
    let renders = 0;
    for (const el of first) {
      const key = (el.props as { item: MediaItem }).item.id;
      const prev = fibers.get(key);
      if (!prev || !shallowEqualProps(prev.props, el.props)) {
        CardMemo.type(el.props);
        renders += 1;
      }
      fibers.set(key, el);
    }
    expect(renders).toBe(2);
    const second = renderCells();
    renders = 0;
    for (const el of second) {
      const key = (el.props as { item: MediaItem }).item.id;
      const prev = fibers.get(key);
      if (!prev || !shallowEqualProps(prev.props, el.props)) {
        CardMemo.type(el.props);
        renders += 1;
      }
      fibers.set(key, el);
    }
    expect(renders).toBe(2); // NOT zero: the memo was defeated — teeth proven
  });

  it('the REAL MediaCard is a React.memo component (the count premise holds on master)', () => {
    const real = jest.requireActual('../../components/media/MediaCard') as {
      MediaCard: { $$typeof: symbol };
    };
    expect(real.MediaCard.$$typeof).toBe(Symbol.for('react.memo'));
  });
});
