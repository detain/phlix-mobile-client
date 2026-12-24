/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/LiveTvScreen.test.tsx
//
// S-ui-30 (phlix-mobile-ui-037 + phlix-mobile-ui-050 + phlix-mobile-ui-042):
// mount-level screen tests for the Live TV guide. The grouping memo must
// compute exactly ONCE per guide change (the per-cell `guide.filter(...)`
// re-walked every row every render — O(channels × programs)), and the 45s
// 'now' ticker must advance the live edge WITHOUT any data mutation (the old
// render-anchor clock froze a resident guide's 'Now:' labels until something
// else re-rendered the screen).
//
// Same renderer-less "hook host" pattern as PlayerScreen.test.tsx (no
// react-test-renderer in deps); useMemo here is SLOT-BACKED (not the identity
// PlayerScreen used) so the memo recompute count is directly observable.

import { Alert as RNAlert, FlatList, TouchableOpacity } from 'react-native';
import type { Channel, Program } from '../../types/livetv';

// ── controlled hook host ──────────────────────────────────────────────────
interface EffectSlot {
  deps?: unknown[];
  cleanup?: void | (() => void);
}

interface MemoSlot {
  deps?: unknown[];
  value: unknown;
  computes: number;
}

class HookHost {
  private slots: unknown[] = [];
  private cursor = 0;
  private memoCursor = 0;
  private pending: Array<() => void> = [];
  private renderFn: (() => unknown) | null = null;
  tree: unknown = null;
  memos: MemoSlot[] = [];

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

  // Slot-backed useMemo (own cursor so state/effect slots never shift): a
  // deps-unchanged render must NOT re-invoke the factory — that property is
  // exactly what the grouping pin observes via `computes`.
  useMemo<T>(fn: () => T, deps?: unknown[]): T {
    const i = this.memoCursor++;
    const prev = this.memos[i];
    if (!prev) {
      this.memos[i] = { deps, value: fn(), computes: 1 };
      return this.memos[i].value as T;
    }
    const changed =
      !deps ||
      !prev.deps ||
      deps.length !== prev.deps.length ||
      deps.some((d, j) => !Object.is(d, (prev.deps as unknown[])[j]));
    prev.deps = deps;
    if (changed) {
      prev.value = fn();
      prev.computes += 1;
    }
    return prev.value as T;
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
    this.memos = [];
    this.renderFn = null;
  }

  private commit(): unknown {
    this.cursor = 0;
    this.memoCursor = 0;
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
    useCallback: (fn: unknown) => fn,
    useMemo: (fn: () => unknown, deps?: unknown[]) =>
      mockHost.current!.useMemo(fn, deps),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

// ── inert collaborator mocks ────────────────────────────────────────────────
jest.mock('../../stores/useLiveTvStore', () => {
  const state = {
    channels: [] as unknown[],
    channelsLoading: false,
    channelsError: null as string | null,
    notConfigured: false,
    guide: [] as unknown[],
    guideChannelId: null as string | null,
    guideLoading: false,
    loadChannels: jest.fn(),
    loadGuide: jest.fn(),
    refreshGuide: jest.fn(async () => undefined),
    getChannelStreamUrl: jest.fn(async () => 'https://stream.test/live'),
  };
  return { __state: state, useLiveTvStore: (sel: (s: unknown) => unknown) => sel(state) };
});

jest.mock('../../stores/useAuthStore', () => {
  const state = { user: { is_admin: true } };
  return { __state: state, useAuthStore: (sel: (s: unknown) => unknown) => sel(state) };
});

jest.mock('../../utils/useFocusRefetch', () => ({
  useFocusRefetch: jest.fn(),
}));

// S-mui-022 (phlix-mobile-ui-026): the 'now' tick now rides the app-active
// seam. The spy records the wiring call; its implementation mirrors the real
// hook's arm-through-effect contract (via the host) so the fake-timer ticker
// tests still observe a live 45 s interval. The AppState background/active law
// itself is pinned by src/__tests__/utils/useAppActiveInterval.test.ts.
jest.mock('../../utils/useAppActiveInterval', () => ({
  useAppActiveInterval: jest.fn(),
}));

jest.mock('../../components/layout', () => ({
  SafeContainer: 'SafeContainer',
}));

jest.mock('../../components/ui', () => ({
  LoadingSpinner: 'LoadingSpinner',
  ErrorView: 'ErrorView',
  EmptyState: 'EmptyState',
}));

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: {} }),
}));

// Import AFTER the mocks are registered (jest hoists the mock calls).
// S-mui-018 (phlix-mobile-ui-020): NOW_TICK_MS is imported, not mirrored —
// retuning the screen's cadence moves this test world with it.
import LiveTvScreen, { NOW_TICK_MS } from '../LiveTvScreen';

type MockState = {
  channels: Channel[];
  channelsLoading: boolean;
  channelsError: string | null;
  notConfigured: boolean;
  guide: Program[];
  guideChannelId: string | null;
  guideLoading: boolean;
  loadChannels: jest.Mock;
  loadGuide: jest.Mock;
  refreshGuide: jest.Mock;
  getChannelStreamUrl: jest.Mock;
};
const seam = (jest.requireMock('../../utils/useAppActiveInterval') as any)
  .useAppActiveInterval as jest.Mock;
