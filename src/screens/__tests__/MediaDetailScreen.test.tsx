/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/MediaDetailScreen.test.tsx
//
// S-ui-08 (findings phlix-mobile-ui-070 / phlix-mobile-ui-043).
//
// Render-driven behavioral mounts for MediaDetailScreen — the first tests in
// the repo that MOUNT this screen (ui-043: zero behavioral legs meant whole
// feature arms had no teeth):
//   * ui-070 (RED-FIRST leg): tapping the 'Downloaded ✓' button used to
//     delete the local file on the FIRST press with no confirmation, while
//     the Downloads tab gates the exact same destructive action behind a
//     confirm. At the pre-fix parent this file fails: the assert that
//     `deleteDownload` has ZERO calls right after the press, and that
//     `Alert.alert` was called, both invert. After the fix the dialog is
//     byte-identical to the Downloads tab copy and deletion only runs from
//     the destructive arm.
//   * the full download-status switch of the button (labels + arms per
//     state, driven through the real subscribe/sync wiring).
//   * favorite toggle optimism + revert-on-error through the real handler.
//   * star rating set/clear through the real handler.
//   * Resume vs Play: a continue-watching rail row with position_ticks
//     switches the primary button to Resume (ticks → seconds at navigate)
//     and arms long-press "start over" — via the REAL screen wiring.
//
// The repo has NO React renderer in its test deps (react-test-renderer / RNTL
// are intentionally absent — see PlayerScreen.test.tsx's header), so this
// drives the screen through the same purpose-built slot-backed "hook host"
// the Player suite uses: mock React's hooks, invoke the component function to
// get its element tree, run committed effects, re-invoke to observe state.

import { Alert as RNAlert, Linking } from 'react-native';
import { formatFileSize } from '../../utils/formatters';

// ── controlled hook host (mirrors PlayerScreen.test.tsx verbatim) ──────────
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
  // S-mui-028 (finding mobile-ui-036): React skips the re-render when a
  // state setter's value is Object.is-equal to the current one. The host
  // emulates that bail-out and counts the writes that would actually
  // schedule a render — the render proxy the identity-guard legs read.
  commits = 0;

  useState<T>(init: T | (() => T)): [T, (v: T | ((p: T) => T)) => void] {
    const i = this.cursor++;
    if (this.slots[i] === undefined) {
      const value = typeof init === 'function' ? (init as () => T)() : init;
      this.slots[i] = { value };
    }
    const slot = this.slots[i] as { value: T };
    const setter = (v: T | ((p: T) => T)) => {
      if (typeof v === 'function') {
        const next = (v as (p: T) => T)(slot.value);
        // An updater that hands back the current value is the screen's
        // explicit no-change signal (S-mui-028): no write, no render.
        if (Object.is(next, slot.value)) return;
        slot.value = next;
      } else {
        // A plain-value store is an unconditional write — the screen asked
        // to hold this reference. React's own same-value bailout is an
        // optimization it does not guarantee, so the host does not fake it.
        slot.value = v;
      }
      this.commits++;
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

// `mock`-prefixed so the jest.mock factory below may reference it (jest lint rule).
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
// Singletons bind at import time, so every factory constructs its stubs
// EAGERLY; the test grabs handles back via jest.requireMock below.
const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
const mockRouteParams: Record<string, unknown> = { itemId: 'm-1' };
const mockRoute = { key: 'media-detail', name: 'MediaDetail', params: mockRouteParams };

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    __navigation: mockNavigation,
    __routeParams: mockRouteParams,
    useNavigation: () => mockNavigation,
    useRoute: () => mockRoute,
  };
});

jest.mock('react-native-linear-gradient', () => ({
  __esModule: true,
  default: 'LinearGradient',
}));

jest.mock('../../utils/useFocusRefetch', () => ({
  useFocusRefetch: jest.fn(),
}));

jest.mock('../../components/cast', () => ({ CastButton: 'CastButton' }));
jest.mock('../../components/syncplay', () => ({ SyncPlayModal: 'SyncPlayModal' }));
jest.mock('../../components/collections/AddToCollectionSheet', () => ({
  __esModule: true,
  default: 'AddToCollectionSheet',
}));

const mockMedia: { item: unknown; rail: unknown[] } = {
  item: null,
  rail: [],
};

jest.mock('../../api/LibraryManager', () => {
  // S-monce-009: the series-target resolver's walk leg browses children —
  // stubbed here (empty by default) so no series leg can reach real axios.
  const libraryManager = {
    getMediaItem: jest.fn(async () => mockMedia.item),
    getSeasons: jest.fn(async () => []),
    getEpisodes: jest.fn(async () => []),
    browseMedia: jest.fn(async () => ({ items: [] as unknown[] })),
  };
  return { libraryManager, __libraryManager: libraryManager };
});

jest.mock('../../api/UserManager', () => {
  const userManager = {
    getContinueWatching: jest.fn(async () => mockMedia.rail),
    // S-mobile-once-36: the detail extras effect (Trailers / Similar) asks
    // these best-effort; empty-by-default keeps pre-existing trees stable.
    getTrailers: jest.fn(async () => []),
    getSimilar: jest.fn(async () => []),
    // S-monce-009: the series Play resolver's leg-1 rail; empty by default.
    getNextUp: jest.fn(async () => [] as unknown[]),
  };
  // S-mobile-once-36b: FavoritesManager's __mediaFavorites precedent — the
  // extras legs need the same jest.fn handles back.
  return { userManager, __userManager: userManager };
});

// S-mobile-once-36: manual watched/unwatched posts go through this door;
// stubbed so the screen never reaches the real axios client.
jest.mock('../../api/PlaybackManager', () => {
  const playbackManager = {
    markWatched: jest.fn(async () => undefined),
    markUnwatched: jest.fn(async () => undefined),
  };
  // S-mobile-once-36b: the watched-mark legs drive these exact handles.
  return { playbackManager, __playbackManager: playbackManager };
});

jest.mock('../../api/FavoritesManager', () => {
  const favoritesManager = {
    getMediaRatings: jest.fn(async () => null),
    setFavorite: jest.fn(async () => undefined),
    removeFavorite: jest.fn(async () => undefined),
    setRating: jest.fn(async () => undefined),
    clearRating: jest.fn(async () => undefined),
  };
  return { favoritesManager, __mediaFavorites: favoritesManager };
});

jest.mock('../../api/MarkerManager', () => {
  // S-monce-028: the listener suite drives the chapters rail through this
  // exact handle (the __-prefixed factory-export precedent above).
  const markerManager = {
    getPlaybackInfo: jest.fn(async () => ({ markers: [], chapters: [] })),
  };
  return { markerManager, __markerManager: markerManager };
});

jest.mock('../../api/client', () => ({
  apiErrorMessage: (error: { message?: string }, fallback: string) =>
    error?.message ?? fallback,
  // S-monce-028: the e-book hand-off joins its server-relative reader path
  // through this choke point. The stub mirrors the real door's same-root join
  // for a relative path (and its http(s) pass-through), so a leg that
  // hand-joined a base URL instead of calling this is visible in the asserted
  // URL below.
  absolutizeApiPath: (pathOrUrl: string) =>
    /^https?:\/\//.test(pathOrUrl)
      ? pathOrUrl
      : `https://server.invalid${pathOrUrl}`,
}));

// Stubs built EAGERLY inside the factory (the hoisted screen import evaluates
// it before test-file consts initialize); handle grabbed back after.
jest.mock('../../services/DownloadService', () => ({
  downloadService: {
    getAllDownloads: jest.fn((): unknown[] => []),
    subscribe: jest.fn((): (() => void) => () => undefined),
    startDownload: jest.fn(async () => undefined),
    // S-monce-025: the season "Download all" batch door.
    enqueueBatch: jest.fn(async (): Promise<string[]> => []),
    deleteDownload: jest.fn(async () => undefined),
    retryDownload: jest.fn(),
  },
}));
const mockDownloadService = (
  jest.requireMock('../../services/DownloadService') as {
    downloadService: {
      getAllDownloads: jest.Mock;
      subscribe: jest.Mock;
      startDownload: jest.Mock;
      enqueueBatch: jest.Mock;
      deleteDownload: jest.Mock;
      retryDownload: jest.Mock;
    };
  }
).downloadService;

