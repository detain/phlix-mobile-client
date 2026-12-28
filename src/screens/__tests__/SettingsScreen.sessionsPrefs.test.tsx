/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/SettingsScreen.sessionsPrefs.test.tsx
//
// S-mobile-once-36b (finding phlix-mobile-once-036, priorities 4 + 5 — test
// half). Part-1 (S-mobile-once-36 @8d58457) wired the two Settings doors for
// real; this suite drives the mounted screen through the repo's per-file hook
// host (fixture ported from SettingsScreen.defaultQuality.test.tsx — the
// S-mobile-once-57 precedent this slice deliberately mirrors) and pins:
//
//   P4  Active Sessions — the account row is authenticated-only (no fetch for
//       guests); opening the sheet lists GET /auth/sessions; the current
//       device is tagged and revoke-disabled (self-logout hazard); a foreign
//       row's Revoke DELETEs /auth/sessions/{id} then REFETCHES; list failure
//       Alerts 'Sessions failed' and leaves the sheet honestly empty; revoke
//       failure Alerts 'Revoke failed' without touching the list.
//   P5  Cross-device language prefs — on mount the screen PULLs
//       GET /users/me/settings and seeds the store mirrors from the two
//       whitelisted string keys ONLY (absent/non-string legs leave the
//       mirror untouched; a rejected pull stays silent); the rows display the
//       curated label — or the raw server value for anything outside the
//       catalog (read-door honesty); selecting an option pushes EXACTLY one
//       whitelisted key (single-key PUT — never the sibling key), the
//       same-value press is a no-op, and a rejected push REVERTS the mirror
//       with Alert 'Settings failed'.
//
// Alert legs run on RNAlert only (the api/client fixture mock maps an Error
// to its message, so the displayed text is the rejection's own).
//
// S-mui-030 (findings mobile-ui-039 + mobile-ui-041) adds two more families
// on this host: the sign-out Alert arms must CATCH a rejecting
// logout()/signOutOfHub() and surface the partial-sign-out sentence (no
// unhandled rejection), and a failed session REFRESH with healthy rows on
// screen keeps those rows behind a non-blocking inline notice with Retry
// (the LibraryScreen refreshNotice pattern) — the 'Sessions failed' Alert
// stays the first-load arm only, and the list blanks solely on a
// confirmed-empty answer.

import { Alert as RNAlert } from 'react-native';

// ── controlled hook host (ported verbatim from PlayerScreen.test.tsx) ───────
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

// ── inert collaborator mocks (factories eager-construct; see PlayerScreen
//    tests for the bound-singleton law) ─────────────────────────────────────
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
    // S-mobile-once-36b: the P5 mirror fields + setters SettingsScreen pulls
    // into and pushes through. Setters stay jest.fn()s — the store commit is
    // simulated by the test (same law as the quality write legs).
    // S-mui-033 (finding mobile-ui-043): the two language setters ALSO write
    // the mirror through, so the guarded-revert race pins can read the
    // current value back (the real store commits; a jest.fn() alone cannot
    // answer "what does the mirror hold now?").
    defaultAudioLanguage: 'en',
    setDefaultAudioLanguage: jest.fn((value: string) => {
      state.defaultAudioLanguage = value;
    }),
    defaultSubtitleLanguage: 'en',
    setDefaultSubtitleLanguage: jest.fn((value: string) => {
      state.defaultSubtitleLanguage = value;
    }),
  };
  const hook = Object.assign((sel: (s: unknown) => unknown) => sel(state), {
    getState: () => state,
  });
  return { __state: state, useSettingsStore: hook };
});

