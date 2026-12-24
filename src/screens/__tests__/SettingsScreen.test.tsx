/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/SettingsScreen.test.tsx
//
// S-ui-11 (review phlix-mobile-ui-011 High): the biometric gate, the hub
// sign-in form and both sign-out flows carried ZERO render-level tests — only
// regex source pins (mw025HubIdentity, keyboardAndSkeleton, safeAreaEdges —
// all left exactly as they are). This suite drives the REAL SettingsScreen
// through the repo's per-file hook host (no react-test-renderer exists — see
// PlayerScreen.test.tsx's header for the law) and pins the gated/awaited
// behavior S-ui-22 left in its wake:
//   BIOMETRIC — the real OS gate arms FIRST and the preference only follows
//     the vault's answer (a refused or throwing arm never sticks the switch);
//     on mount the marker slot outranks a lying mirror (M-MOBILE-33) while an
//     unreadable vault leaves the mirror untouched (fail-safe catch);
//   HUB SIGN-IN — empty fields refuse without touching the store; success
//     hands (url, username, password) verbatim, closes the sheet and wipes
//     the password; failure keeps the sheet open and speaks only through the
//     quarantined apiErrorMessage lane; the keyboard 'Go' obeys the SAME
//     in-flight gate as the button (ui-028); Cancel is the one shared close
//     path that clears error + prefills (ui-058);
//   LOGOUT — account and hub sign-outs are confirm-gated dialogs: the Cancel
//     arm carries no handler at all, and only the destructive arm awaits
//     logout() / signOutOfHub().
//   S-mui-010 (finding mobile-ui-011) adds the in-flight gating pins below:
//     a second toggle while a native arm is pending is refused with zero
//     work, and the switch value converges to the last acknowledged target.

// ── controlled hook host (ported verbatim from SettingsScreen.defaultQuality.test.tsx) ──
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

// The screen's shallow selectors run against the inert fakes below; identity
// is the honest behavior for a host that re-invokes the component on demand.
jest.mock('zustand/react/shallow', () => ({
  useShallow: (sel: (s: unknown) => unknown) => sel,
}));

// ── inert collaborator mocks (factories eager-construct; bound-singleton law
//    per the PlayerScreen/defaultQuality suites) ─────────────────────────────
jest.mock('../../stores/useSettingsStore', () => {
  const state = {
    autoplay: true,
    setAutoplay: jest.fn(),
    autoPlayNextEpisode: false,
    setAutoPlayNextEpisode: jest.fn(),
    downloadOverWifiOnly: true,
    setDownloadOverWifiOnly: jest.fn(),
    enableNotifications: true,
    setEnableNotifications: jest.fn(),
    enableBiometricAuth: false,
    setEnableBiometricAuth: jest.fn(),
    serverUrl: 'http://192.168.1.10:8096',
    serverName: 'Living Room',
    defaultQuality: 'auto',
    setDefaultQuality: jest.fn(),
  };
  const hook = Object.assign((sel: (s: unknown) => unknown) => sel(state), {
    getState: () => state,
  });
  return { __state: state, useSettingsStore: hook };
});

jest.mock('../../stores/useAuthStore', () => {
  const state = {
    // Non-admin: the Live-TV admin effect early-returns; the rows this suite
    // pins render for every account.
    user: { id: 'u1', username: 'tester', email: null, is_admin: false },
    logout: jest.fn(async () => undefined),
  };
  const hook = Object.assign((sel: (s: unknown) => unknown) => sel(state), {
    getState: () => state,
  });
  return { __state: state, useAuthStore: hook };
});

jest.mock('../../store/hubStore', () => {
  const state = {
    hubUrl: null as string | null,
    session: null as { userId: string; displayName?: string } | null,
    servers: [] as unknown[],
    activeServerId: null as string | null,
    connectionMode: 'direct',
    isLoading: false,
    error: null as string | null,
    signInToHub: jest.fn(async () => undefined),
    signOutOfHub: jest.fn(async () => undefined),
    setConnectionMode: jest.fn(),
    clearError: jest.fn(),
    loadPersistedState: jest.fn(async () => undefined),
  };
  const hook = Object.assign((sel: (s: unknown) => unknown) => sel(state), {
    getState: () => state,
  });
  return { __state: state, useHubStore: hook };
});

