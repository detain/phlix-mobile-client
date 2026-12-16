/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/sequencedLoaders.test.tsx
//
// S-ui-20 (phlix-mobile-ui-025 / phlix-mobile-ui-026): the sequenced-loader
// race pin — TWO OVERLAPPING LOADS, THE STALE RESPONSE MUST NOT PAINT —
// driven through the REAL screens on the repo's hook host (no React renderer
// in test deps; venue ported from LibraryScreen.loadMore.test.tsx):
//
//   * HomeScreen: mount vs focus-refetch overlap. The older run's rails, its
//     per-library item pages, and its spinner release must ALL lose to the
//     newer run (the three-door refetch used to be last-writer-in-time).
//   * MusicScreen: the pagination latch. The old guard read `tracksLoading`
//     through the render closure, so a same-tick burst of onEndReached fired
//     two requests for the SAME offset; the latch is now a ref, and the
//     cursor lives in a ref written only when a page lands (MOB-S6 shape).

// ── controlled hook host (ported from LibraryScreen.loadMore.test.tsx) ─────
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

  useMemo<F>(fn: () => F, deps?: unknown[]): F {
    const i = this.cursor++;
    const prev = this.slots[i] as { value: F; deps?: unknown[] } | undefined;
    const same =
      !!prev &&
      !!deps &&
      !!prev.deps &&
      deps.length === prev.deps.length &&
      deps.every((d, j) => Object.is(d, (prev.deps as unknown[])[j]));
    if (same) return prev!.value;
    const value = fn();
    this.slots[i] = { value, deps };
    return value;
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

  // Unmount semantics ported verbatim from the direct hook test's host
  // (src/__tests__/utils/useAppActiveInterval.test.ts): run every effect
  // cleanup, then drop the slots. Without it, a screen that mounts
  // useAppActiveInterval leaves its REAL setInterval scheduled after the
  // suite ends — the leak --detectOpenHandles named as the cause of the
  // chronic "Jest did not exit" on the 60 s Recently-Added poll.
  unmount(): void {
    for (const slot of this.slots) {
      const cleanup = (slot as EffectSlot | undefined)?.cleanup;
      if (typeof cleanup === 'function') cleanup();
    }
    this.slots = [];
    this.renderFn = null;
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

// `mock`-prefixed so the jest.mock factories below may reference it (jest rule).
const mockHost: { current: HookHost | null } = { current: null };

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

// Deterministic RN surface — only the element types and the one hook the
// screens touch. (Global jest.setup react-native mock is replaced here, not
// extended: the useAppActiveInterval.test.ts precedent.)
jest.mock('react-native', () => ({
  View: 'View',
  ScrollView: 'ScrollView',
  FlatList: 'FlatList',
  RefreshControl: 'RefreshControl',
  TouchableOpacity: 'TouchableOpacity',
  Text: 'Text',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  useWindowDimensions: () => ({ width: 400, height: 800 }),
  // CI-sweep-1208: HomeScreen's notification poll now mounts through
  // useAppActiveInterval (:251-257), which reads AppState.currentState at
  // arm-time and subscribes for 'change'. The file's react-native mock is a
  // closed object literal, so the seam enters as the RN jest preset's shape:
  // foreground state + a removable subscription.
  AppState: {
    currentState: 'active',
    addEventListener: (_type: string, _handler: unknown) => ({
      remove: jest.fn(),
    }),
  },
}));

// ── collaborator mocks ─────────────────────────────────────────────────────
const mockGetRecentlyAdded = jest.fn();
const mockGetLibraries = jest.fn();
const mockGetLibraryItems = jest.fn();
jest.mock('../../api/LibraryManager', () => ({
  libraryManager: {
    getRecentlyAdded: (...a: unknown[]) => mockGetRecentlyAdded(...a),
    getLibraries: (...a: unknown[]) => mockGetLibraries(...a),
    getLibraryItems: (...a: unknown[]) => mockGetLibraryItems(...a),
  },
}));
jest.mock('../../api/UserManager', () => ({
  userManager: { getContinueWatching: jest.fn() },
}));
const mockGetTracks = jest.fn();
jest.mock('../../api/MusicManager', () => ({
  musicManager: { getTracks: (...a: unknown[]) => mockGetTracks(...a) },
}));
jest.mock('../../api/client', () => ({
  apiErrorMessage: (_err: unknown, fallback: string) => fallback,
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn() }),
}));
// Capture the focus-refetch callbacks: firing them is how the overlap that
// M-MOBILE-17 introduced (mount fetch vs re-focus fetch) gets driven.
const mockFocusCbs: Array<() => unknown> = [];
jest.mock('../../utils/useFocusRefetch', () => ({
  useFocusRefetch: (cb: () => unknown) => {
    mockFocusCbs.push(cb);
  },
}));
const mockAuthState = { user: null };
jest.mock('../../stores/useAuthStore', () => ({
  useAuthStore: (selector: (s: { user: unknown }) => unknown) =>
    selector(mockAuthState),
}));
// CI-sweep-1208: HomeScreen's notification poll grew the settings-store seam
// (:215 `useSettingsStore((state) => state.enableNotifications)`, and the
// flag gates useAppActiveInterval at :257). A REAL zustand hook cannot run
// inside the HookHost — the host's jest.mock('react') provides no
// useSyncExternalStore, so the real one dies on the null dispatcher. The
// store enters as a selector-applied double per the useAuthStore idiom
// above; `true` mirrors the store's default (useSettingsStore.ts:169), so
// the interval-gated rails stay live exactly as under the real store.
const mockSettingsState = { enableNotifications: true };
jest.mock('../../stores/useSettingsStore', () => ({
  useSettingsStore: (selector: (s: { enableNotifications: boolean }) => unknown) =>
    selector(mockSettingsState),
}));
const mockMusicStoreState = {
  artists: [],
  artistsLoading: false,
  artistsError: null,
  loadArtists: jest.fn(),
  albums: [],
  albumsLoading: false,
  albumsError: null,
  loadAlbums: jest.fn(),
};
jest.mock('../../stores/useMusicStore', () => ({
  useMusicStore: (selector: (s: unknown) => unknown) =>
    selector(mockMusicStoreState),
}));
jest.mock('../../components/layout', () => ({ SafeContainer: () => null }));
jest.mock('../../components/media/MediaList', () => ({ MediaList: () => null }));
jest.mock('../../components/media/ContinueWatching', () => ({
  ContinueWatching: () => null,
}));
jest.mock('../../components/ui/EmptyState', () => ({ EmptyState: () => null }));
jest.mock('../../components/ui/LoadingSpinner', () => ({
  LoadingSpinner: () => null,
}));
jest.mock('../../components/ui/ErrorView', () => ({ ErrorView: () => null }));
jest.mock('../../components/ui/ContentSkeleton', () => ({
  GridSkeleton: () => null,
}));

