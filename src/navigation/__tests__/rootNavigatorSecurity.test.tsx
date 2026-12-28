/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/navigation/__tests__/rootNavigatorSecurity.test.tsx — S-ui-32
//
// Two Low findings, both about the security glue welded INSIDE
// RootNavigator.tsx (the park-and-replay gate and the Android exit guard)
// having zero behavioral coverage:
//
//  - phlix-mobile-ui-067: the exit guard's Android-only BackHandler
//    registration and the post-auth park-slot drain are the two arms that
//    silently regress to "dead back button" / "deep links die" if anyone
//    edits the effects. Pin each with one narrow interaction test.
//  - phlix-mobile-ui-048: the park slot is module state and survives an
//    account transition. RootNavigator now edge-detects the
//    authenticated→guest flip and calls clearPendingDeepLink(). The law
//    below is the acceptance scenario: A's parked URL must never replay
//    into B's session — AND the gate must still work for a URL parked
//    after the flip (surgical sweep, not a kill switch), AND a
//    already-authenticated cold boot must not be swept (edge, not
//    blanket). The positive controls make the refusal non-vacuous.
//
// Venue law: this repo carries no React renderer (see PlayerScreen.test.tsx
// header), so the RootNavigator module is driven through the repo's
// per-file controlled hook host. NavigationContainer is the REAL module
// element (never mounted — the walked tree is data here); the navigators,
// stores and UI chrome are inert stubs; deepLinkGate and linking stay
// REAL, which is exactly the point: the pin runs the actual gate through
// the actual drain arm.

// ── controlled hook host (ported verbatim from PlayerScreen.test.tsx via
//    SettingsScreen.defaultQuality.test.tsx) ────────────────────────────────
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

// The auth store is the transition SOURCE for this suite; a mutable fake
// the test flips per leg (the real hook lives in phlix-mobile-data hands).
jest.mock('../../stores/useAuthStore', () => {
  const state = { isAuthenticated: false, isLoading: false };
  const hook = (sel: (s: unknown) => unknown) => sel(state);
  return { __state: state, useAuthStore: hook };
});

// S-mui-019 (findings mobile-ui-021/022/025): the navigator chrome now reads
// the LIVE palette through useThemePalette(), which is this store — and the
// real hook is a zustand useSyncExternalStore the HookHost above cannot host.
// Inert selector hook over the tokens.ts defaults (useTheme.test.ts shape).
jest.mock('../../stores/useSettingsStore', () => {
  const tokens = jest.requireActual('../../theme/tokens');
  const state = { themePalette: tokens.colors };
  const hook = (sel: (s: unknown) => unknown) => sel(state);
  return { __state: state, useSettingsStore: hook };
});

// Navigators and chrome become inert element types: RootNavigator builds
// the whole screen tree at module scope and this suite must not require
// any of it. Screen registration SHAPE is source-pinned elsewhere
// (routeRegistration.gate.test.ts); here only the NavigationContainer
// children that carry the security glue matter.
jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({ Navigator: 'Navigator', Screen: 'Screen' }),
}));
jest.mock('@react-navigation/bottom-tabs', () => ({
  createBottomTabNavigator: () => ({ Navigator: 'Navigator', Screen: 'Screen' }),
}));
jest.mock('../../components/ui', () => ({ LoadingSpinner: 'LoadingSpinner' }));
jest.mock('../../components/cast', () => ({
  CastSessionPill: 'CastSessionPill',
}));
jest.mock('../../components/ui/InsecureConnectionBanner', () => ({
  InsecureConnectionBanner: 'InsecureConnectionBanner',
}));
jest.mock('@react-native-vector-icons/material-icons/static', () => ({
  __esModule: true,
  default: 'MaterialIcons',
}));

import { BackHandler, Platform } from 'react-native';
import RootNavigator, { navigationRef } from '../RootNavigator';
import {
  parkPendingDeepLink,
  peekPendingDeepLink,
  clearPendingDeepLink,
} from '../deepLinkGate';

interface AuthState {
  isAuthenticated: boolean;
  isLoading: boolean;
}
const auth = (): AuthState =>
  (jest.requireMock('../../stores/useAuthStore') as any).__state as AuthState;

interface RnElement {
  type: unknown;
  props: Record<string, unknown>;
}
const isElement = (n: unknown): n is RnElement =>
  typeof n === 'object' && n !== null && 'type' in n && 'props' in n;

/** Depth-first search for the non-exported child FC by function name —
 *  the QualityMenu/SleepTimer walk idiom. */
function findElement(node: unknown, name: string): RnElement | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, name);
      if (found) return found;
    }
    return undefined;
  }
  if (!isElement(node)) return undefined;
  if (typeof node.type === 'function' && node.type.name === name) {
    return node;
  }
  return findElement(node.props.children, name);
}

function mountRoot() {
  const host = new HookHost();
  mountedHost = host;
  const render = () =>
    host.render(() => (RootNavigator as unknown as () => unknown)());
  return { host, render, rerender: () => host.rerender() };
}

