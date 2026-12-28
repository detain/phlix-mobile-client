/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/loginScreen.authExpiry.gate.test.tsx
//
// S-mui-002 (finding mobile-ui-002): the auth store's error slot was
// write-only prose. The M3 rail in useAuthStore.ts (onAuthInvalidated) and
// checkAuth's catch arm both fill it — the store's own comment calls it "the
// error slot the sign-in screen renders" — but LoginScreen never read it, so
// a session proven dead by the refresh flow landed the viewer on a SILENT
// sign-in form: no reason, no copy, nothing. The cure wires
// useAuthStore((s) => s.error) into the banner, consumed ONE-SHOT on mount
// (crossing the mount boundary is the slot's job; once the screen has taken
// it the slot clears, so a later remount cannot resurrect a stale notice).
//
// This gate drives the REAL chain, not a mocked reaction: the file-level
// axios mock and the captured 401 interceptor are the same venue
// src/api/__tests__/client.test.ts uses, so a revoking 4xx on the refresh leg
// fires the real notifyAuthInvalidated() inside src/api/client.ts (its only
// production caller is that death leg), which runs the real store rail, which
// the real screen must then render. The store is bridged through the
// host-safe hook (CastScreen.test.tsx precedent) because zustand's
// useSyncExternalStore dies outside a real React render.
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

