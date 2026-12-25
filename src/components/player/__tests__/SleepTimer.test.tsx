/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/player/__tests__/SleepTimer.test.tsx
//
// S-ui-09 (findings phlix-mobile-ui-012 + phlix-mobile-ui-066): the sleep
// timer's countdown law was pinned ONLY as a source regex
// (w04L4StructuralPins.test.ts) — and the bug exactly such regexes cannot see
// was 'Cancel Timer': the menu routed cancel as onSelect(0) into
// useSleepTimer.startTimer, whose `minutes <= 0` arm called onFire(), so
// pressing CANCEL paused the very media it had just unscheduled.
//
// These are FAKE-TIMER BEHAVIORAL tests — the counterpart ui-066 asked for:
//   CANCEL  — startTimer(0) (the historic signal) and clearTimer (the menu's
//             distinct path) disarm the countdown and fire NOTHING, ever;
//   EXPIRY  — the terminal transition fires the pause exactly once, and stays
//             fired (MW-015's still-armed-handle guard);
//   MENU    — Cancel presses onCancel+onClose and never onSelect; presets
//             press onSelect+onClose; the header ✕ only closes.
// RED AT PARENT: on the pre-fix source, 'cancel clears without firing' fails
// on the synchronous onFire() in startTimer's <=0 arm.
//
// The repo has NO React renderer (react-test-renderer / RNTL are not test
// deps — see PlayerScreen.test.tsx's header for the law), so the hook runs on
// the repo's controlled hook host, ported verbatim from
// SettingsScreen.defaultQuality.test.tsx. The menu is hook-less beyond
// useSheetBottomPad, which the global safe-area mock in jest.setup.js makes a
// plain function — the FC is invoked directly and its element tree walked
// (QualityMenu.test.tsx vocabulary).

// ── controlled hook host (ported verbatim from PlayerScreen.test.tsx) ───────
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

import { useSleepTimer, SleepTimerMenu, SleepTimerDisplay } from '../SleepTimer';

type SleepApi = ReturnType<typeof useSleepTimer>;

let mountedHost: HookHost | null = null;

/** Mount the hook on a fresh controlled host; return its live API. */
function mountTimer(onFire: () => void): { api: SleepApi; refresh: () => SleepApi } {
  const host = new HookHost();
  mountedHost = host;
  const api = host.render(() => useSleepTimer(onFire)) as SleepApi;
  return { api, refresh: () => host.rerender() as SleepApi };
}

// ── menu tree helpers (QualityMenu.test.tsx vocabulary) ─────────────────────
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findEl(node: unknown, pred: (el: El) => boolean): El | null {
  if (Array.isArray(node)) {
    for (const c of node) {
      const r = findEl(c, pred);
      if (r) return r;
    }
    return null;
  }
  if (isEl(node)) {
    if (pred(node)) return node;
    return findEl(node.props.children, pred);
  }
  return null;
}

const press = (el: El | null): void => {
  if (!el) throw new Error('press target missing from tree');
  (el.props.onPress as () => void)();
};

const menuTree = (props: {
  onSelect: jest.Mock;
  onCancel: jest.Mock;
  onClose: jest.Mock;
}): unknown =>
  (SleepTimerMenu as unknown as (p: unknown) => unknown)({
    visible: true,
    onSelect: props.onSelect,
    onCancel: props.onCancel,
    onClose: props.onClose,
  });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  if (mountedHost) {
    mountedHost.unmount();
    mountedHost = null;
  }
  jest.useRealTimers();
});

describe('useSleepTimer — expiry fires the terminal pause exactly once', () => {
  it('running to zero dispatches onFire once, and stays fired', () => {
    const onFire = jest.fn();
    const { api, refresh } = mountTimer(onFire);

    api.startTimer(1); // 60 s
    expect(refresh().tick.get()).toBe(60);

    jest.advanceTimersByTime(60000); // the tick reaches 0 WHILE ARMED
    refresh(); // the terminal arm disarms `running` at the zero transition
    expect(onFire).toHaveBeenCalledTimes(1);

    // The handle is disarmed at the fire: dead ticks and further renders
    // must never re-dispatch (the MW-015 double-pause law, behaviorally).
    jest.advanceTimersByTime(120000);
    refresh();
    expect(onFire).toHaveBeenCalledTimes(1);
  });
});

describe('useSleepTimer — cancel clears WITHOUT firing (phlix-mobile-ui-012)', () => {
  it('startTimer(0) (the historic onSelect(0) route) disarms and fires nothing', () => {
    const onFire = jest.fn();
    const { api, refresh } = mountTimer(onFire);

    api.startTimer(30);
    expect(refresh().tick.get()).toBe(1800);

    api.startTimer(0); // cancel signal
    // RED AT PARENT: startTimer's `<= 0` arm called onFire() here, pausing
    // the media the user had just unscheduled.
    expect(onFire).not.toHaveBeenCalled();

    expect(refresh().tick.get()).toBe(0);
    // The interval must be dead, not merely quiet: a full past-expiry walk
    // with renders between ticks must still not fire.
    jest.advanceTimersByTime(3600000);
    refresh();
    expect(onFire).not.toHaveBeenCalled();
  });

  it("clearTimer (the menu's distinct cancel path) stops the countdown silently", () => {
    const onFire = jest.fn();
    const { api, refresh } = mountTimer(onFire);

    api.startTimer(1);
    expect(refresh().tick.get()).toBe(60);

    api.clearTimer();
    refresh();
    expect(refresh().tick.get()).toBe(0);

    jest.advanceTimersByTime(60000);
    refresh();
    expect(onFire).not.toHaveBeenCalled();
  });

  it('re-arming after a cancel still expires normally (cancel is not a kill switch)', () => {
    const onFire = jest.fn();
    const { api, refresh } = mountTimer(onFire);

    api.startTimer(1);
    api.clearTimer();
    api.startTimer(1);
    expect(refresh().tick.get()).toBe(60);

    jest.advanceTimersByTime(60000);
    refresh();
    expect(onFire).toHaveBeenCalledTimes(1);
  });
});

