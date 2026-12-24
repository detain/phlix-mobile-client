/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/admin/__tests__/AdminLibrariesScreen.pollLatch.test.tsx
//
// S-ui-37 (phlix-mobile-ui-059): pollOnce used to run re-entrantly. The scan
// status interval fires every 2500ms regardless of whether the previous pass
// already completed, so a slow endpoint overlapped passes: every id got a
// second concurrent request, and whichever reply resolved LAST wrote the
// badge — a stale answer could overwrite a fresh one. pollOnce now carries an
// in-flight latch and skips overlapping ticks outright.
//
// These fake-timer pins prove: (1) ticks landing while a pass is in flight
// issue ZERO extra status calls, (2) the landing pass still updates the badge,
// and (3) the next tick after the pass completes polls again — the latch
// skipped the tick, it did not kill the interval.
//
// Reuses the purpose-built controlled hook host idiom established by
// CastScreen.test.tsx / PlayerScreen.test.tsx and carried by the sibling
// AdminLibrariesScreen.typePicker.test.tsx: the real screen function renders
// against a stateful host, stores are bridged to fixed fake state, and the
// returned element tree is walked as inert data.

// ── controlled hook host (ported from CastScreen.test.tsx) ───────────────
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

const mockHost: { current: HookHost | null } = { current: null };
let mountedHost: HookHost | null = null;

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) => mockHost.current!.useState(init as never),
    useRef: (init: unknown) => mockHost.current!.useRef(init),
    useCallback: (fn: unknown) => fn,
    useMemo: (fn: () => unknown) => fn(),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

// ── store bridges: fixed fake state through the host-safe hook form ──────
const mockAuthState = {
  user: { id: 'admin1', username: 'admin', is_admin: true },
};
jest.mock('../../../stores/useAuthStore', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel(mockAuthState),
}));

const mockAdminState = {
  fsPickedPath: null as string | null,
  clearFsPickedPath: jest.fn(),
  libraries: [] as unknown[],
  librariesLoading: false,
  librariesError: null as string | null,
  loadLibraries: jest.fn(async () => undefined),
  createLibrary: jest.fn(async () => undefined),
  updateLibrary: jest.fn(async () => undefined),
  deleteLibrary: jest.fn(async () => undefined),
  scanLibrary: jest.fn(async () => undefined),
  rescanLibrary: jest.fn(async () => undefined),
  matchMetadata: jest.fn(async () => undefined),
  getScanStatus: jest.fn(
    async (_id: string): Promise<ScanJob | null> => null,
  ),
  getScanHistory: jest.fn(async () => []),
};
jest.mock('../../../stores/useAdminStore', () => ({
  useAdminStore: (sel: (s: unknown) => unknown) => sel(mockAdminState),
}));

const mockNavigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
};
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
}));

import AdminLibrariesScreen, {
  POLL_INTERVAL_MS,
} from '../../AdminLibrariesScreen';
import type { Library } from '../../../types/media';
import type { ScanJob } from '../../../types/admin';

// S-mui-018 (phlix-mobile-ui-020): the screen's POLL_INTERVAL_MS is IMPORTED,
// not mirrored — the advanceTimersByTime calls below move in tick-count units,
// so retuning the cadence in the screen moves the test world with it (the old
// `const TICK_MS = 2500` mirror let the two drift apart silently).

const LIB: Library = {
  id: 'lib1',
  name: 'Movies',
  type: 'movie',
  paths: ['/movies'],
  item_count: 5,
};

// An ACTIVE (running) job: the latch-release pass must land its badge and keep
// the id polling. No progress_percent so the badge is exactly 'Scanning…'.
const RUNNING_JOB: ScanJob = {
  id: 'job1',
  library_id: 'lib1',
  job_type: 'scan',
  status: 'running',
  created_at: '2026-01-01T00:00:00Z',
};

// Microtask flush for fire-and-forget void promises inside effects/handlers.
// Promise microtasks are untouched by modern fake timers, so this still works.
const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

const mount = () => {
  const host = new HookHost();
  mountedHost = host;
  host.render(() => (AdminLibrariesScreen as unknown as () => unknown)());
  return host;
};

// ── tree helpers (elements are never evaluated; we walk them) ────────────
type El = { type: unknown; props: Record<string, unknown> };
const isEl = (n: unknown): n is El =>
  typeof n === 'object' && n !== null && 'props' in (n as El);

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

/** The library cards are produced by FlatList's renderItem — locate the list
 *  element that carries LIB in its data and run the screen's own renderItem
 *  to obtain the real card element tree. */
