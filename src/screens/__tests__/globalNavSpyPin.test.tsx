/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/globalNavSpyPin.test.tsx
//
// mobile-ui-019 (S-mui-017) demo pin: a screen's press→navigate
// is observable through the GLOBAL jest.setup.js mock ALONE — this file
// deliberately carries no `jest.mock('@react-navigation/native')` override.
// Before the cure, setup's factory returned a fresh `{ navigate: jest.fn(),
// goBack: jest.fn() }` on every useNavigation() call, so the only way to see
// a navigation call was the hand-rolled mockNavigation precedent
// (PlayerScreen.test.tsx, re-copied by the pollLatch tests); every screen
// that didn't override had its nav laws silently unassertable.
//
// The pin proves the three halves of the acceptance: (1) one module-stable
// spy pair per test lifetime, (2) the pair resets between tests (the second
// press below is call #1, not call #2), (3) a real screen's card press →
// navigate('MediaDetail') reads straight off the shared spy. The venue is
// the repo's hook-host idiom (see watchHistoryFailures.test.tsx — same
// screen, same store double); only the nav mock is absent, on purpose.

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

// ── store double (house idiom: selector-applied hook over mutable state) ───
import type { MediaItem } from '../../types/media';

interface MockStoreState {
  items: MediaItem[];
  loading: boolean;
  error: string | null;
  loadHistory: jest.Mock;
  deleteItem: jest.Mock;
  clearHistory: jest.Mock;
}

const mockStore: { current: MockStoreState } = { current: null as never };

jest.mock('../../stores/useWatchHistoryStore', () => ({
  useWatchHistoryStore: (selector: (s: MockStoreState) => unknown) =>
    selector(mockStore.current),
}));

// The REST error door: fallback copy only (its catalog is pinned in
// src/api/__tests__/client.test.ts — same simplification as watchHistoryFailures).
jest.mock('../../api/client', () => ({
  apiErrorMessage: (_err: unknown, fallback: string) => fallback,
}));

// NO jest.mock('@react-navigation/native') HERE — that absence is the law
// under test. The screen resolves useNavigation through the global setup
// mock, which now hands out the one stable spy pair.

jest.mock('../../utils/useFocusRefetch', () => ({
  useFocusRefetch: (_fn: () => unknown) => undefined,
}));
jest.mock('../../utils/haptics', () => ({
  fireHaptic: jest.fn(),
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
import { navigationSpy } from '../../__tests__/harness/navigationSpy';
import WatchHistoryScreen from '../WatchHistoryScreen';

const MediaCardDouble = (
  jest.requireMock('../../components/media/MediaCard') as { MediaCard: unknown }
).MediaCard;

// ── tree helpers (shared idiom: watchHistoryFailures.test.tsx) ─────────────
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

const MOVIE: MediaItem = { id: 'M1', name: 'Big Movie', type: 'movie' };
const SHOW: MediaItem = { id: 'S1', name: 'Fine Show', type: 'series' };

let host: HookHost;

async function mount() {
  mockStore.current = {
    items: [MOVIE, SHOW],
    loading: false,
    error: null,
    loadHistory: jest.fn().mockResolvedValue(undefined),
    deleteItem: jest.fn().mockResolvedValue(undefined),
    clearHistory: jest.fn().mockResolvedValue(undefined),
  };
  host = new HookHost();
  host.render(() => (WatchHistoryScreen as unknown as () => unknown)());
  await flush();
  return host.rerender();
}

/** Fire the card seam for `item`: the element MediaCard actually receives. */
async function pressCard(item: MediaItem) {
  const list = findEls(host.tree, (el) => el.type === FlatList)[0];
  const renderItem = list.props.renderItem as (arg: { item: MediaItem }) => El;
  const cell = renderItem({ item });
  const card = findEls(cell, (el) => el.type === MediaCardDouble)[0];
  (card.props.onPressItem as (i: MediaItem) => void)(item);
}

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  (console.error as jest.Mock).mockRestore();
});

describe('S-mui-017 demo pin — the global nav mock is one observable spy', () => {
  it('useNavigation() hands out the SAME stable pair on every call', () => {
    const nav = jest.requireMock('@react-navigation/native') as {
      useNavigation: () => Record<string, unknown>;
    };
    // The pre-cure shape (fresh object per call) reddens both of these.
    expect(nav.useNavigation()).toBe(nav.useNavigation());
    expect(nav.useNavigation()).toBe(navigationSpy);
    // goBack is part of the same observable pair.
    expect(navigationSpy.goBack).toBe(nav.useNavigation().goBack);
  });

  it("WatchHistoryScreen card press → navigate('MediaDetail') is observable with NO local module mock", async () => {
    expect(navigationSpy.navigate).not.toHaveBeenCalled(); // reset between tests
    await mount();
    await pressCard(MOVIE);
    expect(navigationSpy.navigate).toHaveBeenCalledTimes(1);
    expect(navigationSpy.navigate).toHaveBeenCalledWith('MediaDetail', {
      itemId: 'M1',
    });
  });

  it('a second test starts clean: its press is call #1, not call #2', async () => {
    // The setup afterEach resets the pair — this same spy saw a call in the
    // test above, and it must be empty here.
    expect(navigationSpy.navigate).not.toHaveBeenCalled();
    await mount();
    await pressCard(SHOW);
    expect(navigationSpy.navigate).toHaveBeenCalledTimes(1);
    expect(navigationSpy.navigate).toHaveBeenCalledWith('MediaDetail', {
      itemId: 'S1',
    });
  });
});