jest.mock('../../services/SecureStorage', () => ({
  secureStorage: {
    isBiometricEnabled: jest.fn(async () => false),
    // Base posture: the vault REFUSES the arm (the theater case M-MOBILE-33
    // called out); tests that grant re-implement per case.
    enableBiometric: jest.fn(async () => false),
    disableBiometric: jest.fn(async () => undefined),
  },
}));

jest.mock('../../services/NotificationService', () => ({
  notificationService: {
    requestPermissions: jest.fn(async () => true),
    cancelPlaybackNotification: jest.fn(),
  },
}));

jest.mock('../../api/AdminManager', () => ({
  adminManager: {
    getServerSettings: jest.fn(async () => ({ settings: {} })),
  },
}));

jest.mock('../../api/client', () => ({
  apiErrorMessage: jest.fn((err: unknown, fallback: string) =>
    err instanceof Error ? err.message : fallback
  ),
}));

// Import-time isolation for collaborators the suite never exercises.
jest.mock('../../components/layout', () => ({
  SafeContainer: ({ children }: { children?: unknown }) => children ?? null,
}));
jest.mock('../../components/ServerSwitcher', () => ({
  __esModule: true,
  default: () => null,
}));

import { Alert } from 'react-native';
import SettingsScreen from '../SettingsScreen';

// ── tree helpers (same vocabulary as SettingsScreen.defaultQuality.test.tsx) ──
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

const textOf = (node: unknown): string => {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isEl(node)) return textOf(node.props.children);
  return '';
};

const hasDirectLabel = (el: El, label: string): boolean => {
  const kids = Array.isArray(el.props.children) ? el.props.children : [el.props.children];
  return kids.some((k) => isEl(k) && (typeof k.props.children === 'string' ? k.props.children : textOf(k)) === label);
};

/** Touchable row whose DIRECT Text child carries `label` (section wrappers
 *  with extra hint copy still match — pin is the row's own label element). */
function findRow(tree: unknown, label: string): El {
  const el = findEl(
    tree,
    (n) => typeof n.props.onPress === 'function' && hasDirectLabel(n, label)
  );
  if (!el) throw new Error(`row "${label}" missing from SettingsScreen tree`);
  return el;
}

const press = (el: El): void => {
  (el.props.onPress as () => void)();
};

/** The hub sign-in Modal (children ALWAYS in the element tree — unguarded),
 *  identified by its visible+onRequestClose contract plus the Password field. */
function hubModal(tree: unknown): El {
  const el = findEl(
    tree,
    (n) =>
      typeof n.props.visible === 'boolean' &&
      typeof n.props.onRequestClose === 'function' &&
      !!findEl(n.props.children, (c) => c.props.placeholder === 'Password')
  );
  if (!el) throw new Error('hub sign-in Modal missing from SettingsScreen tree');
  return el;
}

function findField(tree: unknown, placeholder: string): El {
  const el = findEl(tree, (n) => n.props.placeholder === placeholder);
  if (!el) throw new Error(`field "${placeholder}" missing from SettingsScreen tree`);
  return el;
}

const typeInto = (field: El, value: string): void => {
  (field.props.onChangeText as (v: string) => void)(value);
};

/** The row's Switch for a given direct label (the ONLY switch whose sibling
 *  label is the row copy). */
function labeledSwitch(tree: unknown, label: string): El {
  const row = findEl(tree, (n) => {
    const kids = Array.isArray(n.props.children) ? n.props.children : [n.props.children];
    return (
      kids.some((k) => isEl(k) && textOf(k) === label) &&
      kids.some((k) => isEl(k) && typeof k.props.onValueChange === 'function')
    );
  });
  if (!row) throw new Error(`"${label}" row missing from SettingsScreen tree`);
  const sw = findEl(row.props.children, (k) => typeof k.props.onValueChange === 'function');
  if (!sw) throw new Error(`"${label}" Switch missing from SettingsScreen tree`);
  return sw;
}

