/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/components/player/AutoplayCountdownSheet.test.tsx
//
// S-monce-045 (finding mobile-once-062): the countdown sheet is the moment the
// silent autoplay replace() used to steal. Two laws are convicted here:
//
//   MACHINE — the 5-second countdown rides the shared AppState-aware 1 Hz
//     tick (S-ui-41) and its terminal transition fires onConfirm EXACTLY ONCE
//     and stays fired (the MW-015 still-armed-handle law the sleep timer
//     carries); `confirmNow` — the "Play now" leg — shares the SAME latch, so
//     a press racing the terminal tick can never advance twice; and
//     enabled=false never arms (the mount-gate law: closed means unmounted,
//     so a hidden sheet cannot burn the viewer's countdown in the dark).
//
//   SURFACE — scrim press and the Android back affordance (onRequestClose)
//     are CANCELs, never advances; the Cancel leg calls onCancel only; the
//     Play-now leg advances; a null nextTitle degrades to the untitled form
//     (heading + clock, no title node) — the walk arm announces an id it
//     could not name without a new wire read.
//
// The repo has NO React renderer (see PlayerScreen.test.tsx's header for the
// doctrine), so the hook runs on the repo's controlled hook host, ported
// verbatim from SleepTimer.test.tsx, and the FC is invoked directly with its
// element tree walked (QualityMenu.test.tsx vocabulary).

// ── controlled hook host (ported verbatim from SleepTimer.test.tsx) ────────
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

import {
  AutoplayCountdownSheet,
  useAutoplayCountdown,
  AUTOPLAY_COUNTDOWN_SECONDS,
} from '../../../components/player/AutoplayCountdownSheet';

type CountdownApi = ReturnType<typeof useAutoplayCountdown>;

let mountedHost: HookHost | null = null;

/** Mount the countdown hook on a fresh controlled host. */
function mountCountdown(
  onConfirm: () => void,
  enabled = true,
): { api: CountdownApi; refresh: () => CountdownApi } {
  const host = new HookHost();
  mountedHost = host;
  const api = host.render(() => useAutoplayCountdown(onConfirm, enabled)) as CountdownApi;
  return { api, refresh: () => host.rerender() as CountdownApi };
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  mountedHost?.unmount();
  mountedHost = null;
  jest.useRealTimers();
});

describe('useAutoplayCountdown — the terminal transition fires exactly once', () => {
  it('counts ACTIVE_SECONDS down to 0 and confirms once, then stays fired', () => {
    const onConfirm = jest.fn();
    const { api, refresh } = mountCountdown(onConfirm);
    expect(api.remaining).toBe(AUTOPLAY_COUNTDOWN_SECONDS);

    jest.advanceTimersByTime(1000);
    expect(refresh().remaining).toBe(AUTOPLAY_COUNTDOWN_SECONDS - 1);
    expect(onConfirm).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1000 * (AUTOPLAY_COUNTDOWN_SECONDS - 1)); // reaches 0
    refresh();
    expect(onConfirm).toHaveBeenCalledTimes(1);

    // The handle is disarmed at the fire: dead ticks and further renders must
    // never re-dispatch (the MW-015 law, behaviorally).
    jest.advanceTimersByTime(10 * 1000);
    refresh();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('confirmNow (Play now) fires once and wins the race against the tick', () => {
    const onConfirm = jest.fn();
    const { api, refresh } = mountCountdown(onConfirm);

    jest.advanceTimersByTime(2000);
    refresh();
    api.confirmNow(); // the press leg — same latch as the terminal tick
    expect(onConfirm).toHaveBeenCalledTimes(1);

    // The remaining ticks (the countdown had 3s left) must NOT re-advance.
    jest.advanceTimersByTime(5000);
    refresh();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(refresh().remaining).toBe(0);
  });

  it('enabled=false never arms: the hidden sheet cannot burn the countdown', () => {
    const onConfirm = jest.fn();
    mountCountdown(onConfirm, false);
    jest.advanceTimersByTime(60 * 1000);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

// ── surface law (element-tree walk, QualityMenu vocabulary) ─────────────────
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

function mountSheet(props: {
  nextTitle: string | null;
  onConfirm: jest.Mock;
  onCancel: jest.Mock;
}) {
  const host = new HookHost();
  mountedHost = host;
  const renderTree = () =>
    host.render(() =>
      (AutoplayCountdownSheet as unknown as (p: unknown) => unknown)({
        visible: true,
        ...props,
      }),
    );
  return { renderTree };
}

describe('AutoplayCountdownSheet — cancel is never an advance', () => {
  it('Cancel presses onCancel only; Play now presses advance the sheet', () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    const { renderTree } = mountSheet({ nextTitle: 'Second Episode', onConfirm, onCancel });
    const tree = renderTree();
    press(findEl(tree, (el) => el.props.testID === 'autoplay-countdown-cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    press(findEl(renderTree(), (el) => el.props.testID === 'autoplay-countdown-now'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('scrim press and onRequestClose (Android back) are CANCELs', () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    const { renderTree } = mountSheet({ nextTitle: 'X', onConfirm, onCancel });
    const tree = renderTree();
    const scrim = findEl(tree, (el) => el.props.activeOpacity === 1);
    expect(scrim).not.toBeNull();
    press(scrim);
    const modal = findEl(tree, (el) => typeof el.props.onRequestClose === 'function');
    (modal!.props.onRequestClose as () => void)();
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('announces the title when there is one, degrades to untitled when not', () => {
    const named = mountSheet({
      nextTitle: 'S1E2',
      onConfirm: jest.fn(),
      onCancel: jest.fn(),
    });
    expect(
      findEl(named.renderTree(), (el) => el.props.testID === 'autoplay-countdown-title')!
        .props.children,
    ).toBe('S1E2');

    const unnamed = mountSheet({
      nextTitle: null,
      onConfirm: jest.fn(),
      onCancel: jest.fn(),
    });
    expect(
      findEl(unnamed.renderTree(), (el) => el.props.testID === 'autoplay-countdown-title'),
    ).toBeNull();
    // The clock still counts: the number node exists regardless of a name.
    expect(
      findEl(unnamed.renderTree(), (el) => el.props.testID === 'autoplay-countdown-seconds'),
    ).not.toBeNull();
  });

  it('the countdown number repaints as the ticks land', () => {
    const onConfirm = jest.fn();
    const { renderTree } = mountSheet({ nextTitle: null, onConfirm, onCancel: jest.fn() });
    expect(
      findEl(renderTree(), (el) => el.props.testID === 'autoplay-countdown-seconds')!.props
        .children,
    ).toBe(AUTOPLAY_COUNTDOWN_SECONDS);
    jest.advanceTimersByTime(2000);
    expect(
      findEl(renderTree(), (el) => el.props.testID === 'autoplay-countdown-seconds')!.props
        .children,
    ).toBe(AUTOPLAY_COUNTDOWN_SECONDS - 2);
  });
});
