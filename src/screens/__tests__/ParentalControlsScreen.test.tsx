/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/ParentalControlsScreen.test.tsx
//
// S-ui-10 (review phlix-mobile-ui-010 High): the ParentalControls screen —
// schedules CRUD, blocked-tag CRUD, stream-limit editing, the S-ui-06
// profile-switch draft reset, the ui-019 silent-fail alert arms and the
// ui-020 time-field validation gate — carried zero component tests. Harness
// law: no react-test-renderer / RNTL in this repo (PlayerScreen.test.tsx
// header); the suite drives the real screen through the per-file HookHost
// (SettingsScreen.test.tsx vocabulary: prop-shape predicates, no component
// type names). Unlike that host, useCallback/useMemo here are DEPS-CACHED
// slot mocks — this screen threads useCallback-produced loaders into effect
// deps and re-runs them on profile switch, so callback identity stability is
// part of the behavior under test, not harness noise.

// ── Module mocks (factories hoisted above imports) ──────────────────────────

jest.mock('../../api', () => ({
  parentalControlsManager: {
    getSchedules: jest.fn(),
    createSchedule: jest.fn(),
    updateSchedule: jest.fn(),
    deleteSchedule: jest.fn(),
    getTags: jest.fn(),
    addTag: jest.fn(),
    removeTag: jest.fn(),
    getStreamLimit: jest.fn(),
    updateStreamLimit: jest.fn(),
  },
}));

jest.mock('../../api/client', () => ({
  apiErrorMessage: jest.fn((err: unknown, fallback: string) =>
    err instanceof Error ? err.message : fallback,
  ),
}));

jest.mock('../../stores/useProfileStore', () => {
  const state = { activeProfileId: 'p1' as string | null };
  const hook = Object.assign(
    (selector: (s: typeof state) => unknown) => selector(state),
    { getState: () => state },
  );
  return { __state: state, useProfileStore: hook };
});

// Import-time isolation for layout collaborators (their bodies never run in
// an unrendered element tree, but their module imports pull native context).
jest.mock('../../components/layout', () => ({
  SafeContainer: ({ children }: { children?: unknown }) => children ?? null,
}));
jest.mock('../../components/ui/ModalSheet', () => ({
  __esModule: true,
  default: ({ children }: { children?: unknown }) => children ?? null,
}));

// Hoist-safe binding (SettingsScreen.test.tsx precedent): the react hook mocks
// route through this slot; boot() arms it, afterEach clears it.
const mockHost: { current: HookHost | null } = { current: null };

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) =>
      mockHost.current ? mockHost.current.useState(init) : actual.useState(init),
    useRef: (init: unknown) =>
      mockHost.current ? mockHost.current.useRef(init) : actual.useRef(init),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
      if (!mockHost.current) return actual.useEffect(fn, deps);
      mockHost.current.useEffect(fn, deps);
    },
    useCallback: (fn: unknown, deps?: unknown[]) =>
      mockHost.current
        ? mockHost.current.useCallback(fn, deps)
        : actual.useCallback(fn as any, deps),
    useMemo: (fact: () => unknown, deps?: unknown[]) =>
      mockHost.current
        ? mockHost.current.useMemo(fact, deps)
        : actual.useMemo(fact, deps),
  };
});

import { Alert } from 'react-native';

import { parentalControlsManager } from '../../api';
import ParentalControlsScreen from '../ParentalControlsScreen';

const profileStore = (): { activeProfileId: string | null } =>
  (jest.requireMock('../../stores/useProfileStore') as any).__state;

const manager = parentalControlsManager as unknown as Record<string, jest.Mock>;

// ── Controlled hook host (deps-cached useCallback/useMemo — see header) ────

type StateSlot = { value: unknown };
type RefSlot = { ref: { current: unknown } };
type EffectSlot = { deps: unknown[] | undefined; fn: () => void | (() => void) };
type CallbackSlot = { fn: unknown; deps: unknown[] | undefined };
type MemoSlot = { value: unknown; deps: unknown[] | undefined };
type Slot = StateSlot | RefSlot | EffectSlot | CallbackSlot | MemoSlot;

