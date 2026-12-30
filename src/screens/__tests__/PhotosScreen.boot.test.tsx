/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/PhotosScreen.boot.test.tsx
//
// S-mui-015 (finding mobile-ui-017): the photo library/album screen had NO
// behavioral test. It has two whole view trees (library discovery vs the album
// grid) chosen by which seams have resolved, and both carry their own
// skeleton/content/error doors — none of it pinned. Venue: the ONE shared
// controlled hook host (src/__tests__/harness/hookHost.ts, S-mui-012) and the
// S-mui-017 module-stable navigation spy.
//
// Legs: (1) the discovery arm — skeleton while libraries load, the honest
// "No photo libraries" empty state, and the ErrorView door whose retry calls
// loadPhotoLibraries again; (2) the route-param arm — a libraryId in params
// skips discovery entirely and drives loadAlbums(id) (the M-MOBILE-17 cold
// path); (3) the grid arm — albums paint, the albums error door retries
// through loadAlbums with the SAME chosen id, and a cell press navigates to
// PhotoAlbum carrying albumId + libraryId + the grid title.

import { HookHost, mockHost } from '../../__tests__/harness/hookHost';

// `mock`-prefixed so the jest.mock factories below may reference it (jest rule).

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

// Deterministic RN surface (the photoViewer.scrollRetry closed-literal idiom):
// useWindowDimensions is pinned because the grid's column count reads the LIVE
// width through searchGridColumns (S-ui-42) — a fixed 400 keeps the 2-column
// phone shape the assertions below depend on.
jest.mock('react-native', () => ({
  View: 'View',
  FlatList: 'FlatList',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  Image: 'Image',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  useWindowDimensions: () => ({ width: 400, height: 800 }),
}));

// ── store double (house idiom: selector-applied hook over mutable state) ───
interface MockPhotoState {
  photoLibraries: Array<{ id: string; name: string; type: string }>;
  librariesLoading: boolean;
  librariesError: string | null;
  selectedLibraryId: string | null;
  setSelectedLibraryId: jest.Mock;
  loadPhotoLibraries: jest.Mock;
  albums: PhotoAlbum[];
  albumsLoading: boolean;
  albumsError: string | null;
  loadAlbums: jest.Mock;
}

const mockStore: { current: MockPhotoState } = { current: null as never };

jest.mock('../../stores/usePhotoStore', () => ({
  usePhotoStore: (selector: (s: MockPhotoState) => unknown) =>
    selector(mockStore.current),
}));

const mockRouteParams: { current: Record<string, unknown> } = { current: {} };
// Route params need overriding (the global setup mock hands out `params: {}`),
// but useNavigation still resolves to the ONE S-mui-017 spy pair — press →
// navigate is read off the shared handle, not a local double.
jest.mock('@react-navigation/native', () => ({
  useNavigation: () =>
    require('../../__tests__/harness/navigationSpy').navigationSpy,
  useRoute: () => ({ params: mockRouteParams.current }),
}));

jest.mock('../../utils/useFocusRefetch', () => ({
  useFocusRefetch: (_fn: () => unknown) => undefined,
}));
jest.mock('../../components/layout', () => ({
  SafeContainer: () => null,
}));
jest.mock('../../components/ui/LoadingSpinner', () => ({
  LoadingSpinner: () => null,
}));
jest.mock('../../components/ui/ErrorView', () => ({ ErrorView: () => null }));
jest.mock('../../components/ui/EmptyState', () => ({ EmptyState: () => null }));
jest.mock('../../components/ui/LocalPlaceholder', () => ({
  LocalPlaceholder: () => null,
}));

import { FlatList, TouchableOpacity } from 'react-native';
import { navigationSpy } from '../../__tests__/harness/navigationSpy';
import PhotosScreen from '../PhotosScreen';
import type { PhotoAlbum } from '../../types/photo';

const SpinnerStub = (
  jest.requireMock('../../components/ui/LoadingSpinner') as {
    LoadingSpinner: unknown;
  }
).LoadingSpinner;
const ErrorViewStub = (
  jest.requireMock('../../components/ui/ErrorView') as { ErrorView: unknown }
).ErrorView;
const EmptyStateStub = (
  jest.requireMock('../../components/ui/EmptyState') as { EmptyState: unknown }
).EmptyState;
const PlaceholderStub = (
  jest.requireMock('../../components/ui/LocalPlaceholder') as {
    LocalPlaceholder: unknown;
  }
).LocalPlaceholder;