import HomeScreen from '../HomeScreen';
import MusicScreen from '../MusicScreen';

const MediaListStub = (
  jest.requireMock('../../components/media/MediaList') as { MediaList: unknown }
).MediaList;
const GridSkeletonStub = (
  jest.requireMock('../../components/ui/ContentSkeleton') as {
    GridSkeleton: unknown;
  }
).GridSkeleton;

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

const hasText = (node: unknown, want: string): boolean =>
  findEls(node, (el) => el.props.children === want).length > 0;

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
};

const rail = (h: HookHost, title: string): El | undefined =>
  findEls(h.tree, (el) => el.type === MediaListStub && el.props.title === title)[0];

const itemsOf = (el: El | undefined): unknown[] =>
  ((el?.props.items ?? []) as unknown[]);

let host: HookHost;

beforeEach(() => {
  mockGetRecentlyAdded.mockReset();
  mockGetLibraries.mockReset();
  mockGetLibraryItems.mockReset();
  mockGetTracks.mockReset();
  mockFocusCbs.length = 0;
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  (console.error as jest.Mock).mockRestore();

  // Host unmount (see HookHost.unmount): tears down the AppState
  // subscription AND clears the live poll interval HomeScreen arms at
  // mount — the handle that kept the jest process alive after 202/3048 green.
  host?.unmount();
});