/** The Biometric row's Switch (the ONLY switch whose sibling label is the
 *  biometric copy — notifications toggle lives under a different label). */
function biometricSwitch(tree: unknown): El {
  return labeledSwitch(tree, 'Biometric authentication');
}

/** The Notifications row's Switch. */
function notificationsSwitch(tree: unknown): El {
  return labeledSwitch(tree, 'Notifications');
}

/** A promise the test resolves by hand — parks a native call in flight. */
function deferred<T>(): { promise: Promise<T>; resolve: (v: T) => void } {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const settings = (): any => (jest.requireMock('../../stores/useSettingsStore') as any).__state;
const authState = (): any => (jest.requireMock('../../stores/useAuthStore') as any).__state;
const hub = (): any => (jest.requireMock('../../store/hubStore') as any).__state;
const vault = (): any => (jest.requireMock('../../services/SecureStorage') as any).secureStorage;
const notifier = (): any =>
  (jest.requireMock('../../services/NotificationService') as any).notificationService;
const clientLane = (): any => jest.requireMock('../../api/client');

type AlertButton = { text?: string; style?: string; onPress?: () => void };

const flush = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
};

function boot(): HookHost {
  const host = new HookHost();
  mountedHost = host;
  host.render(() => (SettingsScreen as unknown as () => unknown)());
  return host;
}

let alertSpy: jest.SpyInstance;

function lastAlert(): { title: string; message?: string; buttons?: AlertButton[] } | null {
  const calls = alertSpy.mock.calls;
  if (calls.length === 0) return null;
  const c = calls[calls.length - 1] as [string, string | undefined, AlertButton[] | undefined];
  return { title: c[0], message: c[1], buttons: c[2] };
}

beforeEach(() => {
  jest.clearAllMocks();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  settings().enableBiometricAuth = false;
  settings().serverUrl = 'http://192.168.1.10:8096';
  settings().serverName = 'Living Room';
  settings().defaultQuality = 'auto';
  vault().isBiometricEnabled.mockResolvedValue(false);
  vault().enableBiometric.mockResolvedValue(false);
  vault().disableBiometric.mockResolvedValue(undefined);
  hub().hubUrl = null;
  hub().session = null;
  hub().error = null;
  hub().isLoading = false;
  hub().signInToHub.mockResolvedValue(undefined);
  hub().signOutOfHub.mockResolvedValue(undefined);
  authState().logout.mockResolvedValue(undefined);
});

afterEach(() => {
  if (mountedHost) mountedHost.unmount();
  mountedHost = null;
  alertSpy.mockRestore();
});

