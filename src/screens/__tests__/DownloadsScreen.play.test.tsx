/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/DownloadsScreen.play.test.tsx
//
// S-ui-08 (finding phlix-mobile-ui-008): completed downloads are now
// PLAYABLE from the Downloads tab. Before this fix the completed row was a
// plain <View> with a single 🗑 action — the tab that promises "watch
// offline" had no way to start playback, and the Player's offline path
// (PlayerScreen resolving getItemLocalPath first, S-ui-18) was unreachable
// from here.
//
// Repo convention (no react-test-renderer/RNTL): drive the screen function
// through the slot-backed hook host and inspect the REAL element tree; rows
// come out of the live renderItem and are materialized by invoking the row
// component with its props.

import { Alert as RNAlert } from 'react-native';
import { Text, View } from 'react-native';
import { formatFileSize } from '../../utils/formatters';

// ── controlled hook host (mirrors PlayerScreen.test.tsx) ───────────────────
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

// ── collaborator mocks ──────────────────────────────────────────────────────
const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    __navigation: mockNavigation,
    useNavigation: () => mockNavigation,
  };
});

jest.mock('../../components/layout', () => ({
  SafeContainer: 'SafeContainer',
  STACK_EDGES: [],
}));

const mockStoreState: Record<string, unknown> = {
  tasks: {} as Record<string, unknown>,
  totalStorageUsed: 0,
  refreshStorageStats: jest.fn(),
  loadPersistedTasks: jest.fn(),
};

jest.mock('../../store/downloadStore', () => {
  const hook = Object.assign(
    (sel: (s: unknown) => unknown) => sel(mockStoreState),
    { getState: () => mockStoreState },
  );
  return {
    useDownloadStore: hook,
    DownloadStatus: {},
    DownloadTask: {},
  };
});

// Stubs built EAGERLY inside the factory (the hoisted screen import evaluates
// it before test-file consts initialize); handle grabbed back after.
jest.mock('../../services/DownloadService', () => ({
  downloadService: {
    pauseDownload: jest.fn(),
    resumeDownload: jest.fn(),
    cancelDownload: jest.fn(),
    retryDownload: jest.fn(),
    deleteDownload: jest.fn(async () => undefined),
  },
}));
const mockDownloadService = (
  jest.requireMock('../../services/DownloadService') as {
    downloadService: {
      pauseDownload: jest.Mock;
      resumeDownload: jest.Mock;
      cancelDownload: jest.Mock;
      retryDownload: jest.Mock;
      deleteDownload: jest.Mock;
    };
  }
).downloadService;

import DownloadsScreen from '../../screens/DownloadsScreen';
import { EmptyState } from '../../components/ui/EmptyState';

// ── element-tree helpers ────────────────────────────────────────────────────
type El = { type: unknown; props: Record<string, unknown> };
const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as Record<string, unknown>);

function findEl(node: unknown, pred: (el: El) => boolean): El | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findEl(child, pred);
      if (hit) return hit;
    }
    return null;
  }
  if (!isEl(node)) return null;
  if (pred(node)) return node;
  return findEl(node.props.children, pred);
}

const findButton = (tree: unknown, label: string): El | null =>
  findEl(tree, (el) => el.props.accessibilityLabel === label);

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

// ── fixtures ────────────────────────────────────────────────────────────────
const GHOST = { id: 'm-1', type: 'movie', name: 'Ghost Movie' };

function task(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    id: `dl-${String(overrides.itemId ?? 'x')}`,
    item: GHOST,
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 1048576,
    localPath: '',
    quality: 'high',
    createdAt: 1700000000000,
    ...overrides,
  };
}

const COMPLETED = task({ itemId: 'm-1', status: 'completed', progress: 1, completedAt: 1700000001000 });
const DOWNLOADING = task({ itemId: 'm-1', status: 'downloading', progress: 0.25 });
const FAILED = task({ itemId: 'm-1', status: 'failed', error: 'network down' });
const CANCELLED = task({ itemId: 'm-1', status: 'cancelled' });

// The screen passes rows through FlatList's renderItem without materializing
// them; pull the live callback and invoke the real row component with props.
function rowTreeFor(tree: unknown, t: Record<string, unknown>): El {
  const list = findEl(tree, (el) => 'renderItem' in el.props && 'keyExtractor' in el.props);
  expect(list).not.toBeNull();
  const rendered = (list!.props.renderItem as (args: { item: unknown }) => El)({
    item: t,
  });
  const row = rendered as unknown as El & { type: (props: unknown) => unknown };
  return row.type(row.props) as El;
}

const rootElOf = (row: El): El => row;

function setTasks(map: Record<string, unknown>): void {
  mockStoreState.tasks = map;
}