// ── HomeScreen: mount vs focus-refetch overlap ─────────────────────────────
describe('S-ui-20 — HomeScreen mount vs focus-refetch overlap (phlix-mobile-ui-025)', () => {
  const NEW = [{ id: 'new', title: 'New' }];
  const OLD = [{ id: 'old', title: 'Old' }];

  it('drops the stale run rails: the older response must not paint over the newer', async () => {
    const dA1 = deferred<unknown[]>();
    const dA2 = deferred<unknown[]>();
    // Run A (mount) stalls; run B (focus-refetch) resolves instantly.
    mockGetRecentlyAdded
      .mockReturnValueOnce(dA1.promise)
      .mockReturnValueOnce(Promise.resolve(NEW));
    mockGetLibraries
      .mockReturnValueOnce(dA2.promise)
      .mockReturnValueOnce(Promise.resolve([]));

    host = new HookHost();
    host.render(() => (HomeScreen as unknown as () => unknown)());
    await flush();

    // Fire the focus-refetch while A is still in flight — this is the M-MOBILE-17 overlap.
    const focusCb = mockFocusCbs[mockFocusCbs.length - 1] as () => Promise<void>;
    focusCb(); // fire the overlap without awaiting — the stale run must lose regardless
    await flush();
    host.rerender();

    expect(itemsOf(rail(host, 'Recently Added')).map((t) => (t as { id: string }).id)).toEqual(['new']);

    // Now let the OLD run finish — every door it paints through must be guarded.
    dA1.resolve(OLD);
    dA2.resolve([{ id: 'L1', name: 'Movies', type: 'movie' }]);
    await flush();
    host.rerender();

    expect(itemsOf(rail(host, 'Recently Added')).map((t) => (t as { id: string }).id)).toEqual(['new']);
    expect(rail(host, 'Movies')).toBeUndefined();
  });

  it('spinner ownership: a superseded completion must not clear the spinner a newer run owns', async () => {
    const dA1 = deferred<unknown[]>();
    const dA2 = deferred<unknown[]>();
    const dB1 = deferred<unknown[]>();
    const dB2 = deferred<unknown[]>();
    mockGetRecentlyAdded
      .mockReturnValueOnce(dA1.promise)
      .mockReturnValueOnce(dB1.promise);
    mockGetLibraries
      .mockReturnValueOnce(dA2.promise)
      .mockReturnValueOnce(dB2.promise);

    host = new HookHost();
    host.render(() => (HomeScreen as unknown as () => unknown)());
    await flush();

    // A paints nothing yet (spinner up); B opens while A is still in flight.
    const focusCb = mockFocusCbs[mockFocusCbs.length - 1] as () => Promise<void>;
    focusCb(); // fire the overlap without awaiting — the stale run must lose regardless
    await flush();

    // A completes LAST chronologically but SUPERSEDED: rails stay un-painted
    // and the spinner must remain up because B owns it now.
    dA1.resolve(OLD);
    dA2.resolve([]);
    await flush();
    host.rerender();
    expect(findEls(host.tree, (el) => el.type === GridSkeletonStub).length).toBe(1);

    // B completes — rails paint, spinner clears.
    dB1.resolve(NEW);
    dB2.resolve([]);
    await flush();
    host.rerender();
    expect(findEls(host.tree, (el) => el.type === GridSkeletonStub).length).toBe(0);
    expect(itemsOf(rail(host, 'Recently Added'))).toEqual(NEW);
  });

  it('per-library item pages are sequenced too: a stale page cannot clobber the newer map', async () => {
    const LIB = { id: 'L1', name: 'Movies', type: 'movie' };
    const FRESH = [{ id: 'fresh', title: 'Fresh' }];
    const STALE = [{ id: 'stale', title: 'Stale' }];
    const dAi = deferred<{ items: unknown[] }>();
    mockGetRecentlyAdded.mockResolvedValue([]);
    mockGetLibraries.mockResolvedValue([LIB]);
    mockGetLibraryItems
      .mockReturnValueOnce(dAi.promise)
      .mockReturnValueOnce(Promise.resolve({ items: FRESH }));

    host = new HookHost();
    host.render(() => (HomeScreen as unknown as () => unknown)());
    await flush();
    host.rerender();
    // Run A painted no map yet (its item page is pending; spinner still up).
    expect(mockGetLibraryItems).toHaveBeenCalledTimes(1);

    // Run B starts and lands COMPLETELY while A's item page is outstanding.
    const focusCb = mockFocusCbs[mockFocusCbs.length - 1] as () => Promise<void>;
    await focusCb();
    await flush();
    host.rerender();
    expect(itemsOf(rail(host, 'Movies'))).toEqual(FRESH);

    // A's stale item page arrives — it must be discarded.
    dAi.resolve({ items: STALE });
    await flush();
    host.rerender();
    expect(itemsOf(rail(host, 'Movies'))).toEqual(FRESH);
  });
});

