/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/collectionsCreateSheetFailure.test.tsx
//
// phlix-mobile-client__ui::S-mui-009 (finding mobile-ui-010): the create
// sheet's openCreate() carried `catch { setLibraries([]) }` — a failed
// getLibraries landed as a silent empty picker, and "No libraries available"
// rendered as if it were truth. The law: the catch must route through
// apiErrorMessage to a user signal (Alert with Retry); this test fails when
// the catch falls back to the empty picker with no signal.
//
// Driven through the repo's hook-host venue (no React renderer in test deps —
// see LibraryScreen.loadMore.test.tsx / libraryFailure.test.tsx rationale):
// the REAL screen's hooks, branches and render run; only I/O collaborators
// are stubbed.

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

// ── collaborator mocks ─────────────────────────────────────────────────────
const mockGetLibraries = jest.fn();
jest.mock('../../api/LibraryManager', () => ({
  libraryManager: {
    getLibraries: (...a: unknown[]) => mockGetLibraries(...a),
  },
}));
// The REST error door: a faithful stand-in for its thrown-message arm — the
// real door renders a clean plain-Error message unchanged (its full catalog
// is pinned in src/api/__tests__/client.test.ts).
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
const mockFocusRefetch: { current: (() => unknown) | null } = { current: null };
jest.mock('../../utils/useFocusRefetch', () => ({
  useFocusRefetch: (fn: () => unknown) => {
    mockFocusRefetch.current = fn;
  },
}));
jest.mock('../../utils/haptics', () => ({ fireHaptic: jest.fn() }));
jest.mock('../../components/layout', () => ({
  SafeContainer: () => null,
}));
jest.mock('../../components/ui/ModalSheet', () => ({
  __esModule: true,
  default: () => null,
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

// The collections store seam: the hook-host venue cannot run zustand (its
// useSyncExternalStore bypasses the controlled host), so it is mocked as a
// write-through selector over a plain state object — same seam style as
// useLibraryStore in libraryFailure.test.tsx.
const mockCollectionStoreState = {
  collections: [] as Array<{
    id: string;
    name: string;
    is_smart?: boolean;
  }>,
  collectionsLoading: false,
  collectionsError: null as string | null,
  loadCollections: jest.fn(async () => undefined),
  createCollection: jest.fn(),
  deleteCollection: jest.fn(),
};
jest.mock('../../stores/useCollectionStore', () => ({
  useCollectionStore: (sel: (s: typeof mockCollectionStoreState) => unknown) =>
    sel(mockCollectionStoreState),
}));

import { Alert, Text, TouchableOpacity } from 'react-native';
import CollectionsScreen from '../CollectionsScreen';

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

const textsIn = (node: unknown): string[] =>
  findEls(node, (el) => el.type === Text).map((el) => {
    const kids = Array.isArray(el.props.children)
      ? el.props.children
      : [el.props.children];
    return kids.filter((k) => typeof k === 'string').join('');
  });

const flush = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
};

let host: HookHost;

async function mount() {
  host = new HookHost();
  host.render(() => (CollectionsScreen as unknown as () => unknown)());
  await flush();
  return host.rerender();
}

/** The header "+ New" button — its onPress IS openCreate, the path under test. */
function newButton(): El {
  const btn = findEls(
    host.tree,
    (el) =>
      el.type === TouchableOpacity &&
      typeof el.props.onPress === 'function' &&
      textsIn(el).includes('+ New')
  )[0];
  if (!btn) throw new Error('no + New button in the tree');
  return btn;
}

const openCreateSheet = async () => {
  (newButton().props.onPress as () => unknown)();
  await flush();
  host.rerender();
};

const pickerEmptyNotice = () =>
  textsIn(host.tree).includes('No libraries available');

const libraryOption = (name: string) =>
  findEls(
    host.tree,
    (el) => el.type === TouchableOpacity && textsIn(el).includes(name)
  )[0];

let alertSpy: jest.SpyInstance;

beforeEach(() => {
  mockGetLibraries.mockReset();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  alertSpy.mockRestore();
  (console.error as jest.Mock).mockRestore();
});

describe('phlix-mobile-client__ui::S-mui-009 — create-sheet library fetch failure is disclosed, never silent', () => {
  it('a rejected getLibraries routes through apiErrorMessage to an Alert, not silent setLibraries([])', async () => {
    mockGetLibraries.mockRejectedValue(new Error('Connection refused'));

    await mount();
    await openCreateSheet();

    // The user signal: exactly one Alert, the failure copy carried through
    // the REST error door. Pre-cure, the catch only did setLibraries([]) and
    // Alert.alert was never called — this assertion inverts on the old code.
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    const [title, message, buttons] = (Alert.alert as jest.Mock).mock.calls[0];
    expect(title).toBe('Libraries Unavailable');
    expect(message).toBe('Connection refused');
    const retry = (buttons as Array<{ text: string; onPress?: () => unknown }>);
    expect(retry.some((b) => b.text === 'Retry' && typeof b.onPress === 'function')).toBe(true);
  });

  it('Retry re-runs the fetch and a successful retry populates the picker', async () => {
    mockGetLibraries.mockRejectedValueOnce(new Error('offline'));
    await mount();
    await openCreateSheet();
    expect(Alert.alert).toHaveBeenCalledTimes(1);

    mockGetLibraries.mockResolvedValueOnce([
      { id: 'L1', name: 'Movies', type: 'movie' },
    ]);

    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2] as Array<{
      text: string;
      onPress?: () => unknown;
    }>;
    const retry = buttons.find((b) => b.text === 'Retry')!;
    retry.onPress!();
    await flush();
    host.rerender();

    expect(pickerEmptyNotice()).toBe(false);
    expect(libraryOption('Movies')).toBeDefined();
    // Single library auto-selects it (behaviour carried over from the cure).
    expect(mockGetLibraries).toHaveBeenCalledTimes(2);
  });

  it('a successful fetch populates the picker with no Alert', async () => {
    mockGetLibraries.mockResolvedValue([
      { id: 'L1', name: 'Movies', type: 'movie' },
      { id: 'L2', name: 'TV', type: 'show' },
    ]);

    await mount();
    await openCreateSheet();

    expect(Alert.alert).not.toHaveBeenCalled();
    expect(pickerEmptyNotice()).toBe(false);
    expect(libraryOption('Movies')).toBeDefined();
    expect(libraryOption('TV')).toBeDefined();
  });
});
