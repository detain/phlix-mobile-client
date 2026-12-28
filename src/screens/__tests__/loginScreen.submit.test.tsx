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
//
// S-mui-004 (review mobile-ui-004) extends this file with the ONE-IN-FLIGHT
// LAW OVER BOTH AUTH ENTRIES: the passkey ceremony is invisible to the store
// (webAuthnService owns it, not useAuthStore), so LoginScreen mirrors
// `passkeyBusy` into `passkeyBusyRef` and every entry gate reads it — a live
// ceremony blocks password submit/signup with ZERO dispatch, and a live
// password dispatch (store isLoading) or a second ceremony press blocks the
// passkey entry before any side effect. The `disabled` attrs stay cosmetic
// pins: the tests press through them and the ref/store gate is what holds.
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
  const tokens = jest.requireActual('../../theme/tokens');
  const state = {
    serverUrl: '',
    setServerUrl: jest.fn(),
    // S-mui-019: LoginScreen's stylesheet now follows the LIVE palette, so
    // the hook needs the slot (tokens.ts defaults — the boot palette).
    themePalette: tokens.colors,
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

// S-mui-004: the passkey lane is now exercised, so the service mock is a
// controllable seam (same __state idiom as the store mocks). Default
// isSupported stays false so the pre-existing suites render exactly the old
// tree; the passkey pins opt in per test.
jest.mock('../../services/WebAuthnService', () => {
  const svc = {
    isSupported: jest.fn(async () => false),
    loginWithPasskey: jest.fn(async () => undefined),
  };
  return { __svc: svc, webAuthnService: svc };
});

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

// S-mui-004 seams: the passkey service and the settings store mock state.
interface SvcMock {
  isSupported: jest.Mock;
  loginWithPasskey: jest.Mock;
}
const svc = (): SvcMock =>
  (jest.requireMock('../../services/WebAuthnService') as any).__svc as SvcMock;

const settings = (): { serverUrl: string; setServerUrl: jest.Mock } =>
  (jest.requireMock('../../stores/useSettingsStore') as any).__state as {
    serverUrl: string;
    setServerUrl: jest.Mock;
  };

// Drain pending microtasks (the isSupported effect resolves on the promise
// queue; a ceremony's finally arm likewise).
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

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

// S-mui-004 (review mobile-ui-004): one in-flight law over BOTH auth entries.
// The passkey ceremony never touches useAuthStore, so the store gate alone
// let a password submit run straight through a live ceremony — and the same
// ceremony could be re-entered while a login/register dispatch owned the
// screen. LoginScreen mirrors passkeyBusy into passkeyBusyRef and every
// entry gate reads it; the `disabled` attrs stay cosmetic (the presses below
// fire the handlers through them — the ref/store gate is what holds).
describe('LoginScreen cross-entry in-flight law (phlix-mobile-ui-004)', () => {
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

  async function mountWithPasskey() {
    svc().isSupported.mockImplementation(async () => true);
    const host = new HookHost();
    mountedHost = host;
    host.render(() => (LoginScreen as unknown as () => unknown)());
    await flush(); // let the isSupported effect land, then re-render.
    const rerender = () => host.rerender();
    rerender();
    return { host, rerender };
  }

  it('a live passkey ceremony blocks password submit and signup with zero dispatch', async () => {
    const { host, rerender } = await mountWithPasskey();
    expect(findPressable(host.tree, '🔑 Sign in with a passkey')).toBeTruthy();

    type(findInput(host.tree, 'Enter your username'), 'tester');
    rerender();

    let settleCeremony!: () => void;
    svc().loginWithPasskey.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          settleCeremony = resolve;
        })
    );
    press(findPressable(host.tree, '🔑 Sign in with a passkey'));
    expect(svc().loginWithPasskey).toHaveBeenCalledTimes(1);

    // The law is the handler gate, not the attr: the Sign-in button is NOT
    // disabled (isLoading is false — the store cannot see the ceremony), yet
    // both of its entry surfaces dispatch nothing.
    const signIn = findPressable(host.tree, 'Sign in');
    expect(signIn.props.disabled).toBe(false);
    type(findInput(host.tree, 'Enter your password'), 'pw');
    rerender();
    submitGo(findInput(host.tree, 'Enter your password'))();
    press(findPressable(host.tree, 'Sign in'));
    expect(auth().login).not.toHaveBeenCalled();

    // Signup is an auth entry too: same ceremony, same zero dispatch.
    press(findPressable(host.tree, 'New to Phlix? Create an account'));
    rerender();
    press(findPressable(host.tree, 'Create account'));
    expect(auth().register).not.toHaveBeenCalled();

    // Re-arm: once the ceremony settles, the password lane goes through.
    press(findPressable(host.tree, 'Already have an account? Sign in'));
    rerender();
    settleCeremony();
    await flush();
    auth().login.mockImplementation(async () => undefined);
    press(findPressable(host.tree, 'Sign in'));
    expect(auth().login).toHaveBeenCalledTimes(1);
    expect(auth().login).toHaveBeenCalledWith('', 'tester', 'pw');
  });

  it('a password dispatch in flight blocks the passkey entry before any side effect', async () => {
    const { host, rerender } = await mountWithPasskey();
    type(findInput(host.tree, 'Enter your username'), 'tester');
    rerender();
    type(findInput(host.tree, 'Enter your password'), 'pw');
    rerender();

    let settleLogin!: () => void;
    auth().login.mockImplementation(() => {
      auth().isLoading = true; // the real store marks in-flight synchronously.
      return new Promise<void>((resolve) => {
        settleLogin = resolve;
      });
    });
    press(findPressable(host.tree, 'Sign in'));
    expect(auth().login).toHaveBeenCalledTimes(1);

    // The ceremony is gated at the ENTRY: not even the settings write that
    // precedes the ceremony runs (handleLogin's own blank-lane write above
    // must be the only call so far).
    const passkey = findPressable(host.tree, '🔑 Sign in with a passkey');
    const settingsCalls = settings().setServerUrl.mock.calls.length;
    press(passkey);
    expect(svc().loginWithPasskey).not.toHaveBeenCalled();
    expect(settings().setServerUrl).toHaveBeenCalledTimes(settingsCalls);

    // Re-armed, the ceremony goes through — and the busy ref makes it
    // single-flight: a second press inside the live ceremony is swallowed.
    auth().isLoading = false;
    settleLogin();
    let settleCeremony!: () => void;
    svc().loginWithPasskey.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          settleCeremony = resolve;
        })
    );
    press(passkey);
    expect(svc().loginWithPasskey).toHaveBeenCalledTimes(1);
    press(passkey);
    expect(svc().loginWithPasskey).toHaveBeenCalledTimes(1);
    settleCeremony();
    await flush();
  });
});
