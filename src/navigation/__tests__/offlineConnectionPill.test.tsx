/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/navigation/__tests__/offlineConnectionPill.test.tsx — S-ui-38
//
// phlix-mobile-ui-060 (review mobile__ui WEB-ERR R-007): the root now carries
// an offline pill fed by src/utils/networkState.ts. The laws pinned here are
// the pill's whole contract:
//
//  1. MOUNT SHAPE — the pill is a root persistent surface: a direct child of
//     NavigationContainer beside CastSessionPill / InsecureConnectionBanner /
//     RootExitGuard, and it stands in BOTH the guest and authenticated trees
//     (Login is exactly where a dead WAN must announce itself).
//  2. FAIL-OPEN VERDICT LAW — shows ONLY on an honest `isConnected === false`
//     reading. Connected, null, and undefined readings all stay hidden; the
//     recovery reading retires the pill (the banner's persistence law).
//  3. BAND LAW (M-MOBILE-77 family) — bottom rides the dynamic tab-bar inset
//     math plus one cast-pill band of stack, so the two persistent pills never
//     collide when a LAN-held cast outlives the WAN radio.
//  4. SUBSCRIPTION HYGIENE — one onNetworkChange subscription on mount, gone
//     on unmount (no listener leak outliving the root).
//
// Venue law: same controlled hook host as rootNavigatorSecurity.test.tsx
// (this repo carries no React renderer). The pill is exercised through the
// REAL networkState.ts seam; only the native NetInfo module is mocked — a
// file-local stand-in with a live listener-set so size/unsubscribe are
// directly observable (jest.setup.js's shared mock keeps its set private).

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

// File-local NetInfo stand-in: listener-set is observable (size + emits),
// the register-delivers-current-state contract is mirrored verbatim, and a
// throwing register is reachable for the degrade leg. Annotation style note:
// `any` keywords ONLY inside this factory — jest-hoist's out-of-scope guard
// reads TS type identifiers in here as variable references, so generic
// function-types (Set<(s: …) => void>) are deliberately avoided.
jest.mock('@react-native-community/netinfo', () => {
  const wifi = () => ({
    isConnected: true,
    isInternetReachable: true,
    type: 'wifi',
  });
  const listeners: Set<any> = new Set();
  const hub = {
    state: wifi() as any,
    broken: false,
  };
  const netinfo = {
    fetch: jest.fn(async () => hub.state),
    addEventListener: jest.fn((cb: any) => {
      if (hub.broken) {
        throw new Error('native module absent');
      }
      listeners.add(cb);
      cb(hub.state);
      return () => {
        listeners.delete(cb);
      };
    }),
    __emit: (state: any) => {
      hub.state = state;
      listeners.forEach((cb: any) => cb(state));
    },
    __size: () => listeners.size,
    __breakRegister: () => {
      hub.broken = true;
    },
    __restoreRegister: () => {
      hub.broken = false;
    },
    __reset: () => {
      listeners.clear();
      hub.state = wifi();
      hub.broken = false;
    },
  };
  return { __esModule: true, default: netinfo, ...netinfo };
});

jest.mock('react-native-safe-area-context', () => {
  const insets = { top: 0, bottom: 0, left: 0, right: 0 };
  return {
    __insets: insets,
    useSafeAreaInsets: () => insets,
  };
});

// The auth store is the tree-shape source for leg 1; inert stubs for the
// screen graph, exactly as in rootNavigatorSecurity.test.tsx.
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

import RootNavigator, { OFFLINE_PILL_TEXT } from '../RootNavigator';
import { clearPendingDeepLink } from '../deepLinkGate';

interface NetInfoProbe {
  __emit: (state: Record<string, unknown>) => void;
  __size: () => number;
  __reset: () => void;
  __breakRegister: () => void;
  __restoreRegister: () => void;
}
const netinfo = (): NetInfoProbe =>
  jest.requireMock('@react-native-community/netinfo') as NetInfoProbe;

interface InsetsProbe {
  __insets: { top: number; bottom: number; left: number; right: number };
}
const safeArea = (): InsetsProbe =>
  jest.requireMock('react-native-safe-area-context') as InsetsProbe;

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

/** Direct children of the root <NavigationContainer> element. */
function containerChildren(tree: unknown): unknown[] {
  const children = (isElement(tree) ? tree.props.children : tree) ?? [];
  return Array.isArray(children) ? children.flat(4) : [children];
}

function mountRoot() {
  const host = new HookHost();
  mountedHost = host;
  const render = () =>
    host.render(() => (RootNavigator as unknown as () => unknown)());
  return { host, render, rerender: () => host.rerender() };
}

/** Mount the pill child FC itself on a fresh host and hand back the host. */
function mountPill(): HookHost {
  const { render } = mountRoot();
  render();
  const pill = findElement(mountedHost!.tree, 'OfflineConnectionPill');
  expect(pill).toBeDefined();
  const host = new HookHost();
  host.render(() => (pill!.type as (props: unknown) => unknown)({}));
  return host;
}

const connected = { isConnected: true, isInternetReachable: true, type: 'wifi' };
const offline = { isConnected: false, isInternetReachable: false, type: 'none' };