interface EffectSlot {
  deps?: unknown[];
  cleanup?: void | (() => void);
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

// ── the REAL client boots under this axios mock (client.test.ts venue): the
// created instance is callable (the replay leg) and the interceptor pair is
// captured below, so the 401 refresh-failure flow can be driven for real.
jest.mock('axios', () => {
  const instance: any = (...args: unknown[]) => instance.__replay(...args);
  instance.get = jest.fn();
  instance.post = jest.fn();
  instance.put = jest.fn();
  instance.delete = jest.fn();
  instance.__replay = jest.fn(async (config: any) => ({
    status: 200,
    data: { replayedWith: config?.headers?.Authorization },
  }));
  instance.interceptors = {
    request: { use: jest.fn() },
    response: { use: jest.fn() },
  };
  const axiosMock: any = jest.fn((...args: unknown[]) => instance(...args));
  axiosMock.create = jest.fn(() => instance);
  axiosMock.post = instance.post; // SAME fn the interceptor's refresh leg dials
  axiosMock.get = instance.get;
  axiosMock.interceptors = instance.interceptors;
  axiosMock.isAxiosError = jest.fn(
    (e: any) => !!(e && typeof e === 'object' && e.isAxiosError === true)
  );
  return axiosMock;
});

// The REAL auth store, viewed through a host-safe hook (CastScreen.test.tsx
// precedent): the hook form is a write-through selector over the live state
// (so the screen's `s.error` selection re-reads on every rerender) while
// getState/setState pass through — the rail's writes land where the screen
// reads them.
jest.mock('../../stores/useAuthStore', () => {
  const actual = jest.requireActual('../../stores/useAuthStore');
  const real = actual.useAuthStore;
  const hook = (sel: (s: any) => unknown) => sel(real.getState());
  return {
    useAuthStore: Object.assign(hook, {
      getState: () => real.getState(),
      setState: (partial: object) => real.setState(partial),
      subscribe: (cb: unknown) => real.subscribe(cb as never),
    }),
  };
});

// S-mui-019 (findings mobile-ui-021/022/025): LoginScreen's stylesheet now
// reads the LIVE palette through useThemePalette(), which is this store — and
// the real hook is a zustand useSyncExternalStore the react mock above cannot
// host. Same passthrough shape as the auth store: the selector hook reads the
// REAL store state, so the setServerUrl leg below still lands where the screen
// reads it (and themePalette rides its tokens.ts default).
jest.mock('../../stores/useSettingsStore', () => {
  const actual = jest.requireActual('../../stores/useSettingsStore');
  const real = actual.useSettingsStore;
  const hook = (sel: (s: any) => unknown) => sel(real.getState());
  return {
    useSettingsStore: Object.assign(hook, {
      getState: () => real.getState(),
      setState: (partial: object) => real.setState(partial),
      subscribe: (cb: unknown) => real.subscribe(cb as never),
    }),
  };
});

// ── inert collaborator mocks: the rail's best-effort teardown legs. Their
// behavior is pinned in useAuthStore.test.ts / client.test.ts; here they must
// merely not throw.
jest.mock('../../syncplay/SyncPlayService', () => ({
  syncPlayService: { disconnect: jest.fn() },
}));
jest.mock('../../services/NotificationService', () => ({
  notificationService: { cancelAll: jest.fn() },
}));
jest.mock('../../store/serverScope', () => ({
  resetServerScopedState: jest.fn(),
}));
jest.mock('../../services/WebAuthnService', () => ({
  webAuthnService: {
    isSupported: async () => false,
    loginWithPasskey: jest.fn(),
  },
}));
jest.mock('../../components/layout', () => ({
  SafeContainer: ({ children }: { children?: unknown }) => children ?? null,
}));

import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import LoginScreen from '../LoginScreen';
import { useAuthStore } from '../../stores/useAuthStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { secureStorage } from '../../services/SecureStorage';

const mockedAxios = axios as unknown as { post: jest.Mock; create: jest.Mock };
const keychainMock = jest.requireMock('react-native-keychain') as {
  __resetKeychainMock: () => void;
};

// Captured BEFORE any jest.clearAllMocks() wipes the recorded registration
// (the hoisting-safe idiom client.test.ts uses).
let responseErrorInterceptor: (error: any) => Promise<any>;
beforeAll(() => {
  const instance = mockedAxios.create();
  const responseUse = instance.interceptors.response.use as unknown as jest.Mock;
  // args: (onFulfilled, onRejected) — the 401 refresher that owns the
  // clearTokens() + notifyAuthInvalidated() death leg.
  responseErrorInterceptor = responseUse.mock.calls[0][1];
});

// ── tree helpers (same vocabulary as loginScreen.submit.test.tsx) ────────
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

const hasDirectLabel = (el: El, label: string): boolean => {
  const kids = Array.isArray(el.props.children)
    ? el.props.children
    : [el.props.children];
  return kids.some(
    (k) => isEl(k) && typeof k.props.children === 'string' && k.props.children === label
  );
};

const findPressable = (tree: unknown, label: string): El => {
  const el = findEl(
    tree,
    (c) => typeof c.props.onPress === 'function' && hasDirectLabel(c, label)
  );
  if (!el) throw new Error(`pressable '${label}' missing from tree`);
  return el;
};

const SESSION_EXPIRED = 'Your session expired. Please sign in again.';

function mount() {
  const host = new HookHost();
  mountedHost = host;
  const render = () =>
    host.render(() => (LoginScreen as unknown as () => unknown)());
  return { host, render, rerender: () => host.rerender() };
}

// Drive the REAL death proof: a 401 on a request, and a revoking 4xx on the
// refresh leg. The interceptor then wipes the vault and fires
// notifyAuthInvalidated() — the module-private seam whose only production
// caller this is. Setup order mirrors client.test.ts: target first (any
// teardown the host-change subscription fires lands BEFORE the vault write),
// then a live session, then the pair pinned to that host.
async function driveSessionDeath(): Promise<void> {
  await useSettingsStore.getState().setServerUrl('https://login.example');
  useAuthStore.setState({
    user: { id: 'u1', username: 'bob' },
    isAuthenticated: true,
    isLoading: false,
    error: null,
  });
  await secureStorage.storeTokens('acc', 'ref-revoked', 'https://login.example');
  mockedAxios.post.mockRejectedValueOnce(
    Object.assign(new Error('Request failed with status code 401'), {
      response: { status: 401 },
    })
  );
  await expect(
    responseErrorInterceptor({
      config: { headers: {} },
      response: { status: 401 },
    })
  ).rejects.toThrow('Request failed with status code 401');
}

describe('LoginScreen auth-expiry banner (phlix-mobile-ui-002 / S-mui-002)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    secureStorage.__resetMigrationLatchForTests();
    await AsyncStorage.clear();
    useAuthStore.setState({
      user: null,
      isAuthenticated: false,
      isLoading: false,
      error: null,
    });
  });

  afterEach(() => {
    if (mountedHost) {
      mountedHost.unmount();
      mountedHost = null;
    }
  });

  it('renders the copy the real notifyAuthInvalidated rail wrote, and consumes the slot one-shot', async () => {
    await driveSessionDeath();
    // The rail filled the slot the screen exists to render.
    expect(useAuthStore.getState().error).toBe(SESSION_EXPIRED);

    const { host, render, rerender } = mount();
    render();
    // First render: the live selection shows it.
    expect(JSON.stringify(host.tree)).toContain(SESSION_EXPIRED);
    // The mount effect consumed the slot into the screen's own state — the
    // store must not keep it across the boundary.
    expect(useAuthStore.getState().error).toBeNull();
    rerender();
    // And the banner SURVIVES consumption: it now rides local state, so the
    // notice does not blink out the frame after mount.
    expect(JSON.stringify(host.tree)).toContain(SESSION_EXPIRED);
  });

  it('shows the banner live when the rail fires while the screen is mounted', async () => {
    const { host, render, rerender } = mount();
    render();
    expect(JSON.stringify(host.tree)).not.toContain('session expired');

    await driveSessionDeath();
    rerender();
    expect(JSON.stringify(host.tree)).toContain(SESSION_EXPIRED);
  });

  it('does not resurrect a consumed notice on remount', async () => {
    await driveSessionDeath();
    const first = mount();
    first.render();
    first.host.unmount();
    expect(useAuthStore.getState().error).toBeNull();

    const second = mount();
    second.render();
    // The slot was consumed by the first mount — a cold re-entry to the
    // sign-in form starts clean, with no stale post-mortem notice.
    expect(JSON.stringify(second.host.tree)).not.toContain('session expired');
  });

  it('a local form error outranks the store slot', async () => {
    await driveSessionDeath();
    const { host, render, rerender } = mount();
    render();
    expect(JSON.stringify(host.tree)).toContain(SESSION_EXPIRED);

    // Empty-field validation writes the local error; it takes the banner.
    (findPressable(host.tree, 'Sign in').props.onPress as () => void)();
    rerender();
    const tree = JSON.stringify(host.tree);
    expect(tree).toContain('Please fill in all fields.');
    expect(tree).not.toContain(SESSION_EXPIRED);
  });
});
