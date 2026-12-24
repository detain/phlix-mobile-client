/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/longPressLaws.test.tsx
//
// phlix-mobile-ui-069 (review mobile__ui TEST R-010): the hold-to-remove /
// delete-download laws were pinned ONLY as literal strings — source-text
// regexes in wmin61UiPins.test.ts and haptics.test.ts's "fs source pins"
// block. A regex sees that `onLongPress` appears in the file; it cannot see
// that the hold THRESHOLD is 500 ms, that the hold alone destroys NOTHING
// (the confirm dialog gates the mutation), that the destructive arm removes
// the LONG-PRESSED row (per-row closure binding), or that non-destructive
// taps fire immediately while destructive ones answer with a dialog. Those
// are the interaction laws; they are pinned here behaviorally.
//
// Venue law (w04L3/w04L4 family doctrine, and the ServerSwitcher ruling that
// a renderer-free repo drives gestures by invoking the real handler props off
// the real element tree — "the fireEvent equivalent in a renderer repo"):
// the screens run through the slot-backed hook host; rows come out of the
// live renderItem; gestures are fired by calling the handler props the real
// Pressable/TouchableOpacity elements carry. No fs regex anywhere in this
// file — that is the point of the finding.
//
// Siblings on purpose: watchHistoryFailures.test.tsx owns the ui-030
// FAILURE-disclosure paths (it calls onLongPress as an entry point and never
// asserts the gate itself); DownloadsScreen.play.test.tsx owns the ui-008
// play paths. This file owns the GESTURE LAWS the review named.

import type { MediaItem } from '../../types/media';

// ── controlled hook host (shared idiom: watchHistoryFailures.test.tsx) ─────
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

  useCallback<F>(fn: F, deps?: unknown[]): F {
    const i = this.cursor++;
    const prev = this.slots[i] as { fn: F; deps?: unknown[] } | undefined;
    const same =
      !!prev &&
      !!deps &&
      !!prev.deps &&
      deps.length === prev.deps.length &&
      deps.every((d, j) => Object.is(d, (prev.deps as unknown[])[j]));
    if (same) return prev!.fn;
    this.slots[i] = { fn, deps };
    return fn;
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

// `mock`-prefixed so the jest.mock factories below may reference it.
const mockHost: { current: HookHost | null } = { current: null };

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) => mockHost.current!.useState(init as never),
    useRef: (init: unknown) => mockHost.current!.useRef(init),
    // PASS-THROUGH (DownloadsScreen.play.test.tsx idiom): the materialized
    // child components (DownloadItemRow) run their own useCallback OUTSIDE
    // the host's commit window — host-routing them would read a null host.
    useCallback: (fn: unknown) => fn,
    useMemo: (fn: () => unknown) => fn(),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

// ── WatchHistory collaborators ──────────────────────────────────────────────
interface MockHistoryState {
  items: MediaItem[];
  loading: boolean;
  error: string | null;
  loadHistory: jest.Mock;
  deleteItem: jest.Mock;
  clearHistory: jest.Mock;
}

const mockHistoryStore: { current: MockHistoryState } = { current: null as never };

jest.mock('../../stores/useWatchHistoryStore', () => ({
  useWatchHistoryStore: (selector: (s: MockHistoryState) => unknown) =>
    selector(mockHistoryStore.current),
}));

// The REST error door: fallback copy only (its catalog is pinned in
// src/api/__tests__/client.test.ts — same simplification as the siblings).
jest.mock('../../api/client', () => ({
  apiErrorMessage: (_err: unknown, fallback: string) => fallback,
}));

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    __navigation: mockNavigation,
    useNavigation: () => mockNavigation,
  };
});
jest.mock('../../utils/useFocusRefetch', () => ({
  useFocusRefetch: (_fn: () => unknown) => undefined,
}));
jest.mock('../../utils/haptics', () => ({
  fireHaptic: jest.fn(),
}));
jest.mock('../../components/layout', () => ({
  SafeContainer: 'SafeContainer',
  STACK_EDGES: [],
}));
jest.mock('../../components/media/MediaCard', () => ({
  MediaCard: 'MediaCard',
}));
jest.mock('../../components/ui/EmptyState', () => ({
  EmptyState: 'EmptyState',
}));
jest.mock('../../components/ui/LoadingSpinner', () => ({
  LoadingSpinner: 'LoadingSpinner',
}));
jest.mock('../../components/ui/ErrorView', () => ({
  ErrorView: 'ErrorView',
}));

