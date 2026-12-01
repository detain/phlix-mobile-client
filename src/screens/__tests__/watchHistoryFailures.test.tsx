/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/watchHistoryFailures.test.tsx
//
// phlix-mobile-ui-030: the delete/clear catch arms used to swallow every
// mutation failure with the comment "Error is handled in store" — but the
// store's `error` only reaches the screen through the render gate
// `error && items.length === 0`, so a rejected remove/clear over a NON-EMPTY
// list left the user with zero feedback (the dialog closed, the rows stayed,
// nothing said it failed). The law: a rejected mutation over an intact list
// still raises a user-visible failure. The store-error gate premise is wrong
// for mutations; the screen Alert is the surfacing (the store-side claim is
// routed to phlix-mobile-data).
//
// Driven through the repo's hook-host venue (no React renderer in test deps —
// see libraryFailure.test.tsx's rationale): the REAL screen's hooks, branches,
// alert choreography and render run; only collaborators are stubbed. The
// store double mimics the REAL store's failure contract (set error, re-throw).

// ── controlled hook host (ported from libraryFailure.test.tsx) ─────────────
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

// ── store double ───────────────────────────────────────────────────────────
// Mimics the REAL useWatchHistoryStore failure contract: on a rejected
// mutation it SETS `error` and RE-THROWS (useWatchHistoryStore.ts:65-85).
// The screen subscribes via selectors, so the double is a selector-applied
// hook over mockStore.current.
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
// src/api/__tests__/client.test.ts — same simplification as libraryFailure).
jest.mock('../../api/client', () => ({
  apiErrorMessage: (_err: unknown, fallback: string) => fallback,
}));

const mockNavigation = { navigate: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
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

import { Alert, FlatList, Text, TouchableOpacity } from 'react-native';
import WatchHistoryScreen from '../WatchHistoryScreen';

const ErrorViewStub = (
  jest.requireMock('../../components/ui/ErrorView') as { ErrorView: unknown }
).ErrorView;

// ── tree helpers ───────────────────────────────────────────────────────────
type El = { type: unknown; props: Record<string, unknown> };
type AlertArgs = [string, string?, Array<{ text: string; onPress?: () => unknown }> ?];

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

function freshStore() {
  mockStore.current = {
    items: [MOVIE, SHOW],
    loading: false,
    error: null,
    loadHistory: jest.fn().mockResolvedValue(undefined),
    deleteItem: jest.fn().mockResolvedValue(undefined),
    clearHistory: jest.fn().mockResolvedValue(undefined),
  };
}

async function mount() {
  host = new HookHost();
  host.render(() => (WatchHistoryScreen as unknown as () => unknown)());
  await flush();
  return host.rerender();
}

/** The Pressable wrapping a card row (renderItem product). */
function rowPressable(item: MediaItem): El {
  const list = findEls(host.tree, (el) => el.type === FlatList)[0];
  const renderItem = list.props.renderItem as (arg: { item: MediaItem }) => El;
  return renderItem({ item });
}

/** The header "Clear All" button (the destructive entry point). */
function clearAllButton(): El {
  const btns = findEls(
    host.tree,
    (el) =>
      el.type === TouchableOpacity &&
      findEls(el.props.children, (c) => c.type === Text && c.props.children === 'Clear All').length === 1,
  );
  expect(btns).toHaveLength(1);
  return btns[0];
}

const errorViews = () => findEls(host.tree, (el) => el.type === ErrorViewStub);

/** Fire the destructive button of the confirmation dialog captured at `index`. */
async function pressDestructive(alertSpy: jest.SpyInstance, index: number) {
  const call = alertSpy.mock.calls[index] as unknown as AlertArgs;
  const buttons = call[2];
  expect(Array.isArray(buttons)).toBe(true);
  // The confirm dialog must gate the mutation (M-MOBILE-40 destructive law
  // preserved); its last button is the destructive arm.
  expect(typeof buttons![1].onPress).toBe('function');
  await buttons![1].onPress!();
}

let host: HookHost;
let alertSpy: jest.SpyInstance;

beforeEach(() => {
  freshStore();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

afterEach(() => {
  alertSpy.mockRestore();
  (console.error as jest.Mock).mockRestore();
});

describe('phlix-mobile-ui-030 — watch-history mutation failures surface over an intact list', () => {
  it('rejected deleteItem over a non-empty list raises a "Remove Failed" Alert (was silently swallowed)', async () => {
    // The REAL store contract: set error, re-throw. The screen's render gate
    // (error && items.length === 0) can never fire here — the Alert is the
    // ONLY user-visible surfacing.
    mockStore.current.deleteItem = jest.fn(async () => {
      mockStore.current.error = 'Failed to delete item';
      throw new Error('server exploded');
    });

    await mount();
    expect(errorViews()).toHaveLength(0); // non-empty list: gate stays shut

    const pressable = rowPressable(MOVIE);
    (pressable.props.onLongPress as () => void)(); // S-ui-47 owns the gesture law; here it is the entry point
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][0]).toBe('Remove from History');
    expect(String(alertSpy.mock.calls[0][1])).toContain('Big Movie');

    await pressDestructive(alertSpy, 0);
    await flush();
    host.rerender();

    // The fix: a second, failure Alert — the swallow era ended at call #1.
    expect(alertSpy).toHaveBeenCalledTimes(2);
    const failure = alertSpy.mock.calls[1] as unknown as AlertArgs;
    expect(failure[0]).toBe('Remove Failed');
    expect(failure[1]).toBe('Could not remove that item from your watch history.');

    // The rows stay (the failure is disclosed, not papered over by a wipe),
    // and the store-error render gate is still shut — proving the Alert, not
    // the ErrorView, is what the user sees.
    expect(errorViews()).toHaveLength(0);
    expect(mockStore.current.items).toHaveLength(2);
    expect(mockStore.current.error).toBe('Failed to delete item');
  });

  it('rejected clearHistory over a non-empty list raises a "Clear Failed" Alert', async () => {
    mockStore.current.clearHistory = jest.fn(async () => {
      mockStore.current.error = 'Failed to clear history';
      throw new Error('read-only replica');
    });

    await mount();
    expect(errorViews()).toHaveLength(0);

    (clearAllButton().props.onPress as () => void)();
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][0]).toBe('Clear Watch History');

    await pressDestructive(alertSpy, 0);
    await flush();
    host.rerender();

    expect(alertSpy).toHaveBeenCalledTimes(2);
    const failure = alertSpy.mock.calls[1] as unknown as AlertArgs;
    expect(failure[0]).toBe('Clear Failed');
    expect(failure[1]).toBe('Could not clear your watch history.');

    expect(errorViews()).toHaveLength(0);
    expect(mockStore.current.items).toHaveLength(2);
  });

  it('control: a SUCCESSFUL delete raises no failure Alert (confirm only)', async () => {
    // Teeth guard: the failure Alert must be confined to the rejected path —
    // a happy remove must not double-alert.
    await mount();

    const pressable = rowPressable(SHOW);
    (pressable.props.onLongPress as () => void)();
    await pressDestructive(alertSpy, 0);
    await flush();
    host.rerender();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(mockStore.current.deleteItem).toHaveBeenCalledWith('S1');
  });

  it('control: Clear All on an EMPTY list never opens the dialog (existing guard kept)', async () => {
    mockStore.current.items = [];
    await mount();

    const clearBtn = findEls(
      host.tree,
      (el) => el.type === TouchableOpacity,
    );
    expect(clearBtn).toHaveLength(0); // header actions hide when items.length === 0
    expect(alertSpy).not.toHaveBeenCalled();
  });
});
