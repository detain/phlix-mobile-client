/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/AdminStreamsScreen.profileScope.test.tsx
//
// S-mui-005 (findings mobile-ui-005 + mobile-ui-006): the active-streams
// store rail is ONE shared slot — the screen must know which profile its rows
// were loaded for. Before this cure the FlatList rendered whatever sat in the
// slot no matter what the input said: type a second profile id (or clear the
// field) and the first profile's rows — or its error — stayed on screen under
// the new query. The screen now records loadedId when a load settles and
// gates the rows, the empty/error claims and the poll on profileId===loadedId.
// The refresh tick also left its raw timer behind: it rides the shared
// app-active seam (useAppActiveInterval) so backgrounding tears it down.
//
// Gate category [S-mui-016 / finding mobile-ui-018]: MIXED. The render/poll
// describes below are BEHAVIOR (the real screen function runs on the repo's
// controlled hook host — the CastScreen/AdminLibrariesScreen.test.tsx idiom —
// and the tree is walked as inert data). The final describe is a LEGITIMATE
// STRUCTURAL INVARIANT: the no-bare-setInterval roster pin (the
// recentlyAddedPollPins.test.ts shape) — which seam the poll rides is a wiring
// law no render tree can express once the old effect is gone.
//
// Reuses the purpose-built controlled hook host idiom established by
// CastScreen.test.tsx and carried by the sibling
// AdminLibrariesScreen.pollLatch.test.tsx.

import fs from 'fs';
import path from 'path';

// ── controlled hook host (ported from AdminLibrariesScreen.pollLatch.test.tsx) ──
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
jest.mock('../../stores/useAuthStore', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel(mockAuthState),
}));

import type { ActiveStream } from '../../types/admin';

const mockAdminState = {
  activeStreams: [] as ActiveStream[],
  activeStreamsLoading: false,
  activeStreamsError: null as string | null,
  loadActiveStreams: jest.fn(async (_id: string): Promise<void> => undefined),
};
jest.mock('../../stores/useAdminStore', () => ({
  useAdminStore: (sel: (s: unknown) => unknown) => sel(mockAdminState),
}));

import AdminStreamsScreen, {
  STREAMS_POLL_MS,
} from '../admin/AdminStreamsScreen';
import { EmptyState, ErrorView } from '../../components/ui';

// ── tree helpers (elements are never evaluated; we walk them) ────────────
type El = { type: unknown; props: Record<string, unknown> };
const isEl = (n: unknown): n is El =>
  typeof n === 'object' && n !== null && 'props' in (n as El);

const findWhere = (node: unknown, pred: (e: El) => boolean): El | null => {
  if (Array.isArray(node)) {
    for (const child of node) {
      const r = findWhere(child, pred);
      if (r) return r;
    }
    return null;
  }
  if (!isEl(node)) return null;
  if (pred(node)) return node;
  return findWhere(node.props.children, pred);
};

/** The row list: the element carrying data + renderItem. */
const listData = (root: unknown): ActiveStream[] => {
  const el = findWhere(root, (e) => Array.isArray(e.props.data) && 'renderItem' in e.props);
  if (!el) throw new Error('FlatList not found in tree');
  return el.props.data as ActiveStream[];
};

const findInput = (root: unknown): El => {
  const el = findWhere(root, (e) => e.props.placeholder === 'Profile ID');
  if (!el) throw new Error('Profile ID input not found in tree');
  return el;
};

const findLoad = (root: unknown): El => {
  const el = findWhere(
    root,
    (e) =>
      typeof e.props.onPress === 'function' &&
      collectPieces(e).includes('Load')
  );
  if (!el) throw new Error('Load button not found in tree');
  return el;
};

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

const hasEmptyState = (root: unknown, title: string): boolean =>
  findWhere(
    root,
    (e) => e.type === EmptyState && e.props.title === title
  ) !== null;

const streamErrorView = (root: unknown): El | null =>
  findWhere(
    root,
    (e) => e.type === ErrorView && typeof e.props.message === 'string' && e.props.message !== ''
  );

// Microtask flush for the awaited fetchStreams resume. Promise microtasks are
// untouched by modern fake timers, so this still works under useFakeTimers.
const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