// S-mui-006 (finding phlix-mobile-ui-007) — the render-count pin. The 1 Hz
// countdown used to be `remainingSeconds` React state in PlayerScreen's scope,
// so every second re-rendered the whole 2874-line tree just to repaint a
// 6-character badge. Now the value rides the PlaybackTick observable and only
// SleepTimerDisplay subscribes. The law, behaviorally: while the timer is
// ARMED, the countdown advances with ZERO screen-scope commits — the badge
// repaints from its own subscription — and the screen commits only for the
// two boolean flips (arm, expiry). Two controlled hosts stand in for the two
// scopes; the island host commits whenever the observable moves, exactly as a
// real subscriber-driven React commit would.
describe('S-mui-006 — the armed countdown never re-renders the screen scope', () => {
  it('30 badge repaints cost 0 screen commits; only arm + expiry flip the screen', () => {
    const onFire = jest.fn();
    const screen = new HookHost();
    const badge = new HookHost();
    mountedHost = screen; // afterEach unmounts the screen host

    let api: SleepApi | null = null;
    let screenCommits = 0;
    const commitScreen = (): void => {
      screenCommits += 1;
      screen.render(() => {
        const timer = useSleepTimer(onFire);
        api = timer;
        // The screen builds the badge ELEMENT (as JSX createElement does);
        // the display FC itself runs on the island host — mount()'s island
        // law in PlayerScreen.test.tsx, same separation.
        return timer.running
          ? ({ type: SleepTimerDisplay, props: { tick: timer.tick, onPress: () => undefined } } as El)
          : null;
      });
    };
    const commitBadge = (): void => {
      const el = findEl(screen.tree, (e) => e.type === SleepTimerDisplay);
      if (el) badge.render(() => (SleepTimerDisplay as unknown as (p: unknown) => unknown)(el.props));
    };
    const badgeLabel = (): string | null => {
      const tree = badge.tree as El | null;
      return tree && typeof tree.props.accessibilityLabel === 'string'
        ? (tree.props.accessibilityLabel as string)
        : null;
    };

    commitScreen(); // commit 1: idle — no badge in the tree
    expect(findEl(screen.tree, (e) => e.type === SleepTimerDisplay)).toBeNull();

    api!.startTimer(1); // 60 s
    commitScreen(); // commit 2: the `running` flip mounts the badge
    commitBadge(); // the display subscribes on its own commit
    expect(screenCommits).toBe(2);
    expect(badgeLabel()).toBe('Sleep timer: 1:00 remaining. Tap to change.');

    // 30 seconds of countdown: the island repaints, the screen does not move.
    for (let i = 0; i < 30; i++) {
      jest.advanceTimersByTime(1000);
      commitBadge();
    }
    expect(screenCommits).toBe(2); // THE PIN — RED AT PARENT: 30 more here
    expect(badgeLabel()).toBe('Sleep timer: 0:30 remaining. Tap to change.');

    // Walk to expiry: the terminal arm still fires the pause exactly once,
    // and the ONLY further screen commit is the `running` flip back to false.
    for (let i = 0; i < 30; i++) {
      jest.advanceTimersByTime(1000);
      commitBadge();
    }
    expect(onFire).toHaveBeenCalledTimes(1);
    commitScreen(); // commit 3: disarmed — badge gone, 🌙 button returns
    expect(screenCommits).toBe(3);
    expect(findEl(screen.tree, (e) => e.type === SleepTimerDisplay)).toBeNull();

    badge.unmount();
  });
});

describe('SleepTimerMenu — press contracts (ui-012 distinct cancel path)', () => {
  it('Cancel Timer presses onCancel + onClose and never onSelect', () => {
    const onSelect = jest.fn();
    const onCancel = jest.fn();
    const onClose = jest.fn();
    const tree = menuTree({ onSelect, onCancel, onClose });

    press(findEl(tree, (el) => el.props.accessibilityLabel === 'Cancel sleep timer'));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    // The bug lived exactly here: cancel travelled as onSelect(0).
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('preset rows press onSelect(minutes) + onClose, and never onCancel', () => {
    const onSelect = jest.fn();
    const onCancel = jest.fn();
    const onClose = jest.fn();
    const tree = menuTree({ onSelect, onCancel, onClose });

    press(
      findEl(
        tree,
        (el) => el.props.accessibilityLabel === 'Set sleep timer for 45 minutes'
      )
    );

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(45);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('the header ✕ only closes — dismissing changes nothing on the timer', () => {
    const onSelect = jest.fn();
    const onCancel = jest.fn();
    const onClose = jest.fn();
    const tree = menuTree({ onSelect, onCancel, onClose });

    press(findEl(tree, (el) => el.props.accessibilityLabel === 'Close sleep timer'));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });
});
