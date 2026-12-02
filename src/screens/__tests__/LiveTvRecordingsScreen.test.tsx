/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/LiveTvRecordingsScreen.test.tsx
//
// S-ui-30 (phlix-mobile-ui-042): the DVR screen had ZERO mount coverage.
// These tests pin the mount composite refresh, the admin/notConfigured gates,
// the recording STATUS MAP (pending→Scheduled / recording→Recording /
// completed→Completed / failed→Failed), the data-driven SectionList rails +
// empty hints, the series-rules footer, the delete-alert flow, and the
// schedule-from-guide modal (upcoming filter + LIVE badge + create payload).
// The screen itself is behavior-UNTOUCHED by this step — this file only adds
// the missing conviction.

import { Alert as RNAlert, Modal, SectionList, TouchableOpacity } from 'react-native';
import type { Program, Recording, SeriesRule } from '../../types/livetv';

// ── controlled hook host (renderer-less pattern; see PlayerScreen.test.tsx) ─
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
    useCallback: (fn: unknown) => fn,
    useMemo: (fn: () => unknown) => fn(),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

// ── inert collaborator mocks ────────────────────────────────────────────────
jest.mock('../../stores/useLiveTvStore', () => {
  const state = {
    recordings: [] as unknown[],
    upcoming: [] as unknown[],
    seriesRules: [] as unknown[],
    recordingsLoading: false,
    recordingsError: null as string | null,
    notConfigured: false,
    guide: [] as unknown[],
    loadRecordings: jest.fn(async () => undefined),
    loadUpcoming: jest.fn(async () => undefined),
    loadSeriesRules: jest.fn(async () => undefined),
    loadGuide: jest.fn(async () => undefined),
    createRecording: jest.fn(async () => undefined),
    deleteRecording: jest.fn(async () => undefined),
  };
  return { __state: state, useLiveTvStore: (sel: (s: unknown) => unknown) => sel(state) };
});

jest.mock('../../stores/useAuthStore', () => {
  const state = { user: { is_admin: true } };
  return { __state: state, useAuthStore: (sel: (s: unknown) => unknown) => sel(state) };
});

jest.mock('../../utils/useFocusRefetch', () => ({
  useFocusRefetch: jest.fn(),
}));

jest.mock('../../components/layout', () => ({
  SafeContainer: 'SafeContainer',
}));

jest.mock('../../components/ui', () => ({
  LoadingSpinner: 'LoadingSpinner',
  ErrorView: 'ErrorView',
  EmptyState: 'EmptyState',
}));

jest.mock('../../components/ui/CloseGlyph', () => ({
  __esModule: true,
  default: 'CloseGlyph',
}));

// Import AFTER the mocks are registered (jest hoists the mock calls).
import LiveTvRecordingsScreen from '../LiveTvRecordingsScreen';

type MockState = {
  recordings: Recording[];
  upcoming: Recording[];
  seriesRules: SeriesRule[];
  recordingsLoading: boolean;
  recordingsError: string | null;
  notConfigured: boolean;
  guide: Program[];
  loadRecordings: jest.Mock;
  loadUpcoming: jest.Mock;
  loadSeriesRules: jest.Mock;
  loadGuide: jest.Mock;
  createRecording: jest.Mock;
  deleteRecording: jest.Mock;
};
const store = (jest.requireMock('../../stores/useLiveTvStore') as any).__state as MockState;
const auth = (jest.requireMock('../../stores/useAuthStore') as any).__state as {
  user: { is_admin: boolean };
};

// ── tree helpers ────────────────────────────────────────────────────────────
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findEl(node: unknown, pred: (el: El) => boolean): El | null {
  if (Array.isArray(node)) {
    for (const c of node) {
      const hit = findEl(c, pred);
      if (hit) return hit;
    }
    return null;
  }
  if (!isEl(node)) return null;
  if (pred(node)) return node;
  return findEl(node.props.children, pred);
}

const textOf = (node: unknown): string => {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isEl(node)) return textOf(node.props.children);
  return '';
};

// Microtask drain only — fake timers are active, so setImmediate is faked and
// must NOT be the flush primitive here.
const flush = async (): Promise<void> => {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
  }
};

// ── fixtures (UNIX-seconds wire truth; T0 is a fixed instant) ──────────────
const T0 = 1_767_000_000_000;
const T0S = Math.floor(T0 / 1000);

const R_PENDING: Recording = {
  id: 'r-p',
  channel_id: 'ch-1',
  title: 'Up Show',
  start_time: T0S + 600,
  end_time: T0S + 1200,
  status: 'pending',
};
const R_RECORDING: Recording = {
  id: 'r-r',
  channel_id: 'ch-1',
  title: 'Recording Show',
  start_time: T0S - 600,
  end_time: T0S + 600,
  status: 'recording',
};
const R_COMPLETED: Recording = {
  id: 'r-c',
  channel_id: 'ch-1',
  title: 'Done Show',
  start_time: T0S - 7200,
  end_time: T0S - 3600,
  status: 'completed',
};
const R_FAILED: Recording = {
  id: 'r-f',
  channel_id: 'ch-2',
  title: 'Broken Show',
  start_time: T0S - 3600,
  end_time: T0S - 3000,
  status: 'failed',
};