const mount = () => {
  const host = new HookHost();
  mountedHost = host;
  host.render(() => (AdminStreamsScreen as unknown as () => unknown)());
  return host;
};

/** Drive the user path: type a profile id, press Load, let the settle stamp. */
const loadProfile = async (host: HookHost, id: string) => {
  (findInput(host.tree).props.onChangeText as (v: string) => void)(id);
  host.rerender();
  (findLoad(host.tree).props.onPress as () => unknown)();
  await flush();
  host.rerender();
};

const typeProfile = (host: HookHost, id: string) => {
  (findInput(host.tree).props.onChangeText as (v: string) => void)(id);
  host.rerender();
};

const STREAM_A: ActiveStream = {
  id: 1,
  profile_id: 'profile-a',
  device_id: 'pixel-7',
  session_id: 'sess-1',
  started_at: '2026-12-27T00:00:00Z',
  last_heartbeat_at: '2026-12-27T00:00:05Z',
  stream_type: 'direct',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockAdminState.activeStreams = [];
  mockAdminState.activeStreamsLoading = false;
  mockAdminState.activeStreamsError = null;
  mockAdminState.loadActiveStreams.mockImplementation(
    async (_id: string): Promise<void> => undefined
  );
});

afterEach(() => {
  mountedHost?.unmount();
  mountedHost = null;
  jest.useRealTimers();
});

describe('S-mui-005 / mobile-ui-005 — rows are scoped to the profile that loaded them', () => {
  it('a settled load shows its rows under the matching input', async () => {
    const host = mount();
    await loadProfile(host, 'profile-a');

    mockAdminState.activeStreams = [STREAM_A];
    host.rerender();
    expect(listData(host.tree)).toEqual([STREAM_A]);
  });

  it('re-typing the input hides the previous profile\'s rows immediately', async () => {
    const host = mount();
    await loadProfile(host, 'profile-a');
    mockAdminState.activeStreams = [STREAM_A];
    host.rerender();
    expect(listData(host.tree)).toEqual([STREAM_A]);

    // The stale-rows bug: the shared slot still holds A's rows while the
    // admin types a different profile id. They must not render.
    typeProfile(host, 'profile-b');
    expect(listData(host.tree)).toEqual([]);
    // …and the mismatch must not masquerade as B's empty state either.
    expect(hasEmptyState(host.tree, 'No active streams')).toBe(false);
  });

  it('clearing the input shows "Pick a profile", never the stale rows', async () => {
    const host = mount();
    await loadProfile(host, 'profile-a');
    mockAdminState.activeStreams = [STREAM_A];
    host.rerender();

    typeProfile(host, '   ');
    expect(listData(host.tree)).toEqual([]);
    expect(hasEmptyState(host.tree, 'Pick a profile')).toBe(true);
  });

  it('a fresh mount never shows the retained slot\'s rows or error under "Pick a profile"', async () => {
    // r1 cure (mobile-ui-005 remount leg): the Zustand slot survives a
    // native-stack pop — re-entering the screen remounts it with empty local
    // state while the slot still holds profile-a's rows (or its error). Both
    // profileId and loadedId start as '', so the scope gate must also refuse
    // the empty-on-empty match: nothing may render but the empty prompt.
    mockAdminState.activeStreams = [STREAM_A];
    mockAdminState.activeStreamsError = 'Failed to load active streams';
    const host = mount();

    expect(listData(host.tree)).toEqual([]);
    expect(streamErrorView(host.tree)).toBeNull();
    expect(hasEmptyState(host.tree, 'Pick a profile')).toBe(true);
  });

  it('an error from a superseded profile is not shown against the new input', async () => {
    const host = mount();
    await loadProfile(host, 'profile-a');
    mockAdminState.activeStreamsError = 'Failed to load active streams';
    host.rerender();
    expect(streamErrorView(host.tree)).not.toBeNull();

    // The error rail is shared state too: while the input names a different
    // profile, A's failure must not sit on B's screen.
    typeProfile(host, 'profile-b');
    expect(streamErrorView(host.tree)).toBeNull();
  });

  it('a failed load still stamps loadedId, so its error belongs to the input', async () => {
    const host = mount();
    await loadProfile(host, 'profile-a');
    // loadActiveStreams swallows the failure into the error rail (never
    // throws), so the settle stamp runs for the error case too.
    mockAdminState.activeStreamsError = 'Failed to load active streams';
    host.rerender();
    expect(streamErrorView(host.tree)).not.toBeNull();
  });
});