import MediaDetailScreen from '../../screens/MediaDetailScreen';
import { MOBILE_UNSUPPORTED_LABEL, MOBILE_LISTENER_LABEL } from '../../types/media';

// S-monce-028: the playback-info handle (chapters rail legs).
const mockMarkerApi = (
  jest.requireMock('../../api/MarkerManager') as {
    __markerManager: { getPlaybackInfo: jest.Mock };
  }
).__markerManager;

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

const textOf = (node: unknown): string => {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isEl(node)) return textOf(node.props.children);
  return '';
};

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

// ── fixtures ────────────────────────────────────────────────────────────────
const MOVIE = {
  id: 'm-1',
  type: 'movie',
  name: 'Ghost Movie',
  runtime: 120,
  duration: 7200,
  year: 2024,
  genres: [],
  backdrop_url: undefined,
  poster_url: undefined,
  stream_url: undefined,
  user_data: { favorite: false, rating: null, like_level: 0, watched: false },
};

function makeTask(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'dl-1',
    itemId: 'm-1',
    item: MOVIE,
    status: 'completed',
    progress: 1,
    downloadedBytes: 1048576,
    totalBytes: 1048576,
    localPath: '/tmp/dl-1.mp4',
    quality: 'high',
    createdAt: 1700000000000,
    ...overrides,
  };
}

const COMPLETED_TASK = makeTask({ completedAt: 1700000001000 });

// The exact dialog the Downloads tab shows (DownloadsScreen handleDelete).
// Byte-identity is the finding: one action, one confirmation, everywhere.
const confirmCopy = (task: Record<string, unknown>) => ({
  title: 'Delete download',
  message: `Remove “${(task.item as { name: string }).name}” from downloads? This will free ${formatFileSize(
    task.totalBytes as number,
  )}.`,
});

type AlertButton = { text: string; style?: string; onPress?: () => void };

function lastAlert(): { title: string; message: string | undefined; buttons: AlertButton[] | undefined } {
  const calls = (RNAlert.alert as jest.Mock).mock.calls;
  const call = calls[calls.length - 1];
  return {
    title: call[0] as string,
    message: call[1] as string | undefined,
    buttons: call[2] as AlertButton[] | undefined,
  };
}

// Boot the screen: mount, run effects, wait for the async loads, re-render so
// the tree reflects the settled state.
async function boot(): Promise<{ h: HookHost; tree: unknown }> {
  const h = new HookHost();
  mountedHost = h;
  h.render(() => (MediaDetailScreen as unknown as () => unknown)());
  await flush();
  return { h, tree: h.rerender() };
}

describe('MediaDetailScreen — completed download delete is confirm-gated (phlix-mobile-ui-070)', () => {
  beforeEach(() => {
    jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
    mockMedia.item = { ...MOVIE };
    mockMedia.rail = [];
    mockDownloadService.getAllDownloads.mockReturnValue([COMPLETED_TASK]);
    mockDownloadService.deleteDownload.mockClear();
    mockDownloadService.retryDownload.mockClear();
    mockDownloadService.startDownload.mockClear();
    mockNavigation.navigate.mockClear();
  });

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    jest.restoreAllMocks();
  });

  it('shows the Downloads-tab confirmation instead of deleting on first press', async () => {
    const { tree } = await boot();

    const button = findButton(tree, 'Download');
    expect(button).not.toBeNull();
    // State-switch honesty: the completed arm reads as 'Downloaded ✓' with a
    // trash glyph — the button is a delete affordance, which is exactly why
    // the press must not delete outright.
    expect(textOf(button!.props.children)).toContain('Downloaded ✓');
    expect(textOf(button!.props.children)).toContain('🗑');

    (button!.props.onPress as () => void)();

    // RED-FIRST AT THE PARENT: pre-fix, deleteDownload fires HERE and no
    // alert is shown. The fix defers deletion to the destructive arm.
    expect(mockDownloadService.deleteDownload).not.toHaveBeenCalled();
    const alert = lastAlert();
    expect(alert.title).toBe(confirmCopy(COMPLETED_TASK).title);
    expect(alert.message).toBe(confirmCopy(COMPLETED_TASK).message);
    expect(alert.buttons?.map((b) => b.text)).toEqual(['Cancel', 'Delete']);
    expect(alert.buttons?.[0].style).toBe('cancel');
    expect(alert.buttons?.[1].style).toBe('destructive');

    // The destructive arm is the ONLY path that deletes.
    (alert.buttons?.[1].onPress as () => void)();
    expect(mockDownloadService.deleteDownload).toHaveBeenCalledWith('dl-1');
    expect(mockDownloadService.deleteDownload).toHaveBeenCalledTimes(1);
  });

  it('Cancel keeps the download', async () => {
    const { tree } = await boot();
    const button = findButton(tree, 'Download');
    (button!.props.onPress as () => void)();
    const alert = lastAlert();

    // RN Cancel-arm law: it dismisses (style:'cancel', no onPress handler).
    // Deletion is proven gated by the positive assertions — no delete call
    // exists until the destructive arm fires.
    expect(alert.buttons?.[0].text).toBe('Cancel');
    expect(alert.buttons?.[0].style).toBe('cancel');
    expect(mockDownloadService.deleteDownload).not.toHaveBeenCalled();

    (alert.buttons?.[1].onPress as () => void)();
    expect(mockDownloadService.deleteDownload).toHaveBeenCalledTimes(1);
  });
});

describe('MediaDetailScreen — download button states (phlix-mobile-ui-043)', () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    alertSpy = jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
    mockMedia.item = { ...MOVIE };
    mockMedia.rail = [];
    mockDownloadService.getAllDownloads.mockReturnValue([]);
    mockDownloadService.startDownload.mockClear();
    mockDownloadService.retryDownload.mockClear();
    mockDownloadService.deleteDownload.mockClear();
    mockNavigation.navigate.mockClear();
  });

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    jest.restoreAllMocks();
  });

  it('idle: no task → "Download" starts one through the service', async () => {
    const { tree } = await boot();
    const button = findButton(tree, 'Download');
    expect(textOf(button!.props.children)).toContain('Download');
    expect(textOf(button!.props.children)).not.toContain('✓');

    (button!.props.onPress as () => void)();
    expect(mockDownloadService.startDownload).toHaveBeenCalledTimes(1);
    expect(mockDownloadService.startDownload).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'm-1' }),
    );
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('failed: label "Retry download" presses straight through to retryDownload', async () => {
    mockDownloadService.getAllDownloads.mockReturnValue([
      makeTask({ status: 'failed', error: 'network', completedAt: undefined }),
    ]);
    const { tree } = await boot();
    const button = findButton(tree, 'Download');
    expect(textOf(button!.props.children)).toContain('Retry download');

    (button!.props.onPress as () => void)();
    // Non-destructive arm: still NO confirmation friction.
    expect(alertSpy).not.toHaveBeenCalled();
    expect(mockDownloadService.retryDownload).toHaveBeenCalledWith('dl-1');
  });

  it('queued: label "Queued…" and the tap explains the Downloads tab', async () => {
    mockDownloadService.getAllDownloads.mockReturnValue([
      makeTask({ status: 'queued', progress: 0 }),
    ]);
    const { tree } = await boot();
    const button = findButton(tree, 'Download');
    expect(textOf(button!.props.children)).toContain('Queued…');

    (button!.props.onPress as () => void)();
    expect(mockDownloadService.retryDownload).not.toHaveBeenCalled();
    expect(mockDownloadService.deleteDownload).not.toHaveBeenCalled();
    const alert = lastAlert();
    expect(alert.title).toBe('Already in the queue');
    expect(alert.message).toBe(
      'This download is in progress — manage it from the Downloads tab.',
    );
  });

  it('downloading: label shows live percentage (40%)', async () => {
    mockDownloadService.getAllDownloads.mockReturnValue([
      makeTask({ status: 'downloading', progress: 0.4 }),
    ]);
    const { tree } = await boot();
    const button = findButton(tree, 'Download');
    expect(textOf(button!.props.children)).toContain('Downloading 40%');
  });

  it('paused: label "Paused" and its own honest queue message', async () => {
    mockDownloadService.getAllDownloads.mockReturnValue([
      makeTask({ status: 'paused', progress: 0.5 }),
    ]);
    const { tree } = await boot();
    const button = findButton(tree, 'Download');
    expect(textOf(button!.props.children)).toContain('Paused');

    (button!.props.onPress as () => void)();
    expect(lastAlert().message).toBe(
      'This download is paused — manage it from the Downloads tab.',
    );
  });

  it('cancelled tasks never surface on the button', async () => {
    mockDownloadService.getAllDownloads.mockReturnValue([
      makeTask({ status: 'cancelled' }),
    ]);
    const { tree } = await boot();
    const button = findButton(tree, 'Download');
    expect(textOf(button!.props.children)).toContain('Download');
    expect(textOf(button!.props.children)).not.toContain('✓');
  });
});

