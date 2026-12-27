/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/renderMemoSweep.test.tsx
//
// S-mui-023 (findings mobile-ui-027/028/029/030): the render-derivation
// memoization sweep. Four screens rebuilt derived values on EVERY render —
// a Map, a sorted array + order table, a page element tree, a filter pass —
// where the inputs had not moved. This file pins each site with the law the
// seat demands: an allocation/render-count pin (identity stability through a
// deps-respecting HookHost, or an honest source-order pin where the value is
// module-private) plus the behavior the refactor must not move.
//
// Repo convention (no react-test-renderer/RNTL): drive the screen function
// through the slot-backed hook host and inspect the REAL element tree — the
// photoViewer.saveShare.test.tsx harness, deps-respecting (the play-test
// host's useMemo/useCallback are identity-transparent and cannot convict a
// missing memo).

import fs from 'fs';
import path from 'path';
import type { Photo } from '../../types/photo';
import type { Album, Artist } from '../../types/music';

// ── controlled hook host (ported from photoViewer.saveShare.test.tsx) ──────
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

  useMemo<F>(fn: () => F, deps?: unknown[]): F {
    const i = this.cursor++;
    const prev = this.slots[i] as { value: F; deps?: unknown[] } | undefined;
    const same =
      !!prev &&
      !!deps &&
      !!prev.deps &&
      deps.length === prev.deps.length &&
      deps.every((d, j) => Object.is(d, (prev.deps as unknown[])[j]));
    if (same) return prev!.value;
    const value = fn();
    this.slots[i] = { value, deps };
    return value;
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

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) => mockHost.current!.useState(init as never),
    useRef: (init: unknown) => mockHost.current!.useRef(init),
    useCallback: (fn: unknown, deps?: unknown[]) =>
      mockHost.current!.useCallback(fn, deps),
    useMemo: (fn: () => unknown, deps?: unknown[]) =>
      mockHost.current!.useMemo(fn, deps),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

// Deterministic RN surface — the element types + hooks the three screens
// touch (closed literal per the useAppActiveInterval.test.ts precedent).
const mockAlert = { alert: jest.fn() };
jest.mock('react-native', () => ({
  View: 'View',
  FlatList: 'FlatList',
  TouchableOpacity: 'TouchableOpacity',
  Text: 'Text',
  Image: 'Image',
  Alert: { alert: (...args: unknown[]) => mockAlert.alert(...args) },
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  useWindowDimensions: () => ({ width: 400, height: 800 }),
  AppState: {
    currentState: 'active',
    addEventListener: (_type: string, _handler: unknown) => ({
      remove: jest.fn(),
    }),
  },
}));

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({
    params: { albumId: 'album-1', libraryId: 'lib-1', startIndex: 0 },
  }),
}));

jest.mock('../../components/layout', () => ({
  SafeContainer: 'SafeContainer',
  STACK_EDGES: [],
}));
jest.mock('../../components/ui/EmptyState', () => ({ EmptyState: 'EmptyState' }));
jest.mock('../../components/ui/LoadingSpinner', () => ({
  LoadingSpinner: 'LoadingSpinner',
}));
jest.mock('../../components/ui/ErrorView', () => ({ ErrorView: 'ErrorView' }));
jest.mock('../../components/ui/CloseGlyph', () => ({
  __esModule: true,
  default: 'CloseGlyph',
}));
jest.mock('../../api/client', () => ({
  apiErrorMessage: (_err: unknown, fallback: string) => fallback,
}));
jest.mock('../../utils/useFocusRefetch', () => ({
  useFocusRefetch: (_cb: unknown) => undefined,
}));