describe('S-mui-005 / mobile-ui-006 — the refresh rides the app-active seam', () => {
  it('ticks re-fetch the loaded profile while its rows are on screen', async () => {
    jest.useFakeTimers();
    const host = mount();
    await loadProfile(host, 'profile-a');
    mockAdminState.activeStreams = [STREAM_A];
    host.rerender();
    expect(mockAdminState.loadActiveStreams).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(STREAMS_POLL_MS);
    expect(mockAdminState.loadActiveStreams).toHaveBeenCalledTimes(2);
    expect(mockAdminState.loadActiveStreams).toHaveBeenLastCalledWith('profile-a');
  });

  it('a mismatched input disarms the poll — no ticks for hidden rows', async () => {
    jest.useFakeTimers();
    const host = mount();
    await loadProfile(host, 'profile-a');
    mockAdminState.activeStreams = [STREAM_A];
    host.rerender();

    typeProfile(host, 'profile-b');
    const callsBefore = mockAdminState.loadActiveStreams.mock.calls.length;
    jest.advanceTimersByTime(3 * STREAMS_POLL_MS);
    expect(mockAdminState.loadActiveStreams).toHaveBeenCalledTimes(callsBefore);
  });

  it('an empty result keeps the poll disarmed (nothing live to refresh)', async () => {
    jest.useFakeTimers();
    const host = mount();
    await loadProfile(host, 'profile-a');
    // Settled with zero rows: the seat's gate is activeStreams.length > 0.
    mockAdminState.activeStreams = [];
    host.rerender();

    jest.advanceTimersByTime(3 * STREAMS_POLL_MS);
    expect(mockAdminState.loadActiveStreams).toHaveBeenCalledTimes(1);
  });

  it('unmount tears the interval down', async () => {
    jest.useFakeTimers();
    const host = mount();
    await loadProfile(host, 'profile-a');
    mockAdminState.activeStreams = [STREAM_A];
    host.rerender();

    host.unmount();
    mountedHost = null;
    const callsBefore = mockAdminState.loadActiveStreams.mock.calls.length;
    jest.advanceTimersByTime(3 * STREAMS_POLL_MS);
    expect(mockAdminState.loadActiveStreams).toHaveBeenCalledTimes(callsBefore);
  });
});

describe('S-mui-005 — structural pins (no-bare-setInterval roster extended to this file)', () => {
  const source = fs.readFileSync(
    path.resolve(__dirname, '..', '..', 'screens', 'admin', 'AdminStreamsScreen.tsx'),
    'utf8'
  );

  it('the poll rides the app-active interval, never a bare setInterval', () => {
    expect(source).toContain('useAppActiveInterval');
    // The roster law (recentlyAddedPollPins.test.ts shape): no raw timer
    // construction survives in the file.
    expect(source).not.toMatch(/\bsetInterval\s*\(/);
    expect(source).not.toMatch(/\bclearInterval\s*\(/);
  });

  it('the cadence is an EXPORT, not a private literal (S-mui-018 law)', () => {
    expect(source).toMatch(/export const STREAMS_POLL_MS = [\d_]+;/);
    expect(STREAMS_POLL_MS).toBe(10000);
  });

  it('the seam gate keeps the seat shape: admin + scope + live rows', () => {
    expect(source).toMatch(
      /useAppActiveInterval\([\s\S]*?STREAMS_POLL_MS,\s*\n\s*isAdmin && rowsForInput && activeStreams\.length > 0\s*\n\s*\);/
    );
    expect(source).toContain('profileId.trim() === loadedId');
    expect(source).toContain('rowsForInput ? activeStreams : []');
  });

  it('no useEffect import survives the deleted effect', () => {
    expect(source).not.toMatch(/import React, \{[^}]*useEffect[^}]*\} from 'react'/);
  });
});