// ── MusicScreen: pagination latch (phlix-mobile-ui-026) ────────────────────
describe('S-ui-20 — MusicScreen pagination latch', () => {
  const page = (from: number, n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: `t${from + i}`, name: `Tr${from + i}` }));

  const tracksTabButton = (h: HookHost) =>
    findEls(h.tree, (el) => el.type === 'TouchableOpacity' && hasText(el, 'Tracks'))[0];

  const tracksGrid = (h: HookHost) =>
    findEls(h.tree, (el) => el.type === 'FlatList')[0];

  it('same-tick burst fetches exactly one page, and the cursor ref defeats the stale-offset closure', async () => {
    // Queue the first page BEFORE the tab press: the lazy effect fires the
    // request synchronously during the commit that switches segments.
    mockGetTracks.mockResolvedValueOnce({ tracks: page(0, 50), total: 200 });
    host = new HookHost();
    host.render(() => (MusicScreen as unknown as () => unknown)());
    await flush();

    // Switch to the tracks tab — the lazy effect fetches the first page.
    (tracksTabButton(host).props.onPress as () => void)();
    host.rerender();
    await flush();
    expect(mockGetTracks).toHaveBeenLastCalledWith({ limit: 50, offset: 0 });
    host.rerender();
    expect(((tracksGrid(host).props.data ?? []) as unknown[]).length).toBe(50);

    // The burst: onEndReached fires twice in the same tick from the SAME
    // render closure. The old state-as-guard read tracksLoading through the
    // closure and fired two identical-offset requests; the ref latch must
    // admit exactly ONE.
    const dP2 = deferred<unknown>();
    const dP3 = deferred<unknown>();
    mockGetTracks.mockReturnValueOnce(dP2.promise).mockReturnValueOnce(dP3.promise);
    const fire = tracksGrid(host).props.onEndReached as () => void;
    fire();
    fire();
    expect(mockGetTracks).toHaveBeenCalledTimes(2); // 1 first-page + 1 burst page
    expect(mockGetTracks).toHaveBeenLastCalledWith({ limit: 50, offset: 50 });

    dP2.resolve({ tracks: page(50, 50), total: 200 });
    await flush();
    host.rerender();
    expect(((tracksGrid(host).props.data ?? []) as unknown[]).length).toBe(100);

    // STALE closure: `fire` captured the render where tracks.length was 50
    // (under the old code it would recompute offset=50 from the stale state
    // and re-append page 2). The offset now lives in a ref written only on
    // landing → next request reads 100.
    fire();
    expect(mockGetTracks).toHaveBeenLastCalledWith({ limit: 50, offset: 100 });
    dP3.resolve({ tracks: page(100, 10), total: 200 });
    await flush();
    host.rerender();

    const data = (tracksGrid(host).props.data ?? []) as Array<{ id: string }>;
    expect(data.length).toBe(110);
    expect(new Set(data.map((t) => t.id)).size).toBe(110);
  });
});