// ── biometric gate ───────────────────────────────────────────────────────────
describe('SettingsScreen biometric gate (S-ui-11 / ui-011, M-MOBILE-33)', () => {
  it('mount: an armed vault with a lying mirror is corrected to OFF', async () => {
    settings().enableBiometricAuth = true; // the setting claims "on"
    // vault().isBiometricEnabled stays false: no enrolled biometrics
    boot();
    await flush();
    expect(settings().setEnableBiometricAuth).toHaveBeenCalledWith(false);
  });

  it('mount: an armed vault leaves a truthful mirror alone', async () => {
    settings().enableBiometricAuth = true;
    vault().isBiometricEnabled.mockResolvedValue(true);
    boot();
    await flush();
    expect(settings().setEnableBiometricAuth).not.toHaveBeenCalled();
  });

  it('mount: an unreadable vault fails SAFE — mirror untouched (catch arm)', async () => {
    settings().enableBiometricAuth = true;
    vault().isBiometricEnabled.mockRejectedValue(new Error('vault down'));
    boot();
    await flush();
    expect(settings().setEnableBiometricAuth).not.toHaveBeenCalled();
  });

  it('toggle ON: a refused arm alerts and NOTHING sticks (no theater)', async () => {
    const host = boot();
    const sw = biometricSwitch(host.tree);
    (sw.props.onValueChange as (v: boolean) => void)(true);
    await flush();
    expect(settings().setEnableBiometricAuth).not.toHaveBeenCalled();
    expect(lastAlert()).toEqual({
      title: 'Not available',
      message:
        'This device refused biometric protection (no enrolled biometrics or passcode).',
      buttons: undefined,
    });
    host.rerender();
    expect(biometricSwitch(host.tree).props.value).toBe(false);
  });

  it('toggle ON: a granted arm writes the mirror AFTER the vault answers', async () => {
    vault().enableBiometric.mockResolvedValue(true);
    const order: string[] = [];
    vault().enableBiometric.mockImplementation(async () => {
      order.push('vault-arm');
      return true;
    });
    settings().setEnableBiometricAuth.mockImplementation((v: boolean) => {
      order.push(`mirror:${v}`);
    });
    const host = boot();
    (biometricSwitch(host.tree).props.onValueChange as (v: boolean) => void)(true);
    await flush();
    expect(order).toEqual(['vault-arm', 'mirror:true']);
    expect(lastAlert()).toBeNull();
  });

  it('toggle OFF: the vault is disabled BEFORE the mirror drops', async () => {
    const order: string[] = [];
    settings().enableBiometricAuth = true;
    vault().isBiometricEnabled.mockResolvedValue(true); // armed: no mount correction noise
    vault().disableBiometric.mockImplementation(async () => {
      order.push('vault-disarm');
    });
    settings().setEnableBiometricAuth.mockImplementation((v: boolean) => {
      order.push(`mirror:${v}`);
    });
    const host = boot();
    (biometricSwitch(host.tree).props.onValueChange as (v: boolean) => void)(false);
    await flush();
    expect(order).toEqual(['vault-disarm', 'mirror:false']);
  });

  it('toggle ON: a throwing vault alerts the named failure and sticks NOTHING', async () => {
    vault().enableBiometric.mockRejectedValue(new Error('seclock exploded'));
    const host = boot();
    (biometricSwitch(host.tree).props.onValueChange as (v: boolean) => void)(true);
    await flush();
    expect(settings().setEnableBiometricAuth).not.toHaveBeenCalled();
    const a = lastAlert();
    expect(a?.title).toBe('Biometric setting failed');
    expect(a?.message).toBe('Could not change the biometric setting.');
  });

  it('toggle OFF: a throwing vault alerts the named failure and keeps the mirror ON', async () => {
    settings().enableBiometricAuth = true;
    vault().isBiometricEnabled.mockResolvedValue(true); // armed: the ONLY setter traffic is the toggle
    vault().disableBiometric.mockRejectedValue(new Error('seclock exploded'));
    const host = boot();
    (biometricSwitch(host.tree).props.onValueChange as (v: boolean) => void)(false);
    await flush();
    expect(settings().setEnableBiometricAuth).not.toHaveBeenCalled();
    const a = lastAlert();
    expect(a?.title).toBe('Biometric setting failed');
    expect(a?.message).toBe('Could not change the biometric setting.');
    host.rerender();
    expect(biometricSwitch(host.tree).props.value).toBe(true);
  });
});

