/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/SettingsScreen.theme.test.tsx
//
// S-mobile-once-38 (finding phlix-mobile-once-038): the Appearance section.
// Harness ported verbatim from SettingsScreen.sessionsPrefs.test.tsx (the
// S-mobile-once-57 precedent) — per-file HookHost, inert store mocks, real
// screen module. Pins:
//   * guest gating (theme doors are authenticated);
//   * the picker offers built-ins ∪ gallery with the gallery's name;
//   * selecting a theme writes EXACTLY the single whitelisted key
//     {theme: id}, through the themeManager.persistTheme facade door into
//     PUT /users/me/settings (fix1 single-door law: the screen never touches
//     updateSettings for theme; the delegation itself is pinned by the real
//     facade in src/api/__tests__/ThemeManager.test.ts, and mirrored by the
//     harness mock below so the end-to-end key shape stays asserted here);
//   * the store mirror is the WHOLE resolved bundle in one setServerThemeState
//     call (id + palette + note + dark — no torn repaint);
//   * same-value press is a no-op; rejected write REVERTS the bundle and
//     Alerts 'Settings Failed';
//   * the disclosure note renders only when set.
//
// Alert legs run on RNAlert only (the client fixture maps an Error to its
// message, so the displayed text is the rejection's own).

import { Alert as RNAlert } from 'react-native';

// ── controlled hook host (ported verbatim from sessionsPrefs) ────────────────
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

jest.mock('zustand/react/shallow', () => ({
  useShallow: (sel: (s: unknown) => unknown) => sel,
}));

// ── inert collaborator mocks ─────────────────────────────────────────────────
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
    defaultAudioLanguage: 'en',
    setDefaultAudioLanguage: jest.fn(),
    defaultSubtitleLanguage: 'en',
    setDefaultSubtitleLanguage: jest.fn(),
    // S-mobile-once-38: the theme mirror fields + the bundle setter.
    serverTheme: '',
    serverThemeNote: null as string | null,
    // S-mui-033 (finding mobile-ui-043): the bundle setter ALSO commits the
    // two fields this screen reads back, so the guarded-revert race pin can
    // ask "what does the mirror hold now?" (the real store commits; a bare
    // jest.fn() cannot). The revert-bundle ARGS stay asserted through the
    // mock's call log exactly as before.
    setServerThemeState: jest.fn((bundle: { serverTheme: string; serverThemeNote?: string | null }) => {
      state.serverTheme = bundle.serverTheme;
      if ('serverThemeNote' in bundle) {
        state.serverThemeNote = bundle.serverThemeNote ?? null;
      }
    }),
  };
  const hook = Object.assign((sel: (s: unknown) => unknown) => sel(state), {
    getState: () => state,
  });
  return { __state: state, useSettingsStore: hook };
});

jest.mock('../../stores/useAuthStore', () => {
  const state = {
    user: { id: 'u1', username: 'tester', email: null, is_admin: false } as
      | { id: string; username: string; email: null; is_admin: boolean }
      | null,
    logout: jest.fn(async () => undefined),
  };
  const hook = Object.assign((sel: (s: unknown) => unknown) => sel(state), {
    getState: () => state,
  });
  return { __state: state, useAuthStore: hook };
});

jest.mock('../../store/hubStore', () => {
  const state = {
    hubUrl: null,
    session: null,
    servers: [] as unknown[],
    activeServerId: null,
    connectionMode: 'auto',
    isLoading: false,
    error: null,
    signInToHub: jest.fn(),
    signOutOfHub: jest.fn(),
    setConnectionMode: jest.fn(),
    clearError: jest.fn(),
    loadPersistedState: jest.fn(),
  };
  const hook = Object.assign((sel: (s: unknown) => unknown) => sel(state), {
    getState: () => state,
  });
  return { __state: state, useHubStore: hook };
});