describe('MediaDetailScreen — favorite + rating round-trips (phlix-mobile-ui-043)', () => {
  let alertSpy: jest.SpyInstance;
  const favApi = (jest.requireMock('../../api/FavoritesManager') as {
    __mediaFavorites: {
      setFavorite: jest.Mock;
      removeFavorite: jest.Mock;
      setRating: jest.Mock;
      clearRating: jest.Mock;
    };
  }).__mediaFavorites;

  beforeEach(() => {
    alertSpy = jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
    mockMedia.rail = [];
    mockDownloadService.getAllDownloads.mockReturnValue([]);
    favApi.setFavorite.mockClear();
    favApi.removeFavorite.mockClear();
    favApi.setRating.mockClear();
    favApi.clearRating.mockClear();
  });

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    jest.restoreAllMocks();
  });

  it('seeds the favorite control from server user_data', async () => {
    mockMedia.item = { ...MOVIE, user_data: { ...MOVIE.user_data, favorite: true } };
    const { tree } = await boot();
    const fav = findButton(tree, 'Remove favorite');
    expect(fav).not.toBeNull();
    expect(fav!.props.accessibilityState).toEqual({ selected: true });
  });

  it('toggling is optimistic, then round-trips through the API', async () => {
    mockMedia.item = { ...MOVIE };
    const { h, tree } = await boot();
    const fav = findButton(tree, 'Add favorite');
    expect(fav).not.toBeNull();

    (fav!.props.onPress as () => void)();
    // Optimistic BEFORE the response: rerender without flushing shows ♥.
    const optimistic = findButton(h.rerender(), 'Remove favorite');
    expect(optimistic).not.toBeNull();
    expect(optimistic!.props.accessibilityState).toEqual({ selected: true });

    await flush();
    expect(favApi.setFavorite).toHaveBeenCalledWith('m-1');
    expect(favApi.removeFavorite).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('a failed favorite reverts and reports through Alert', async () => {
    mockMedia.item = { ...MOVIE };
    favApi.setFavorite.mockRejectedValueOnce(new Error('server 500'));
    const { h, tree } = await boot();

    (findButton(tree, 'Add favorite')!.props.onPress as () => void)();
    await flush();
    const reverted = findButton(h.rerender(), 'Add favorite');
    expect(reverted).not.toBeNull();
    expect(lastAlert().title).toBe('Favorite failed');
    expect(lastAlert().message).toBe('server 500');
  });

  it('tapping a clear favorite round-trips through removeFavorite', async () => {
    mockMedia.item = { ...MOVIE, user_data: { ...MOVIE.user_data, favorite: true } };
    const { tree } = await boot();
    (findButton(tree, 'Remove favorite')!.props.onPress as () => void)();
    await flush();
    expect(favApi.removeFavorite).toHaveBeenCalledWith('m-1');
    expect(favApi.setFavorite).not.toHaveBeenCalled();
  });

  it('a star press sets N×2 and shows the numeric value', async () => {
    mockMedia.item = { ...MOVIE };
    const { h, tree } = await boot();
    const star = findButton(tree, 'Rate 6 out of 10');
    expect(star).not.toBeNull();

    (star!.props.onPress as () => void)();
    await flush();
    expect(favApi.setRating).toHaveBeenCalledWith('m-1', 6);
    expect(favApi.clearRating).not.toHaveBeenCalled();
    expect(textOf(h.rerender())).toContain('6/10');
  });

  it('re-tapping the current rating clears it (star tap is a toggle)', async () => {
    mockMedia.item = { ...MOVIE, user_data: { ...MOVIE.user_data, rating: 6 } };
    const { h, tree } = await boot();
    expect(textOf(tree)).toContain('6/10');

    (findButton(tree, 'Rate 6 out of 10')!.props.onPress as () => void)();
    await flush();
    expect(favApi.clearRating).toHaveBeenCalledWith('m-1');
    expect(favApi.setRating).not.toHaveBeenCalled();
    expect(textOf(h.rerender())).not.toContain('6/10');
  });

  it('a failed rating reverts to the previous stars', async () => {
    mockMedia.item = { ...MOVIE };
    favApi.setRating.mockRejectedValueOnce(new Error('nope'));
    const { h, tree } = await boot();

    (findButton(tree, 'Rate 8 out of 10')!.props.onPress as () => void)();
    await flush();
    expect(textOf(h.rerender())).not.toContain('8/10');
    expect(lastAlert().title).toBe('Rating failed');
  });
});

