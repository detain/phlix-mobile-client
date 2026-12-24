/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/loginScreen.submit.test.tsx
//
// S-ui-21 (review phlix-mobile-ui-027 + phlix-mobile-ui-041): LoginScreen had
// no behavioral tests at all, and its keyboard 'Go' fired signup/login while a
// request was in flight — bypassing the button's disabled={isLoading} (mashing
// Enter stacked POST /auth/login round-trips and raced duplicate registers).
// The gate in LoginScreen's handleLogin/handleSignup must read the LIVE store
// value (useAuthStore.getState().isLoading), never the render-closure
// `isLoading`, so a second Enter inside the pre-commit tick is swallowed. The
// static pins behind this wiring live in loginScreen.gate.test.ts; this suite
// drives the real screen through the repo's per-file hook host (no
// react-test-renderer exists — see PlayerScreen.test.tsx's header for the law)
// and pins:
//   ONE REQUEST — Enter-mash on sign-in and sign-up fires exactly one dispatch
//     per in-flight request, then re-arms once the dispatch settles;
//   ONE GATE, BOTH SURFACES — the button path obeys the same gate;
//   MODE SWITCH — flipping sign-in/signup clears the stale error banner.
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

// ── inert collaborator mocks ─────────────────────────────────────────────────
jest.mock('../../stores/useAuthStore', () => {
  const state = {
    isLoading: false,
    // S-mui-002: LoginScreen now selects the store's error slot into the
    // banner and consumes it one-shot on mount — the seam needs the slot and
    // the setState door the mount effect uses.
    error: null as string | null,
    login: jest.fn(),
    register: jest.fn(),
  };
  const hook = Object.assign((sel: (s: unknown) => unknown) => sel(state), {
    getState: () => state,
    setState: (partial: Record<string, unknown>) => Object.assign(state, partial),
  });
  return { __state: state, useAuthStore: hook };
});

jest.mock('../../stores/useSettingsStore', () => {
  const state = {
    serverUrl: '',
    setServerUrl: jest.fn(),
  };
  const hook = Object.assign((sel: (s: unknown) => unknown) => sel(state), {
    getState: () => state,
  });
  return { __state: state, useSettingsStore: hook };
});

jest.mock('../../api/client', () => ({
  apiErrorMessage: (err: unknown, fallback: string) =>
    err instanceof Error ? err.message : fallback,
}));

jest.mock('../../services/WebAuthnService', () => ({
  webAuthnService: {
    isSupported: async () => false,
    loginWithPasskey: jest.fn(),
  },
}));

// Import-time isolation for collaborators the suite never exercises.
jest.mock('../../components/layout', () => ({
  SafeContainer: ({ children }: { children?: unknown }) => children ?? null,
}));

import LoginScreen from '../LoginScreen';

// ── tree helpers (same vocabulary as PlayerScreen/SettingsScreen tests) ─────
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
    (k) =>
      isEl(k) &&
      typeof k.props.children === 'string' &&
      k.props.children === label
  );
};

const findInput = (tree: unknown, placeholder: string): El => {
  const el = findEl(tree, (c) => c.props.placeholder === placeholder);
  if (!el) throw new Error(`input '${placeholder}' missing from tree`);
  return el;
};

const findPressable = (tree: unknown, label: string): El => {
  const el = findEl(
    tree,
    (c) => typeof c.props.onPress === 'function' && hasDirectLabel(c, label)
  );
  if (!el) throw new Error(`pressable '${label}' missing from tree`);
  return el;
};

const press = (el: El): void => {
  (el.props.onPress as () => void)();
};

const type = (el: El, value: string): void => {
  (el.props.onChangeText as (text: string) => void)(value);
};

const submitGo = (el: El): (() => void) =>
  el.props.onSubmitEditing as () => void;

// ── fixtures / helpers ──────────────────────────────────────────────────────
interface AuthState {
  isLoading: boolean;
  login: jest.Mock;
  register: jest.Mock;
}
const auth = (): AuthState =>
  (jest.requireMock('../../stores/useAuthStore') as any).__state as AuthState;