const P_LIVE: Program = {
  id: 'p-live',
  channel_id: 'ch-1',
  title: 'Live Now',
  start_time: T0S - 60,
  end_time: T0S + 30,
};
const P_FUTURE: Program = {
  id: 'p-fut',
  channel_id: 'ch-1',
  title: 'Next Up',
  start_time: T0S + 120,
  end_time: T0S + 300,
};
const P_PAST: Program = {
  id: 'p-past',
  channel_id: 'ch-1',
  title: 'Done Deal',
  start_time: T0S - 7200,
  end_time: T0S - 3600,
};

const RULES: SeriesRule[] = [
  { id: 'sr-1', title: 'Rule One', enabled: true },
  { id: 'sr-2', title: 'Rule Two', enabled: false },
];

function renderScreen(): HookHost {
  const host = new HookHost();
  mountedHost = host;
  host.render(() => (LiveTvRecordingsScreen as unknown as () => unknown)());
  return host;
}

const sectionList = (host: HookHost): El => {
  const list = findEl(host.tree, (el) => el.type === SectionList);
  expect(list).not.toBeNull();
  return list!;
};

const sectionsOf = (host: HookHost): Array<{ title: string; data: Recording[]; emptyHint: string }> =>
  sectionList(host).props.sections as Array<{
    title: string;
    data: Recording[];
    emptyHint: string;
  }>;

const renderRecordingRow = (host: HookHost, item: Recording): unknown =>
  (sectionList(host).props.renderItem as (args: { item: Recording }) => unknown)({ item });

// ── suite ───────────────────────────────────────────────────────────────────
let alertSpy: jest.SpyInstance;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(T0));
  store.recordings = [R_RECORDING, R_COMPLETED, R_FAILED];
  store.upcoming = [R_PENDING];
  store.seriesRules = RULES;
  store.recordingsLoading = false;
  store.recordingsError = null;
  store.notConfigured = false;
  store.guide = [P_LIVE, P_FUTURE, P_PAST];
  for (const fn of [
    store.loadRecordings,
    store.loadUpcoming,
    store.loadSeriesRules,
    store.loadGuide,
    store.createRecording,
    store.deleteRecording,
  ]) {
    fn.mockClear();
  }
  auth.user.is_admin = true;
  alertSpy = jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
});

afterEach(() => {
  if (mountedHost) {
    mountedHost.unmount();
    mountedHost = null;
  }
  alertSpy.mockRestore();
  jest.useRealTimers();
});

describe('LiveTvRecordingsScreen mount + gates', () => {
  it('mount runs the composite refresh once (recordings + upcoming + rules)', () => {
    renderScreen();
    expect(store.loadRecordings).toHaveBeenCalledTimes(1);
    expect(store.loadUpcoming).toHaveBeenCalledTimes(1);
    expect(store.loadSeriesRules).toHaveBeenCalledTimes(1);
    expect(store.loadGuide).not.toHaveBeenCalled();
  });

  it('non-admins get the admin-gate EmptyState', () => {
    auth.user.is_admin = false;
    const host = renderScreen();
    const gate = findEl(host.tree, (el) => el.type === 'EmptyState');
    expect(gate!.props.title).toBe('Admin access required');
    expect(store.loadRecordings).not.toHaveBeenCalled();
  });

  it('notConfigured servers get the setup EmptyState', () => {
    store.notConfigured = true;
    const host = renderScreen();
    const gate = findEl(host.tree, (el) => el.type === 'EmptyState');
    expect(gate!.props.title).toBe('Live TV is not set up');
  });

  it('spinner while first load; ErrorView carries the store message', () => {
    store.recordingsLoading = true;
    store.recordings = [];
    store.upcoming = [];
    expect(
      findEl(renderScreen().tree, (el) => el.type === 'LoadingSpinner')
    ).not.toBeNull();

    store.recordingsLoading = false;
    store.recordingsError = 'DVR backend down';
    const host = renderScreen();
    const err = findEl(host.tree, (el) => el.type === 'ErrorView');
    expect(err!.props.message).toBe('DVR backend down');
  });
});