const dispatchSpy = jest.fn();
const realOS = Platform.OS;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  clearPendingDeepLink(); // the suite's own isolation leg (ui-048 seam)
  Object.assign(auth(), { isAuthenticated: false, isLoading: false });
  // The container element is never mounted in this venue, so the ref's
  // stub methods are replaced with the seams the drain arm consumes.
  Object.assign(navigationRef, {
    isReady: () => true,
    dispatch: (action: unknown) => dispatchSpy(action),
  });
});

afterEach(() => {
  if (mountedHost) {
    mountedHost.unmount();
    mountedHost = null;
  }
  (Platform as { OS: typeof realOS }).OS = realOS;
  jest.useRealTimers();
});

describe('RootNavigator exit guard — Android-only registration (phlix-mobile-ui-067)', () => {
  it('hardwareBackPress listener is added on Android and removed on unmount', () => {
    const removeSpy = jest.fn();
    const addSpy = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockReturnValue({ remove: removeSpy } as never);
    (Platform as { OS: typeof realOS }).OS = 'android';

    const { render } = mountRoot();
    render();
    const guard = findElement(
      (mountedHost as HookHost).tree,
      'RootExitGuard'
    );
    expect(guard).toBeDefined();

    const guardHost = new HookHost();
    guardHost.render(() => (guard!.type as (props: unknown) => unknown)({}));
    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(addSpy).toHaveBeenCalledWith(
      'hardwareBackPress',
      expect.any(Function)
    );

    guardHost.unmount();
    expect(removeSpy).toHaveBeenCalledTimes(1);
    addSpy.mockRestore();
  });

  it('iOS registers nothing — there is no hardware back to guard', () => {
    const removeSpy = jest.fn();
    const addSpy = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockReturnValue({ remove: removeSpy } as never);
    (Platform as { OS: typeof realOS }).OS = 'ios';

    const { render } = mountRoot();
    render();
    const guard = findElement(
      (mountedHost as HookHost).tree,
      'RootExitGuard'
    );
    expect(guard).toBeDefined();

    const guardHost = new HookHost();
    guardHost.render(() => (guard!.type as (props: unknown) => unknown)({}));
    expect(addSpy).not.toHaveBeenCalled();

    guardHost.unmount();
    expect(removeSpy).not.toHaveBeenCalled();
    addSpy.mockRestore();
  });
});

describe('RootNavigator park-slot drain — post-auth replay (phlix-mobile-ui-067)', () => {
  it('a URL parked while signed out replays once through the container after sign-in', () => {
    const { render, rerender } = mountRoot();
    render(); // guest: Login-only tree, drain effect early-returns
    parkPendingDeepLink('phlix://media/42'); // the pre-auth link

    auth().isAuthenticated = true;
    rerender(); // sign-in: effect schedules the one-tick replay

    // Not yet: the replay is deferred so the authed screens commit first.
    expect(peekPendingDeepLink()).toBe('phlix://media/42');
    expect(dispatchSpy).not.toHaveBeenCalled();

    jest.runAllTimers();
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
    const action = dispatchSpy.mock.calls[0][0] as {
      type: string;
      payload: unknown;
    };
    expect(action.type).toBe('RESET');
    const flat = JSON.stringify(action.payload);
    expect(flat).toContain('"MediaDetail"');
    expect(flat).toContain('"42"');
    expect(peekPendingDeepLink()).toBeNull();
  });
});

describe('sign-out sweeps the parked URL (phlix-mobile-ui-048)', () => {
  it('A parks a URL, signs out, B logs in — B never sees A’s URL', () => {
    const { render, rerender } = mountRoot();
    render(); // A is on the sign-in screen
    parkPendingDeepLink('phlix://media/42'); // A's shared link parks there

    auth().isAuthenticated = true;
    rerender(); // A logs in — drain scheduled, NOT yet ticked
    auth().isAuthenticated = false;
    rerender(); // A signs out: timer cleared AND the slot discarded

    expect(peekPendingDeepLink()).toBeNull();

    auth().isAuthenticated = true; // B logs in on the same device
    rerender();
    jest.runAllTimers();
    expect(dispatchSpy).not.toHaveBeenCalled(); // no cross-account replay
  });

  it('surgical: a URL parked AFTER the sign-out still replays into the new session', () => {
    const { render, rerender } = mountRoot();
    render();
    auth().isAuthenticated = true;
    rerender();
    auth().isAuthenticated = false;
    rerender(); // sign-out sweep

    parkPendingDeepLink('phlix://media/77'); // B's fresh link, parked as guest
    auth().isAuthenticated = true;
    rerender(); // B logs in
    jest.runAllTimers();
    expect(dispatchSpy).toHaveBeenCalledTimes(1); // the gate itself survives
    expect(peekPendingDeepLink()).toBeNull();
  });

  it('edge, not blanket: a cold boot that is ALREADY authenticated does not sweep its boot-parked link', () => {
    auth().isAuthenticated = true; // restored session before first render
    parkPendingDeepLink('phlix://media/42'); // boot link parked pre-container

    const { render } = mountRoot();
    render();
    jest.runAllTimers();
    expect(dispatchSpy).toHaveBeenCalledTimes(1); // M-MOBILE-67 preserved
    expect(peekPendingDeepLink()).toBeNull();
  });
});