beforeEach(() => {
  jest.clearAllMocks();
  netinfo().__reset();
  safeArea().__insets.top = 0;
  safeArea().__insets.bottom = 0;
  Object.assign(auth(), { isAuthenticated: false, isLoading: false });
  clearPendingDeepLink();
});

afterEach(() => {
  if (mountedHost) {
    mountedHost.unmount();
    mountedHost = null;
  }
});

describe('root mount shape (phlix-mobile-ui-060)', () => {
  it('the pill is a direct persistent child of NavigationContainer beside the cast pill, the banner and the exit guard', () => {
    const { render } = mountRoot();
    render();
    const names = containerChildren(mountedHost!.tree).map((n) =>
      isElement(n) && typeof n.type === 'function'
        ? (n.type as { name: string }).name
        : isElement(n)
          ? String(n.type)
          : String(n)
    );
    expect(names).toEqual(
      expect.arrayContaining([
        'OfflineConnectionPill',
        'CastSessionPill',
        'InsecureConnectionBanner',
        'RootExitGuard',
      ])
    );
    // Ordering law: the pill sits with the other always-on surfaces, after
    // the Stack (which lives FIRST); never inside it.
    expect(names.indexOf('OfflineConnectionPill')).toBeGreaterThan(
      names.indexOf('Navigator')
    );
  });

  it('stands in the guest tree AND the authenticated tree', () => {
    const { render, rerender } = mountRoot();
    render(); // guest (Login)
    expect(findElement(mountedHost!.tree, 'OfflineConnectionPill')).toBeDefined();
    auth().isAuthenticated = true;
    rerender();
    expect(findElement(mountedHost!.tree, 'OfflineConnectionPill')).toBeDefined();
  });
});

describe('fail-open verdict law', () => {
  it('hidden on the connected reading, shown on honest disconnected, hidden again on recovery', () => {
    const host = mountPill();
    expect(host.tree).toBeNull(); // Wi-Fi seed (subscribe delivers current)

    netinfo().__emit(offline);
    expect(host.rerender()).not.toBeNull();
    const el = host.tree as RnElement;
    expect(el.props.testID).toBe('offline-connection-pill');

    netinfo().__emit(connected);
    expect(host.rerender()).toBeNull();
  });

  it('null/undefined isConnected readings NEVER surface the pill (broken probe must not nag)', () => {
    const host = mountPill();
    netinfo().__emit({ isConnected: null, isInternetReachable: null, type: 'unknown' });
    expect(host.rerender()).toBeNull();
    netinfo().__emit({ type: 'unknown' }); // isConnected undefined entirely
    expect(host.rerender()).toBeNull();
    // And the honest reading still convicts afterwards (not a latched-off feed).
    netinfo().__emit(offline);
    expect(host.rerender()).not.toBeNull();
  });

  it('LAN-with-flaky-internet-probe (connected but unreachable) stays hidden by law', () => {
    const host = mountPill();
    netinfo().__emit({ isConnected: true, isInternetReachable: false, type: 'wifi' });
    expect(host.rerender()).toBeNull();
  });

  it('a throwing native register degrades to silent — never a crash, never a pill', () => {
    netinfo().__breakRegister();
    const host = mountPill();
    expect(host.tree).toBeNull();
    netinfo().__restoreRegister();
  });
});

describe('dynamic band law (M-MOBILE-77 family)', () => {
  const inlineBottom = (tree: unknown): number => {
    const entries = ((tree as RnElement).props.style ?? []) as unknown[];
    const dyn = entries.find(
      (s) => typeof s === 'object' && s !== null && 'bottom' in (s as object)
    ) as { bottom: number };
    return dyn.bottom;
  };

  it('rides 60 + max(0, insets.bottom - 8) + 14 + one cast-pill band (44)', () => {
    const host = mountPill();
    netinfo().__emit(offline);

    safeArea().__insets.bottom = 34; // gesture-phone: 60 + 26 + 14 + 44
    expect(inlineBottom(host.rerender())).toBe(144);

    safeArea().__insets.bottom = 0; // no inset: 60 + 0 + 14 + 44
    expect(inlineBottom(host.rerender())).toBe(118);

    safeArea().__insets.bottom = 8; // boundary of the max() law
    expect(inlineBottom(host.rerender())).toBe(118);
  });

  it('carries the status accessibility contract', () => {
    const host = mountPill();
    netinfo().__emit(offline);
    const el = host.rerender() as RnElement;
    expect(el.props.accessibilityRole).toBe('alert');
    expect(el.props.accessibilityLabel).toBe(OFFLINE_PILL_TEXT);
  });
});

describe('subscription hygiene', () => {
  it('exactly one NetInfo listener while mounted, zero after unmount; post-unmount emits are inert', () => {
    expect(netinfo().__size()).toBe(0);
    const host = mountPill();
    expect(netinfo().__size()).toBe(1);

    host.unmount();
    expect(netinfo().__size()).toBe(0);
    expect(() => netinfo().__emit(offline)).not.toThrow();
    expect(netinfo().__size()).toBe(0);
  });
});
