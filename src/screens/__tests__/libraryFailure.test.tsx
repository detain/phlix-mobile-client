/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/libraryFailure.test.tsx
//
// phlix-mobile-ui-029 (M-MOBILE-02 law, HomeScreen precedent): the libraries
// fetch used to carry an inline `.catch(() => [])` — every failure landed as
// an empty array, the outer setError path was dead code for this fetch, and a
// server hiccup rendered the cheerful "No Libraries" empty state with no way
// out. The law: a rejected getLibraries must render the ErrorView retry arm,
// and that retry must actually re-run the load.
//
// Driven through the repo's hook-host venue (no React renderer in test deps —
// see LibraryScreen.loadMore.test.tsx's rationale): the REAL screen's hooks,
// branches and render run; only I/O collaborators are stubbed.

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

// `mock`-prefixed so the jest.mock factory below may reference it (jest rule).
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
// The REST error door: a faithful stand-in for its thrown-message arm —
// S-ui-03 routed LibraryScreen's copy through apiErrorMessage (the real door
// renders a clean plain-Error message unchanged; its full catalog is pinned
// in src/api/__tests__/client.test.ts). The old fallback-only fake silently
// swallowed the raw copy ui-029 exists to pin.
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
// Captured so a test can fire the screen's background refetch exactly the
// way re-focus does (`loadLibraries(); loadLibraryItems(true)`).
const mockFocusRefetch: { current: (() => unknown) | null } = { current: null };
jest.mock('../../utils/useFocusRefetch', () => ({
  useFocusRefetch: (fn: () => unknown) => {
    mockFocusRefetch.current = fn;
  },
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

import { FlatList } from 'react-native';
import LibraryScreen from '../LibraryScreen';

// S-mobile-once-54: the filter half of the screen's state is the LIBRARY
// store now (filters + setFilters). The hook-host venue cannot run zustand
// (its useSyncExternalStore bypasses the controlled host), so the seam is
// mocked exactly like useSearchStore is in SearchScreen.test.tsx — a write-
// through selector over a plain state object.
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

const ErrorViewStub = (
  jest.requireMock('../../components/ui/ErrorView') as { ErrorView: unknown }
).ErrorView;
const EmptyStateStub = (
  jest.requireMock('../../components/ui/EmptyState') as { EmptyState: unknown }
).EmptyState;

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

/** Mount the screen, let the libraries fetch settle, render the result. */
async function mount() {
  host = new HookHost();
  host.render(() => (LibraryScreen as unknown as () => unknown)());
  await flush();
  host.rerender();
  await flush();
  return host.rerender();
}

const errorViews = () =>
  findEls(host.tree, (el) => el.type === ErrorViewStub);
const emptyStates = () =>
  findEls(host.tree, (el) => el.type === EmptyStateStub);
/** The horizontal library-tab strip (the grid is the numColumns=2 one). */
const tabsFlatList = (): El | undefined =>
  findEls(host.tree, (el) => el.type === FlatList && el.props.horizontal === true)[0];

let host: HookHost;

beforeEach(() => {
  mockGetLibraries.mockReset();
  mockBrowseMedia.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  (console.error as jest.Mock).mockRestore();
});

describe('phlix-mobile-ui-029 — libraries failure surfaces, never swallows', () => {
  it('a rejected getLibraries renders the ErrorView retry arm, not the empty state', async () => {
    mockGetLibraries.mockRejectedValue(new Error('Connection refused'));

    await mount();

    // The retry arm: message carried, onRetry wired (ErrorView renders its
    // Retry button exactly when onRetry is present).
    const errs = errorViews();
    expect(errs).toHaveLength(1);
    expect(errs[0].props.message).toBe('Connection refused');
    expect(typeof errs[0].props.onRetry).toBe('function');

    // The swallow era rendered "No Libraries" from EmptyState instead.
    expect(emptyStates()).toHaveLength(0);
  });

  it('the ErrorView retry re-runs the load and a successful retry renders the tabs', async () => {
    mockGetLibraries.mockRejectedValueOnce(new Error('offline'));
    await mount();
    expect(errorViews()).toHaveLength(1);

    mockGetLibraries.mockResolvedValueOnce([
      { id: 'L1', name: 'Movies', type: 'movie' },
    ]);
    mockBrowseMedia.mockResolvedValue({ items: [] });

    (errorViews()[0].props.onRetry as () => void)();
    await flush();
    host.rerender();

    expect(errorViews()).toHaveLength(0);
    expect(emptyStates()).toHaveLength(0);
    const tabs = tabsFlatList();
    expect(tabs).toBeDefined();
    expect(tabs!.props.data).toHaveLength(1);
  });

  it('a rejected background refetch over an intact library list keeps the list, no empty state', async () => {
    // Once libraries ARE on screen, a later failed refetch must not wipe the
    // list into the "No Libraries" EmptyState: the guard `error &&
    // libraries.length === 0` keeps the ErrorView for the cold-start case
    // only, and the loaded tabs stay browsable.
    mockGetLibraries.mockResolvedValue([
      { id: 'L1', name: 'Movies', type: 'movie' },
    ]);
    mockBrowseMedia.mockResolvedValue({ items: [] });
    await mount();
    expect(tabsFlatList()).toBeDefined();

    mockGetLibraries.mockRejectedValueOnce(new Error('server down'));
    await (mockFocusRefetch.current as () => Promise<unknown>)();
    await flush();
    host.rerender();

    expect(emptyStates()).toHaveLength(0);
    expect(tabsFlatList()!.props.data).toHaveLength(1);
  });
});