seam.mockImplementation((cb: unknown, ms: number, enabled: boolean) => {
  mockHost.current!.useEffect(() => {
    if (!enabled) {
      return;
    }
    const id = setInterval(cb as () => void, ms);
    return () => clearInterval(id);
  }, [enabled, ms]);
});
const store = (jest.requireMock('../../stores/useLiveTvStore') as any).__state as MockState;
const auth = (jest.requireMock('../../stores/useAuthStore') as any).__state as {
  user: { is_admin: boolean };
};

// ── tree helpers ────────────────────────────────────────────────────────────
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findEl(node: unknown, pred: (el: El) => boolean): El | null {
  if (Array.isArray(node)) {
    for (const c of node) {
      const hit = findEl(c, pred);
      if (hit) return hit;
    }
    return null;
  }
  if (!isEl(node)) return null;
  if (pred(node)) return node;
  return findEl(node.props.children, pred);
}

const textOf = (node: unknown): string => {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isEl(node)) return textOf(node.props.children);
  return '';
};

// Microtask drain only — fake timers are active, so setImmediate is faked and
// must NOT be the flush primitive here.
const flush = async (): Promise<void> => {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
  }
};

// ── fixtures (UNIX-seconds wire truth; T0 is a fixed instant) ──────────────
const T0 = 1_767_000_000_000;
const T0S = Math.floor(T0 / 1000);

const CH1: Channel = {
  id: 'ch-1',
  name: 'News 24',
  number: '101',
  type: 'tv',
  visibility: 'visible',
};
const CH2: Channel = {
  id: 'ch-2',
  name: 'Music Box',
  number: '102',
  type: 'radio',
  visibility: 'visible',
};

const P1: Program = {
  id: 'p1',
  channel_id: 'ch-1',
  title: 'Live One',
  start_time: T0S - 60,
  end_time: T0S + 30,
};
const P2: Program = {
  id: 'p2',
  channel_id: 'ch-1',
  title: 'Live Two',
  start_time: T0S + 30,
  end_time: T0S + 3600,
};
const P3: Program = {
  id: 'p3',
  channel_id: 'ch-2',
  title: 'Music Block',
  start_time: T0S - 10,
  end_time: T0S + 300,
};

function renderScreen(): HookHost {
  const host = new HookHost();
  mountedHost = host;
  host.render(() => (LiveTvScreen as unknown as () => unknown)());
  return host;
}

const guideRow = (host: HookHost, item: Channel): unknown => {
  const list = findEl(host.tree, (el) => el.type === FlatList);
  expect(list).not.toBeNull();
  const renderItem = list!.props.renderItem as (args: { item: Channel }) => unknown;
  return renderItem({ item });
};

// ── suite ───────────────────────────────────────────────────────────────────
let alertSpy: jest.SpyInstance;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(T0));
  store.channels = [CH1, CH2];
  store.channelsLoading = false;
  store.channelsError = null;
  store.notConfigured = false;
  store.guide = [P1, P2, P3];
  store.guideChannelId = null;
  store.guideLoading = false;
  store.loadChannels.mockClear();
  store.loadGuide.mockClear();
  store.refreshGuide.mockClear();
  store.getChannelStreamUrl.mockClear();
  mockNavigation.navigate.mockClear();
  seam.mockClear();
  auth.user.is_admin = true;
  alertSpy = jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
});

afterEach(() => {
  if (mountedHost) {
    mountedHost.unmount();
    mountedHost = null;
  }
  alertSpy.mockRestore();
  jest.useRealTimers();
});

describe('LiveTvScreen mount', () => {
  it('loads channels + the full guide once and renders the header', () => {
    const host = renderScreen();
    expect(store.loadChannels).toHaveBeenCalledTimes(1);
    expect(store.loadGuide).toHaveBeenCalledTimes(1);
    const text = textOf(host.tree);
    expect(text).toContain('Live TV');
    expect(text).toContain('Recordings');
    expect(text).toContain('Refresh guide');
  });

  it('non-admins get the admin-gate EmptyState and NO loads', () => {
    auth.user.is_admin = false;
    const host = renderScreen();
    const gate = findEl(host.tree, (el) => el.type === 'EmptyState');
    expect(gate).not.toBeNull();
    expect(gate!.props.title).toBe('Admin access required');
    expect(store.loadChannels).not.toHaveBeenCalled();
  });

  it('notConfigured servers get the setup EmptyState', () => {
    store.notConfigured = true;
    const host = renderScreen();
    const gate = findEl(host.tree, (el) => el.type === 'EmptyState');
    expect(gate!.props.title).toBe('Live TV is not set up');
  });

  it('shows the spinner while the first channels load', () => {
    store.channelsLoading = true;
    store.channels = [];
    const host = renderScreen();
    expect(findEl(host.tree, (el) => el.type === 'LoadingSpinner')).not.toBeNull();
  });
});