describe('MediaDetailScreen — resume comes from the continue-watching rail (phlix-mobile-ui-043)', () => {
  beforeEach(() => {
    jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
    mockMedia.item = { ...MOVIE };
    mockMedia.rail = [];
    mockDownloadService.getAllDownloads.mockReturnValue([]);
    mockNavigation.navigate.mockClear();
  });

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    jest.restoreAllMocks();
  });

  it('no rail position → plain Play, no long-press handler', async () => {
    const { tree } = await boot();
    const play = findButton(tree, 'Play');
    expect(play).not.toBeNull();
    expect(play!.props.onLongPress).toBeUndefined();

    (play!.props.onPress as () => void)();
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'm-1',
      startPosition: 0,
    });
  });

  it('rail position_ticks → Resume (ticks→seconds) + start-over long-press', async () => {
    // 150,000,000 ticks (100ns units) = 15 seconds.
    mockMedia.rail = [{ id: 'm-1', position_ticks: 150_000_000 }];
    const { tree } = await boot();

    const resume = findButton(tree, 'Resume playback');
    expect(resume).not.toBeNull();
    expect(textOf(resume!.props.children)).toContain('Resume');
    // M-MOBILE-48 law: Resume must keep a path back to the start.
    expect(typeof resume!.props.onLongPress).toBe('function');

    (resume!.props.onPress as () => void)();
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'm-1',
      startPosition: 15,
    });

    mockNavigation.navigate.mockClear();
    (resume!.props.onLongPress as () => void)();
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'm-1',
      startPosition: 0,
    });
  });

  it('a rail row for a DIFFERENT item never lights Resume', async () => {
    mockMedia.rail = [{ id: 'other-1', position_ticks: 150_000_000 }];
    const { tree } = await boot();
    expect(findButton(tree, 'Play')).not.toBeNull();
    expect(findButton(tree, 'Resume playback')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// S-mobile-once-08 (finding phlix-mobile-once-008) — the E-BOOK half of the
// old book/audiobook class. An e-book has no mobile reader (paginated text,
// page-level progress; the reader rails are web/console/Roku-only), so the
// detail screen must disclose that honestly: NO play-path control — the
// primary Play/Resume, the poster start, Cast, Download or Watch-with-friends
// — may render for this class. MOVIE legs are the two-sided control: the gate
// must not silence real playback.
//
// S-monce-028 (finding mobile-once-029) SPLIT the class: the audiobook legs
// that used to live in this describe moved to the listener suite below,
// because an audiobook is one signed audio stream and plays through the
// audio-only PlayerScreen path. The e-book legs here are UNCHANGED law; what
// S-monce-028 adds to them is the second half of its acceptance — the notice
// must name (and perform) the concrete browser hand-off.
describe('MediaDetailScreen — e-book honest gating (phlix-mobile-once-008, S-monce-028)', () => {
  const UNSUPPORTED_NOTICE = `Book: ${MOBILE_UNSUPPORTED_LABEL}`;
  const BOOK = { ...MOVIE, type: 'book' as const, name: 'Dune', stream_url: 'https://s/stream' };

  beforeEach(() => {
    jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
    mockMedia.rail = [];
    mockDownloadService.getAllDownloads.mockReturnValue([]);
    mockNavigation.navigate.mockClear();
  });

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    jest.restoreAllMocks();
  });

  // The hero poster is the real PosterCard (unmocked); the ONLY tree element
  // carrying item + width + onPress together.
  const findPoster = (tree: unknown): El | null =>
    findEl(
      tree,
      (el) =>
        !!el.props.item &&
        typeof el.props.onPress === 'function' &&
        typeof el.props.width === 'number',
    );

  it('book: no Play/Resume, no Download, no Cast, no party — notice instead', async () => {
    mockMedia.item = { ...BOOK };
    const { tree } = await boot();

    // RED-FIRST AT THE PARENT: pre-fix, the primary Play button was rendered
    // unconditionally.
    expect(findButton(tree, 'Play')).toBeNull();
    expect(findButton(tree, 'Resume playback')).toBeNull();
    expect(findButton(tree, 'Download')).toBeNull();
    expect(findButton(tree, 'Watch with friends')).toBeNull();
    expect(findEl(tree, (el) => el.type === 'CastButton')).toBeNull();

    const notice = findButton(tree, UNSUPPORTED_NOTICE);
    expect(notice).not.toBeNull();
    expect(textOf(notice!.props.children)).toContain(MOBILE_UNSUPPORTED_LABEL);

    // The poster tap must not navigate either (poster gate leg).
    const poster = findPoster(tree);
    expect(poster).not.toBeNull();
    (poster!.props.onPress as () => void)();
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
  });

  it('a resume-carrying book rail row lights nothing (no Resume leak)', async () => {
    mockMedia.item = { ...BOOK };
    mockMedia.rail = [{ id: 'm-1', position_ticks: 150_000_000 }];
    const { tree } = await boot();
    expect(findButton(tree, 'Resume playback')).toBeNull();
    expect(findButton(tree, 'Resume listening')).toBeNull();
    expect(findButton(tree, 'Play')).toBeNull();
    expect(findButton(tree, 'Listen')).toBeNull();
    expect(textOf(tree)).toContain(MOBILE_UNSUPPORTED_LABEL);
  });

  it('a book whose spine surfaces a chapters rail shows NO seek list', async () => {
    // S-monce-028: the chapter rows are press doors into PlayerScreen
    // (handleChapterPress navigates with the offset). For a text-only item
    // with no stream, that door is exactly the dead end the class notice
    // exists to avoid — so the rail stays hidden for the gated class.
    mockMedia.item = { ...BOOK };
    mockMarkerApi.getPlaybackInfo.mockResolvedValueOnce({
      markers: [],
      chapters: [{ start_seconds: 60, title: 'Chapter 1' }],
    });
    const { tree } = await boot();
    expect(textOf(tree)).not.toContain('Chapters');
    expect(findButton(tree, 'Chapter 1: Chapter 1 at 1:00')).toBeNull();
  });

  // ── S-monce-028 acceptance: "e-books stay gated but the notice names the
  // concrete browser handoff" ──────────────────────────────────────────────
  it('the gated notice carries a live browser hand-off door for THIS book', async () => {
    // RED-FIRST: pre-fix the notice was inert copy ("Read and listen on the
    // web, console or Roku app") with nothing to press.
    mockMedia.item = { ...BOOK };
    const openUrlSpy = jest
      .spyOn(Linking, 'openURL')
      .mockResolvedValue(undefined);
    // spyOn hands back the SAME mock every leg, so its call history leaks
    // across tests (the trailer suite above notes this too); clear it.
    openUrlSpy.mockClear();

    const { tree } = await boot();
    const door = findButton(tree, 'Read Dune in the browser');
    expect(door).not.toBeNull();
    expect(door!.props.accessibilityRole).toBe('link');
    expect(textOf(door!.props.children)).toContain('Read in browser');

    // The hand-off is CONCRETE: the server's own web-reader route for this
    // exact book id, joined through the absolutizeApiPath choke point (the
    // stub root below proves the join, not a hand-rolled base URL).
    (door!.props.onPress as () => void)();
    expect(openUrlSpy).toHaveBeenCalledTimes(1);
    expect(openUrlSpy).toHaveBeenCalledWith(
      'https://server.invalid/app/books/m-1/read',
    );
  });

  it('a refused hand-off surfaces the target through Alert, not a silent drop', async () => {
    mockMedia.item = { ...BOOK };
    const openUrlSpy = jest
      .spyOn(Linking, 'openURL')
      .mockRejectedValueOnce(new Error('no handler'));
    // Same shared-smock caveat as the leg above: clear the prior press's call.
    openUrlSpy.mockClear();

    const { tree } = await boot();
    (findButton(tree, 'Read Dune in the browser')!.props.onPress as () => void)();
    await flush();

    expect(openUrlSpy).toHaveBeenCalledTimes(1);
    const alert = lastAlert();
    expect(alert.title).toBe('Unable to open link');
    expect(alert.message).toBe('https://server.invalid/app/books/m-1/read');
  });

  it('CONTROL: a movie still gets Play, poster navigation and Download', async () => {
    mockMedia.item = { ...MOVIE };
    const { tree } = await boot();

    const play = findButton(tree, 'Play');
    expect(play).not.toBeNull();
    (play!.props.onPress as () => void)();
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'm-1',
      startPosition: 0,
    });
    mockNavigation.navigate.mockClear();

    const poster = findPoster(tree);
    (poster!.props.onPress as () => void)();
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'm-1',
      startPosition: 0,
    });

    expect(findButton(tree, 'Download')).not.toBeNull();
    expect(textOf(tree)).not.toContain(MOBILE_UNSUPPORTED_LABEL);
    // Two-sided: the listener copy belongs to the audiobook class only.
    expect(findButton(tree, MOBILE_LISTENER_LABEL)).toBeNull();
    expect(findButton(tree, 'Read in browser')).toBeNull();
    expect(findButton(tree, 'Read Ghost Movie in the browser')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// S-monce-028 (finding mobile-once-029) — the audiobook LISTENER half of the
// split class: audiobook items play through the audio-only PlayerScreen path
// (the MusicAlbumScreen precedent — same navigate('Player', {itemId,
// startPosition}) door a music track rides) with resume position + progress
// markers, and their OWN per-class affordance rules:
//   · primary action reads "Listen" / "Resume listening" (honest verb for an
//     audio-only class; the press legs are the same handlers every playable
//     item uses);
//   · resume position rides the continue-watching rail exactly like a movie or
//     track (the server's rail SQL is type-agnostic — playback_state rows,
//     which PlayerScreen's progress reporter earns for an audiobook the same
//     way it does for a track);
//   · progress markers ride the playback-info chapters rail — listed on
//     detail as seek doors, painted on PlayerScreen's scrub bar by the path's
//     own loadMarkers feeder;
//   · Cast / Download / Watch Party are RELEASED (the class now has a stream
//     AND a player to open it in — every leg below pins that release), while
//     the e-book half of the old class keeps its suppression in the describe
//     above.
describe('MediaDetailScreen — audiobook listener on the audio path (S-monce-028)', () => {
  const AUDIOBOOK = { ...MOVIE, type: 'audiobook' as const, name: 'Dune (audio)', stream_url: 'https://s/stream' };

  beforeEach(() => {
    jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
    mockMedia.item = { ...AUDIOBOOK };
    mockMedia.rail = [];
    mockDownloadService.getAllDownloads.mockReturnValue([]);
    mockNavigation.navigate.mockClear();
    mockMarkerApi.getPlaybackInfo.mockReset().mockResolvedValue({ markers: [], chapters: [] });
  });

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    jest.restoreAllMocks();
  });

  const findPoster = (tree: unknown): El | null =>
    findEl(
      tree,
      (el) =>
        !!el.props.item &&
        typeof el.props.onPress === 'function' &&
        typeof el.props.width === 'number',
    );

  it('SSOT: the listener affordance copy is the word "Listen"', () => {
    // Pinned verbatim (the MOBILE_UNSUPPORTED_LABEL idiom): the buttons below
    // look the constant up, so this leg is what catches a silent copy move.
    expect(MOBILE_LISTENER_LABEL).toBe('Listen');
  });

  it('audiobook lights a primary action and the notice is GONE', async () => {
    // RED-FIRST AT THE PARENT: pre-split, this item was the gated class — no
    // play-path control rendered at all and the notice stood in its place.
    const { tree } = await boot();
    const listen = findButton(tree, MOBILE_LISTENER_LABEL);
    expect(listen).not.toBeNull();
    expect(textOf(listen!.props.children)).toContain(MOBILE_LISTENER_LABEL);
    expect(textOf(tree)).not.toContain(MOBILE_UNSUPPORTED_LABEL);

    // The press is the ORDINARY PlayerScreen door — the audio-only path,
    // addressed by the audiobook's own media id (no new player, no reader
    // rails, no /audiobooks endpoint on the client).
    (listen!.props.onPress as () => void)();
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'm-1',
      startPosition: 0,
    });
  });

  it('the poster starts listening too (same door as the primary action)', async () => {
    const { tree } = await boot();
    const poster = findPoster(tree);
    expect(poster).not.toBeNull();
    (poster!.props.onPress as () => void)();
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'm-1',
      startPosition: 0,
    });
  });

  it('resume position: rail ticks light "Resume listening" and seek the stream', async () => {
    // 150,000,000 ticks (100ns units) = 15 seconds — the same boundary
    // conversion every playable item rides (C17 law, ticks→seconds at the
    // navigation edge only).
    mockMedia.rail = [{ id: 'm-1', position_ticks: 150_000_000 }];
    const { tree } = await boot();

    const resume = findButton(tree, 'Resume listening');
    expect(resume).not.toBeNull();
    expect(textOf(resume!.props.children)).toContain('Resume');
    // M-MOBILE-48 law holds for the listener class: Resume keeps a start-over.
    expect(typeof resume!.props.onLongPress).toBe('function');

    (resume!.props.onPress as () => void)();
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'm-1',
      startPosition: 15,
    });

    mockNavigation.navigate.mockClear();
    (resume!.props.onLongPress as () => void)();
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'm-1',
      startPosition: 0,
    });
  });

  it('progress markers: the chapters rail lists seek doors into the stream', async () => {
    // The playback-info chapters rail is the listener's progress-marker
    // surface on detail; a press navigates the SAME PlayerScreen door at the
    // chapter offset (the console client's chapter-seek-into-one-stream model
    // — AudiobookDetailScreen emits a start offset for exactly this).
    mockMarkerApi.getPlaybackInfo.mockResolvedValueOnce({
      markers: [],
      chapters: [
        { start_seconds: 60, title: 'Chapter 1' },
        { start_seconds: 3661, title: 'Chapter 2' },
      ],
    });
    const { tree } = await boot();

    expect(textOf(tree)).toContain('Chapters');
    const ch1 = findButton(tree, 'Chapter 1: Chapter 1 at 1:00');
    expect(ch1).not.toBeNull();
    (ch1!.props.onPress as () => void)();
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'm-1',
      startPosition: 60,
    });

    mockNavigation.navigate.mockClear();
    const ch2 = findButton(tree, 'Chapter 2: Chapter 2 at 1:01:01');
    expect(ch2).not.toBeNull();
    (ch2!.props.onPress as () => void)();
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'm-1',
      startPosition: 3661,
    });
  });

  it('Cast is released for the listener class (stream-bearing audio leaf)', async () => {
    // RED-FIRST: pre-split the audiobook was suppressed wholesale here.
    // Post-split it passes the same gate a movie passes — it has a signed
    // stream and every CastManager backend speaks audio (AirPlay's
    // audio_url leg, DLNA's audioItem).
    const { tree } = await boot();
    expect(findEl(tree, (el) => el.type === 'CastButton')).not.toBeNull();
  });

  it('Download is released for the listener class', async () => {
    // The old suppression reason ("no mobile reader to open a downloaded file
    // in") died with the split: a completed download plays through the same
    // PlayerScreen path via S-ui-18's local resolve — like a track always has.
    const { tree } = await boot();
    expect(findButton(tree, 'Download')).not.toBeNull();
  });

  it('Watch Party is released for the listener class', async () => {
    // SyncPlay is position-based and media-type agnostic server-side (zero
    // type gates under Session/SyncPlay), and a track — the sibling this
    // class now rides — has always been offered a party.
    const { tree } = await boot();
    expect(findButton(tree, 'Watch with friends')).not.toBeNull();
  });

  it('a streamless audiobook row still gets no Cast (allowlist leg intact)', async () => {
    // Two-sided for the release above: Cast needs the signed URL, and the
    // split did NOT replace the stream_url condition with a type test.
    mockMedia.item = { ...AUDIOBOOK, stream_url: undefined };
    const { tree } = await boot();
    expect(findEl(tree, (el) => el.type === 'CastButton')).toBeNull();
    // The listener action itself stays (it mints its own stream via
    // PlayerScreen's lifecycle, same as every playable item).
    expect(findButton(tree, MOBILE_LISTENER_LABEL)).not.toBeNull();
  });
});