// ── S-mui-010 (finding mobile-ui-011): in-flight gating ─────────────────────
// Rapid toggles cannot interleave native arms: while one request is in flight
// the row's Switch renders `disabled` (AdminAuthProvidersScreen per-row busy
// precedent) AND the handler refuses a re-entrant toggle synchronously — the
// ref gate is the law, the attr is cosmetic (same split as ui-028's hub
// submit). The value converges to the LAST ACKNOWLEDGED target of the single
// live request, never to the refused one.
describe('SettingsScreen in-flight switch gating (S-mui-010 / mobile-ui-011)', () => {
  it('biometric: a second toggle during a live arm is refused; value converges to the acknowledged target', async () => {
    settings().enableBiometricAuth = false;
    settings().setEnableBiometricAuth.mockImplementation((v: boolean) => {
      settings().enableBiometricAuth = v;
    });
    const gate = deferred<boolean>();
    vault().enableBiometric.mockImplementation(() => gate.promise);
    const host = boot();
    const sw = () => biometricSwitch(host.tree);
    (sw().props.onValueChange as (v: boolean) => void)(true);
    host.rerender();
    // Busy-gated per row: the biometric switch is disabled, the
    // notifications switch is not.
    expect(sw().props.disabled).toBe(true);
    expect(notificationsSwitch(host.tree).props.disabled).toBe(false);
    // Rapid second tap (OFF): refused outright — no second native arm, no
    // mirror write racing the in-flight one.
    (sw().props.onValueChange as (v: boolean) => void)(false);
    expect(vault().enableBiometric).toHaveBeenCalledTimes(1);
    expect(vault().disableBiometric).not.toHaveBeenCalled();
    expect(settings().setEnableBiometricAuth).not.toHaveBeenCalled();
    // The vault acknowledges the FIRST request (armed=true): the switch
    // converges to that target, not to the refused second one.
    gate.resolve(true);
    await flush();
    host.rerender();
    expect(settings().enableBiometricAuth).toBe(true);
    expect(sw().props.value).toBe(true);
    expect(sw().props.disabled).toBe(false);
    // The row is free again: a fresh toggle dispatches.
    (sw().props.onValueChange as (v: boolean) => void)(false);
    expect(vault().disableBiometric).toHaveBeenCalledTimes(1);
    await flush();
    host.rerender();
    expect(sw().props.value).toBe(false);
    expect(sw().props.disabled).toBe(false);
  });

  it('notifications: a second toggle during a live permission request is refused; value converges to the OS answer', async () => {
    settings().enableNotifications = false;
    settings().setEnableNotifications.mockImplementation((v: boolean) => {
      settings().enableNotifications = v;
    });
    const gate = deferred<boolean>();
    notifier().requestPermissions.mockImplementation(() => gate.promise);
    const host = boot();
    const sw = () => notificationsSwitch(host.tree);
    (sw().props.onValueChange as (v: boolean) => void)(true);
    host.rerender();
    expect(sw().props.disabled).toBe(true);
    expect(biometricSwitch(host.tree).props.disabled).toBe(false);
    // Refused re-toggle: the OFF intent must not even reach the
    // cancel-notification arm.
    (sw().props.onValueChange as (v: boolean) => void)(false);
    expect(notifier().requestPermissions).toHaveBeenCalledTimes(1);
    expect(notifier().cancelPlaybackNotification).not.toHaveBeenCalled();
    expect(settings().setEnableNotifications).not.toHaveBeenCalled();
    // The OS grants the ONE live request: the switch converges to the
    // acknowledged target (on), not to the refused off-toggle.
    gate.resolve(true);
    await flush();
    host.rerender();
    expect(settings().enableNotifications).toBe(true);
    expect(sw().props.value).toBe(true);
    expect(sw().props.disabled).toBe(false);
    expect(lastAlert()).toBeNull();
    // The row is free again: an OFF toggle lands through the cancel arm.
    (sw().props.onValueChange as (v: boolean) => void)(false);
    await flush();
    expect(notifier().cancelPlaybackNotification).toHaveBeenCalledTimes(1);
    host.rerender();
    expect(sw().props.value).toBe(false);
    expect(sw().props.disabled).toBe(false);
    // Restore the base grant so later suites see the factory behavior.
    notifier().requestPermissions.mockImplementation(async () => true);
  });

  it('a refused vault arm still releases the gate (finally clears the busy target)', async () => {
    // enableBiometric stays refused-by-default (mockResolvedValue(false));
    // after the alert the row must accept a NEW toggle — the gate cannot
    // latch shut on the no-stick arm.
    const host = boot();
    const sw = () => biometricSwitch(host.tree);
    (sw().props.onValueChange as (v: boolean) => void)(true);
    await flush();
    host.rerender();
    expect(lastAlert()?.title).toBe('Not available');
    expect(sw().props.disabled).toBe(false);
    (sw().props.onValueChange as (v: boolean) => void)(true);
    expect(vault().enableBiometric).toHaveBeenCalledTimes(2);
  });
});