describe('guide grouping (phlix-mobile-ui-037)', () => {
  it('each channel cell reads ITS OWN current program', () => {
    const host = renderScreen();
    expect(textOf(guideRow(host, CH1))).toContain('Now: Live One');
    expect(textOf(guideRow(host, CH2))).toContain('Now: Music Block');
  });

  it('the grouping map computes ONCE per guide change — rerenders with the same guide add nothing', () => {
    const host = renderScreen();
    expect(host.memos).toHaveLength(1);
    expect(host.memos[0].computes).toBe(1);

    host.rerender();
    host.rerender();
    expect(host.memos[0].computes).toBe(1);

    // A NEW guide identity (same content is enough — identity is the dep)
    // legitimately recomputes exactly once more.
    store.guide = [P1, P2, P3];
    host.rerender();
    expect(host.memos[0].computes).toBe(2);
    expect(textOf(guideRow(host, CH1))).toContain('Now: Live One');
  });

  it('expanded rows come from the SAME buckets (toggle loads channel EPG, rows render)', () => {
    const host = renderScreen();
    const toggle = findEl(
      guideRow(host, CH1),
      (el) => el.type === TouchableOpacity && textOf(el) === 'Show guide ▼'
    );
    expect(toggle).not.toBeNull();
    (toggle!.props.onPress as () => void)();

    host.rerender();
    expect(store.loadGuide).toHaveBeenCalledWith({ channelId: 'ch-1' });
    const expanded = textOf(guideRow(host, CH1));
    expect(expanded).toContain('Hide guide ▲');
    expect(expanded).toContain('Live One');
    expect(expanded).toContain('Live Two');
  });
});

describe('now ticker (phlix-mobile-ui-050)', () => {
  it('a clock advance WITHOUT any data mutation moves the live edge via state, not render-time Date.now', () => {
    const host = renderScreen();
    expect(textOf(guideRow(host, CH1))).toContain('Now: Live One');

    // Leg A: 31 fake seconds pass with NO re-render source and NO guide
    // mutation. The old render-anchor clock would have read Date.now() HERE
    // and jumped to 'Live Two' early (P1 ends at +30s); the state clock must
    // stay at its last tick.
    jest.setSystemTime(new Date(T0 + 31_000));
    host.rerender();
    expect(textOf(guideRow(host, CH1))).toContain('Now: Live One');

    // Leg B: advance ONE tick in tick-count units — the interval fires, the
    // state clock moves, and STILL there is zero data mutation. (Fake-timer
    // setSystemTime semantics vary, so a full window is the honest floor.)
    jest.advanceTimersByTime(NOW_TICK_MS);
    host.rerender();
    expect(textOf(guideRow(host, CH1))).toContain('Now: Live Two');

    // The ticker reads the memo's buckets without re-walking the guide.
    expect(host.memos[0].computes).toBe(1);
  });

  it('arms the tick through the app-active seam (30-60 s period, enabled) and clears it on unmount', () => {
    // S-mui-022 (phlix-mobile-ui-026): the period pin rotated from a bare
    // setInterval spy to the SEAM spy — the screen hands its clock to
    // useAppActiveInterval(cb, NOW_TICK_MS, true), so backgrounding tears the
    // 45 s wakes down through the seam's AppState law instead of leaving a
    // bare interval ticking into a suspended app.
    const host = renderScreen();
    expect(seam).toHaveBeenCalledTimes(1);
    const [cb, period, enabled] = seam.mock.calls[0] as [
      () => void,
      number,
      boolean,
    ];
    expect(typeof cb).toBe('function');
    // S-mui-018 (phlix-mobile-ui-020): the period is pinned to the screen's
    // OWN exported cadence (mutation probe: change NOW_TICK_MS here and this
    // assertion follows), and the finding's 30-60 s window is asserted of the
    // constant itself, so a retune outside the window still reddens.
    expect(period).toBe(NOW_TICK_MS);
    expect(NOW_TICK_MS).toBeGreaterThanOrEqual(30_000);
    expect(NOW_TICK_MS).toBeLessThanOrEqual(60_000);
    expect(enabled).toBe(true);

    expect(jest.getTimerCount()).toBe(1);
    host.unmount();
    mountedHost = null;
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('actions', () => {
  it('play resolves the stream URL and routes to the Player', async () => {
    const host = renderScreen();
    const play = findEl(guideRow(host, CH1), (el) => el.props.accessibilityLabel === 'Play News 24');
    expect(play).not.toBeNull();
    (play!.props.onPress as () => void)();
    await flush();
    expect(store.getChannelStreamUrl).toHaveBeenCalledWith('ch-1');
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'livetv:ch-1',
      streamUrl: 'https://stream.test/live',
      liveTitle: 'News 24',
    });
  });

  it('a failed guide refresh surfaces the alert', async () => {
    store.refreshGuide.mockRejectedValueOnce(new Error('boom'));
    const host = renderScreen();
    const button = findEl(
      host.tree,
      (el) => el.type === TouchableOpacity && textOf(el) === 'Refresh guide'
    );
    expect(button).not.toBeNull();
    await (button!.props.onPress as () => Promise<void>)();
    await flush();
    expect(alertSpy).toHaveBeenCalledWith('Refresh failed', 'boom');
  });
});