describe('DownloadsScreen — completed downloads are playable (phlix-mobile-ui-008)', () => {
  beforeEach(() => {
    jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
    mockNavigation.navigate.mockClear();
    mockDownloadService.deleteDownload.mockClear();
    setTasks({ 'dl-m-1': COMPLETED });
  });

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    jest.restoreAllMocks();
  });

  async function boot(): Promise<unknown> {
    const h = new HookHost();
    mountedHost = h;
    h.render(() => (DownloadsScreen as unknown as () => unknown)());
    await flush();
    return h.rerender();
  }

  it('the completed row is a play affordance that navigates to the Player', async () => {
    const tree = await boot();
    const row = rowTreeFor(tree, COMPLETED);

    const playWrap = findButton(row, 'Play Ghost Movie offline');
    expect(playWrap).not.toBeNull();
    // RN exposes the row shell as a button for screen readers.
    expect(playWrap!.props.accessibilityRole).toBe('button');

    (playWrap!.props.onPress as () => void)();
    // The Player resolves the local file itself (getItemLocalPath-first,
    // S-ui-18) — navigating with the itemId IS the play action.
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', { itemId: 'm-1' });
  });

  it('the completed row carries an explicit ▶️ play action beside 🗑', async () => {
    const tree = await boot();
    const row = rowTreeFor(tree, COMPLETED);

    const playAction = findButton(row, 'Play offline download');
    expect(playAction).not.toBeNull();
    (playAction!.props.onPress as () => void)();
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', { itemId: 'm-1' });
  });

  it('delete stays confirm-gated and does NOT bubble into the play gesture', async () => {
    const tree = await boot();
    const row = rowTreeFor(tree, COMPLETED);

    const del = findButton(row, 'Delete download');
    expect(del).not.toBeNull();

    mockNavigation.navigate.mockClear();
    (del!.props.onPress as () => void)();

    // Pressing 🗑 must not start playback…
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
    // …and must not delete outright either — the tab already had this law.
    expect(mockDownloadService.deleteDownload).not.toHaveBeenCalled();
    const alertCall = (RNAlert.alert as jest.Mock).mock.calls[0];
    expect(alertCall[0]).toBe('Delete download');
    expect(alertCall[1]).toBe(
      `Remove "Ghost Movie" from downloads? This will free ${formatFileSize(1048576)}.`,
    );

    const buttons = alertCall[2] as Array<{ text: string; onPress?: () => void }>;
    buttons.find((b) => b.text === 'Delete')!.onPress!();
    expect(mockDownloadService.deleteDownload).toHaveBeenCalledWith('dl-m-1');
  });

  it('a downloading row exposes NO play affordance (tap stays honest)', async () => {
    setTasks({ 'dl-m-1': DOWNLOADING });
    const tree = await boot();
    const row = rowTreeFor(tree, DOWNLOADING);

    expect(
      findEl(row, (el) => typeof el.props.accessibilityLabel === 'string'
        && (el.props.accessibilityLabel.startsWith('Play ')
          || el.props.accessibilityLabel === 'Play offline download')),
    ).toBeNull();
    // Its real actions remain: pause + cancel.
    expect(findButton(row, 'Pause download')).not.toBeNull();
    expect(findButton(row, 'Cancel download')).not.toBeNull();
    // The row shell is a plain View — not a dead-looking pressable (ui-043
    // law: no pressable chrome with nothing honest to do).
    const root = rootElOf(row);
    const shell = isEl(root) ? root : null;
    expect(shell!.type).toBe(View);
  });

  it('a failed row offers retry AND delete — no fake play path (S-ui-18; retry-only shape retired by mobile-ui-003)', async () => {
    setTasks({ 'dl-m-1': FAILED });
    const tree = await boot();
    const row = rowTreeFor(tree, FAILED);

    expect(findButton(row, 'Retry download')).not.toBeNull();
    expect(findButton(row, 'Play offline download')).toBeNull();

    // mobile-ui-003: the terminal row's remedy is 🗑, reusing the same
    // confirm-gated delete the completed row has.
    const del = findButton(row, 'Delete download');
    expect(del).not.toBeNull();
    mockDownloadService.deleteDownload.mockClear();
    (del!.props.onPress as () => void)();
    expect(mockDownloadService.deleteDownload).not.toHaveBeenCalled();
    const alertCall = (RNAlert.alert as jest.Mock).mock.calls[0];
    expect(alertCall[0]).toBe('Delete download');
    const buttons = alertCall[2] as Array<{ text: string; onPress?: () => void }>;
    buttons.find((b) => b.text === 'Delete')!.onPress!();
    expect(mockDownloadService.deleteDownload).toHaveBeenCalledWith('dl-m-1');
  });

  it('a cancelled row prints the Cancelled status and offers delete (mobile-ui-032)', async () => {
    setTasks({ 'dl-m-1': CANCELLED });
    const tree = await boot();
    const row = rowTreeFor(tree, CANCELLED);

    // The arm used to render no status text at all — the row sat there
    // looking like nothing happened.
    const label = findEl(row, (el) => el.type === Text && el.props.children === 'Cancelled');
    expect(label).not.toBeNull();

    // No retry, no play — a cancelled download's only remedy is removal.
    expect(findButton(row, 'Retry download')).toBeNull();
    expect(findButton(row, 'Play offline download')).toBeNull();

    const del = findButton(row, 'Delete download');
    expect(del).not.toBeNull();
    mockDownloadService.deleteDownload.mockClear();
    (del!.props.onPress as () => void)();
    expect(mockDownloadService.deleteDownload).not.toHaveBeenCalled();
    const alertCall = (RNAlert.alert as jest.Mock).mock.calls[0];
    const buttons = alertCall[2] as Array<{ text: string; onPress?: () => void }>;
    buttons.find((b) => b.text === 'Delete')!.onPress!();
    expect(mockDownloadService.deleteDownload).toHaveBeenCalledWith('dl-m-1');
  });

  it('still renders the empty state with the tap-to-play law when there are no tasks', async () => {
    setTasks({});
    const tree = await boot();
    const empty = findEl(tree, (el) => el.type === EmptyState);
    expect(empty).not.toBeNull();
    expect(empty!.props.title).toBe('No downloads');
    // ui-008 copy law: the promise the rows now keep.
    expect(empty!.props.message).toBe(
      'Download movies and shows — tap a finished download to watch it offline',
    );
  });
});