jest.mock('../../services/SecureStorage', () => ({
  secureStorage: {
    isBiometricEnabled: jest.fn(async () => false),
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
  apiErrorMessage: (err: unknown, fallback: string) =>
    err instanceof Error ? err.message : fallback,
}));

jest.mock('../../api/UserManager', () => {
  const userManager = {
    getSettings: jest.fn(async () => ({}) as Record<string, unknown>),
    updateSettings: jest.fn(async () => undefined),
    listAuthSessions: jest.fn(async () => [] as unknown[]),
    revokeAuthSession: jest.fn(async () => undefined),
  };
  return { userManager, __userManager: userManager };
});

// S-mobile-once-38: the gallery door is its own module handle; the picker
// legs resolve it per test. persistTheme mirrors the REAL facade's contract
// (single-key delegation to updateSettings, pinned in ThemeManager.test) so
// the screen's write lands end-to-end on the same spy the key assertions
// read — fix1 routed the screen through the facade, and this harness follows.
jest.mock('../../api/ThemeManager', () => {
  const userManagerMock = jest.requireMock('../../api/UserManager') as {
    __userManager: { updateSettings: jest.Mock };
  };
  const themeManager = {
    listThemes: jest.fn(async () => [] as unknown[]),
    persistTheme: jest.fn((id: string) =>
      userManagerMock.__userManager.updateSettings({ theme: id })
    ),
  };
  return { themeManager, __themeManager: themeManager };
});

jest.mock('../../components/layout', () => ({
  SafeContainer: ({ children }: { children?: unknown }) => children ?? null,
}));
jest.mock('../../components/ServerSwitcher', () => ({
  __esModule: true,
  default: () => null,
}));

import SettingsScreen from '../SettingsScreen';
import { colors } from '../../theme/tokens';
import { builtInPalette } from '../../theme/serverTheme';

// ── tree helpers (sessionsPrefs vocabulary) ─────────────────────────────────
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

const findRow = (tree: unknown, label: string): El | null =>
  findEl(
    tree,
    (el) => typeof el.props.onPress === 'function' && hasDirectLabel(el, label)
  );

const findLabel = (tree: unknown, label: string): El | null =>
  findEl(tree, (el) => el.props.accessibilityLabel === label);

const press = (el: El | null): void => {
  if (!el) throw new Error('press target missing from tree');
  (el.props.onPress as () => void)();
};

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

// ── fixture handles ─────────────────────────────────────────────────────────
interface SettingsState {
  serverTheme: string;
  serverThemeNote: string | null;
  setServerThemeState: jest.Mock;
}
const settings = (): SettingsState & Record<string, unknown> =>
  (jest.requireMock('../../stores/useSettingsStore') as any)
    .__state as SettingsState & Record<string, unknown>;

const auth = (): { user: unknown } =>
  (jest.requireMock('../../stores/useAuthStore') as any).__state;

interface UserApi {
  getSettings: jest.Mock;
  updateSettings: jest.Mock;
}
const api = (): UserApi =>
  (jest.requireMock('../../api/UserManager') as any).__userManager as UserApi;

const gallery = (): { listThemes: jest.Mock; persistTheme: jest.Mock } =>
  (jest.requireMock('../../api/ThemeManager') as any).__themeManager as {
    listThemes: jest.Mock;
    persistTheme: jest.Mock;
  };

function mount() {
  const host = new HookHost();
  mountedHost = host;
  const render = () =>
    host.render(() => (SettingsScreen as unknown as () => unknown)());
  return { host, render, rerender: () => host.rerender() };
}

function lastAlert(): { title: string; message: string | undefined } {
  const calls = (RNAlert.alert as jest.Mock).mock.calls;
  const call = calls[calls.length - 1];
  return { title: call[0] as string, message: call[1] as string | undefined };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
  settings().serverTheme = '';
  settings().serverThemeNote = null;
  auth().user = { id: 'u1', username: 'tester', email: null, is_admin: false };
  api().getSettings.mockResolvedValue({});
  api().updateSettings.mockResolvedValue(undefined);
  gallery().listThemes.mockResolvedValue([]);
});

afterEach(() => {
  if (mountedHost) {
    mountedHost.unmount();
    mountedHost = null;
  }
  jest.restoreAllMocks();
});

