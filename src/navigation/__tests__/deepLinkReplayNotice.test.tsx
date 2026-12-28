/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/navigation/__tests__/deepLinkReplayNotice.test.tsx — S-mui-032
//
// phlix-mobile-ui-042 (review mobile__ui): the park-and-replay gate drops a
// parked link that cannot resolve (foreign scheme, unmapped path, ref not
// ready) exactly as react-navigation drops it — honestly — but SILENTLY.
// The viewer who tapped the link lands on Home and is told nothing happened.
// The cure: the replay-false arm raises a ONE-TIME NON-BLOCKING notice
// ("Couldn't open that link") in refreshNotice vocabulary (LibraryScreen
// MOB-S6: polite live-region sentence, no modal, no Retry), and resolvable
// paths stay silent.
//
// Laws pinned here:
//  1. FAILED DRAINS SPEAK — a parked foreign-scheme URL, and a parked
//     unmapped phlix path, each surface the notice exactly once after
//     sign-in, with zero dispatches (the drop law is untouched).
//  2. RESOLVABLE PATHS STAY SILENT — the success arm replays and says
//     nothing; an EMPTY slot says nothing on every sign-in.
//  3. ONE-TIME — the notice auto-retires on DEEP_LINK_NOTICE_MS and never
//     re-raises itself; the slot is spoken once per failed drain.
//  4. VOCABULARY — testID hook, role alert + polite live region, the gate's
//     own exported copy (no string duplication in the test).
//
// Venue law: same controlled hook host as rootNavigatorSecurity.test.tsx
// (this repo carries no React renderer). deepLinkGate and linking stay REAL
// — the pin drives the actual gate through the actual drain arm.

// ── controlled hook host (ported verbatim from rootNavigatorSecurity.test.tsx) ──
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

// S-mui-019: the chrome now reads the LIVE palette through this store and the
// real hook is a zustand useSyncExternalStore the HookHost cannot host — inert
// selector hook over the tokens.ts defaults (rootNavigatorSecurity shape).
jest.mock('../../stores/useSettingsStore', () => {
  const tokens = jest.requireActual('../../theme/tokens');
  const state = { themePalette: tokens.colors };
  const hook = (sel: (s: unknown) => unknown) => sel(state);
  return { __state: state, useSettingsStore: hook };
});

// Navigators and chrome become inert element types: RootNavigator builds
// the whole screen tree at module scope and this suite must not require
// any of it (same stub set as rootNavigatorSecurity.test.tsx).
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

import RootNavigator from '../RootNavigator';
import {
  DEEP_LINK_NOTICE_MS,
  DEEP_LINK_NOTICE_TEXT,
  parkPendingDeepLink,
  peekPendingDeepLink,
  clearPendingDeepLink,
} from '../deepLinkGate';
import { navigationRef } from '../RootNavigator';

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

/** Depth-first search for the non-exported child FC by function name. */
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

/** Mount the notice child FC on a fresh host and hand back the host. */
function mountNotice(notice: RnElement): HookHost {
  const host = new HookHost();
  host.render(() =>
    (notice.type as (props: unknown) => unknown)(notice.props)
  );
  return host;
}

const dispatchSpy = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  clearPendingDeepLink();
  Object.assign(auth(), { isAuthenticated: false, isLoading: false });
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
  jest.useRealTimers();
});

/** Sign in with `url` parked and let the one-tick drain fire. */
function signInAndDrain(url: string | null) {
  const { render, rerender } = mountRoot();
  render(); // guest: Login-only tree, drain effect early-returns
  if (url !== null) {
    parkPendingDeepLink(url);
  }
  auth().isAuthenticated = true;
  rerender(); // sign-in: effect schedules the one-tick replay
  jest.runAllTimers(); // drain fires (and, if raised, the retire timer too)
  return { rerender };
}