// ── Downloads collaborators ────────────────────────────────────────────────
const mockTasksState: { current: Record<string, unknown> } = { current: {} };
const mockStoreState = {
  get tasks() {
    return mockTasksState.current;
  },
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

const mockFireHaptic = (
  jest.requireMock('../../utils/haptics') as { fireHaptic: jest.Mock }
).fireHaptic;

import { Alert, FlatList, Pressable } from 'react-native';
import { formatFileSize } from '../../utils/formatters';
import DownloadsScreen from '../DownloadsScreen';
import WatchHistoryScreen from '../WatchHistoryScreen';

// ── element-tree helpers ───────────────────────────────────────────────────
type El = { type: unknown; props: Record<string, unknown> };
type AlertArgs = [string, string?, Array<{ text: string; style?: string; onPress?: () => unknown }> ?];

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findEls(node: unknown, pred: (el: El) => boolean, acc: El[] = []): El[] {
  if (Array.isArray(node)) {
    for (const c of node) findEls(c, pred, acc);
    return acc;
  }
  if (isEl(node)) {
    if (pred(node)) acc.push(node);
    findEls(node.props.children, pred, acc);
  }
  return acc;
}

const findEl = (node: unknown, pred: (el: El) => boolean): El | null =>
  findEls(node, pred)[0] ?? null;

/** Every literal Text string rendered anywhere in a tree (chrome copy law). */
function textStrings(node: unknown, acc: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const c of node) textStrings(c, acc);
    return acc;
  }
  if (isEl(node)) {
    if (typeof node.props.children === 'string') acc.push(node.props.children);
    textStrings(node.props.children, acc);
  }
  return acc;
}

const flush = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
};

// ── fixtures ────────────────────────────────────────────────────────────────
const MOVIE: MediaItem = { id: 'M1', name: 'Big Movie', type: 'movie' };
const SHOW: MediaItem = { id: 'S1', name: 'Fine Show', type: 'series' };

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

const COMPLETED = task({ itemId: 'm-1', status: 'completed', progress: 1 });
const DOWNLOADING = task({ itemId: 'm-1', status: 'downloading', progress: 0.25 });
const QUEUED = task({ itemId: 'm-1', status: 'queued' });
const PAUSED = task({ itemId: 'm-1', status: 'paused', downloadedBytes: 4096 });
const FAILED = task({ itemId: 'm-1', status: 'failed', error: 'network down' });
const CANCELLED = task({ itemId: 'm-1', status: 'cancelled' });

let host: HookHost;
let alertSpy: jest.SpyInstance;

beforeEach(() => {
  mockHistoryStore.current = {
    items: [MOVIE, SHOW],
    loading: false,
    error: null,
    loadHistory: jest.fn().mockResolvedValue(undefined),
    deleteItem: jest.fn().mockResolvedValue(undefined),
    clearHistory: jest.fn().mockResolvedValue(undefined),
  };
  mockTasksState.current = {};
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockNavigation.navigate.mockClear();
  mockFireHaptic.mockClear();
  mockDownloadService.pauseDownload.mockClear();
  mockDownloadService.resumeDownload.mockClear();
  mockDownloadService.cancelDownload.mockClear();
  mockDownloadService.retryDownload.mockClear();
  mockDownloadService.deleteDownload.mockClear();
});

afterEach(() => {
  alertSpy.mockRestore();
  (console.error as jest.Mock).mockRestore();
});

async function mountHistory(): Promise<unknown> {
  host = new HookHost();
  host.render(() => (WatchHistoryScreen as unknown as () => unknown)());
  await flush();
  return host.rerender();
}

/** The Pressable wrapping a card row (renderItem product), card child included. */
function historyRow(item: MediaItem): { pressable: El; card: El } {
  const list = findEl(host.tree, (el) => el.type === FlatList);
  expect(list).not.toBeNull();
  const pressable = (list!.props.renderItem as (a: { item: MediaItem }) => El)({ item });
  expect(pressable.type).toBe(Pressable);
  const card = findEl(pressable.props.children, (el) => el.type === 'MediaCard');
  expect(card).not.toBeNull();
  return { pressable, card: card! };
}

/** Materialize a Downloads row from the live renderItem (play.test venue). */
function downloadRowTree(t: Record<string, unknown>): El {
  const list = findEl(host.tree, (el) => el.type === FlatList);
  expect(list).not.toBeNull();
  const rendered = (list!.props.renderItem as (a: { item: unknown }) => El)({ item: t });
  return (rendered as El & { type: (props: unknown) => unknown }).type(rendered.props) as El;
}