function mount() {
  const host = new HookHost();
  mountedHost = host;
  const render = () =>
    host.render(() => (LoginScreen as unknown as () => unknown)());
  return { host, render, rerender: () => host.rerender() };
}

describe('LoginScreen submit flow (phlix-mobile-ui-027 / ui-041)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    auth().isLoading = false;
  });

  afterEach(() => {
    if (mountedHost) {
      mountedHost.unmount();
      mountedHost = null;
    }
  });

  it('mashing Enter on sign-in fires exactly one login per in-flight request', () => {
    let settleLogin!: () => void;
    auth().login.mockImplementation(() => {
      auth().isLoading = true; // the real store marks in-flight synchronously (S-data-28).
      return new Promise<void>((resolve) => {
        settleLogin = resolve;
      });
    });

    const { host, render, rerender } = mount();
    render();
    type(findInput(host.tree, 'Enter your username'), 'tester');
    rerender();
    type(findInput(host.tree, 'Enter your password'), 'pw');
    rerender();

    // Same-tick Enter-mash: three keypresses on the last render's handler.
    const go = submitGo(findInput(host.tree, 'Enter your password'));
    go();
    go();
    go();

    expect(auth().login).toHaveBeenCalledTimes(1);
    expect(auth().login).toHaveBeenCalledWith('', 'tester', 'pw');

    // Once the dispatch settles the gate re-arms: the next Enter goes through.
    auth().isLoading = false;
    settleLogin();
    auth().login.mockImplementation(async () => undefined);
    go();
    expect(auth().login).toHaveBeenCalledTimes(2);
  });

  it('mashing Enter on sign-up fires exactly one register per in-flight request', () => {
    const { host, render, rerender } = mount();
    render();
    press(findPressable(host.tree, 'New to Phlix? Create an account'));
    rerender();

    let settleRegister!: (value: unknown) => void;
    auth().register.mockImplementation(() => {
      auth().isLoading = true;
      return new Promise((resolve) => {
        settleRegister = resolve;
      });
    });

    type(findInput(host.tree, 'Enter your username'), 'tester');
    rerender();
    type(findInput(host.tree, 'you@example.com'), 'e@x.com');
    rerender();
    type(findInput(host.tree, 'Enter your password'), 'pw');
    rerender();

    const go = submitGo(findInput(host.tree, 'Enter your password'));
    go();
    go();
    go();

    expect(auth().register).toHaveBeenCalledTimes(1);
    expect(auth().register).toHaveBeenCalledWith('', 'tester', 'e@x.com', 'pw');

    auth().isLoading = false;
    settleRegister({ outcome: 'authenticated' });
    auth().register.mockImplementation(async () => ({ outcome: 'authenticated' }));
    go();
    expect(auth().register).toHaveBeenCalledTimes(2);
  });

  it('the button path obeys the same gate as the keyboard path', () => {
    auth().login.mockImplementation(() => {
      auth().isLoading = true;
      return new Promise<void>(() => {
        /* never settles during this test */
      });
    });

    const { host, render, rerender } = mount();
    render();
    type(findInput(host.tree, 'Enter your username'), 'tester');
    rerender();
    type(findInput(host.tree, 'Enter your password'), 'pw');
    rerender();

    const button = findPressable(host.tree, 'Sign in');
    press(button);
    press(button);

    expect(auth().login).toHaveBeenCalledTimes(1);
    expect(auth().login).toHaveBeenCalledWith('', 'tester', 'pw');
  });

  it('switching modes clears the stale error banner', () => {
    const { host, render, rerender } = mount();
    render();

    // Empty fields -> validation error, no dispatch.
    press(findPressable(host.tree, 'Sign in'));
    rerender();
    expect(JSON.stringify(host.tree)).toContain('Please fill in all fields.');
    expect(auth().login).not.toHaveBeenCalled();

    press(findPressable(host.tree, 'New to Phlix? Create an account'));
    rerender();

    const tree = JSON.stringify(host.tree);
    expect(tree).not.toContain('Please fill in all fields.');
    expect(findInput(host.tree, 'you@example.com')).toBeTruthy();
    expect(findPressable(host.tree, 'Already have an account? Sign in')).toBeTruthy();
  });
});