// ── S-mobile-once-36b (finding phlix-mobile-once-036, priorities 1 + 3) ────
//
// Part-1 landed the wiring; these are the screen-level behavioral legs the
// acceptance demands ("each priority has a live call site + mocked unit
// tests") — the toggle's optimistic/revert/busy contract through the REAL
// handleToggleWatched, and the detail extras through the REAL generation-
// guarded effect. Handles come back via the __-prefixed factory exports.

type MarkDoor = {
  markWatched: jest.Mock;
  markUnwatched: jest.Mock;
};
const mockPlayback = (
  jest.requireMock('../../api/PlaybackManager') as {
    __playbackManager: MarkDoor;
  }
).__playbackManager;

type ExtrasDoor = {
  getTrailers: jest.Mock;
  getSimilar: jest.Mock;
};
const mockUserApi = (
  jest.requireMock('../../api/UserManager') as { __userManager: ExtrasDoor }
).__userManager;

const watchedToggle = (tree: unknown): El | null =>
  findButton(tree, 'Mark as watched') ??
  findButton(tree, 'Mark as unwatched');

describe('MediaDetailScreen — manual watched marking (S-mobile-once-36 priority 1)', () => {
  beforeEach(() => {
    jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
    mockMedia.item = { ...MOVIE };
    mockMedia.rail = [];
    mockDownloadService.getAllDownloads.mockReturnValue([]);
    mockNavigation.navigate.mockClear();
    mockPlayback.markWatched.mockReset().mockResolvedValue(undefined);
    mockPlayback.markUnwatched.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    jest.restoreAllMocks();
  });

  it('seeds the toggle from the server watched flag (unwatched leg)', async () => {
    const { tree } = await boot();
    const button = watchedToggle(tree);
    expect(button).not.toBeNull();
    expect(button!.props.accessibilityLabel).toBe('Mark as watched');
    expect(button!.props.accessibilityState).toEqual({ selected: false });
  });

  it('seeds the toggle as marked when user_data.watched is true', async () => {
    mockMedia.item = {
      ...MOVIE,
      user_data: { ...MOVIE.user_data, watched: true },
    };
    const { tree } = await boot();
    const button = watchedToggle(tree);
    expect(button!.props.accessibilityLabel).toBe('Mark as unwatched');
    expect(button!.props.accessibilityState).toEqual({ selected: true });
  });

  it('marks watched: optimistic flip while the POST is in flight, busy-armed, one call', async () => {
    const { h, tree } = await boot();
    let release!: () => void;
    mockPlayback.markWatched.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        release = resolve;
      })
    );

    (watchedToggle(tree)!.props.onPress as () => void)();
    const inflight = h.rerender();

    // Optimistic door: the tree already reads marked BEFORE the response.
    expect(
      findButton(inflight, 'Mark as unwatched')
    ).not.toBeNull();
    expect(mockPlayback.markWatched).toHaveBeenCalledTimes(1);
    expect(mockPlayback.markWatched).toHaveBeenCalledWith('m-1');
    expect(mockPlayback.markUnwatched).not.toHaveBeenCalled();

    // Busy door: while in flight the button is disabled and its own closure
    // refuses a second dispatch (never reached here as RN disables presses —
    // the direct call proves the guard lives in the handler, not the prop).
    const busyButton = findButton(inflight, 'Mark as unwatched')!;
    expect(busyButton.props.disabled).toBe(true);
    (busyButton.props.onPress as () => void)();
    expect(mockPlayback.markWatched).toHaveBeenCalledTimes(1);

    release();
    await flush();
    const settled = h.rerender();
    expect(findButton(settled, 'Mark as unwatched')).not.toBeNull();
    expect(RNAlert.alert).not.toHaveBeenCalled();
    expect(findButton(settled, 'Mark as unwatched')!.props.disabled).toBe(
      false
    );
  });

  it('un-marks through the sibling door (POST /unwatched) and flips back', async () => {
    mockMedia.item = {
      ...MOVIE,
      user_data: { ...MOVIE.user_data, watched: true },
    };
    const { h, tree } = await boot();

    (watchedToggle(tree)!.props.onPress as () => void)();
    await flush();
    const settled = h.rerender();

    expect(mockPlayback.markUnwatched).toHaveBeenCalledWith('m-1');
    expect(mockPlayback.markWatched).not.toHaveBeenCalled();
    expect(findButton(settled, 'Mark as watched')).not.toBeNull();
    expect(RNAlert.alert).not.toHaveBeenCalled();
  });

  it('reverts the optimistic flip and surfaces the failure on a rejected mark', async () => {
    const { h, tree } = await boot();
    mockPlayback.markWatched.mockRejectedValueOnce(
      new Error('network down')
    );

    (watchedToggle(tree)!.props.onPress as () => void)();
    await flush();
    const settled = h.rerender();

    // Back to the seed value — the failed mark never lands.
    expect(findButton(settled, 'Mark as watched')).not.toBeNull();
    expect(
      findButton(settled, 'Mark as unwatched')
    ).toBeNull();
    const alert = lastAlert();
    expect(alert.title).toBe('Watched failed');
    expect(alert.message).toBe('network down');
  });
});