jest.mock('../../stores/useAuthStore', () => {
  const state = {
    // Non-admin: the Live-TV admin effect early-returns (getServerSettings
    // stays uncalled). Per-test legs flip `user` to null for the guest doors.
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

// S-mobile-once-36b: the P4/P5 doors run through these four handles; the
// __userManager export follows the __mediaFavorites factory precedent.
jest.mock('../../api/UserManager', () => {
  const userManager = {
    getSettings: jest.fn(async () => ({}) as Record<string, unknown>),
    updateSettings: jest.fn(async () => undefined),
    listAuthSessions: jest.fn(async () => [] as unknown[]),
    revokeAuthSession: jest.fn(async () => undefined),
  };
  return { userManager, __userManager: userManager };
});

// Import-time isolation for collaborators the suite never exercises.
jest.mock('../../components/layout', () => ({
  SafeContainer: ({ children }: { children?: unknown }) => children ?? null,
}));
jest.mock('../../components/ServerSwitcher', () => ({
  __esModule: true,
  default: () => null,
}));

import SettingsScreen from '../SettingsScreen';

// ── tree helpers (same vocabulary as PlayerScreen.test.tsx) ─────────────────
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

// renderSettingRow's TouchableOpacity is the ONLY onPress element whose direct
// children include the exact label Text — modal titles sit inside wrapper
// Views, so they can never shadow a row lookup.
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
  defaultAudioLanguage: string;
  setDefaultAudioLanguage: jest.Mock;
  defaultSubtitleLanguage: string;
  setDefaultSubtitleLanguage: jest.Mock;
}
const settings = (): SettingsState =>
  (jest.requireMock('../../stores/useSettingsStore') as any)
    .__state as SettingsState;

const auth = (): {
  user: unknown;
  logout: jest.Mock;
} => (jest.requireMock('../../stores/useAuthStore') as any).__state;

interface HubState {
  hubUrl: string | null;
  session: { displayName?: string } | null;
  signOutOfHub: jest.Mock;
}
const hub = (): HubState =>
  (jest.requireMock('../../store/hubStore') as any).__state as HubState;

interface UserApi {
  getSettings: jest.Mock;
  updateSettings: jest.Mock;
  listAuthSessions: jest.Mock;
  revokeAuthSession: jest.Mock;
}
const api = (): UserApi =>
  (jest.requireMock('../../api/UserManager') as any)
    .__userManager as UserApi;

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

// Fires the named button of the confirmation Alert whose title is `title`
// (the two sign-out dialogs carry their buttons as the third arg).
function pressAlertButton(title: string, button: string): void {
  const call = (RNAlert.alert as jest.Mock).mock.calls.find(
    (c) => c[0] === title && Array.isArray(c[2])
  );
  if (!call) throw new Error(`no button-bearing Alert titled "${title}"`);
  const btn = (call[2] as Array<{ text?: string; onPress?: () => void }>).find(
    (b) => b.text === button
  );
  if (!btn || typeof btn.onPress !== 'function') {
    throw new Error(`Alert "${title}" has no onPress for "${button}"`);
  }
  btn.onPress();
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
  settings().defaultAudioLanguage = 'en';
  settings().defaultSubtitleLanguage = 'en';
  auth().user = { id: 'u1', username: 'tester', email: null, is_admin: false };
  hub().hubUrl = null;
  hub().session = null;
  api().getSettings.mockResolvedValue({});
  api().updateSettings.mockResolvedValue(undefined);
  api().listAuthSessions.mockResolvedValue([]);
  api().revokeAuthSession.mockResolvedValue(undefined);
});

afterEach(() => {
  if (mountedHost) {
    mountedHost.unmount();
    mountedHost = null;
  }
  jest.restoreAllMocks();
});

// ── P5 — cross-device language preferences ─────────────────────────────────
describe('SettingsScreen — cross-device language prefs (S-mobile-once-36 priority 5)', () => {
  it('pulls /users/me/settings on mount and seeds both store mirrors', async () => {
    api().getSettings.mockResolvedValue({
      preferred_audio_language: 'ja',
      preferred_subtitle_language: 'nl-raw',
    });
    mount().render();
    await flush();

    expect(api().getSettings).toHaveBeenCalledTimes(1);
    expect(settings().setDefaultAudioLanguage).toHaveBeenCalledWith('ja');
    expect(settings().setDefaultSubtitleLanguage).toHaveBeenCalledWith(
      'nl-raw'
    );
    expect(RNAlert.alert).not.toHaveBeenCalled();
  });

  it('leaves a mirror untouched when its key is absent from the row', async () => {
    api().getSettings.mockResolvedValue({
      preferred_audio_language: 'fr',
    });
    mount().render();
    await flush();

    expect(settings().setDefaultAudioLanguage).toHaveBeenCalledWith('fr');
    expect(settings().setDefaultSubtitleLanguage).not.toHaveBeenCalled();
  });

  it('skips non-string values (free-string keys are not a type gate)', async () => {
    api().getSettings.mockResolvedValue({ preferred_audio_language: 123 });
    mount().render();
    await flush();

    expect(settings().setDefaultAudioLanguage).not.toHaveBeenCalled();
    expect(settings().setDefaultSubtitleLanguage).not.toHaveBeenCalled();
  });

  it('stays SILENT on a rejected pull (best-effort read door)', async () => {
    api().getSettings.mockRejectedValueOnce(new Error('offline'));
    mount().render();
    await flush();

    expect(RNAlert.alert).not.toHaveBeenCalled();
    expect(settings().setDefaultAudioLanguage).not.toHaveBeenCalled();
  });

  it('guests: no pull and no language rows (authenticated-only door)', async () => {
    auth().user = null;
    const { render } = mount();
    render();

    expect(api().getSettings).not.toHaveBeenCalled();
    expect(findRow(mountedHost!.tree, 'Audio language')).toBeNull();
    expect(findRow(mountedHost!.tree, 'Subtitle language')).toBeNull();
  });

  it('read door: curated value shows its label, foreign value shows raw', async () => {
    const { host, render } = mount();
    render();
    expect(JSON.stringify(findRow(host.tree, 'Audio language')!.props.children)).toContain(
      'English'
    );

    settings().defaultSubtitleLanguage = 'nl-raw';
    host.rerender();
    expect(JSON.stringify(findRow(host.tree, 'Subtitle language')!.props.children)).toContain(
      'nl-raw'
    );
  });

  it('picker opens from the row and never before (guarded children)', async () => {
    const { host, render, rerender } = mount();
    render();
    expect(findLabel(host.tree, 'language-audio-de')).toBeNull();

    press(findRow(host.tree, 'Audio language'));
    rerender();
    expect(findLabel(host.tree, 'language-audio-de')).not.toBeNull();
    // The current value carries the check glyph.
    expect(JSON.stringify(findLabel(host.tree, 'language-audio-en')!.props.children)).toContain(
      '✓'
    );
  });

  it('write door: audio press = optimistic mirror + single-key PUT, never the sibling key', async () => {
    const { host, render, rerender } = mount();
    render();
    press(findRow(host.tree, 'Audio language'));
    rerender();

    press(findLabel(host.tree, 'language-audio-de'));
    expect(settings().setDefaultAudioLanguage).toHaveBeenCalledWith('de');
    expect(settings().setDefaultSubtitleLanguage).not.toHaveBeenCalled();
    expect(api().updateSettings).toHaveBeenCalledTimes(1);
    expect(api().updateSettings).toHaveBeenCalledWith({
      preferred_audio_language: 'de',
    });

    // Store-commit simulation (same law as the quality legs): sheet closes,
    // the row reads the new curated label.
    settings().defaultAudioLanguage = 'de';
    rerender();
    expect(findLabel(host.tree, 'language-audio-de')).toBeNull();
    expect(JSON.stringify(findRow(host.tree, 'Audio language')!.props.children)).toContain(
      'Deutsch'
    );
  });

  it('write door: subtitle press puts ONLY the subtitle key', async () => {
    const { host, render, rerender } = mount();
    render();
    press(findRow(host.tree, 'Subtitle language'));
    rerender();

    press(findLabel(host.tree, 'language-subtitle-fr'));
    expect(api().updateSettings).toHaveBeenCalledWith({
      preferred_subtitle_language: 'fr',
    });
    expect(settings().setDefaultSubtitleLanguage).toHaveBeenCalledWith('fr');
    expect(settings().setDefaultAudioLanguage).not.toHaveBeenCalled();
  });

  it('re-selecting the current value is a no-op (no write to the server)', async () => {
    const { host, render, rerender } = mount();
    render();
    press(findRow(host.tree, 'Audio language'));
    rerender();

    press(findLabel(host.tree, 'language-audio-en'));
    expect(api().updateSettings).not.toHaveBeenCalled();
    expect(settings().setDefaultAudioLanguage).not.toHaveBeenCalled();
  });

  it('a rejected push REVERTS the mirror and Alerts (the UI never lies)', async () => {
    api().updateSettings.mockRejectedValueOnce(new Error('nope'));
    const { host, render, rerender } = mount();
    render();
    press(findRow(host.tree, 'Audio language'));
    rerender();

    press(findLabel(host.tree, 'language-audio-de'));
    await flush();

    // Two mirror writes: optimistic 'de', then revert to the previous 'en'.
    expect(settings().setDefaultAudioLanguage).toHaveBeenNthCalledWith(1, 'de');
    expect(settings().setDefaultAudioLanguage).toHaveBeenNthCalledWith(2, 'en');
    const alert = lastAlert();
    expect(alert.title).toBe('Settings failed');
    expect(alert.message).toBe('nope');
  });

  // S-mui-033 (finding mobile-ui-043): the revert is GUARDED by a per-key
  // write stamp. B (de) rejects AFTER C (fr) was accepted: an unguarded
  // revert wrote B's stale predecessor over C's accepted value. The stamp
  // guard skips the stale revert — C stands — while the Alert still fires.
  it('a stale rejection (B) after a newer accepted write (C) leaves C standing', async () => {
    let rejectB: ((err: Error) => void) | null = null;
    api().updateSettings
      .mockImplementationOnce(
        () =>
          new Promise<undefined>((_resolve, reject) => {
            rejectB = reject;
          }),
      )
      .mockImplementationOnce(() => Promise.resolve(undefined));
    const { host, render, rerender } = mount();
    render();
    press(findRow(host.tree, 'Audio language'));
    rerender();

    // B: Deutsch — optimistic mirror, the PUT stays in flight.
    press(findLabel(host.tree, 'language-audio-de'));
    await flush();
    expect(settings().defaultAudioLanguage).toBe('de');

    // C: Français — accepted. (The sheet closes on a press; reopen it.)
    press(findRow(rerender(), 'Audio language'));
    press(findLabel(rerender(), 'language-audio-fr'));
    await flush();
    expect(settings().defaultAudioLanguage).toBe('fr');

    // B's rejection lands AFTER C succeeded.
    (rejectB as unknown as (err: Error) => void)(new Error('nope'));
    await flush();

    // C stands: the guard skipped B's revert — exactly the two optimistic
    // writes happened, no third 'en' write.
    expect(settings().setDefaultAudioLanguage).toHaveBeenCalledTimes(2);
    expect(settings().defaultAudioLanguage).toBe('fr');
    const alert = lastAlert();
    expect(alert.title).toBe('Settings failed');
    expect(alert.message).toBe('nope');
  });
});

// ── P4 — Active Sessions (token-session list + revoke) ─────────────────────
describe('SettingsScreen — Active Sessions sheet (S-mobile-once-36 priority 4)', () => {
  const SESSIONS = [
    {
      id: 's1',
      current: true,
      device_name: 'Pixel 9',
      device_type: 'phone',
      created_at: '2026-11-30',
      last_used_at: '2026-12-01',
    },
    {
      id: 's2',
      current: false,
      device_name: null,
      device_type: 'tv',
      created_at: '2026-11-20',
      last_used_at: null,
    },
  ];

  it('guests: the account row is absent and no fetch is issued', async () => {
    auth().user = null;
    const { render } = mount();
    render();

    expect(findLabel(mountedHost!.tree, 'account-sessions')).toBeNull();
    expect(api().listAuthSessions).not.toHaveBeenCalled();
  });

  it('opening the sheet lists /auth/sessions once', async () => {
    api().listAuthSessions.mockResolvedValue(SESSIONS);
    const { host, render, rerender } = mount();
    render();

    press(findLabel(host.tree, 'account-sessions'));
    await flush();
    const tree = rerender();

    expect(api().listAuthSessions).toHaveBeenCalledTimes(1);
    // Current device: tagged, and NO revoke button (self-logout hazard).
    // The suffix is a SECOND children slot of the label Text, so match the
    // JSON tokens rather than a joined string.
    expect(JSON.stringify(tree)).toContain('Pixel 9');
    expect(JSON.stringify(tree)).toContain('(this device)');
    expect(JSON.stringify(tree)).toContain('"current"');
    expect(findLabel(tree, 'revoke-session-s1')).toBeNull();
    // Foreign device-nameless row falls back to device_type; meta joins the
    // present timestamps only.
    expect(JSON.stringify(tree)).toContain('"tv"');
    expect(JSON.stringify(tree)).toContain(
      'last used 2026-12-01 · started 2026-11-30'
    );
    expect(findLabel(tree, 'revoke-session-s2')).not.toBeNull();
  });

  it('revoke DELETEs the one session then REFETCHES the list', async () => {
    api().listAuthSessions.mockResolvedValue(SESSIONS);
    const { host, render, rerender } = mount();
    render();
    press(findLabel(host.tree, 'account-sessions'));
    await flush();
    const tree = rerender();

    press(findLabel(tree, 'revoke-session-s2'));
    expect(api().revokeAuthSession).toHaveBeenCalledWith('s2');

    api().listAuthSessions.mockResolvedValue([SESSIONS[0]]);
    await flush();
    const after = rerender();
    expect(api().listAuthSessions).toHaveBeenCalledTimes(2);
    expect(findLabel(after, 'revoke-session-s2')).toBeNull();
  });

  it('a rejected list Alerts and leaves the sheet honestly empty', async () => {
    api().listAuthSessions.mockRejectedValueOnce(new Error('offline'));
    const { host, render, rerender } = mount();
    render();
    press(findLabel(host.tree, 'account-sessions'));
    await flush();
    const tree = rerender();

    const alert = lastAlert();
    expect(alert.title).toBe('Sessions failed');
    expect(alert.message).toBe('offline');
    expect(JSON.stringify(tree)).toContain('No sessions found.');
    expect(RNAlert.alert).toHaveBeenCalledTimes(1);
  });

  it('a rejected revoke Alerts and never refetches', async () => {
    api().listAuthSessions.mockResolvedValue(SESSIONS);
    api().revokeAuthSession.mockRejectedValueOnce(new Error('gone'));
    const { host, render, rerender } = mount();
    render();
    press(findLabel(host.tree, 'account-sessions'));
    await flush();
    const tree = rerender();

    press(findLabel(tree, 'revoke-session-s2'));
    await flush();

    const alert = lastAlert();
    expect(alert.title).toBe('Revoke failed');
    expect(alert.message).toBe('gone');
    expect(api().listAuthSessions).toHaveBeenCalledTimes(1);
    expect(findLabel(host.tree, 'revoke-session-s2')).not.toBeNull();
  });

  it('close dismisses the sheet without further calls', async () => {
    api().listAuthSessions.mockResolvedValue(SESSIONS);
    const { host, render, rerender } = mount();
    render();
    press(findLabel(host.tree, 'account-sessions'));
    await flush();
    const tree = rerender();

    press(findLabel(tree, 'sessions-close'));
    const closed = rerender();
    expect(findLabel(closed, 'revoke-session-s2')).toBeNull();
    expect(api().revokeAuthSession).not.toHaveBeenCalled();
  });
});

// ── S-mui-030 (mobile-ui-039) — sign-out awaits get a catch ──────────────
describe('SettingsScreen — sign-out catches (S-mui-030 / mobile-ui-039)', () => {
  const PARTIAL =
    'Signed out on this device, but the server could not be notified.';

  it('a rejecting logout() surfaces the partial-sign-out Alert (no unhandled rejection)', async () => {
    auth().logout.mockRejectedValueOnce(new Error('server down'));
    const { host, render } = mount();
    render();

    press(findRow(host.tree, 'Sign out'));
    pressAlertButton('Sign out', 'Sign out');
    await flush();

    const alert = lastAlert();
    expect(alert.title).toBe('Signed out');
    expect(alert.message).toBe(PARTIAL);
  });

  it('a resolving logout() stays silent (confirmation is the only Alert)', async () => {
    const { host, render } = mount();
    render();

    press(findRow(host.tree, 'Sign out'));
    pressAlertButton('Sign out', 'Sign out');
    await flush();

    expect(RNAlert.alert).toHaveBeenCalledTimes(1);
  });

  it('a rejecting signOutOfHub() surfaces the same sentence', async () => {
    hub().hubUrl = 'https://hub.example';
    hub().session = { displayName: 'tester' };
    hub().signOutOfHub.mockRejectedValueOnce(new Error('hub down'));
    const { host, render } = mount();
    render();

    press(findRow(host.tree, 'Sign out of Hub'));
    pressAlertButton('Sign out of Hub', 'Sign out');
    await flush();

    const alert = lastAlert();
    expect(alert.title).toBe('Signed out');
    expect(alert.message).toBe(PARTIAL);
  });
});

// ── S-mui-030 (mobile-ui-041) — refresh keeps stale rows, blanks only on
//    a confirmed-empty answer (LibraryScreen refreshNotice pattern) ────────
describe('SettingsScreen — a failed session refresh keeps stale rows (S-mui-030 / mobile-ui-041)', () => {
  const ROWS = [
    {
      id: 's2',
      current: false,
      device_name: 'Pixel 9',
      device_type: 'phone',
      created_at: '2026-11-20',
      last_used_at: '2026-12-01',
    },
  ];

  // Opens the sheet with live rows on screen (the precondition the finding
  // calls "previously loaded rows").
  async function openWithRows() {
    api().listAuthSessions.mockResolvedValue(ROWS);
    const { host, render, rerender } = mount();
    render();
    press(findLabel(host.tree, 'account-sessions'));
    await flush();
    return { host, tree: rerender() };
  }

  it('a failed refresh over live rows keeps them behind an inline notice, no Alert', async () => {
    const { host, tree } = await openWithRows();
    // Close + reopen = a refresh attempt while healthy rows are loaded.
    press(findLabel(tree, 'sessions-close'));
    api().listAuthSessions.mockRejectedValueOnce(new Error('offline'));
    press(findLabel(host.rerender(), 'account-sessions'));
    await flush();
    const after = host.rerender();

    expect(JSON.stringify(after)).toContain('Pixel 9'); // stale rows kept
    expect(JSON.stringify(after)).toContain('offline'); // notice carries the reason
    expect(findLabel(after, 'sessions-retry')).not.toBeNull();
    expect(RNAlert.alert).not.toHaveBeenCalled(); // non-blocking: no modal
  });

  it('Retry refetches and clears the notice on a confirmed answer', async () => {
    const { host, tree } = await openWithRows();
    press(findLabel(tree, 'sessions-close'));
    api().listAuthSessions.mockRejectedValueOnce(new Error('offline'));
    press(findLabel(host.rerender(), 'account-sessions'));
    await flush();
    const failed = host.rerender();
    expect(findLabel(failed, 'sessions-retry')).not.toBeNull();

    press(findLabel(failed, 'sessions-retry'));
    await flush();
    const healed = host.rerender();
    expect(JSON.stringify(healed)).toContain('Pixel 9');
    expect(findLabel(healed, 'sessions-retry')).toBeNull();
  });

  it('a CONFIRMED-EMPTY answer blanks the list (only failures keep stale rows)', async () => {
    const { host, tree } = await openWithRows();
    press(findLabel(tree, 'sessions-close'));
    api().listAuthSessions.mockResolvedValueOnce([]);
    press(findLabel(host.rerender(), 'account-sessions'));
    await flush();
    const after = host.rerender();

    expect(JSON.stringify(after)).not.toContain('Pixel 9');
    expect(JSON.stringify(after)).toContain('No sessions found.');
    expect(findLabel(after, 'sessions-retry')).toBeNull();
  });

  it('a first-load failure (no rows yet) keeps the blocking Alert arm', async () => {
    // The notice pattern mirrors LibraryScreen: it covers REFRESHES over
    // live data; a sheet that never loaded anything stays 'Sessions failed'.
    api().listAuthSessions.mockRejectedValueOnce(new Error('offline'));
    const { host, render, rerender } = mount();
    render();
    press(findLabel(host.tree, 'account-sessions'));
    await flush();
    const tree = rerender();

    const alert = lastAlert();
    expect(alert.title).toBe('Sessions failed');
    expect(alert.message).toBe('offline');
    expect(findLabel(tree, 'sessions-retry')).toBeNull();
  });
});