const findButton = (tree: unknown, label: string): El | null =>
  findEl(tree, (el) => el.props.accessibilityLabel === label);

/** Fire the destructive arm of the Alert captured at `index`. */
async function pressDestructiveArm(index: number) {
  const call = alertSpy.mock.calls[index] as unknown as AlertArgs;
  const buttons = call[2];
  expect(Array.isArray(buttons)).toBe(true);
  const destructive = buttons!.find((b) => b.style === 'destructive');
  expect(destructive).toBeDefined();
  expect(typeof destructive!.onPress).toBe('function');
  await destructive!.onPress!();
}

// ═══════════════════════════════════════════════════════════════════════════
describe('WatchHistoryScreen — the hold-to-remove law, as behavior (phlix-mobile-ui-069)', () => {
  it('the row carrier is a Pressable holding for 500 ms, and only the HOLD arms destruction', async () => {
    await mountHistory();
    const { pressable, card } = historyRow(MOVIE);

    // Gesture SHAPE — the numbers a source regex cannot assert:
    expect(pressable.props.delayLongPress).toBe(500);
    expect(typeof pressable.props.onLongPress).toBe('function');

    // Two-sided: the quick tap navigates — it alerts nothing and destroys
    // nothing. (Tap = view, hold = remove: the split the law lives on.)
    // S-ui-33 rotation: the card seam is now the item-taking onPressItem
    // (useCallback-stable) instead of a per-cell arrow — same behavior law.
    (card.props.onPressItem as (item: MediaItem) => void)(MOVIE);
    expect(mockNavigation.navigate).toHaveBeenCalledWith('MediaDetail', { itemId: 'M1' });
    expect(alertSpy).not.toHaveBeenCalled();
    expect(mockHistoryStore.current.deleteItem).not.toHaveBeenCalled();
  });

  it('a bare hold CONFIRMS before it removes — the gesture alone never mutates', async () => {
    await mountHistory();
    const { pressable } = historyRow(MOVIE);

    (pressable.props.onLongPress as () => void)();

    // M-MOBILE-40: the destructive gesture STARTS with a destructive haptic.
    // (haptics.test.ts pins the string in the source; this pins that the
    // gesture actually FIRES it — through the real call chain.)
    expect(mockFireHaptic).toHaveBeenCalledWith('destructive');

    // The dialog is the gate: raised with the item named…
    expect(alertSpy).toHaveBeenCalledTimes(1);
    const call = alertSpy.mock.calls[0] as unknown as AlertArgs;
    expect(call[0]).toBe('Remove from History');
    expect(String(call[1])).toContain('Big Movie');
    // …and NO mutation has happened yet.
    expect(mockHistoryStore.current.deleteItem).not.toHaveBeenCalled();

    // The Cancel arm is honestly a cancel (style cancel, no hidden onPress).
    const cancel = call[2]!.find((b) => b.text === 'Cancel');
    expect(cancel).toBeDefined();
    expect(cancel!.style).toBe('cancel');
    expect(cancel!.onPress).toBeUndefined();

    // The destructive arm finally removes THIS row, exactly once.
    await pressDestructiveArm(0);
    expect(mockHistoryStore.current.deleteItem).toHaveBeenCalledTimes(1);
    expect(mockHistoryStore.current.deleteItem).toHaveBeenCalledWith('M1');
  });

  it('the destructive arm removes the LONG-PRESSED row, not the first row (closure binding)', async () => {
    await mountHistory();

    // Per-row gesture binding: hold SHOW — the handler closure must carry
    // SHOW through dialog → mutation. A source regex is structurally blind
    // to exactly this (rename the loop var and every fs pin still passes).
    const { pressable } = historyRow(SHOW);
    (pressable.props.onLongPress as () => void)();

    const call = alertSpy.mock.calls[0] as unknown as AlertArgs;
    expect(String(call[1])).toContain('Fine Show');

    await pressDestructiveArm(0);
    expect(mockHistoryStore.current.deleteItem).toHaveBeenCalledWith('S1');
    expect(mockHistoryStore.current.deleteItem).not.toHaveBeenCalledWith('M1');
  });

  it('the discovery copy ships in the rendered tree, platform-neutral (M-MOBILE-41 × S-ui-40)', async () => {
    await mountHistory();
    const copy = textStrings(host.tree);

    // The hint as a RENDERED string, not an fs match (the S-ui-40 re-blessed
    // copy: no iOS-voiced "Press and" prefix anywhere in the chrome).
    expect(copy).toContain('Hold an item to remove it');
    for (const s of copy) {
      expect(s.toLowerCase()).not.toMatch(/press and/);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe('DownloadsScreen — destructive taps gate; honest taps fire (phlix-mobile-ui-069)', () => {
  async function mountDownloads(tasks: Record<string, unknown>): Promise<unknown> {
    mockTasksState.current = tasks;
    host = new HookHost();
    host.render(() => (DownloadsScreen as unknown as () => unknown)());
    await flush();
    return host.rerender();
  }

  it('a TERMINAL download carries the delete affordance — an in-flight asset cannot be 🗑-ed', async () => {
    // mobile-ui-003 (S-mui-003) widened this law: the old shape let only
    // COMPLETED delete and pinned FAILED to retry-only, so junk terminal
    // rows (failed/cancelled) could never leave the list. The in-flight
    // half of the law stands — the partial file is abandoned via the
    // cancel path, never silently unlinked mid-write.
    for (const t of [COMPLETED, FAILED, CANCELLED]) {
      await mountDownloads({ [String(t.id)]: t });
      expect(findButton(downloadRowTree(t), 'Delete download')).not.toBeNull();
    }

    for (const t of [DOWNLOADING, QUEUED, PAUSED]) {
      await mountDownloads({ [String(t.id)]: t });
      // No delete button on any in-flight row.
      expect(findButton(downloadRowTree(t), 'Delete download')).toBeNull();
    }
  });

  it('🗑 is confirm-gated both ways: the tap frees nothing, Cancel keeps the asset, Delete frees it', async () => {
    await mountDownloads({ 'dl-m-1': COMPLETED });
    const row = downloadRowTree(COMPLETED);
    const del = findButton(row, 'Delete download');
    expect(del).not.toBeNull();

    (del!.props.onPress as () => void)();

    // The tap alone destroys NOTHING — dialog first, asset still on disk.
    expect(alertSpy).toHaveBeenCalledTimes(1);
    const call = alertSpy.mock.calls[0] as unknown as AlertArgs;
    expect(call[0]).toBe('Delete download');
    expect(String(call[1])).toContain('Ghost Movie');
    expect(String(call[1])).toContain(formatFileSize(1048576));
    expect(mockDownloadService.deleteDownload).not.toHaveBeenCalled();

    // Cancel arm declines: still nothing removed…
    const cancel = call[2]!.find((b) => b.text === 'Cancel');
    expect(cancel!.style).toBe('cancel');
    expect(cancel!.onPress).toBeUndefined();
    expect(mockDownloadService.deleteDownload).not.toHaveBeenCalled();

    // …Delete arm commits, exactly once, for THIS task.
    await pressDestructiveArm(0);
    expect(mockDownloadService.deleteDownload).toHaveBeenCalledTimes(1);
    expect(mockDownloadService.deleteDownload).toHaveBeenCalledWith('dl-m-1');
  });

  it('✕ on an in-flight download is confirm-gated the same way (the mid-download destructive arm)', async () => {
    await mountDownloads({ 'dl-m-1': DOWNLOADING });
    const row = downloadRowTree(DOWNLOADING);

    const cancelBtn = findButton(row, 'Cancel download');
    expect(cancelBtn).not.toBeNull();
    (cancelBtn!.props.onPress as () => void)();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const call = alertSpy.mock.calls[0] as unknown as AlertArgs;
    expect(call[0]).toBe('Cancel download');
    expect(mockDownloadService.cancelDownload).not.toHaveBeenCalled();

    await pressDestructiveArm(0);
    expect(mockDownloadService.cancelDownload).toHaveBeenCalledTimes(1);
    expect(mockDownloadService.cancelDownload).toHaveBeenCalledWith('dl-m-1');
  });

  it('control: non-destructive taps fire IMMEDIATELY with no dialog (pause/resume are not gated)', async () => {
    await mountDownloads({ 'dl-m-1': PAUSED });
    const pausedRow = downloadRowTree(PAUSED);
    (findButton(pausedRow, 'Resume download')!.props.onPress as () => void)();
    expect(mockDownloadService.resumeDownload).toHaveBeenCalledWith('dl-m-1');

    await mountDownloads({ 'dl-m-1': DOWNLOADING });
    const liveRow = downloadRowTree(DOWNLOADING);
    (findButton(liveRow, 'Pause download')!.props.onPress as () => void)();
    expect(mockDownloadService.pauseDownload).toHaveBeenCalledWith('dl-m-1');

    // The gate belongs to DESTRUCTION only — these fired with zero dialogs.
    expect(alertSpy).not.toHaveBeenCalled();
  });
});