describe('MediaDetailScreen — detail extras: Trailers / Similar (S-mobile-once-36 priority 3)', () => {
  beforeEach(() => {
    jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
    mockMedia.item = { ...MOVIE };
    mockMedia.rail = [];
    mockDownloadService.getAllDownloads.mockReturnValue([]);
    mockNavigation.navigate.mockClear();
    mockUserApi.getTrailers.mockReset().mockResolvedValue([]);
    mockUserApi.getSimilar.mockReset().mockResolvedValue([]);
  });

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    jest.restoreAllMocks();
  });

  it('renders nothing for either section while both lists are empty', async () => {
    const { tree } = await boot();
    expect(mockUserApi.getTrailers).toHaveBeenCalledWith('m-1');
    expect(mockUserApi.getSimilar).toHaveBeenCalledWith('m-1');
    expect(textOf(tree)).not.toContain('Trailers');
    expect(textOf(tree)).not.toContain('Similar Titles');
  });

  it('paints informational trailer cards and navigable similar cards', async () => {
    mockUserApi.getTrailers.mockResolvedValue([
      {
        id: 't-1',
        title: 'Official Trailer',
        source: 'youtube',
        quality: '1080p',
        url: 'https://youtu.be/x',
      },
    ]);
    mockUserApi.getSimilar.mockResolvedValue([
      { id: 's-1', title: 'Similar One', year: 2020, posterUrl: null },
    ]);

    const { tree } = await boot();

    // Title + source/quality meta still render; S-monce-023 turned the
    // url-carrying card into a press door (its legs are below).
    expect(textOf(tree)).toContain('Trailers');
    expect(textOf(tree)).toContain('Official Trailer');
    expect(textOf(tree)).toContain('youtube · 1080p');

    // Similar rows are navigable cards — camelCase posterUrl is the wire
    // truth; the press doors straight back into MediaDetail with the row id.
    expect(textOf(tree)).toContain('Similar Titles');
    const card = findButton(tree, 'Open similar title Similar One');
    expect(card).not.toBeNull();
    (card!.props.onPress as () => void)();
    expect(mockNavigation.navigate).toHaveBeenCalledWith('MediaDetail', {
      itemId: 's-1',
    });
  });

  it('hides both sections gracefully when a rail rejects (best-effort effect)', async () => {
    mockUserApi.getTrailers.mockRejectedValueOnce(new Error('boom'));
    mockUserApi.getSimilar.mockResolvedValue([
      { id: 's-1', title: 'Similar One', year: 2020, posterUrl: null },
    ]);

    const { tree } = await boot();

    // A rejected rail swallows to []: the survivor still paints, nothing
    // Alerts, the failure never reaches the user.
    expect(textOf(tree)).not.toContain('Trailers');
    expect(textOf(tree)).toContain('Similar Titles');
    expect(RNAlert.alert).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// S-monce-023 (finding mobile-once-024) — trailer cards are press doors.
// An http(s)-urlled card must hand its WIRE url to Linking.openURL (the
// AboutScreen door); the card carries a visible press affordance; a row whose
// url is not http(s) (the server's local rows carry a file:// url) stays a
// plain informational card.
describe('MediaDetailScreen — trailer cards open the trailer (S-monce-023)', () => {
  let openUrlSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
    openUrlSpy = jest
      .spyOn(Linking, 'openURL')
      .mockResolvedValue(undefined);
    // spyOn hands back the SAME mock every leg, so its call history would
    // otherwise leak across tests; each leg asserts its own presses only.
    openUrlSpy.mockClear();
    mockMedia.item = { ...MOVIE };
    mockMedia.rail = [];
    mockDownloadService.getAllDownloads.mockReturnValue([]);
    mockNavigation.navigate.mockClear();
    mockUserApi.getTrailers.mockReset().mockResolvedValue([]);
    mockUserApi.getSimilar.mockReset().mockResolvedValue([]);
  });

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    jest.restoreAllMocks();
  });

  it('pressing a url-carrying card calls Linking.openURL with the wire URL', async () => {
    mockUserApi.getTrailers.mockResolvedValue([
      {
        id: 't-1',
        title: 'Official Trailer',
        source: 'youtube',
        quality: '1080p',
        url: 'https://youtu.be/x',
      },
    ]);

    const { tree } = await boot();

    // The press affordance: an accessibility-labelled link role + a visible
    // "Watch Trailer" line on the card.
    const card = findButton(tree, 'Play trailer Official Trailer');
    expect(card).not.toBeNull();
    expect(card!.props.accessibilityRole).toBe('link');
    expect(textOf(card!.props.children)).toContain('Watch Trailer');

    // RED-FIRST AT THE PARENT: pre-fix the card was a bare View with no
    // onPress, so there was no door to press and openURL never fired.
    (card!.props.onPress as () => void)();
    expect(openUrlSpy).toHaveBeenCalledTimes(1);
    expect(openUrlSpy).toHaveBeenCalledWith('https://youtu.be/x');
  });

  it('a refused open surfaces the target through Alert, not a silent drop', async () => {
    mockUserApi.getTrailers.mockResolvedValue([
      { id: 't-1', title: 'Teaser', url: 'https://youtu.be/nope' },
    ]);
    openUrlSpy.mockRejectedValueOnce(new Error('no handler'));

    const { tree } = await boot();
    (findButton(tree, 'Play trailer Teaser')!.props.onPress as () => void)();
    await flush();

    const alert = lastAlert();
    expect(alert.title).toBe('Unable to open link');
    expect(alert.message).toBe('https://youtu.be/nope');
  });

  it('a local trailer row (file:// url, the real wire shape) stays an informational card', async () => {
    // The server populates `url` for local rows too — TrailerResolver
    // emits 'url' => 'file://' . $path with is_local/file_path — so the
    // door must gate on the scheme, not on url presence. Red against the
    // pre-fix url-non-empty gate; green against the http(s) gate.
    mockUserApi.getTrailers.mockResolvedValue([
      {
        id: 't-2',
        title: 'Local Clip',
        source: 'local',
        is_local: true,
        url: 'file:///media/trailers/clip.mp4',
        file_path: '/media/trailers/clip.mp4',
      },
    ]);

    const { tree } = await boot();

    // No press door, no affordance, nothing handed to Linking.
    expect(textOf(tree)).toContain('Local Clip');
    expect(findButton(tree, 'Play trailer Local Clip')).toBeNull();
    expect(textOf(tree)).not.toContain('Watch Trailer');
    expect(openUrlSpy).not.toHaveBeenCalled();
  });

  it('a foreign-scheme row (content://) never arms the door either', async () => {
    // client.ts foreign-scheme law (review mobile__secnet m4): a
    // scheme-bearing non-http(s) server string must not reach a URL
    // opener. Belt for any scheme the local scan could one day carry.
    mockUserApi.getTrailers.mockResolvedValue([
      { id: 't-3', title: 'Android Clip', url: 'content://media/clip.mp4' },
    ]);

    const { tree } = await boot();

    expect(textOf(tree)).toContain('Android Clip');
    expect(findButton(tree, 'Play trailer Android Clip')).toBeNull();
    expect(textOf(tree)).not.toContain('Watch Trailer');
    expect(openUrlSpy).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// S-mui-028 (finding mobile-ui-036) — download-task identity guard. The E4
// subscription re-derives this item's task on EVERY service event, and
// getAllDownloads() hands back a fresh array each call. The screen-side
// contract the seat sets: when the derived task is the SAME reference the
// state already holds, the subscription must not schedule another render
// (the prev===task bail-out). The host counts state writes that would
// schedule a render, so this is a live render-count assertion, not a grep.
describe('MediaDetailScreen — download-task identity guard (S-mui-028 / mobile-ui-036)', () => {
  let listeners: Array<() => void>;

  beforeEach(() => {
    jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
    mockMedia.item = { ...MOVIE };
    mockMedia.rail = [];
    listeners = [];
    // Fresh ARRAY per call (the real service contract) holding the SAME task
    // object — the identical-reference case the guard must bail on.
    mockDownloadService.getAllDownloads.mockImplementation(() => [
      COMPLETED_TASK,
    ]);
    mockDownloadService.subscribe.mockImplementation((fn: () => void) => {
      listeners.push(fn);
      return () => {
        listeners = listeners.filter((l) => l !== fn);
      };
    });
    mockNavigation.navigate.mockClear();
  });

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    jest.restoreAllMocks();
    // subscribe defaults back to the inert stub so no later describe can
    // trip on a stale listener list.
    mockDownloadService.subscribe.mockImplementation(() => () => undefined);
  });

  it('two identical-reference sync() calls add zero re-renders on top of the mount one', async () => {
    const h = new HookHost();
    mountedHost = h;
    h.render(() => (MediaDetailScreen as unknown as () => unknown)());
    await flush();
    h.rerender();

    // The screen subscribed exactly once and the mount sync() committed the
    // task — the one legitimate render (undefined → task).
    expect(listeners).toHaveLength(1);
    expect(textOf(h.tree)).toContain('Downloaded ✓');

    const before = h.commits;
    listeners[0]();
    listeners[0]();
    // RED-FIRST AT THE PARENT: pre-fix the effect stored the derived
    // reference unconditionally — `setDownloadTask(task)` — so every service
    // event wrote state and scheduled a render of the whole detail tree.
    expect(h.commits).toBe(before);
  });

  it('a genuinely different task still re-renders (guard is identity, not staleness)', async () => {
    const h = new HookHost();
    mountedHost = h;
    h.render(() => (MediaDetailScreen as unknown as () => unknown)());
    await flush();
    h.rerender();

    const CHANGED = makeTask({ status: 'downloading', progress: 0.4 });
    mockDownloadService.getAllDownloads.mockImplementation(() => [CHANGED]);

    const before = h.commits;
    listeners[0]();
    expect(h.commits).toBe(before + 1);
    expect(textOf(h.rerender())).toContain('Downloading 40%');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// S-monce-009 (finding mobile-once-006) — a SERIES Play resolves an EPISODE.
// A series is a container with no stream, so its Play/Resume button must never
// hand the container id to PlayerScreen (the old dead-end). These legs drive
// the REAL screen wiring through the REAL resolver (its two legs are unit-
// pinned in autoplayNextEpisode.test.ts); here we pin that the SCREEN
// navigates the resolved episode id and never the container. The two wire
// reads the resolver makes — getNextUp (leg 1) and browseMedia (leg 2) — are
// the mocked managers, so no axios is reached.
describe('MediaDetailScreen — series Play resolves an episode (S-monce-009)', () => {
  const SERIES = {
    id: 'tv-1',
    type: 'series',
    name: 'Ghost Series',
    genres: [],
    user_data: { favorite: false, rating: null, like_level: 0, watched: false },
  };
  const mockUserSeries = (
    jest.requireMock('../../api/UserManager') as {
      __userManager: { getNextUp: jest.Mock };
    }
  ).__userManager;
  const mockLibSeries = (
    jest.requireMock('../../api/LibraryManager') as {
      __libraryManager: { browseMedia: jest.Mock };
    }
  ).__libraryManager;

  beforeEach(() => {
    jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
    // The screen reads the SERIES id from route params; point it at the
    // fixture and restore the movie default afterwards.
    mockRouteParams.itemId = 'tv-1';
    mockMedia.item = { ...SERIES };
    mockMedia.rail = [];
    mockDownloadService.getAllDownloads.mockReturnValue([]);
    mockNavigation.navigate.mockClear();
    mockUserSeries.getNextUp.mockReset().mockResolvedValue([]);
    mockLibSeries.browseMedia.mockReset().mockResolvedValue({ items: [] });
  });

  afterEach(() => {
    mockRouteParams.itemId = 'm-1';
    mountedHost?.unmount();
    mountedHost = null;
    jest.restoreAllMocks();
  });

  it('leg 1: a next-up row for this series navigates the RESOLVED episode', async () => {
    // Flat-show row whose parent IS the series → membership confirmed without a
    // season detail read; its position_ticks ride through as the resume point.
    mockUserSeries.getNextUp.mockResolvedValue([
      { id: 'ep-9', type: 'episode', parent_id: 'tv-1', position_ticks: 250_000_000 },
    ]);
    const { tree } = await boot();

    const play = findButton(tree, 'Play');
    expect(play).not.toBeNull();
    (play!.props.onPress as () => void)();
    await flush();

    // 250,000,000 ticks (100ns) = 25 seconds on the RESOLVED episode.
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'ep-9',
      startPosition: 25,
    });
    // THE LAW: the container id never reaches the player.
    expect(mockNavigation.navigate.mock.calls.every(([, p]) => (p as { itemId: string }).itemId !== 'tv-1')).toBe(true);
  });

  it('leg 2: an empty next-up rail walks to the first episode of the first season', async () => {
    mockUserSeries.getNextUp.mockResolvedValue([]);
    mockLibSeries.browseMedia.mockImplementation(({ parentId }: { parentId: string }) => {
      if (parentId === 'tv-1') {
        return Promise.resolve({
          items: [
            { id: 's2', type: 'season', parent_id: 'tv-1', season_number: 2 },
            { id: 's1', type: 'season', parent_id: 'tv-1', season_number: 1 },
          ],
        });
      }
      if (parentId === 's1') {
        return Promise.resolve({
          items: [
            { id: 'e2', type: 'episode', parent_id: 's1', episode_number: 2 },
            { id: 'e1', type: 'episode', parent_id: 's1', episode_number: 1 },
          ],
        });
      }
      return Promise.resolve({ items: [] });
    });
    const { tree } = await boot();

    (findButton(tree, 'Play')!.props.onPress as () => void)();
    await flush();

    // First NUMBERED season (s1), first ORDERED episode (e1), fresh start.
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'e1',
      startPosition: 0,
    });
    expect(mockNavigation.navigate.mock.calls.every(([, p]) => (p as { itemId: string }).itemId !== 'tv-1')).toBe(true);
  });

  it('Resume button (container rail position) resolves the episode and follows ITS progress', async () => {
    // The CONTAINER carries a continue-watching row → button reads Resume;
    // pressing it must start the resolved episode, not the container.
    mockMedia.rail = [{ id: 'tv-1', position_ticks: 100_000_000 }];
    mockUserSeries.getNextUp.mockResolvedValue([
      { id: 'ep-9', type: 'episode', parent_id: 'tv-1', position_ticks: 250_000_000 },
    ]);
    const { tree } = await boot();

    const resume = findButton(tree, 'Resume playback');
    expect(resume).not.toBeNull();
    (resume!.props.onPress as () => void)();
    await flush();

    // The episode's own 25s outranks the container's 10s.
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'ep-9',
      startPosition: 25,
    });
  });

  it('long-press start-over zeroes the resolved episode (M-MOBILE-48 arm survives)', async () => {
    mockMedia.rail = [{ id: 'tv-1', position_ticks: 100_000_000 }];
    mockUserSeries.getNextUp.mockResolvedValue([
      { id: 'ep-9', type: 'episode', parent_id: 'tv-1', position_ticks: 250_000_000 },
    ]);
    const { tree } = await boot();

    const resume = findButton(tree, 'Resume playback');
    expect(typeof resume!.props.onLongPress).toBe('function');
    (resume!.props.onLongPress as () => void)();
    await flush();

    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'ep-9',
      startPosition: 0,
    });
  });

  it('an empty series surfaces "Nothing to play" and never navigates the container', async () => {
    mockUserSeries.getNextUp.mockResolvedValue([]);
    mockLibSeries.browseMedia.mockResolvedValue({ items: [] });
    const { tree } = await boot();

    (findButton(tree, 'Play')!.props.onPress as () => void)();
    await flush();

    expect(mockNavigation.navigate).not.toHaveBeenCalled();
    const alert = lastAlert();
    expect(alert.title).toBe('Nothing to play');
  });

  it('CONTROL: a movie Play still navigates its own id unchanged (no series leak)', async () => {
    mockRouteParams.itemId = 'm-1';
    mockMedia.item = { ...MOVIE };
    const { tree } = await boot();

    (findButton(tree, 'Play')!.props.onPress as () => void)();

    // Movies navigate synchronously — no resolver round-trip.
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'm-1',
      startPosition: 0,
    });
    expect(mockUserSeries.getNextUp).not.toHaveBeenCalled();
  });
});