// ── tree helpers (shared idiom: watchHistoryFailures.test.tsx) ─────────────
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findEls(
  node: unknown,
  pred: (el: El) => boolean,
  acc: El[] = [],
): El[] {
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

const flush = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
};

const LIB1 = { id: 'lib-1', name: 'Camera', type: 'photo' };
const LIB2 = { id: 'lib-2', name: 'Scans', type: 'photo' };

const ALBUM = (id: string, date: string, over: Record<string, unknown> = {}): PhotoAlbum => ({
  id,
  date,
  photo_count: 4,
  photos: [],
  ...over,
});

let host: HookHost;

/** Boot the screen; `params` is the route params object it mounts with. */
async function mount(params: Record<string, unknown> = {}) {
  mockRouteParams.current = params;
  host = new HookHost();
  host.render(() => (PhotosScreen as unknown as () => unknown)());
  await flush();
  return host.rerender();
}

const grid = (): El => {
  const hits = findEls(host.tree, (el) => el.type === FlatList);
  expect(hits).toHaveLength(1);
  return hits[0];
};

/** Fire a cell's real onPress through the live renderItem. */
const pressCell = (item: unknown): void => {
  const cell = (grid().props.renderItem as (o: { item: unknown }) => El)({
    item,
  });
  const target = findEls(
    cell,
    (el) => el.type === TouchableOpacity && typeof el.props.onPress === 'function',
  )[0];
  (target.props.onPress as () => void)();
};

beforeEach(() => {
  mockStore.current = {
    photoLibraries: [LIB1, LIB2],
    librariesLoading: false,
    librariesError: null,
    selectedLibraryId: null,
    setSelectedLibraryId: jest.fn(),
    loadPhotoLibraries: jest.fn(async () => undefined),
    albums: [ALBUM('A1', '2026-05-04'), ALBUM('A2', 'Unknown')],
    albumsLoading: false,
    albumsError: null,
    loadAlbums: jest.fn(async () => undefined),
  };
  mockRouteParams.current = {};
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  (console.error as jest.Mock).mockRestore();
  host?.unmount();
});