// ── hub sign-in form ─────────────────────────────────────────────────────────
describe('SettingsScreen hub sign-in (S-ui-11 / ui-011, ui-028, ui-058)', () => {
  const openModal = (host: HookHost): void => {
    press(findRow(host.tree, 'Sign in to Hub'));
    host.rerender();
  };

  it('the signed-out hub card opens the sheet; submit is gated by fields', () => {
    const host = boot();
    expect(hubModal(host.tree).props.visible).toBe(false);
    openModal(host);
    expect(hubModal(host.tree).props.visible).toBe(true);
    expect(host.tree && JSON.stringify(host.tree)).toContain('Sign in to Hub');
  });

  it('empty fields refuse BEFORE any store call', () => {
    const host = boot();
    openModal(host);
    press(findRow(host.tree, 'Sign in'));
    host.rerender();
    expect(hub().signInToHub).not.toHaveBeenCalled();
    expect(lastAlert()).toEqual({
      title: 'All fields are required',
      message: 'Please fill in all fields.',
      buttons: undefined,
    });
    expect(hubModal(host.tree).props.visible).toBe(true);
  });

  it('success: verbatim (url, username, password), sheet closes, password wiped, Success alert', async () => {
    const host = boot();
    openModal(host);
    typeInto(findField(host.tree, 'Hub URL (e.g., https://hub.example.com)'), 'hub.example.test');
    typeInto(findField(host.tree, 'Username'), 'alice');
    typeInto(findField(host.tree, 'Password'), 's3cret');
    host.rerender();
    press(findRow(host.tree, 'Sign in'));
    await flush();
    host.rerender();
    expect(hub().signInToHub).toHaveBeenCalledWith('hub.example.test', 'alice', 's3cret');
    expect(hubModal(host.tree).props.visible).toBe(false);
    expect(findField(host.tree, 'Password').props.value).toBe('');
    expect(lastAlert()).toEqual({
      title: 'Success',
      message: 'Signed in to Hub.',
      buttons: undefined,
    });
  });

  it('failure: sheet STAYS open, fields survive, error speaks only via apiErrorMessage', async () => {
    hub().signInToHub.mockRejectedValue(new Error('boom from hub'));
    const host = boot();
    openModal(host);
    typeInto(findField(host.tree, 'Hub URL (e.g., https://hub.example.com)'), 'hub.example.test');
    typeInto(findField(host.tree, 'Username'), 'alice');
    typeInto(findField(host.tree, 'Password'), 's3cret');
    host.rerender();
    press(findRow(host.tree, 'Sign in'));
    await flush();
    host.rerender();
    const a = lastAlert();
    expect(a?.title).toBe('Sign-in failed');
    expect(a?.message).toBe('boom from hub');
    expect(clientLane().apiErrorMessage).toHaveBeenCalledWith(
      expect.any(Error),
      'Failed to sign in to Hub.'
    );
    expect(hubModal(host.tree).props.visible).toBe(true);
    expect(findField(host.tree, 'Hub URL (e.g., https://hub.example.com)').props.value).toBe(
      'hub.example.test'
    );
    expect(findField(host.tree, 'Password').props.value).toBe('s3cret');
  });

  it('a non-Error rejection still lands in the quarantined message lane (fallback string)', async () => {
    hub().signInToHub.mockRejectedValue('plain string');
    const host = boot();
    openModal(host);
    typeInto(findField(host.tree, 'Hub URL (e.g., https://hub.example.com)'), 'h');
    typeInto(findField(host.tree, 'Username'), 'u');
    typeInto(findField(host.tree, 'Password'), 'p');
    host.rerender();
    press(findRow(host.tree, 'Sign in'));
    await flush();
    expect(lastAlert()?.message).toBe('Failed to sign in to Hub.');
  });

  it('store error renders as the announced live-region line inside the sheet', () => {
    const host = boot();
    hub().error = 'hub says no';
    host.rerender();
    openModal(host);
    const err = findEl(host.tree, (n) => n.props.children === 'hub says no');
    expect(err).not.toBeNull();
    expect(err!.props.accessibilityLiveRegion).toBe('polite');
  });

  it("keyboard 'Go' obeys the same in-flight gate as the button (ui-028)", async () => {
    const host = boot();
    openModal(host);
    typeInto(findField(host.tree, 'Hub URL (e.g., https://hub.example.com)'), 'h');
    typeInto(findField(host.tree, 'Username'), 'u');
    typeInto(findField(host.tree, 'Password'), 'p');
    hub().isLoading = true;
    host.rerender();
    // While in flight the submit row speaks 'Signing in…' and is disabled.
    expect(findRow(host.tree, 'Signing in…').props.disabled).toBe(true);
    (findField(host.tree, 'Password').props.onSubmitEditing as () => void)();
    await flush();
    expect(hub().signInToHub).not.toHaveBeenCalled();
    hub().isLoading = false;
    host.rerender();
    expect(findRow(host.tree, 'Sign in').props.disabled).toBe(false);
    (findField(host.tree, 'Password').props.onSubmitEditing as () => void)();
    await flush();
    expect(hub().signInToHub).toHaveBeenCalledTimes(1);
    expect(hub().signInToHub).toHaveBeenCalledWith('h', 'u', 'p');
  });

  it('Cancel is the shared close path: hides sheet, clears error + every prefill (ui-058)', () => {
    const host = boot();
    openModal(host);
    typeInto(findField(host.tree, 'Hub URL (e.g., https://hub.example.com)'), 'hub.example.test');
    typeInto(findField(host.tree, 'Username'), 'alice');
    typeInto(findField(host.tree, 'Password'), 's3cret');
    hub().error = 'stale error';
    host.rerender();
    press(findRow(host.tree, 'Cancel'));
    host.rerender();
    expect(hubModal(host.tree).props.visible).toBe(false);
    expect(hub().clearError).toHaveBeenCalledTimes(1);
    expect(findField(host.tree, 'Hub URL (e.g., https://hub.example.com)').props.value).toBe('');
    expect(findField(host.tree, 'Username').props.value).toBe('');
    expect(findField(host.tree, 'Password').props.value).toBe('');
  });
});