// S-monce-025 (finding mobile-once-026): the season "Download all" batch
// door. The button rides the service's enqueueBatch with EVERY episode of
// the selected season (not just the shown window) and the season name as
// the batch label; the queue/dedupe laws themselves are pinned in
// services/__tests__/DownloadService.batch.test.ts.
describe('MediaDetailScreen — season "Download all" batch (S-monce-025)', () => {
  const SERIES = {
    id: 'tv-1',
    type: 'series',
    name: 'Ghost Series',
    genres: [],
    user_data: { favorite: false, rating: null, like_level: 0, watched: false },
  };
  const SEASON = {
    id: 's1',
    type: 'season',
    name: 'Season 1',
    parent_id: 'tv-1',
    season_number: 1,
    genres: [],
  };
  const EPISODES = [
    { id: 'e1', type: 'episode', name: 'Ep One', parent_id: 's1', season_number: 1, episode_number: 1, genres: [] },
    { id: 'e2', type: 'episode', name: 'Ep Two', parent_id: 's1', season_number: 1, episode_number: 2, genres: [] },
    { id: 'e3', type: 'episode', name: 'Ep Three', parent_id: 's1', season_number: 1, episode_number: 3, genres: [] },
  ];
  const mockLibSeasons = (
    jest.requireMock('../../api/LibraryManager') as {
      __libraryManager: { getSeasons: jest.Mock; getEpisodes: jest.Mock };
    }
  ).__libraryManager;

  beforeEach(() => {
    jest.spyOn(RNAlert, 'alert').mockImplementation(() => undefined);
    mockRouteParams.itemId = 'tv-1';
    mockMedia.item = { ...SERIES };
    mockMedia.rail = [];
    mockDownloadService.getAllDownloads.mockReturnValue([]);
    mockDownloadService.enqueueBatch.mockReset().mockResolvedValue([]);
    mockNavigation.navigate.mockClear();
    mockLibSeasons.getSeasons.mockReset().mockResolvedValue([SEASON]);
    mockLibSeasons.getEpisodes.mockReset().mockResolvedValue(EPISODES);
  });

  afterEach(() => {
    mockRouteParams.itemId = 'm-1';
    mountedHost?.unmount();
    mountedHost = null;
    jest.restoreAllMocks();
  });

  it('pressing "Download all" feeds every episode through the batch door, labelled with the season', async () => {
    const { h } = await boot();
    // The episode list rides a CHAINED effect (details → season selection →
    // loadEpisodes), so one more settle+rerender is needed before the season
    // section (and its batch door) paints.
    await flush();
    const tree = h.rerender();

    const batch = findButton(tree, 'Download all episodes');
    expect(batch).not.toBeNull();
    expect(textOf(batch!.props.children)).toContain('Download all');

    (batch!.props.onPress as () => void)();

    expect(mockDownloadService.enqueueBatch).toHaveBeenCalledTimes(1);
    const [items, opts] = mockDownloadService.enqueueBatch.mock.calls[0];
    expect((items as Array<{ id: string }>).map((e) => e.id)).toEqual(['e1', 'e2', 'e3']);
    expect(opts).toEqual({ batch: 'Season 1' });
  });

  it('a movie detail carries no batch button (series-only affordance)', async () => {
    mockRouteParams.itemId = 'm-1';
    mockMedia.item = { ...MOVIE };
    const { tree } = await boot();

    expect(findButton(tree, 'Download all episodes')).toBeNull();
    expect(mockDownloadService.enqueueBatch).not.toHaveBeenCalled();
  });
});