// ── DownloadsScreen collaborators ──────────────────────────────────────────
jest.mock('../../store/downloadStore', () => {
  const hook = Object.assign(
    (sel: (s: unknown) => unknown) => sel(mockDownloadState),
    { getState: () => mockDownloadState },
  );
  return { useDownloadStore: hook, DownloadStatus: {}, DownloadTask: {} };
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

const mockDownloadState: Record<string, unknown> = {
  tasks: {} as Record<string, unknown>,
  totalStorageUsed: 0,
  refreshStorageStats: jest.fn(),
  loadPersistedTasks: jest.fn(),
};

// ── PhotoViewerScreen collaborators ────────────────────────────────────────
const mockGetAlbum = jest.fn();
jest.mock('../../api/PhotoManager', () => ({
  photoManager: {
    getAlbum: (...a: unknown[]) => mockGetAlbum(...a),
    getPhoto: jest.fn(async () => ({ exif: null, metadata: null })),
    getSlideshow: jest.fn(async () => ({ slideshow: [], interval: 5 })),
  },
}));
// The native save/share arms are OFF here: this file is about the pager's
// element identity, not the seam (saveShare owns that).
jest.mock('../../native/PhlixPhotoSaver', () => ({
  PhotoSaverError: class PhotoSaverError extends Error {},
  photoSaverAvailable: () => false,
  deriveSaveFileName: jest.fn((name: string | null, id: string) => `${name ?? id}.jpg`),
  savePhotoToGallery: jest.fn(),
  sharePhotoFile: jest.fn(),
}));

// ── MusicScreen collaborators ──────────────────────────────────────────────
const mockMusicState: Record<string, unknown> = {
  artists: [] as unknown[],
  artistsLoading: false,
  artistsError: null,
  loadArtists: jest.fn(),
  albums: [] as unknown[],
  albumsLoading: false,
  albumsError: null,
  loadAlbums: jest.fn(),
};
jest.mock('../../stores/useMusicStore', () => ({
  useMusicStore: (sel: (s: unknown) => unknown) => sel(mockMusicState),
}));
jest.mock('../../api/MusicManager', () => ({
  musicManager: { getTracks: jest.fn() },
}));

import DownloadsScreen from '../../screens/DownloadsScreen';
import PhotoViewerScreen from '../../screens/PhotoViewerScreen';
import MusicScreen from '../../screens/MusicScreen';

// ── element-tree helpers ───────────────────────────────────────────────────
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

const findList = (tree: unknown): El => {
  const list = findEl(tree, (el) => el.type === 'FlatList');
  expect(list).not.toBeNull();
  return list as El;
};

const flushMicrotasks = async (): Promise<void> => {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
  }
};

const src = (...parts: string[]): string =>
  fs.readFileSync(path.resolve(__dirname, '..', '..', ...parts), 'utf8');

// ── mobile-ui-027: SyncPlayOverlay typingLineFor alloc guard ───────────────
// The function is module-private; the honest reach for "the Map is not
// built for a quiet room" is the source-order pin (precedent: the overlay
// suite's own onRequestClose pin).
describe('SyncPlayOverlay typingLineFor short-circuit (mobile-ui-027)', () => {
  const overlay = src('components', 'syncplay', 'SyncPlayOverlay.tsx');

  it('guards on typingIds.length===0 BEFORE the id→name Map alloc', () => {
    const fnStart = overlay.indexOf('function typingLineFor');
    expect(fnStart).toBeGreaterThan(-1);
    const guard = overlay.indexOf('typingIds.length === 0', fnStart);
    const mapAlloc = overlay.indexOf('new Map(', fnStart);
    expect(guard).toBeGreaterThan(fnStart);
    expect(mapAlloc).toBeGreaterThan(guard);
    // The guard arm returns the empty line — the same answer the old
    // post-filter branch gave, just without building anything first.
    expect(overlay.slice(guard, mapAlloc)).toContain("return '';");
  });

  it('behavior unchanged: a quiet room still renders the member count', () => {
    // (The typing-line arms themselves are pinned in
    // src/__tests__/components/syncplay/SyncPlayOverlay.test.tsx; this is
    // the "the refactor moved no meaning" leg.)
    expect(overlay).toContain('const typingLine =');
    expect(overlay).toContain("typingLineFor(chatTypingMembers, currentGroup.members)");
  });
});

// ── mobile-ui-028: DownloadsScreen derivation memoization ──────────────────
describe('DownloadsScreen memoized derivations (mobile-ui-028)', () => {
  const GHOST = { id: 'm-1', type: 'movie', name: 'Ghost Movie' };
  const task = (id: string, status: string, createdAt: number): Record<string, unknown> => ({
    id,
    itemId: id,
    item: GHOST,
    status,
    progress: 0.5,
    downloadedBytes: 10,
    totalBytes: 100,
    localPath: '',
    quality: 'high',
    createdAt,
  });

  let host: HookHost | null = null;
  afterEach(() => {
    host?.unmount();
    host = null;
  });

  function boot(map: Record<string, unknown>): HookHost {
    mockDownloadState.tasks = map;
    host = new HookHost();
    host.render(() => (DownloadsScreen as unknown as () => unknown)());
    return host;
  }

  it('the status→order table and the keyExtractor live at module scope (source pins)', () => {
    const screen = src('screens', 'DownloadsScreen.tsx');
    const fcAt = screen.indexOf('const DownloadsScreen');
    expect(fcAt).toBeGreaterThan(-1);
    expect(screen.indexOf('const STATUS_ORDER')).toBeGreaterThan(-1);
    expect(screen.indexOf('const STATUS_ORDER')).toBeLessThan(fcAt);
    expect(screen.indexOf('const taskKey')).toBeGreaterThan(-1);
    expect(screen.indexOf('const taskKey')).toBeLessThan(fcAt);
    // The per-comparison table rebuild and the inline arrow are gone.
    const body = screen.slice(fcAt);
    expect(body).not.toMatch(/const order: Record<DownloadStatus, number>/);
    expect(body).not.toMatch(/keyExtractor=\{\(item\)/);
    expect(screen).toContain('keyExtractor={taskKey}');
  });

  it('the sorted list is memoized: stable identity across no-op rerenders', () => {
    const h = boot({
      'dl-d': task('dl-d', 'downloading', 3),
      'dl-c': task('dl-c', 'completed', 5),
    });
    const data1 = findList(h.tree).props.data as unknown[];
    h.rerender();
    const data2 = findList(h.tree).props.data as unknown[];
    expect(data2).toBe(data1);
    // keyExtractor identity is stable too (module-scope function).
    const ke1 = findList(h.tree).props.keyExtractor;
    h.rerender();
    expect(findList(h.tree).props.keyExtractor).toBe(ke1);
  });

  it('the dropped active/other split changed nothing: sort order alone is the law', () => {
    const h = boot({
      'dl-c': task('dl-c', 'completed', 1),
      'dl-q': task('dl-q', 'queued', 2),
      'dl-x': task('dl-x', 'cancelled', 3),
      'dl-p': task('dl-p', 'paused', 4),
      'dl-f': task('dl-f', 'failed', 5),
      'dl-d': task('dl-d', 'downloading', 6),
    });
    const data = findList(h.tree).props.data as Array<Record<string, unknown>>;
    expect(data.map((t) => t.id)).toEqual([
      'dl-d', 'dl-q', 'dl-p', 'dl-f', 'dl-c', 'dl-x',
    ]);
    // Same-status ties keep the createdAt-desc tiebreak.
    const h2 = boot({
      'dl-c1': task('dl-c1', 'completed', 10),
      'dl-c2': task('dl-c2', 'completed', 20),
    });
    h2.rerender();
    const tied = findList(h2.tree).props.data as Array<Record<string, unknown>>;
    expect(tied.map((t) => t.id)).toEqual(['dl-c2', 'dl-c1']);
  });

  it('a new tasks map identity DOES recompute (the memo is keyed on inputs, not frozen)', () => {
    const h = boot({ 'dl-c': task('dl-c', 'completed', 1) });
    const data1 = findList(h.tree).props.data as unknown[];
    mockDownloadState.tasks = {
      'dl-d': task('dl-d', 'downloading', 9),
      'dl-c': task('dl-c', 'completed', 1),
    };
    h.rerender();
    const data2 = findList(h.tree).props.data as unknown[];
    expect(data2).not.toBe(data1);
    expect((data2 as Array<Record<string, unknown>>).map((t) => t.id)).toEqual([
      'dl-d', 'dl-c',
    ]);
  });
});

// ── mobile-ui-029: PhotoViewer renderItem identity + memoized page ─────────
describe('PhotoViewerScreen stable pager page (mobile-ui-029)', () => {
  const PHOTOS: Photo[] = [
    { id: 'p1', name: 'One', path: '/photos/1', thumbnail_url: 't1', full_url: 'f1' },
    { id: 'p2', name: 'Two', path: '/photos/2', thumbnail_url: 't2', full_url: 'f2' },
  ];

  let host: HookHost | null = null;
  afterEach(() => {
    host?.unmount();
    host = null;
  });

  async function mountViewer(): Promise<HookHost> {
    mockGetAlbum.mockResolvedValue({
      id: 'album-1',
      date: '2026-01-01',
      photo_count: PHOTOS.length,
      photos: PHOTOS,
    });
    host = new HookHost();
    host.render(() => (PhotoViewerScreen as unknown as () => unknown)());
    await flushMicrotasks();
    host.rerender();
    return host;
  }

  it('renderItem is a useCallback: same identity across no-op rerenders', async () => {
    const h = await mountViewer();
    const ri1 = findList(h.tree).props.renderItem as (a: { item: Photo }) => El;
    h.rerender();
    expect(findList(h.tree).props.renderItem).toBe(ri1);
  });

  it('the page element is a React.memo component fed by stable props', async () => {
    const h = await mountViewer();
    const ri = findList(h.tree).props.renderItem as (a: { item: Photo }) => El;
    const page1 = ri({ item: PHOTOS[0] });
    h.rerender();
    const ri2 = findList(h.tree).props.renderItem as (a: { item: Photo }) => El;
    const page2 = ri2({ item: PHOTOS[0] });

    // The memo wrapper: a re-render with identical props cannot re-run the
    // page body (React.memo short-circuits at reconciliation).
    expect((page1.type as { $$typeof: symbol }).$$typeof).toBe(Symbol.for('react.memo'));
    expect(page2.type).toBe(page1.type);
    expect(page1.props.item).toBe(PHOTOS[0]);
    // Every prop the memo compares is identity-stable across renders:
    // same handler, same viewport.
    expect(page2.props.onToggleInfo).toBe(page1.props.onToggleInfo);
    expect(page2.props.width).toBe(400);
    expect(page2.props.height).toBe(800);
  });

  it('the page component still carries the downscale law (source pin)', () => {
    const viewer = src('screens', 'PhotoViewerScreen.tsx');
    expect(viewer).toContain('React.memo(');
    expect(viewer).toMatch(/const renderItem = useCallback\(/);
    // The M-MOBILE-75 law moved into PhotoPage with the JSX — still present.
    const pageStart = viewer.indexOf('const PhotoPage');
    const pageEnd = viewer.indexOf('const PhotoViewerScreen');
    expect(pageStart).toBeGreaterThan(-1);
    const page = viewer.slice(pageStart, pageEnd);
    expect(page).toContain('resizeMethod="resize"');
    expect(page).toContain('item.full_url');
  });
});

// ── mobile-ui-030: MusicScreen albumsForArtist behind a useMemo ────────────
describe('MusicScreen artistAlbums memoization (mobile-ui-030)', () => {
  const ARTIST: Artist = {
    name: 'Pink Floyd',
    album_count: 2,
    track_count: 20,
    albums: ['A1', 'A2'],
  };
  const album = (name: string, artist: string): Album => ({
    name,
    artist,
    year: 1973,
    track_count: 10,
    tracks: [],
  });
  const ALBUMS: Album[] = [
    album('A1', 'Pink Floyd'),
    album('B1', 'Queen'),
    album('A2', 'Pink Floyd'),
  ];

  let host: HookHost | null = null;
  afterEach(() => {
    host?.unmount();
    host = null;
  });

  function bootMusic(): HookHost {
    mockMusicState.artists = [ARTIST];
    mockMusicState.albums = ALBUMS;
    host = new HookHost();
    host.render(() => (MusicScreen as unknown as () => unknown)());
    return host;
  }

  function selectArtist(h: HookHost): void {
    const artistsList = findList(h.tree);
    const renderItem = artistsList.props.renderItem as (a: {
      item: Artist;
    }) => El;
    const row = renderItem({ item: ARTIST });
    (row.props.onPress as () => void)();
    h.rerender();
  }

  it('the filter runs inside a useMemo, not the render path (source pin)', () => {
    const screen = src('screens', 'MusicScreen.tsx');
    expect(screen).toContain('const artistAlbums = useMemo(');
    const tabStart = screen.indexOf('const renderArtistsTab');
    const tabEnd = screen.indexOf('const renderAlbumsTab');
    expect(tabStart).toBeGreaterThan(-1);
    // The per-render call is gone from the render function.
    expect(screen.slice(tabStart, tabEnd)).not.toContain('albumsForArtist(');
  });

  it('selected-artist albums are memoized: stable identity across no-op rerenders', () => {
    const h = bootMusic();
    selectArtist(h);
    const data1 = findList(h.tree).props.data as Album[];
    expect(data1.map((a) => a.name)).toEqual(['A1', 'A2']);
    h.rerender();
    h.rerender();
    expect(findList(h.tree).props.data).toBe(data1);
  });

  it('a new albums array DOES recompute, and the filter stays correct', () => {
    const h = bootMusic();
    selectArtist(h);
    const data1 = findList(h.tree).props.data as Album[];
    mockMusicState.albums = [...ALBUMS, album('A3', 'Pink Floyd')];
    h.rerender();
    const data2 = findList(h.tree).props.data as Album[];
    expect(data2).not.toBe(data1);
    expect(data2.map((a) => a.name)).toEqual(['A1', 'A2', 'A3']);
  });
});
