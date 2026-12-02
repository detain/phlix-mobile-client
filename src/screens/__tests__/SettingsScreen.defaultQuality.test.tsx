/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/SettingsScreen.defaultQuality.test.tsx
//
// S-mobile-once-57 (review phlix-mobile-once-058): the persisted
// `defaultQuality` store field was only reachable from inside a playback
// session; the Playback card now carries a "Default video quality" row whose
// sheet reads AND writes it. These tests drive the REAL SettingsScreen through
// the repo's per-file hook host (no react-test-renderer exists — see
// PlayerScreen.test.tsx's header for the law) and pin:
//   READ  — the row label reflects the persisted value (unknown rungs display
//           as Auto, matching what seedQualitySelection will actually do);
//   WRITE — pressing an option calls the store's setDefaultQuality with the
//           exact ladder value and closes the sheet;
//   no side doors — Cancel persists nothing.
// The seeding leg of the acceptance criteria (PlayerScreen honoring a pre-set
// defaultQuality) is pinned by the existing PlayerScreen.test.tsx
// 'applies the persisted defaultQuality on the transcode ladder (READ+APPLY)'
// + quality.test.ts; those suites run in this lane's gate.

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
  };
  const hook = Object.assign((sel: (s: unknown) => unknown) => sel(state), {
    getState: () => state,
  });
  return { __state: state, useSettingsStore: hook };
});

jest.mock('../../stores/useAuthStore', () => {
  const state = {
    // Non-admin: the Live-TV admin effect early-returns (getServerSettings
    // stays uncalled); the rows this suite pins render for every account.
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

const findQualityOption = (tree: unknown, value: string): El | null =>
  findEl(tree, (el) => el.props.accessibilityLabel === `quality-option-${value}`);

const findQualityCancel = (tree: unknown): El | null =>
  findEl(tree, (el) => el.props.accessibilityLabel === 'quality-cancel');

const press = (el: El | null): void => {
  if (!el) throw new Error('press target missing from tree');
  (el.props.onPress as () => void)();
};

// ── fixtures / helpers ──────────────────────────────────────────────────────
interface SettingsState {
  defaultQuality: string;
  setDefaultQuality: jest.Mock;
}
const settings = (): SettingsState =>
  (jest.requireMock('../../stores/useSettingsStore') as any)
    .__state as SettingsState;

function mount() {
  const host = new HookHost();
  mountedHost = host;
  const render = () =>
    host.render(() => (SettingsScreen as unknown as () => unknown)());
  return { host, render, rerender: () => host.rerender() };
}

describe('SettingsScreen — Default video quality row (S-mobile-once-57)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    settings().defaultQuality = 'auto';
  });

  afterEach(() => {
    if (mountedHost) {
      mountedHost.unmount();
      mountedHost = null;
    }
  });

  it('reads: the Playback row displays the persisted rung label', () => {
    settings().defaultQuality = '720p';
    const { host, render } = mount();
    render();
    const row = findRow(host.tree, 'Default video quality');
    expect(row).not.toBeNull();
    expect(JSON.stringify(row!.props.children)).toContain('720p (HD)');
  });

  it('reads: the sentinel displays Auto', () => {
    settings().defaultQuality = 'auto';
    const { host, render } = mount();
    render();
    const row = findRow(host.tree, 'Default video quality');
    expect(JSON.stringify(row!.props.children)).toContain('"Auto"');
  });

  it('reads: an unrecognized stored rung displays Auto (the seeding fallback)', () => {
    settings().defaultQuality = '1440p';
    const { host, render } = mount();
    render();
    const row = findRow(host.tree, 'Default video quality');
    expect(JSON.stringify(row!.props.children)).toContain('"Auto"');
  });

  it('opens: pressing the row presents all five ladder options, current one checked', () => {
    const { host, render, rerender } = mount();
    render();
    // Sheet closed: the guarded children keep options OUT of the tree.
    expect(findQualityOption(host.tree, '720p')).toBeNull();
    press(findRow(host.tree, 'Default video quality'));
    rerender();
    for (const v of ['auto', '2160p', '1080p', '720p', '480p']) {
      expect(findQualityOption(host.tree, v)).not.toBeNull();
    }
    // defaultQuality is 'auto' → the Auto row carries the checkmark glyph.
    expect(JSON.stringify(findQualityOption(host.tree, 'auto')!.props.children)).toContain('✓');
  });

  it('writes: selecting 480p calls setDefaultQuality with the ladder value and closes', () => {
    const { host, render, rerender } = mount();
    render();
    press(findRow(host.tree, 'Default video quality'));
    rerender();
    press(findQualityOption(host.tree, '480p'));
    expect(settings().setDefaultQuality).toHaveBeenCalledWith('480p');
    // Simulate the store commit the real setter performs, then observe the
    // closed sheet + the updated row label.
    settings().defaultQuality = '480p';
    rerender();
    expect(findQualityOption(host.tree, '480p')).toBeNull();
    const row = findRow(host.tree, 'Default video quality');
    expect(JSON.stringify(row!.props.children)).toContain('480p (SD)');
  });

  it('writes: Cancel closes the sheet without persisting anything', () => {
    const { host, render, rerender } = mount();
    render();
    press(findRow(host.tree, 'Default video quality'));
    rerender();
    press(findQualityCancel(host.tree));
    expect(settings().setDefaultQuality).not.toHaveBeenCalled();
    rerender();
    expect(findQualityOption(host.tree, '2160p')).toBeNull();
  });
});
