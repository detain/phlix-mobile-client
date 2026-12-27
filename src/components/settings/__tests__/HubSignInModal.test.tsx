/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/settings/__tests__/HubSignInModal.test.tsx
//
// Gate category [S-mui-016 / finding mobile-ui-018]: the source-read legs in
// this suite are STRUCTURAL conduit + absence-census pins (wiring and
// attribute laws a mock tree cannot convict); the behavioral laws are driven
// directly by the rest of the file.
//
// S-mui-024 (finding mobile-ui-031): the hub sign-in form left
// SettingsScreen's render scope for this component, so the behavioral suite
// that pinned it (S-ui-11's hub block in SettingsScreen.test.tsx — empty-
// field refusal, verbatim store hand-off, the ui-028 keyboard gate, the
// ui-058 shared close path, the M-MOBILE-34 quarantined error lane) moved
// here with the code. The host idiom is the repo's per-file HookHost (no
// react-test-renderer exists — see PlayerScreen.test.tsx's header for the
// law). The one shape change: closing is now the PARENT's door — the sheet
// asks through onClose() and the unmount is what wipes the fields, so the
// "sheet closed / password wiped" pins became "onClose fired" pins plus the
// structural ownership pins at the bottom (the screen must not name a
// single field any more).

import * as fs from 'fs';
import * as path from 'path';

// ── controlled hook host (ported from SettingsScreen.test.tsx) ──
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

// The sheet's shallow slice runs against the inert fake below; identity is
// the honest behavior for a host that re-invokes the component on demand.
jest.mock('zustand/react/shallow', () => ({
  useShallow: (sel: (s: unknown) => unknown) => sel,
}));

jest.mock('../../../store/hubStore', () => {
  const state = {
    isLoading: false,
    error: null as string | null,
    signInToHub: jest.fn(async () => undefined),
    clearError: jest.fn(),
  };
  const hook = Object.assign((sel: (s: unknown) => unknown) => sel(state), {
    getState: () => state,
  });
  return { __state: state, useHubStore: hook };
});

jest.mock('../../../api/client', () => ({
  apiErrorMessage: jest.fn((err: unknown, fallback: string) =>
    err instanceof Error ? err.message : fallback
  ),
}));

import { Alert } from 'react-native';
import HubSignInModal from '../HubSignInModal';

// ── tree helpers (same vocabulary as SettingsScreen.test.tsx) ──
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

function hasDirectLabel(el: El, label: string): boolean {
  const kids = Array.isArray(el.props.children) ? el.props.children : [el.props.children];
  return kids.some((k) => isEl(k) && (typeof k.props.children === 'string' ? k.props.children : textOf(k)) === label);
}

/** Touchable row whose DIRECT Text child carries `label`. */
function findRow(tree: unknown, label: string): El {
  const el = findEl(
    tree,
    (n) => typeof n.props.onPress === 'function' && hasDirectLabel(n, label)
  );
  if (!el) throw new Error(`row "${label}" missing from HubSignInModal tree`);
  return el;
}

const press = (el: El): void => {
  (el.props.onPress as () => void)();
};

function findField(tree: unknown, placeholder: string): El {
  const el = findEl(tree, (n) => n.props.placeholder === placeholder);
  if (!el) throw new Error(`field "${placeholder}" missing from HubSignInModal tree`);
  return el;
}

const URL_FIELD = 'Hub URL (e.g., https://hub.example.com)';

const typeInto = (field: El, value: string): void => {
  (field.props.onChangeText as (v: string) => void)(value);
};

const hub = (): any => (jest.requireMock('../../../store/hubStore') as any).__state;
const clientLane = (): any => jest.requireMock('../../../api/client');

type AlertButton = { text?: string; style?: string; onPress?: () => void };

const flush = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
};

let onClose: jest.Mock;

/** Mount the sheet — mounting IS opening: the parent renders it only while
 *  visible (S-mui-024), so there is no `visible` prop to flip here. */
function boot(): HookHost {
  const host = new HookHost();
  mountedHost = host;
  host.render(() =>
    (HubSignInModal as unknown as (p: { onClose: () => void }) => unknown)({
      onClose,
    })
  );
  return host;
}

/** Fill all three fields and commit, so the submit gate is open. */
function fill(host: HookHost): void {
  typeInto(findField(host.tree, URL_FIELD), 'hub.example.test');
  typeInto(findField(host.tree, 'Username'), 'alice');
  typeInto(findField(host.tree, 'Password'), 's3cret');
  host.rerender();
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
  onClose = jest.fn();
  hub().error = null;
  hub().isLoading = false;
  hub().signInToHub.mockResolvedValue(undefined);
});

afterEach(() => {
  if (mountedHost) mountedHost.unmount();
  mountedHost = null;
  alertSpy.mockRestore();
});