// ── sign-out dialogs ─────────────────────────────────────────────────────────
describe('SettingsScreen logout dialogs (S-ui-11 / ui-011, S-data-09)', () => {
  it('account sign-out is confirm-gated: Cancel arm carries NO handler, destructive awaits logout', async () => {
    const host = boot();
    press(findRow(host.tree, 'Sign out'));
    host.rerender();
    expect(authState().logout).not.toHaveBeenCalled();
    const a = lastAlert();
    expect(a?.title).toBe('Sign out');
    // S-ui-39 (ui-062): the dialog names the target server and the effect;
    // direct-lane fallback is the Server card label (fixture 'Living Room').
    expect(a?.message).toBe('Sign out of "Living Room"? This ends your session on this device.');
    const buttons = a?.buttons ?? [];
    expect(buttons.map((b) => b.text)).toEqual(['Cancel', 'Sign out']);
    expect(buttons[0].style).toBe('cancel');
    expect(buttons[0].onPress).toBeUndefined();
    expect(buttons[1].style).toBe('destructive');
    await (buttons[1].onPress as () => Promise<void>)();
    await flush();
    expect(authState().logout).toHaveBeenCalledTimes(1);
  });

  it('hub sign-out: signed-in card shows the display name; destructive awaits signOutOfHub', async () => {
    hub().session = { userId: 'u1', displayName: 'Alice' };
    hub().hubUrl = 'https://hub.example.test';
    const host = boot();
    host.rerender();
    expect(JSON.stringify(host.tree)).toContain('Signed in as Alice');
    // ui-035: the hub row is scope-qualified ('Sign out of Hub'), so this
    // lookup names the hub door uniquely — no tree-order trickery needed.
    press(findRow(host.tree, 'Sign out of Hub'));
    host.rerender();
    const a = lastAlert();
    expect(a?.title).toBe('Sign out of Hub');
    // S-ui-39 (ui-062): the Hub door names its URL target and the relay effect.
    expect(a?.message).toBe(
      'Sign out of the Hub at "https://hub.example.test"? Remote access over the Hub Relay ends on this device.'
    );
    const buttons = a?.buttons ?? [];
    expect(buttons[0].onPress).toBeUndefined();
    await (buttons[1].onPress as () => Promise<void>)();
    await flush();
    expect(hub().signOutOfHub).toHaveBeenCalledTimes(1);
    expect(authState().logout).not.toHaveBeenCalled();
  });
});