describe('S-mui-015 — PhotosScreen boot lifecycle (mobile-ui-017)', () => {
  it('discovery arm: skeleton while libraries load, then the picker drains once', async () => {
    mockStore.current.librariesLoading = true;
    mockStore.current.photoLibraries = [];
    await mount();

    // The cold spinner owns the tree while the list is still empty.
    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(1);
    expect(mockStore.current.loadPhotoLibraries).toHaveBeenCalledTimes(1);

    // Content arrives on the next commit — the picker replaces the skeleton.
    mockStore.current.librariesLoading = false;
    mockStore.current.photoLibraries = [LIB1, LIB2];
    host.rerender();
    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(0);
    expect((grid().props.data as unknown[]).length).toBe(2);
    // Drain law: a plain re-render fires no second discovery request.
    host.rerender();
    expect(mockStore.current.loadPhotoLibraries).toHaveBeenCalledTimes(1);
  });

  it('a library-row press selects it and drives the album load', async () => {
    mockStore.current.selectedLibraryId = null;
    await mount();

    pressCell(LIB1);
    await flush();
    host.rerender();

    expect(mockStore.current.setSelectedLibraryId).toHaveBeenCalledTimes(1);
    expect(mockStore.current.setSelectedLibraryId).toHaveBeenCalledWith('lib-1');
    // chosenId moved to lib-1 → the [chosenId] effect pulls its albums.
    expect(mockStore.current.loadAlbums).toHaveBeenCalledTimes(1);
    expect(mockStore.current.loadAlbums).toHaveBeenCalledWith('lib-1');
  });

  it('a failed discovery lands on ErrorView and its retry re-runs loadPhotoLibraries', async () => {
    mockStore.current.librariesError = 'Photo libraries are unreachable.';
    mockStore.current.photoLibraries = [];
    await mount();

    const views = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(views).toHaveLength(1);
    expect(views[0].props.message).toBe('Photo libraries are unreachable.');

    (views[0].props.onRetry as () => void)();
    expect(mockStore.current.loadPhotoLibraries).toHaveBeenCalledTimes(2);
  });

  it('no photo libraries on the server is an honest empty state, not a silent grid', async () => {
    mockStore.current.photoLibraries = [];
    await mount();

    const empties = findEls(host.tree, (el) => el.type === EmptyStateStub);
    expect(empties).toHaveLength(1);
    expect(empties[0].props.title).toBe('No photo libraries');
    expect(mockStore.current.loadAlbums).toHaveBeenCalledTimes(0);
  });

  it('route-param arm: a libraryId in params skips discovery and loads that album set', async () => {
    await mount({ libraryId: 'lib-9' });

    expect(mockStore.current.loadPhotoLibraries).toHaveBeenCalledTimes(0);
    expect(mockStore.current.loadAlbums).toHaveBeenCalledTimes(1);
    expect(mockStore.current.loadAlbums).toHaveBeenCalledWith('lib-9');
  });

  it('grid arm: albums paint, and the grid error door retries through loadAlbums with the SAME id', async () => {
    await mount({ libraryId: 'lib-9' });

    expect((grid().props.data as unknown[]).length).toBe(2);

    // The store reports the failure; the guard is `albums.length === 0`, so
    // the door opens only once the grid has nothing left to show.
    mockStore.current.albums = [];
    mockStore.current.albumsError = 'Albums failed to load.';
    host.rerender();

    const views = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(views).toHaveLength(1);
    expect(views[0].props.message).toBe('Albums failed to load.');

    (views[0].props.onRetry as () => void)();
    expect(mockStore.current.loadAlbums).toHaveBeenCalledTimes(2);
    expect(mockStore.current.loadAlbums).toHaveBeenLastCalledWith('lib-9');
  });

  it('an empty album set shows the "No albums" state', async () => {
    mockStore.current.albums = [];
    await mount({ libraryId: 'lib-9' });

    const empty = grid().props.ListEmptyComponent as El;
    expect(empty.props.title).toBe('No albums');
  });

  it('S-mui-017 spy leg: an album-cell press navigates to PhotoAlbum with albumId + libraryId + title', async () => {
    await mount({ libraryId: 'lib-9' });

    pressCell(ALBUM('A2', '2026-05-04'));

    expect(navigationSpy.navigate).toHaveBeenCalledTimes(1);
    expect(navigationSpy.navigate).toHaveBeenCalledWith('PhotoAlbum', {
      albumId: 'A2',
      libraryId: 'lib-9',
      title: '2026-05-04',
    });
  });

  it('the "Unknown" date bucket navigates under its honest "Undated" title', async () => {
    await mount({ libraryId: 'lib-9' });

    pressCell(ALBUM('A9', 'Unknown'));

    expect(navigationSpy.navigate).toHaveBeenCalledTimes(1);
    expect(navigationSpy.navigate).toHaveBeenCalledWith('PhotoAlbum', {
      albumId: 'A9',
      libraryId: 'lib-9',
      title: 'Undated',
    });
  });

  it('M-MOBILE-42: a coverless album cell paints the LOCAL placeholder, never a remote uri', async () => {
    await mount({ libraryId: 'lib-9' });

    const cell = (grid().props.renderItem as (o: { item: unknown }) => El)({
      item: ALBUM('A1', '2026-05-04'),
    });
    expect(findEls(cell, (el) => el.type === PlaceholderStub)).toHaveLength(1);
    expect(findEls(cell, (el) => el.type === 'Image')).toHaveLength(0);

    // …and with a real thumbnail the cell paints the Image instead.
    const covered = (grid().props.renderItem as (o: { item: unknown }) => El)({
      item: ALBUM('A3', '2026-05-05', {
        cover_photo: { thumbnail_url: 'https://phlix.app/t/3.jpg' },
      }),
    });
    expect(findEls(covered, (el) => el.type === 'Image')).toHaveLength(1);
    expect(findEls(covered, (el) => el.type === PlaceholderStub)).toHaveLength(0);
  });
});