// ── the sheet renders its own form ───────────────────────────────────────────
describe('HubSignInModal form (S-mui-024 / mobile-ui-031)', () => {
  it('a mounted sheet is an open sheet: visible Modal + the three empty fields', () => {
    const host = boot();
    const root = host.tree as El;
    expect(root.props.visible).toBe(true);
    expect(JSON.stringify(host.tree)).toContain('Sign in to Hub');
    expect(findField(host.tree, URL_FIELD).props.value).toBe('');
    expect(findField(host.tree, 'Username').props.value).toBe('');
    expect(findField(host.tree, 'Password').props.value).toBe('');
  });

  it('typing repaints the sheet only — the fields are this scope\'s state', () => {
    const host = boot();
    typeInto(findField(host.tree, URL_FIELD), 'h');
    host.rerender();
    expect(findField(host.tree, URL_FIELD).props.value).toBe('h');
  });
});

// ── submit gating + store hand-off ───────────────────────────────────────────
describe('HubSignInModal submit (S-ui-11 / ui-011, ui-035, ui-028, M-MOBILE-34)', () => {
  it('empty fields refuse BEFORE any store call', () => {
    const host = boot();
    press(findRow(host.tree, 'Sign in'));
    host.rerender();
    expect(hub().signInToHub).not.toHaveBeenCalled();
    expect(lastAlert()).toEqual({
      title: 'All fields are required',
      message: 'Please fill in all fields.',
      buttons: undefined,
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('success: verbatim (url, username, password), then the parent\'s close door', async () => {
    const host = boot();
    fill(host);
    press(findRow(host.tree, 'Sign in'));
    await flush();
    expect(hub().signInToHub).toHaveBeenCalledWith('hub.example.test', 'alice', 's3cret');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(lastAlert()).toEqual({
      title: 'Success',
      message: 'Signed in to Hub.',
      buttons: undefined,
    });
  });

  it('failure: the close door stays SHUT, fields survive, error speaks only via apiErrorMessage', async () => {
    hub().signInToHub.mockRejectedValue(new Error('boom from hub'));
    const host = boot();
    fill(host);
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
    expect(onClose).not.toHaveBeenCalled();
    expect(findField(host.tree, URL_FIELD).props.value).toBe('hub.example.test');
    expect(findField(host.tree, 'Password').props.value).toBe('s3cret');
  });

  it('a non-Error rejection still lands in the quarantined message lane (fallback string)', async () => {
    hub().signInToHub.mockRejectedValue('plain string');
    const host = boot();
    typeInto(findField(host.tree, URL_FIELD), 'h');
    typeInto(findField(host.tree, 'Username'), 'u');
    typeInto(findField(host.tree, 'Password'), 'p');
    host.rerender();
    press(findRow(host.tree, 'Sign in'));
    await flush();
    expect(lastAlert()?.message).toBe('Failed to sign in to Hub.');
  });

  it('store error renders as the announced live-region line inside the sheet', () => {
    hub().error = 'hub says no';
    const host = boot();
    const err = findEl(host.tree, (n) => n.props.children === 'hub says no');
    expect(err).not.toBeNull();
    expect(err!.props.accessibilityLiveRegion).toBe('polite');
  });

  it("keyboard 'Go' obeys the same in-flight gate as the button (ui-028)", async () => {
    const host = boot();
    typeInto(findField(host.tree, URL_FIELD), 'h');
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
});

// ── the one shared close path (ui-058) ───────────────────────────────────────
describe('HubSignInModal close doors (ui-058)', () => {
  /** Every close door must clear the store error AND ask the parent to
   *  unmount — the unmount is what wipes the three fields (S-mui-024). */
  const doors: Array<[string, (host: HookHost) => void]> = [
    ['Cancel', (host) => press(findRow(host.tree, 'Cancel'))],
    ['overlay tap', (host) => press((host.tree as El).props.children as El)],
    ['Android back', (host) => ((host.tree as El).props.onRequestClose as () => void)()],
  ];

  it.each(doors)('%s clears the store error and fires the parent close', (_name, open) => {
    const host = boot();
    fill(host);
    hub().error = 'stale error';
    host.rerender();
    open(host);
    expect(hub().clearError).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the fields live ONLY here: SettingsScreen names no hub field state', () => {
    const screen = fs.readFileSync(
      path.resolve(__dirname, '../../../screens/SettingsScreen.tsx'),
      'utf8'
    );
    // The three screen-level states the finding named are gone entirely.
    expect(screen).not.toMatch(/hubSignInUrl|hubUsername|hubPassword/);
    expect(screen).not.toMatch(/setHubSignInUrl|setHubUsername|setHubPassword/);
    // And the form itself: the screen tree can no longer carry a Password
    // field, because the sheet's JSX is not in this file any more.
    expect(screen).not.toMatch(/placeholder="Password"/);
    // The screen keeps only the visibility door and mounts the sheet.
    expect(screen).toMatch(
      /\{showHubSignIn && \(\s*<HubSignInModal onClose=\{\(\) => setShowHubSignIn\(false\)\} \/>\s*\)\}/
    );
    // The component owns the three states — the single place they exist.
    const sheet = fs.readFileSync(
      path.resolve(__dirname, '../HubSignInModal.tsx'),
      'utf8'
    );
    expect(sheet).toMatch(/const \[url, setUrl\] = useState\(''\)/);
    expect(sheet).toMatch(/const \[username, setUsername\] = useState\(''\)/);
    expect(sheet).toMatch(/const \[password, setPassword\] = useState\(''\)/);
  });
});