function depsEqual(
  a: unknown[] | undefined,
  b: unknown[] | undefined,
): boolean {
  if (a === undefined || b === undefined) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

class HookHost {
  private slots: Slot[] = [];
  private cursor = 0;
  private pending: number[] = [];
  private renderFn: (() => unknown) | null = null;
  tree: unknown = null;

  useState(init: unknown): [unknown, (v: unknown) => void] {
    const i = this.cursor++;
    if (this.slots[i] === undefined) {
      this.slots[i] = {
        value: typeof init === 'function' ? (init as () => unknown)() : init,
      };
    }
    const slot = this.slots[i] as StateSlot;
    const set = (v: unknown) => {
      slot.value =
        typeof v === 'function' ? (v as (p: unknown) => unknown)(slot.value) : v;
    };
    return [slot.value, set];
  }

  useRef<T>(init: T): { current: T } {
    const i = this.cursor++;
    if (this.slots[i] === undefined) this.slots[i] = { ref: { current: init } };
    return (this.slots[i] as RefSlot).ref as { current: T };
  }

  useEffect(fn: () => void | (() => void), deps?: unknown[]): void {
    const i = this.cursor++;
    if (this.slots[i] === undefined) {
      this.slots[i] = { deps, fn };
      this.pending.push(i);
      return;
    }
    const slot = this.slots[i] as EffectSlot;
    if (!depsEqual(slot.deps, deps)) {
      slot.deps = deps;
      slot.fn = fn;
      this.pending.push(i);
    }
  }

  useCallback(fn: unknown, deps?: unknown[]): unknown {
    const i = this.cursor++;
    if (this.slots[i] === undefined) {
      this.slots[i] = { fn, deps };
      return fn;
    }
    const slot = this.slots[i] as CallbackSlot;
    if (!depsEqual(slot.deps, deps)) {
      slot.fn = fn;
      slot.deps = deps;
    }
    return slot.fn;
  }

  useMemo(fact: () => unknown, deps?: unknown[]): unknown {
    const i = this.cursor++;
    if (this.slots[i] === undefined) {
      const slot: MemoSlot = { value: fact(), deps };
      this.slots[i] = slot;
      return slot.value;
    }
    const slot = this.slots[i] as MemoSlot;
    if (!depsEqual(slot.deps, deps)) {
      slot.value = fact();
      slot.deps = deps;
    }
    return slot.value;
  }

  private flushEffects(): void {
    while (this.pending.length) {
      const idx = this.pending.shift()!;
      const slot = this.slots[idx] as EffectSlot;
      slot.fn();
    }
  }

  render(node: () => unknown): unknown {
    this.renderFn = node;
    return this.commit();
  }

  rerender(): unknown {
    return this.commit();
  }

  private commit(): unknown {
    this.cursor = 0;
    this.tree = this.renderFn ? this.renderFn() : null;
    this.flushEffects();
    return this.tree;
  }

  unmount(): void {
    this.renderFn = null;
  }
}

// ── Tree helpers (SettingsScreen.test.tsx vocabulary: props, not type names) ─

type El = { type: unknown; props: Record<string, any> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findAll(node: unknown, pred: (el: El) => boolean): El[] {
  if (Array.isArray(node)) {
    return node.flatMap((child) => findAll(child, pred));
  }
  if (!isEl(node)) return [];
  const here = pred(node) ? [node] : [];
  return [...here, ...findAll(node.props.children, pred)];
}

function findEl(node: unknown, pred: (el: El) => boolean): El | null {
  return findAll(node, pred)[0] ?? null;
}

const textOf = (node: unknown): string => {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isEl(node)) return textOf(node.props.children);
  return '';
};

const hasDirectLabel = (el: El, label: string): boolean => {
  const kids = Array.isArray(el.props.children)
    ? el.props.children
    : [el.props.children];
  return kids.some(
    (k) => isEl(k) && (typeof k.props.children === 'string' ? k.props.children : textOf(k)) === label,
  );
};

const isLeafCarrier = (c: unknown): boolean =>
  typeof c === 'string' || typeof c === 'number';

function textNodeIncludes(tree: unknown, needle: string): boolean {
  return findAll(tree, (el) => {
    const c = el.props.children;
    if (isLeafCarrier(c)) return String(c).includes(needle);
    if (Array.isArray(c) && c.every(isLeafCarrier)) return c.map(String).join('').includes(needle);
    return false;
  }).length > 0;
}

function textNodeEquals(tree: unknown, exact: string): boolean {
  return findAll(tree, (el) => {
    const c = el.props.children;
    if (isLeafCarrier(c)) return String(c) === exact;
    if (Array.isArray(c) && c.every(isLeafCarrier)) return c.map(String).join('') === exact;
    return false;
  }).length > 0;
}

function findButton(tree: unknown, label: string): El {
  const el = findEl(
    tree,
    (n) => typeof n.props.onPress === 'function' && hasDirectLabel(n, label),
  );
  if (!el) throw new Error(`button "${label}" missing from ParentalControls tree`);
  return el;
}

function findAllButtons(tree: unknown, label: string): El[] {
  return findAll(
    tree,
    (n) => typeof n.props.onPress === 'function' && hasDirectLabel(n, label),
  );
}

const press = (el: El): void => {
  el.props.onPress();
};

function findField(tree: unknown, placeholder: string): El {
  const el = findEl(tree, (n) => n.props.placeholder === placeholder);
  if (!el) throw new Error(`field "${placeholder}" missing from tree`);
  return el;
}

function findFields(tree: unknown, placeholder: string): El[] {
  return findAll(tree, (n) => n.props.placeholder === placeholder);
}

const typeInto = (field: El, value: string): void => {
  field.props.onChangeText(value);
};

/** The schedule form Modal: visible + onRequestClose contract, identified by
 *  its own name field (children always in the element tree — unguarded). */
function scheduleModal(tree: unknown): El | null {
  return findEl(
    tree,
    (n) =>
      typeof n.props.visible === 'boolean' &&
      typeof n.props.onRequestClose === 'function' &&
      !!findEl(n.props.children, (c) => c.props.placeholder === 'Schedule name'),
  );
}

const modalVisible = (tree: unknown): boolean => {
  const m = scheduleModal(tree);
  return m ? m.props.visible : false;
};

const modalTitle = (tree: unknown): string | null => {
  const m = scheduleModal(tree);
  if (!m) return null;
  const heading = findEl(
    m.props.children,
    (el) =>
      textOf(el.props.children) === 'New Schedule' ||
      textOf(el.props.children) === 'Edit Schedule',
  );
  return heading ? textOf(heading.props.children) : null;
};

/** The schedule sheet's single Switch (label-bearing on current master). */
function activeSwitch(tree: unknown): El {
  const m = scheduleModal(tree);
  const sw = m
    ? findEl(
        m.props.children,
        (n) => typeof n.props.onValueChange === 'function',
      )
    : null;
  if (!sw) throw new Error('Active switch missing from schedule sheet');
  return sw;
}

// ── Fixtures ────────────────────────────────────────────────────────────────

const SCHEDULE = {
  id: 7,
  profileId: 'p1',
  name: 'Weekday window',
  start_time: '08:00:00',
  end_time: '22:00:00',
  days_of_week: ['mon', 'tue', 'wed', 'thu', 'fri'],
  is_active: true,
};

const SCHEDULE_2 = {
  ...SCHEDULE,
  id: 8,
  name: 'Weekend window',
  days_of_week: ['sat', 'sun'],
};

const TAGS = [
  { id: 11, profileId: 'p1', tag: 'gore', tag_type: 'blocked' },
  { id: 12, profileId: 'p1', tag: 'kids-ok', tag_type: 'allowed' },
];

const LIMIT = {
  profile_id: 'p1',
  max_concurrent_streams: 2,
  max_total_bandwidth_kbps: 5000,
};

let alertSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  alertSpy = jest.spyOn(Alert, 'alert');
  profileStore().activeProfileId = 'p1';
  manager.getSchedules.mockResolvedValue([SCHEDULE, SCHEDULE_2]);
  manager.getTags.mockResolvedValue(TAGS);
  manager.getStreamLimit.mockResolvedValue(LIMIT);
  manager.createSchedule.mockResolvedValue(SCHEDULE);
  manager.updateSchedule.mockResolvedValue(SCHEDULE);
  manager.deleteSchedule.mockResolvedValue(undefined);
  manager.addTag.mockResolvedValue(TAGS[0]);
  manager.removeTag.mockResolvedValue(undefined);
  manager.updateStreamLimit.mockResolvedValue(LIMIT);
});