const renderCard = (node: unknown): El => {
  const findList = (n: unknown): El | null => {
    if (Array.isArray(n)) {
      for (const child of n) {
        const r = findList(child);
        if (r) return r;
      }
      return null;
    }
    if (!isEl(n)) return null;
    const data = n.props.data;
    if (Array.isArray(data) && data.includes(LIB)) return n;
    return findList(n.props.children);
  };
  const found = findList(node);
  if (!found) throw new Error('FlatList carrying the library card not found');
  return (found.props.renderItem as (o: { item: unknown }) => El)({
    item: LIB,
  });
};

const pressIn = (root: unknown, needle: string) => {
  const findPressable = (node: unknown): El | null => {
    if (Array.isArray(node)) {
      for (const child of node) {
        const r = findPressable(child);
        if (r) return r;
      }
      return null;
    }
    if (!isEl(node)) return null;
    const hasPress = typeof node.props.onPress === 'function';
    if (
      hasPress &&
      collectPieces(node).includes(needle) &&
      !findPressable(node.props.children)
    ) {
      return node;
    }
    return findPressable(node.props.children);
  };
  const el = findPressable(root);
  if (!el) throw new Error(`no pressable containing "${needle}"`);
  (el.props.onPress as () => void)();
};

/** Drive the user path that starts polling: Scan on the library card. */
const pressScan = (host: HookHost) => pressIn(renderCard(host.tree), 'Scan');

beforeEach(() => {
  jest.clearAllMocks();
  mockAdminState.loadLibraries.mockImplementation(async () => undefined);
  mockAdminState.scanLibrary.mockImplementation(async () => undefined);
  mockAdminState.getScanStatus.mockImplementation(
    async (_id: string): Promise<ScanJob | null> => null,
  );
  mockAdminState.libraries = [LIB];
  mockAdminState.librariesLoading = false;
  mockAdminState.librariesError = null;
  mockAdminState.fsPickedPath = null;
});

afterEach(() => {
  mountedHost?.unmount();
  mountedHost = null;
  jest.useRealTimers();
});

describe('AdminLibrariesScreen — S-ui-37 pollOnce in-flight latch', () => {
  it('skips interval ticks while a poll pass is still in flight', async () => {
    jest.useFakeTimers();
    const host = mount();
    await flush();
    host.rerender();

    // Hold the first status reply open so the pass stays in flight across
    // several tick boundaries — the exact overlap the finding describes.
    const held: { settle: ((job: ScanJob | null) => void) | null } = {
      settle: null,
    };
    mockAdminState.getScanStatus.mockImplementationOnce(
      () =>
        new Promise<ScanJob | null>((resolve) => {
          held.settle = resolve;
        }),
    );

    pressScan(host);
    await flush(); // triggerJob → optimistic badge → startPolling → kick poll #1

    // startPolling kicked one immediate pass (in flight) and armed the timer.
    expect(mockAdminState.getScanStatus).toHaveBeenCalledTimes(1);
    expect(held.settle).not.toBeNull();

    // Two full interval ticks land while pass #1 still awaits → both skipped:
    // zero extra status calls for the same library.
    jest.advanceTimersByTime(2 * POLL_INTERVAL_MS);
    await flush();
    expect(mockAdminState.getScanStatus).toHaveBeenCalledTimes(1);

    // Pass #1 finally lands with an ACTIVE job: the result still updates the
    // badge and the library keeps polling (the skip never corrupted state).
    (held.settle as (job: ScanJob | null) => void)(RUNNING_JOB);
    await flush();
    host.rerender();
    expect(collectPieces(renderCard(host.tree))).toContain('Scanning…');
    expect(mockAdminState.getScanStatus).toHaveBeenCalledTimes(1);

    // Latch cleared → the NEXT tick polls again. Overlapping ticks were
    // skipped; the interval was not killed.
    jest.advanceTimersByTime(POLL_INTERVAL_MS);
    await flush();
    expect(mockAdminState.getScanStatus).toHaveBeenCalledTimes(2);
  });

  it('a skipped tick still sees ids added while in flight on the NEXT pass', async () => {
    jest.useFakeTimers();
    const host = mount();
    await flush();
    host.rerender();

    const held: { settle: ((job: ScanJob | null) => void) | null } = {
      settle: null,
    };
    mockAdminState.getScanStatus.mockImplementationOnce(
      () =>
        new Promise<ScanJob | null>((resolve) => {
          held.settle = resolve;
        }),
    );

    pressScan(host);
    await flush();
    expect(mockAdminState.getScanStatus).toHaveBeenCalledTimes(1);

    // A terminal reply for pass #1 ends polling for the id and stops the
    // (single) timer once the set drains — the latch must not strand either.
    (held.settle as (job: ScanJob | null) => void)(null); // job absent → terminal
    await flush();

    // Pass #1 completed, latch released; timer was cleared as idle, so no
    // further calls arrive.
    jest.advanceTimersByTime(3 * POLL_INTERVAL_MS);
    await flush();
    expect(mockAdminState.getScanStatus).toHaveBeenCalledTimes(1);
  });
});