describe('failed drains speak up (phlix-mobile-ui-042)', () => {
  it('a parked FOREIGN-scheme URL raises the notice exactly once, zero dispatches', () => {
    const { rerender } = signInAndDrain('https://example.com/media/9');
    rerender(); // the slot write becomes a render

    const notice = findElement(mountedHost!.tree, 'DeepLinkNotice');
    expect(notice).toBeDefined();
    expect(notice!.props.text).toBe(DEEP_LINK_NOTICE_TEXT);
    expect(dispatchSpy).not.toHaveBeenCalled();
    expect(peekPendingDeepLink()).toBeNull(); // drained, then honestly dropped
  });

  it('a parked UNMAPPED phlix path raises the notice after sign-in', () => {
    const { rerender } = signInAndDrain('phlix://totally-made-up');
    rerender();

    const notice = findElement(mountedHost!.tree, 'DeepLinkNotice');
    expect(notice).toBeDefined();
    expect(notice!.props.text).toBe(DEEP_LINK_NOTICE_TEXT);
    expect(dispatchSpy).not.toHaveBeenCalled();
  });
});

describe('resolvable paths and empty slots stay silent', () => {
  it('a MAPPED path replays through the container and says nothing', () => {
    const { rerender } = signInAndDrain('phlix://media/42');
    rerender();

    expect(dispatchSpy).toHaveBeenCalledTimes(1);
    const notice = findElement(mountedHost!.tree, 'DeepLinkNotice');
    expect(notice).toBeDefined(); // the surface is mounted…
    expect(notice!.props.text).toBeNull(); // …with nothing to say
  });

  it('signing in with an EMPTY slot dispatches nothing and speaks nothing', () => {
    const { rerender } = signInAndDrain(null);
    rerender();

    expect(dispatchSpy).not.toHaveBeenCalled();
    const notice = findElement(mountedHost!.tree, 'DeepLinkNotice');
    expect(notice!.props.text).toBeNull();
  });
});

describe('the notice is one-time', () => {
  it('it auto-retires on DEEP_LINK_NOTICE_MS and never re-raises itself', () => {
    const { rerender } = signInAndDrain('phlix://totally-made-up');
    rerender();
    const raised = findElement(mountedHost!.tree, 'DeepLinkNotice');
    expect(raised!.props.text).toBe(DEEP_LINK_NOTICE_TEXT);

    // The retire timer was scheduled by the notice effect on the commit
    // that first saw the text; advancing exactly the gate's own lifetime
    // clears the slot (S-mui-018 law: the test imports the number).
    jest.advanceTimersByTime(DEEP_LINK_NOTICE_MS);
    rerender();
    const retired = findElement(mountedHost!.tree, 'DeepLinkNotice');
    expect(retired!.props.text).toBeNull();

    // …and nothing re-raises: no further auth transition, no further park.
    jest.runAllTimers();
    rerender();
    expect(
      findElement(mountedHost!.tree, 'DeepLinkNotice')!.props.text
    ).toBeNull();
    expect(dispatchSpy).not.toHaveBeenCalled();
  });
});

describe('refreshNotice vocabulary (the non-blocking contract)', () => {
  it('stands as an alert-role surface with a polite live region and the gate copy', () => {
    const { rerender } = signInAndDrain('phlix://totally-made-up');
    rerender();
    const notice = findElement(mountedHost!.tree, 'DeepLinkNotice');
    const host = mountNotice(notice!);

    const pill = host.tree as RnElement;
    expect(pill.props.testID).toBe('deep-link-notice');
    expect(pill.props.accessibilityRole).toBe('alert');

    const inner = (pill.props.children as RnElement).props;
    expect(inner.accessibilityLiveRegion).toBe('polite');

    host.unmount();
  });

  it('a null slot renders nothing at all — the surface is non-blocking by absence', () => {
    const { render } = mountRoot();
    render();
    const notice = findElement(mountedHost!.tree, 'DeepLinkNotice');
    expect(notice!.props.text).toBeNull();
    const host = mountNotice(notice!);
    expect(host.tree).toBeNull();
    host.unmount();
  });
});