afterEach(() => {
  if (mockHost.current) mockHost.current.unmount();
  mockHost.current = null;
  alertSpy.mockRestore();
});

function flush(): Promise<void> {
  return new Promise<void>((resolve) => {
    setImmediate(() => setImmediate(() => setImmediate(() => resolve())));
  });
}

async function boot(): Promise<HookHost> {
  const h = new HookHost();
  mockHost.current = h;
  h.render(() => (ParentalControlsScreen as any)());
  await flush();
  h.rerender();
  return h;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe('ParentalControlsScreen', () => {
  it('loads schedules, tags and the stream limit for the active profile on mount', async () => {
    const t = await boot();
    expect(manager.getSchedules).toHaveBeenCalledWith('p1');
    expect(manager.getTags).toHaveBeenCalledWith('p1');
    expect(manager.getStreamLimit).toHaveBeenCalledWith('p1');
    expect(textNodeIncludes(t.tree, 'Weekday window')).toBe(true);
    expect(textNodeIncludes(t.tree, 'Weekend window')).toBe(true);
  });

  it('renders the no-profile guard and performs no loads', async () => {
    profileStore().activeProfileId = null;
    const t = await boot();
    expect(textNodeIncludes(t.tree, 'No profile selected')).toBe(true);
    expect(manager.getSchedules).not.toHaveBeenCalled();
    expect(manager.getTags).not.toHaveBeenCalled();
    expect(manager.getStreamLimit).not.toHaveBeenCalled();
  });

  it('surfaces the schedules error arm and repopulates through Retry', async () => {
    manager.getSchedules.mockRejectedValueOnce(new Error('sched down'));
    const t = await boot();
    expect(textNodeIncludes(t.tree, 'sched down')).toBe(true);
    const retry = findButton(t.tree, 'Retry');
    manager.getSchedules.mockResolvedValueOnce([]);
    press(retry);
    await flush();
    t.rerender();
    expect(manager.getSchedules.mock.calls.length).toBe(2);
    expect(textNodeIncludes(t.tree, 'No access schedules configured.')).toBe(true);
  });

  // ── Schedules: create/edit/delete ─────────────────────────────────────────

  describe('schedule CRUD', () => {
    async function openAddForm(t: HookHost): Promise<void> {
      press(findButton(t.tree, '+ Add'));
      await flush();
      t.rerender();
    }

    it('opens a pristine new-schedule sheet: empty draft, default times, name hint, Save disabled', async () => {
      const t = await boot();
      await openAddForm(t);
      expect(modalVisible(t.tree)).toBe(true);
      expect(modalTitle(t.tree)).toBe('New Schedule');
      expect(findField(t.tree, 'Schedule name').props.value).toBe('');
      const times = findFields(t.tree, 'HH:MM:SS');
      expect(times[0].props.value).toBe('08:00:00');
      expect(times[1].props.value).toBe('22:00:00');
      expect(textNodeIncludes(t.tree, 'Enter a schedule name.')).toBe(true);
      expect(findButton(t.tree, 'Save').props.disabled).toBe(true);
    });

    it('creates with the canonical snake_case wire shape and reloads', async () => {
      const t = await boot();
      await openAddForm(t);
      typeInto(findField(t.tree, 'Schedule name'), 'Weekend');
      press(findButton(t.tree, 'Sat'));
      activeSwitch(t.tree).props.onValueChange(false);
      t.rerender();
      press(findButton(t.tree, 'Save'));
      await flush();
      expect(manager.createSchedule).toHaveBeenCalledWith('p1', {
        name: 'Weekend',
        start_time: '08:00:00',
        end_time: '22:00:00',
        days_of_week: ['sat'],
        is_active: false,
      });
      expect(manager.updateSchedule).not.toHaveBeenCalled();
      t.rerender();
      expect(modalVisible(t.tree)).toBe(false);
      expect(manager.getSchedules.mock.calls.length).toBe(2);
    });

    it('prefills the row target on Edit and updates by id with the full form', async () => {
      const t = await boot();
      press(findAllButtons(t.tree, 'Edit')[0]);
      await flush();
      t.rerender();
      expect(modalTitle(t.tree)).toBe('Edit Schedule');
      expect(findField(t.tree, 'Schedule name').props.value).toBe('Weekday window');
      typeInto(findField(t.tree, 'Schedule name'), 'Weekday window v2');
      t.rerender();
      press(findButton(t.tree, 'Save'));
      await flush();
      expect(manager.updateSchedule).toHaveBeenCalledWith('p1', {
        id: 7,
        name: 'Weekday window v2',
        start_time: '08:00:00',
        end_time: '22:00:00',
        days_of_week: ['mon', 'tue', 'wed', 'thu', 'fri'],
        is_active: true,
      });
      expect(manager.createSchedule).not.toHaveBeenCalled();
    });

    it('alerts the api message when save fails and keeps the sheet open', async () => {
      const t = await boot();
      await openAddForm(t);
      typeInto(findField(t.tree, 'Schedule name'), 'Broken');
      manager.createSchedule.mockRejectedValueOnce(new Error('server said no'));
      t.rerender();
      press(findButton(t.tree, 'Save'));
      await flush();
      expect(alertSpy).toHaveBeenCalledWith('Save failed', 'server said no');
      t.rerender();
      expect(modalVisible(t.tree)).toBe(true);
      expect(findButton(t.tree, 'Save').props.disabled).toBe(false);
    });

    it('names the target in the delete confirm; Cancel carries no handler and no call', async () => {
      const t = await boot();
      press(findAllButtons(t.tree, 'Delete')[0]);
      expect(alertSpy).toHaveBeenCalledWith(
        'Delete schedule',
        'Delete "Weekday window"? This cannot be undone.',
        expect.any(Array),
      );
      const buttons = alertSpy.mock.calls[alertSpy.mock.calls.length - 1][2] as any[];
      expect(buttons[0].style).toBe('cancel');
      expect(buttons[0].onPress).toBeUndefined();
      await flush();
      expect(manager.deleteSchedule).not.toHaveBeenCalled();
    });

    it('deletes the row id through the destructive arm and reloads', async () => {
      const t = await boot();
      press(findAllButtons(t.tree, 'Delete')[0]);
      const buttons = alertSpy.mock.calls[0][2] as any[];
      await buttons[1].onPress();
      await flush();
      expect(manager.deleteSchedule).toHaveBeenCalledWith('p1', 7);
      expect(manager.getSchedules.mock.calls.length).toBe(2);
    });

    it('alerts when delete fails — the ui-019 silent arm must speak', async () => {
      manager.deleteSchedule.mockRejectedValueOnce(new Error('delete refused'));
      const t = await boot();
      press(findAllButtons(t.tree, 'Delete')[0]);
      const buttons = alertSpy.mock.calls[0][2] as any[];
      await buttons[1].onPress();
      await flush();
      expect(alertSpy).toHaveBeenCalledWith('Delete failed', 'delete refused');
    });
  });

  // ── S-ui-06: profile-switch reset ─────────────────────────────────────────

  describe('profile switch (S-ui-06)', () => {
    it('discards the half-typed draft and closes the sheet on profile change', async () => {
      const t = await boot();
      press(findButton(t.tree, '+ Add'));
      await flush();
      typeInto(findField(t.tree, 'Schedule name'), 'half-typed');
      t.rerender();
      expect(modalVisible(t.tree)).toBe(true);
      expect(findField(t.tree, 'Schedule name').props.value).toBe('half-typed');

      profileStore().activeProfileId = 'p2';
      t.rerender();
      await flush();
      t.rerender();

      expect(modalVisible(t.tree)).toBe(false);
      press(findButton(t.tree, '+ Add'));
      await flush();
      t.rerender();
      expect(modalTitle(t.tree)).toBe('New Schedule');
      expect(findField(t.tree, 'Schedule name').props.value).toBe('');
      expect(textNodeIncludes(t.tree, 'Enter a schedule name.')).toBe(true);
    });

    it('drops an in-progress edit target so the next save cannot stamp the old row', async () => {
      const t = await boot();
      press(findAllButtons(t.tree, 'Edit')[0]);
      await flush();
      t.rerender();
      expect(modalTitle(t.tree)).toBe('Edit Schedule');

      profileStore().activeProfileId = 'p2';
      t.rerender();
      await flush();
      t.rerender();
      expect(modalVisible(t.tree)).toBe(false);

      press(findButton(t.tree, '+ Add'));
      await flush();
      typeInto(findField(t.tree, 'Schedule name'), 'fresh');
      t.rerender();
      press(findButton(t.tree, 'Save'));
      await flush();
      expect(manager.updateSchedule).not.toHaveBeenCalled();
      expect(manager.createSchedule).toHaveBeenCalledWith(
        'p2',
        expect.objectContaining({ name: 'fresh' }),
      );
    });

    it('reloads every resource against the new profile', async () => {
      const t = await boot();
      profileStore().activeProfileId = 'p2';
      t.rerender();
      await flush();
      expect(manager.getSchedules).toHaveBeenLastCalledWith('p2');
      expect(manager.getTags).toHaveBeenLastCalledWith('p2');
      expect(manager.getStreamLimit).toHaveBeenLastCalledWith('p2');
    });
  });

  // ── S-ui-20: time-field validation ────────────────────────────────────────

  describe('time-field validation (S-ui-20)', () => {
    async function openValidNameForm(t: HookHost): Promise<void> {
      press(findButton(t.tree, '+ Add'));
      await flush();
      typeInto(findField(t.tree, 'Schedule name'), 'Valid name');
      t.rerender();
    }

    it('hints and disables Save when the start time is not HH:MM:SS', async () => {
      const t = await boot();
      await openValidNameForm(t);
      typeInto(findFields(t.tree, 'HH:MM:SS')[0], '8am');
      t.rerender();
      expect(
        textNodeIncludes(
          t.tree,
          'Start time must be HH:MM:SS (24-hour clock), e.g. 08:00:00.',
        ),
      ).toBe(true);
      expect(findButton(t.tree, 'Save').props.disabled).toBe(true);
    });

    it('hints and disables Save when the end time is out of 24-hour range', async () => {
      const t = await boot();
      await openValidNameForm(t);
      typeInto(findFields(t.tree, 'HH:MM:SS')[1], '24:00:00');
      t.rerender();
      expect(
        textNodeIncludes(
          t.tree,
          'End time must be HH:MM:SS (24-hour clock), e.g. 22:00:00.',
        ),
      ).toBe(true);
      expect(findButton(t.tree, 'Save').props.disabled).toBe(true);
    });

    it('refuses to send while blocked even if the Save handler is invoked directly', async () => {
      const t = await boot();
      await openValidNameForm(t);
      typeInto(findFields(t.tree, 'HH:MM:SS')[0], '09:00');
      t.rerender();
      findButton(t.tree, 'Save').props.onPress();
      await flush();
      expect(manager.createSchedule).not.toHaveBeenCalled();
      t.rerender();
      expect(modalVisible(t.tree)).toBe(true);
    });

    it('re-enables Save when both times are valid', async () => {
      const t = await boot();
      await openValidNameForm(t);
      typeInto(findFields(t.tree, 'HH:MM:SS')[0], '23:30:00');
      t.rerender();
      expect(findButton(t.tree, 'Save').props.disabled).toBe(false);
    });
  });

  // ── Blocked Tags tab ──────────────────────────────────────────────────────

  describe('blocked tags', () => {
    async function openTagsTab(t: HookHost): Promise<void> {
      press(findButton(t.tree, 'Blocked Tags'));
      await flush();
      t.rerender();
    }

    it('paints only blocked tags', async () => {
      const t = await boot();
      await openTagsTab(t);
      expect(textNodeIncludes(t.tree, 'gore')).toBe(true);
      expect(textNodeIncludes(t.tree, 'kids-ok')).toBe(false);
    });

    it('adds with the canonical shape, clears the input and reloads; Add is gated on the field', async () => {
      const t = await boot();
      await openTagsTab(t);
      expect(findButton(t.tree, 'Add').props.disabled).toBe(true);
      typeInto(findField(t.tree, 'Enter tag to block…'), 'violence');
      t.rerender();
      expect(findButton(t.tree, 'Add').props.disabled).toBe(false);
      press(findButton(t.tree, 'Add'));
      await flush();
      expect(manager.addTag).toHaveBeenCalledWith('p1', {
        tag: 'violence',
        tag_type: 'blocked',
      });
      t.rerender();
      expect(findField(t.tree, 'Enter tag to block…').props.value).toBe('');
      expect(manager.getTags.mock.calls.length).toBe(2);
    });

    it('alerts and preserves the input when add fails — the ui-019 silent arm must speak', async () => {
      manager.addTag.mockRejectedValueOnce(new Error('tag rejected'));
      const t = await boot();
      await openTagsTab(t);
      typeInto(findField(t.tree, 'Enter tag to block…'), 'violence');
      t.rerender();
      press(findButton(t.tree, 'Add'));
      await flush();
      expect(alertSpy).toHaveBeenCalledWith('Add failed', 'tag rejected');
      t.rerender();
      expect(findField(t.tree, 'Enter tag to block…').props.value).toBe('violence');
    });

    it('removes the tag id and reloads', async () => {
      const t = await boot();
      await openTagsTab(t);
      press(findEl(t.tree, (n) => typeof n.props.onPress === 'function' && hasDirectLabel(n, '×'))!);
      await flush();
      expect(manager.removeTag).toHaveBeenCalledWith('p1', 11);
      expect(manager.getTags.mock.calls.length).toBe(2);
    });

    it('alerts when remove fails — the ui-019 silent arm must speak', async () => {
      manager.removeTag.mockRejectedValueOnce(new Error('remove refused'));
      const t = await boot();
      await openTagsTab(t);
      press(findEl(t.tree, (n) => typeof n.props.onPress === 'function' && hasDirectLabel(n, '×'))!);
      await flush();
      expect(alertSpy).toHaveBeenCalledWith('Remove failed', 'remove refused');
    });
  });

  // ── Stream Limits tab ─────────────────────────────────────────────────────

  describe('stream limits', () => {
    async function openLimitsTab(t: HookHost): Promise<void> {
      press(findButton(t.tree, 'Stream Limits'));
      await flush();
      t.rerender();
    }

    it('displays the loaded limit values', async () => {
      const t = await boot();
      await openLimitsTab(t);
      expect(textNodeEquals(t.tree, '2')).toBe(true);
      expect(textNodeIncludes(t.tree, '5000 kbps')).toBe(true);
    });

    it('shows Unlimited when total bandwidth is null', async () => {
      manager.getStreamLimit.mockResolvedValue({
        profile_id: 'p1',
        max_concurrent_streams: 1,
        max_total_bandwidth_kbps: null,
      });
      const t = await boot();
      await openLimitsTab(t);
      expect(textNodeIncludes(t.tree, 'Unlimited')).toBe(true);
    });

    it('prefills the edit form and saves the canonical wire shape, then closes and reloads', async () => {
      const t = await boot();
      await openLimitsTab(t);
      press(findButton(t.tree, 'Edit'));
      await flush();
      t.rerender();
      const streams = findField(t.tree, '1');
      const bandwidth = findField(t.tree, '0');
      expect(streams.props.value).toBe('2');
      expect(bandwidth.props.value).toBe('5000');
      typeInto(streams, '3');
      typeInto(bandwidth, '');
      t.rerender();
      press(findButton(t.tree, 'Save'));
      await flush();
      expect(manager.updateStreamLimit).toHaveBeenCalledWith('p1', {
        max_concurrent_streams: 3,
        max_total_bandwidth_kbps: null,
      });
      t.rerender();
      expect(findEl(t.tree, (n) => n.props.placeholder === '1')).toBeNull();
      expect(manager.getStreamLimit.mock.calls.length).toBe(2);
    });

    it('Cancel discards the edit form without a save', async () => {
      const t = await boot();
      await openLimitsTab(t);
      press(findButton(t.tree, 'Edit'));
      await flush();
      t.rerender();
      press(findButton(t.tree, 'Cancel'));
      await flush();
      t.rerender();
      expect(manager.updateStreamLimit).not.toHaveBeenCalled();
    });

    it('alerts when the limit save fails', async () => {
      manager.updateStreamLimit.mockRejectedValueOnce(new Error('quota locked'));
      const t = await boot();
      await openLimitsTab(t);
      press(findButton(t.tree, 'Edit'));
      await flush();
      t.rerender();
      press(findButton(t.tree, 'Save'));
      await flush();
      expect(alertSpy).toHaveBeenCalledWith('Save failed', 'quota locked');
    });
  });
});