// ── guest gating ────────────────────────────────────────────────────────────
describe('SettingsScreen — Appearance theme section (S-mobile-once-38)', () => {
  it('shows no theme row and no Appearance header to guests', async () => {
    auth().user = null;
    const { render } = mount();
    const tree = render();
    await flush();
    expect(findRow(tree, 'Theme')).toBeNull();
    expect(
      findEl(tree, (el) => el.props.children === 'Appearance')
    ).toBeNull();
    expect(gallery().listThemes).not.toHaveBeenCalled();
  });

  it('signed-in: renders the row labeled with the built-in fallback name', async () => {
    const { render } = mount();
    const tree = render();
    await flush();
    expect(findRow(tree, 'Theme')).not.toBeNull();
    const header = findEl(tree, (el) => el.props.children === 'Appearance');
    expect(header).not.toBeNull();
    expect(
      findEl(tree, (el) => el.props.children === 'Nocturne')
    ).not.toBeNull();
    // The gallery door opened once for the authenticated user.
    expect(gallery().listThemes).toHaveBeenCalledTimes(1);
  });

  // ── picker ────────────────────────────────────────────────────────────────
  it('opens a sheet offering the three built-ins with labels', async () => {
    const { render, rerender } = mount();
    let tree = render();
    await flush();
    press(findRow(tree, 'Theme'));
    tree = rerender();
    for (const [id, label] of [
      ['nocturne', 'Nocturne'],
      ['daylight', 'Daylight'],
      ['midnight', 'Midnight'],
    ]) {
      const row = findLabel(tree, `theme-${id}`);
      expect(row).not.toBeNull();
      expect(hasDirectLabel(row as El, label as string)).toBe(true);
    }
    expect(findLabel(tree, 'theme-cancel')).not.toBeNull();
  });

  it('gallery plugin themes join the options under their curated name', async () => {
    gallery().listThemes.mockResolvedValue([
      {
        id: 'acme-night',
        name: 'Acme Night',
        dark: true,
        extends: 'nocturne',
        tokens: { '--bg': '#101010' },
        source: 'phlix-plugin-acme-night-theme',
        builtIn: false,
      },
    ]);
    const { render, rerender } = mount();
    let tree = render();
    await flush();
    tree = rerender();
    press(findRow(tree, 'Theme'));
    tree = rerender();
    const option = findLabel(tree, 'theme-acme-night');
    expect(option).not.toBeNull();
    expect(hasDirectLabel(option as El, 'Acme Night')).toBe(true);
  });

  it('the row shows the persisted plugin theme by gallery name', async () => {
    settings().serverTheme = 'acme-night';
    gallery().listThemes.mockResolvedValue([
      {
        id: 'acme-night',
        name: 'Acme Night',
        dark: true,
        extends: null,
        tokens: {},
        source: null,
        builtIn: false,
      },
    ]);
    const { render, rerender } = mount();
    let tree = render();
    await flush();
    // The gallery lands as a state update AFTER the first commit — rerender
    // so the row re-reads the labels from the now-populated gallery.
    tree = rerender();
    expect(
      findEl(tree, (el) => el.props.children === 'Acme Night')
    ).not.toBeNull();
  });

  // ── the write door ────────────────────────────────────────────────────────
  it('selecting Daylight PUTs EXACTLY {theme:"daylight"} and mirrors the whole bundle', async () => {
    const { render, rerender } = mount();
    let tree = render();
    await flush();
    press(findRow(tree, 'Theme'));
    tree = rerender();
    press(findLabel(tree, 'theme-daylight'));
    await flush();

    // fix1 single-door law: the screen hands the id to the theme facade,
    // and the facade owns the {theme: id} wire key (mirrored delegation,
    // real contract pinned in src/api/__tests__/ThemeManager.test.ts).
    expect(gallery().persistTheme).toHaveBeenCalledTimes(1);
    expect(gallery().persistTheme).toHaveBeenCalledWith('daylight');
    expect(api().updateSettings).toHaveBeenCalledTimes(1);
    expect(api().updateSettings).toHaveBeenCalledWith({ theme: 'daylight' });

    const state = settings();
    expect(state.setServerThemeState).toHaveBeenCalledTimes(1);
    const bundle = state.setServerThemeState.mock.calls[0][0] as {
      serverTheme: string;
      themePalette: Record<string, string>;
      serverThemeNote: string | null;
      serverThemeDark: boolean;
    };
    expect(bundle.serverTheme).toBe('daylight');
    expect(bundle.serverThemeNote).toBeNull();
    expect(bundle.serverThemeDark).toBe(false); // daylight is the only light built-in
    expect(bundle.themePalette.appBackground).toBe(
      builtInPalette('daylight').appBackground
    );
    expect(RNAlert.alert).not.toHaveBeenCalled();
  });

  it('pressing the current id writes nothing (same-value no-op)', async () => {
    settings().serverTheme = 'daylight';
    const { render, rerender } = mount();
    let tree = render();
    await flush();
    press(findRow(tree, 'Theme'));
    tree = rerender();
    press(findLabel(tree, 'theme-daylight'));
    await flush();
    expect(gallery().persistTheme).not.toHaveBeenCalled();
    expect(api().updateSettings).not.toHaveBeenCalled();
    expect(settings().setServerThemeState).not.toHaveBeenCalled();
  });

  it('a rejected write REVERTS the bundle and Alerts', async () => {
    api().updateSettings.mockRejectedValue(new Error('Theme rejected'));
    const { render, rerender } = mount();
    let tree = render();
    await flush();
    press(findRow(tree, 'Theme'));
    tree = rerender();
    press(findLabel(tree, 'theme-midnight'));
    await flush();

    const state = settings();
    expect(state.setServerThemeState).toHaveBeenCalledTimes(2);
    const revert = state.setServerThemeState.mock.calls[1][0] as {
      serverTheme: string;
      themePalette: unknown;
      serverThemeNote: string | null;
      serverThemeDark: boolean;
    };
    expect(revert.serverTheme).toBe('');
    expect(revert.themePalette).toBe(colors);
    expect(revert.serverThemeNote).toBeNull();
    const alert = lastAlert();
    expect(alert.title).toBe('Settings Failed');
    expect(alert.message).toBe('Theme rejected');
  });

  // S-mui-033 (finding mobile-ui-043): the revert is GUARDED by a write
  // stamp. B (midnight) rejects AFTER C (daylight) was accepted: an
  // unguarded revert tore C's bundle back to B's predecessor. The stamp
  // guard skips the stale revert — C stands — while the Alert still fires.
  it('a stale rejection (B) after a newer accepted write (C) leaves C standing', async () => {
    let rejectB: ((err: Error) => void) | null = null;
    // The facade's own door: B stays in flight, C resolves. (persistTheme's
    // base delegation to updateSettings is untouched for every other test.)
    gallery().persistTheme
      .mockImplementationOnce(
        () =>
          new Promise<undefined>((_resolve, reject) => {
            rejectB = reject;
          }),
      )
      .mockImplementationOnce(() => Promise.resolve(undefined));
    const { render, rerender } = mount();
    let tree = render();
    await flush();

    // B: Midnight — optimistic bundle commit, the PUT stays in flight.
    press(findRow(tree, 'Theme'));
    tree = rerender();
    press(findLabel(tree, 'theme-midnight'));
    await flush();
    expect(settings().serverTheme).toBe('midnight');

    // C: Daylight — accepted. (The sheet closes on a press; reopen it.)
    press(findRow(rerender(), 'Theme'));
    press(findLabel(rerender(), 'theme-daylight'));
    await flush();
    expect(settings().serverTheme).toBe('daylight');

    // B's rejection lands AFTER C succeeded.
    (rejectB as unknown as (err: Error) => void)(new Error('Theme rejected'));
    await flush();

    // C stands: the guard skipped B's revert — exactly the two optimistic
    // bundle writes happened, no third write back to B's predecessor.
    expect(settings().setServerThemeState).toHaveBeenCalledTimes(2);
    expect(settings().serverTheme).toBe('daylight');
    const alert = lastAlert();
    expect(alert.title).toBe('Settings Failed');
    expect(alert.message).toBe('Theme rejected');
  });

  it('a plugin pick layers its own tokens into the mirrored palette', async () => {
    gallery().listThemes.mockResolvedValue([
      {
        id: 'acme-night',
        name: 'Acme Night',
        dark: true,
        extends: 'nocturne',
        tokens: { '--bg': '#101010' },
        source: null,
        builtIn: false,
      },
    ]);
    const { render, rerender } = mount();
    let tree = render();
    await flush();
    tree = rerender();
    press(findRow(tree, 'Theme'));
    tree = rerender();
    press(findLabel(tree, 'theme-acme-night'));
    await flush();

    expect(api().updateSettings).toHaveBeenCalledWith({ theme: 'acme-night' });
    const bundle = settings().setServerThemeState.mock.calls[0][0] as {
      themePalette: Record<string, string>;
      serverThemeNote: string | null;
    };
    expect(bundle.themePalette.appBackground).toBe('#101010');
    expect(bundle.themePalette.sheetBackground).toBe(
      builtInPalette('nocturne').sheetBackground
    );
    expect(bundle.serverThemeNote).toBeNull();
  });

  // ── disclosure note ───────────────────────────────────────────────────────
  it('renders the fallback note when the store carries one', async () => {
    settings().serverThemeNote = 'Theme “gone” is not installed on this server.';
    const { render } = mount();
    const tree = render();
    await flush();
    const note = findLabel(tree, 'theme-fallback-note');
    expect(note).not.toBeNull();
    expect(note!.props.children).toBe(
      'Theme “gone” is not installed on this server.'
    );
  });

  it('renders no note when the store carries none', async () => {
    const { render } = mount();
    const tree = render();
    await flush();
    expect(findLabel(tree, 'theme-fallback-note')).toBeNull();
  });
});