describe('rails + status map (phlix-mobile-ui-042)', () => {
  it('two sections with the store rails as data', () => {
    const host = renderScreen();
    const sections = sectionsOf(host);
    expect(sections.map((s) => s.title)).toEqual(['Upcoming', 'All recordings']);
    expect(sections[0].data).toBe(store.upcoming);
    expect(sections[1].data).toBe(store.recordings);
    const header = (index: number): string =>
      textOf(
        (
          sectionList(host).props.renderSectionHeader as (args: {
            section: unknown;
          }) => unknown
        )({ section: sections[index] })
      );
    expect(header(0)).toBe('Upcoming');
    expect(header(1)).toBe('All recordings');
  });

  it('every status renders its human label with the time meta', () => {
    const host = renderScreen();
    const cases: Array<[Recording, string]> = [
      [R_PENDING, 'Scheduled'],
      [R_RECORDING, 'Recording'],
      [R_COMPLETED, 'Completed'],
      [R_FAILED, 'Failed'],
    ];
    for (const [recording, label] of cases) {
      const text = textOf(renderRecordingRow(host, recording));
      expect(text).toContain(recording.title);
      expect(text).toContain(`${label} ·`);
    }
  });

  it('empty sections fall back to their data-driven hints', () => {
    const host = renderScreen();
    const footer = sectionList(host).props.renderSectionFooter as (args: {
      section: unknown;
    }) => unknown;
    const sections = sectionsOf(host);
    expect(
      textOf(footer({ section: { ...sections[0], data: [] } }))
    ).toContain('No upcoming recordings.');
    expect(
      textOf(footer({ section: { ...sections[1], data: [] } }))
    ).toContain('No recordings yet.');
    expect(footer({ section: sections[1] })).toBeNull();
  });

  it('series rules ride the footer with Active/Disabled states', () => {
    const host = renderScreen();
    const footerText = textOf(sectionList(host).props.ListFooterComponent);
    expect(footerText).toContain('Series rules');
    expect(footerText).toContain('Rule One');
    expect(footerText).toContain('Active');
    expect(footerText).toContain('Rule Two');
    expect(footerText).toContain('Disabled');

    store.seriesRules = [];
    expect(textOf(sectionList(renderScreen()).props.ListFooterComponent)).toContain(
      'No series rules.'
    );
  });
});

describe('delete flow', () => {
  it('Delete asks for confirmation, then removes through the store', () => {
    const host = renderScreen();
    const card = renderRecordingRow(host, R_COMPLETED);
    const deleteButton = findEl(
      card,
      (el) => el.type === TouchableOpacity && textOf(el) === 'Delete'
    );
    expect(deleteButton).not.toBeNull();
    (deleteButton!.props.onPress as () => void)();

    const call = alertSpy.mock.calls.find((c) => c[0] === 'Delete recording');
    expect(call).toBeDefined();
    expect(String(call![1])).toContain('Done Show');
    const arms = call![2] as Array<{ text: string; style?: string; onPress?: () => void }>;
    const destructive = arms.find((arm) => arm.style === 'destructive')!;
    destructive.onPress!();
    expect(store.deleteRecording).toHaveBeenCalledWith('r-c');
  });
});

describe('schedule-from-guide modal', () => {
  it('+ Schedule pulls the guide and opens the modal', () => {
    const host = renderScreen();
    const open = findEl(
      sectionList(host).props.ListHeaderComponent,
      (el) => el.type === TouchableOpacity && textOf(el) === '+ Schedule'
    );
    expect(open).not.toBeNull();
    (open!.props.onPress as () => void)();
    expect(store.loadGuide).toHaveBeenCalledTimes(1);

    const modal = findEl(host.rerender(), (el) => el.type === Modal);
    expect(modal!.props.visible).toBe(true);
    const modalText = textOf(modal);
    expect(modalText).toContain('Schedule a recording');
    // Upcoming-only filter: the finished program never appears...
    expect(modalText).not.toContain('Done Deal');
    // ...the live one is badged, the future one is plain.
    expect(modalText).toContain('Live Now · LIVE');
    expect(modalText).toContain('Next Up');
    expect(modalText).not.toContain('Next Up · LIVE');
  });

  it('picking a program creates the recording and closes the modal', async () => {
    const host = renderScreen();
    (
      findEl(
        sectionList(host).props.ListHeaderComponent,
        (el) => el.type === TouchableOpacity && textOf(el) === '+ Schedule'
      )!.props.onPress as () => void
    )();
    host.rerender();
    const pick = findEl(
      host.tree,
      (el) => el.type === TouchableOpacity && textOf(el).startsWith('Next Up')
    );
    expect(pick).not.toBeNull();
    await (pick!.props.onPress as () => Promise<void>)();
    await flush();

    expect(store.createRecording).toHaveBeenCalledWith({
      channel_id: 'ch-1',
      title: 'Next Up',
      start_time: T0S + 120,
      end_time: T0S + 300,
      program_id: 'p-fut',
    });
    expect(alertSpy).toHaveBeenCalledWith('Scheduled', '“Next Up” will be recorded.');
    expect((findEl(host.rerender(), (el) => el.type === Modal)!.props.visible as boolean)).toBe(
      false
    );
  });

  it('an empty guide shows the honest modal hint', () => {
    store.guide = [];
    const host = renderScreen();
    (
      findEl(
        sectionList(host).props.ListHeaderComponent,
        (el) => el.type === TouchableOpacity && textOf(el) === '+ Schedule'
      )!.props.onPress as () => void
    )();
    const modal = findEl(host.rerender(), (el) => el.type === Modal);
    expect(textOf(modal)).toContain('No upcoming programs in the guide.');
  });
});