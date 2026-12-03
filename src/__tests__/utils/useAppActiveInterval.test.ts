/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/utils/useAppActiveInterval.test.ts
//
// S-ui-41 (phlix-mobile-ui-072): the shared AppState-aware interval hook's law
// — background SKIPS the work entirely (torn down, not merely quiet), active
// RESUMES it, 'inactive' is deliberately not a pause trigger (the App.tsx
// heartbeat law this hook generalises), enabled=false never arms, and
// unmount removes both the subscription and the interval.
//
// No React renderer exists in this repo (react-test-renderer / RTL are not
// test deps), so the hook runs on the repo's controlled hook host, ported
// verbatim from SleepTimer.test.tsx / offlineConnectionPill.test.tsx. The
// react-native module mock is file-local and observable: __emit() mutates
// currentState and fires every captured 'change' listener, exactly like the
// platform — the global jest.setup.js react-native mock (requireActual) is
// deliberately replaced here, NOT extended.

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

type AppStateHandler = (status: string) => void;

interface FakeRn {
  AppState: {
    currentState: string;
    addEventListener: (
      type: string,
      handler: AppStateHandler
    ) => { remove: () => void };
  };
  __listeners: Set<AppStateHandler>;
}

jest.mock('react-native', () => {
  const listeners = new Set<AppStateHandler>();
  const AppState = {
    currentState: 'active',
    addEventListener: (_type: string, handler: AppStateHandler) => {
      listeners.add(handler);
      return { remove: () => listeners.delete(handler) };
    },
  };
  return { AppState, __listeners: listeners };
});

import { useAppActiveInterval } from '../../utils/useAppActiveInterval';

const RN = jest.requireMock('react-native') as unknown as FakeRn;

/** Drive the platform transition: mutate currentState, fire every listener. */
function emit(status: string): void {
  RN.AppState.currentState = status;
  for (const handler of Array.from(RN.__listeners)) {
    handler(status);
  }
}

let host: HookHost | null = null;

function mountHook(
  tick: () => void,
  intervalMs: number,
  enabled: boolean
): () => void {
  host = new HookHost();
  host.render(() => useAppActiveInterval(tick, intervalMs, enabled));
  return () => host!.rerender();
}

beforeEach(() => {
  jest.useFakeTimers();
  RN.AppState.currentState = 'active';
  RN.__listeners.clear();
});

afterEach(() => {
  if (host) {
    host.unmount();
    host = null;
  }
  jest.useRealTimers();
});

describe('useAppActiveInterval — foreground arms, background skips, active resumes', () => {
  it('enabled + foreground: the work runs on every tick', () => {
    const tick = jest.fn();
    mountHook(tick, 1000, true);

    jest.advanceTimersByTime(3500);
    expect(tick).toHaveBeenCalledTimes(3);
  });

  it("AppState 'background' tears the interval down — advancing time does NO work", () => {
    const tick = jest.fn();
    mountHook(tick, 1000, true);
    jest.advanceTimersByTime(1000);
    expect(tick).toHaveBeenCalledTimes(1);

    emit('background');
    jest.advanceTimersByTime(30000);
    expect(tick).toHaveBeenCalledTimes(1); // SKIPPED entirely, not merely quiet
  });

  it("AppState 'active' re-arms — the work RESUMES on the next tick", () => {
    const tick = jest.fn();
    mountHook(tick, 1000, true);
    emit('background');
    jest.advanceTimersByTime(5000);
    expect(tick).not.toHaveBeenCalled();

    emit('active');
    jest.advanceTimersByTime(1000);
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it("mounting while backgrounded arms nothing until 'active'", () => {
    emit('background');
    const tick = jest.fn();
    mountHook(tick, 1000, true);

    jest.advanceTimersByTime(5000);
    expect(tick).not.toHaveBeenCalled();

    emit('active');
    jest.advanceTimersByTime(1000);
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it("AppState 'inactive' is NOT a pause trigger (App.tsx heartbeat law)", () => {
    const tick = jest.fn();
    mountHook(tick, 1000, true);

    emit('inactive'); // notification shade / incoming call
    jest.advanceTimersByTime(2000);
    expect(tick).toHaveBeenCalledTimes(2);
  });
});

describe('useAppActiveInterval — enabled gate and latest-callback ref', () => {
  it('enabled=false never arms; flipping to true arms on the next render', () => {
    const tick = jest.fn();
    mountHook(tick, 1000, false);

    jest.advanceTimersByTime(3000);
    expect(tick).not.toHaveBeenCalled();

    host!.render(() => useAppActiveInterval(tick, 1000, true));
    jest.advanceTimersByTime(1000);
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it('a re-render with a NEW closure keeps ticking the latest work — the clock is not restarted', () => {
    const first = jest.fn();
    const second = jest.fn();
    host = new HookHost();
    host.render(() => useAppActiveInterval(first, 1000, true));

    jest.advanceTimersByTime(1000); // one tick with the first closure
    host.render(() => useAppActiveInterval(second, 1000, true));
    jest.advanceTimersByTime(1000); // next tick must run the SECOND closure

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('a changed intervalMs re-arms at the new rate', () => {
    const tick = jest.fn();
    host = new HookHost();
    host.render(() => useAppActiveInterval(tick, 1000, true));
    jest.advanceTimersByTime(1000);
    expect(tick).toHaveBeenCalledTimes(1);

    host.render(() => useAppActiveInterval(tick, 250, true));
    jest.advanceTimersByTime(1000);
    expect(tick).toHaveBeenCalledTimes(5); // 1 + four faster ticks
  });
});

describe('useAppActiveInterval — unmount is a full teardown', () => {
  it('unmount clears the interval and removes the AppState subscription', () => {
    const tick = jest.fn();
    mountHook(tick, 1000, true);
    expect(RN.__listeners.size).toBe(1);

    host!.unmount();
    host = null;
    expect(RN.__listeners.size).toBe(0);

    jest.advanceTimersByTime(3000);
    expect(tick).not.toHaveBeenCalled();

    // A late platform event after teardown must not resurrect any work.
    emit('active');
    jest.advanceTimersByTime(3000);
    expect(tick).not.toHaveBeenCalled();
  });
});
