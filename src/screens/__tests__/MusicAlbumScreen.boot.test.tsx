/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/MusicAlbumScreen.boot.test.tsx
//
// S-mui-015 (finding mobile-ui-017): the album screen had NO behavioral test —
// its boot lifecycle (skeleton → content → error) and its queue-then-play press
// were unpinned. Venue: the ONE shared controlled hook host
// (src/__tests__/harness/hookHost.ts, S-mui-012); no local host class, and press
// → navigate is read off the S-mui-017 module-stable spy (no hand-rolled
// navigation double anywhere in this file).
//
// Legs: (1) the cold load owns the full-screen spinner and drains exactly one
// request per albumName — a plain rerender must not re-fetch; (2) the failure
// door lands on ErrorView through the REST error choke point, and its retry
// re-issues the request; (3) S-mobile-once-07: a track tap is a promise of
// CONTINUOUS album play, so the queue handed to useQueueStore is the WHOLE
// disc/track-sorted album with the tapped track's index, and the navigation
// lands on Player with that track's id.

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

// Deterministic RN surface — the element types this screen touches, and nothing
// else (the sequencedLoaders/photoViewer idiom: a closed literal, not an extend).
jest.mock('react-native', () => ({
  View: 'View',
  FlatList: 'FlatList',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
}));

const mockGetAlbum = jest.fn();
jest.mock('../../api/MusicManager', () => ({
  musicManager: { getAlbum: (...a: unknown[]) => mockGetAlbum(...a) },
}));

// The REST error door is pinned in src/api/__tests__/client.test.ts; here its
// catalog collapses to the caller's fallback so the assertions read the
// screen's own sentence (the watchHistoryFailures simplification).
jest.mock('../../api/client', () => ({
  apiErrorMessage: (_err: unknown, fallback: string) => fallback,
}));

// Route params must carry albumName, so this file overrides the global
// @react-navigation/native mock locally — but useNavigation still hands out
// the ONE S-mui-017 spy pair, so press → navigate stays observable through
// the same shared handle the global mock would have given (photoViewer
// precedent for the route-params override; the spy is NOT re-doubled here).
const mockRouteParams: { current: Record<string, unknown> } = { current: {} };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () =>
    require('../../__tests__/harness/navigationSpy').navigationSpy,
  useRoute: () => ({ params: mockRouteParams.current }),
}));

const mockSetQueue = jest.fn();
jest.mock('../../stores/useQueueStore', () => ({
  useQueueStore: { getState: () => ({ setQueue: mockSetQueue }) },
}));

jest.mock('../../utils/useFocusRefetch', () => ({
  useFocusRefetch: (_fn: () => unknown) => undefined,
}));
jest.mock('../../components/layout', () => ({
  SafeContainer: () => null,
  STACK_EDGES: ['top'],
}));
jest.mock('../../components/ui/LoadingSpinner', () => ({
  LoadingSpinner: () => null,
}));
jest.mock('../../components/ui/ErrorView', () => ({ ErrorView: () => null }));
jest.mock('../../components/ui/EmptyState', () => ({ EmptyState: () => null }));

import { FlatList } from 'react-native';
import { navigationSpy } from '../../__tests__/harness/navigationSpy';
import MusicAlbumScreen from '../MusicAlbumScreen';
import type { Album, RawAlbumTrack } from '../../types/music';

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

/** RAW album rows (the `album.tracks` landmine: fields under `metadata`). */
const rawTrack = (
  id: string,
  title: string,
  disc: number,
  track: number,
): RawAlbumTrack => ({
  id,
  metadata: {
    title,
    artist: 'The Band',
    album: 'Round Trip',
    disc_number: disc,
    track_number: track,
    duration_secs: 200,
  },
});

const ALBUM: Album = {
  name: 'Round Trip',
  artist: 'The Band',
  year: 1973,
  track_count: 3,
  // Deliberately scrambled: disc 2 sorts after both disc-1 rows.
  tracks: [rawTrack('T3', 'Third', 2, 1), rawTrack('T2', 'Second', 1, 2), rawTrack('T1', 'First', 1, 1)],
};

const SORTED_IDS = ['T1', 'T2', 'T3'];

let host: HookHost;

async function mount() {
  mockRouteParams.current = { albumName: 'Round Trip' };
  host = new HookHost();
  host.render(() => (MusicAlbumScreen as unknown as () => unknown)());
  await flush();
  return host.rerender();
}

const grid = (): El => {
  const hits = findEls(host.tree, (el) => el.type === FlatList);
  expect(hits).toHaveLength(1);
  return hits[0];
};

/** Fire a row's real onPress through the live renderItem. */
const pressTrack = (item: Record<string, unknown>): void => {
  const cell = (grid().props.renderItem as (o: { item: unknown }) => El)({
    item,
  });
  const target = findEls(
    cell,
    (el) => el.type === 'TouchableOpacity' && typeof el.props.onPress === 'function',
  )[0];
  (target.props.onPress as () => void)();
};

beforeEach(() => {
  mockGetAlbum.mockReset();
  mockSetQueue.mockReset();
  mockRouteParams.current = {};
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  (console.error as jest.Mock).mockRestore();
  host?.unmount();
});

describe('S-mui-015 — MusicAlbumScreen boot lifecycle (mobile-ui-017)', () => {
  it('cold load: skeleton up, then content — and the request drains exactly once', async () => {
    const pending = new Promise<Album>(() => undefined);
    mockGetAlbum.mockReturnValueOnce(pending);

    await mount();

    // Skeleton arm while the request is outstanding.
    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(1);
    expect(findEls(host.tree, (el) => el.type === FlatList)).toHaveLength(0);
    expect(mockGetAlbum).toHaveBeenCalledTimes(1);
    expect(mockGetAlbum).toHaveBeenCalledWith('Round Trip');
  });

  it('a resolved album paints the sorted track list, and a rerender re-fetches nothing', async () => {
    mockGetAlbum.mockResolvedValue(ALBUM);
    await mount();

    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(0);
    const data = grid().props.data as Array<{ id: string }>;
    expect(data.map((t) => t.id)).toEqual(SORTED_IDS);
    expect(mockGetAlbum).toHaveBeenCalledTimes(1);

    // Drain law: the boot effect already ran; a plain re-render must not fire
    // a second request (deps are [albumName], and albumName did not change).
    host.rerender();
    await flush();
    expect(mockGetAlbum).toHaveBeenCalledTimes(1);
  });

  it('a rejected load lands on ErrorView through the REST error door', async () => {
    mockGetAlbum.mockRejectedValue(new Error('boom'));
    await mount();

    const views = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(views).toHaveLength(1);
    expect(views[0].props.message).toBe('Failed to load album.');
    expect(findEls(host.tree, (el) => el.type === FlatList)).toHaveLength(0);
  });

  it("ErrorView's retry re-issues the request, exactly once more", async () => {
    mockGetAlbum.mockRejectedValueOnce(new Error('boom'));
    await mount();
    expect(mockGetAlbum).toHaveBeenCalledTimes(1);

    const view = findEls(host.tree, (el) => el.type === ErrorViewStub)[0];
    (view.props.onRetry as () => void)();
    await flush();

    expect(mockGetAlbum).toHaveBeenCalledTimes(2);
    expect(mockGetAlbum).toHaveBeenLastCalledWith('Round Trip');
  });

  it('a null album payload rejects through the error door (the "Album not found" arm is unreachable — see the file header note)', async () => {
    // REPORT-ONLY finding for S-mui-015: `load()` does `fetched.tracks.map(...)`
    // with no null guard, so a null payload throws into the catch and lands on
    // ErrorView. The `if (!album)` EmptyState at MusicAlbumScreen.tsx:98-104
    // therefore has no reachable driver: every success sets a non-null album
    // and every failure sets `error` (which the screen reads FIRST). The pin
    // below records what the screen ACTUALLY does; the seat is read-only, so
    // the dead arm stays as it was.
    mockGetAlbum.mockResolvedValue(null as unknown as Album);
    await mount();

    expect(findEls(host.tree, (el) => el.type === EmptyStateStub)).toHaveLength(0);
    const views = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(views).toHaveLength(1);
    expect(views[0].props.message).toBe('Failed to load album.');
  });

  it('an album with no rows shows the empty-tracks state', async () => {
    mockGetAlbum.mockResolvedValue({ ...ALBUM, track_count: 0, tracks: [] });
    await mount();

    expect(grid().props.data).toEqual([]);
    const empty = grid().props.ListEmptyComponent as El;
    expect(empty.props.title).toBe('No tracks');
  });

  it('S-mui-017 spy leg: a track press queues the WHOLE sorted album and navigates to Player', async () => {
    mockGetAlbum.mockResolvedValue(ALBUM);
    await mount();

    const tapped = (grid().props.data as Array<Record<string, unknown>>)[1];
    pressTrack(tapped);
    await flush();

    // The queue is the whole album in sorted order, tapped track active.
    expect(mockSetQueue).toHaveBeenCalledTimes(1);
    const [queue, startIndex, source] = mockSetQueue.mock.calls[0] as [
      Array<{ id: string }>,
      number,
      string,
    ];
    expect(queue.map((t) => t.id)).toEqual(SORTED_IDS);
    expect(startIndex).toBe(1);
    expect(source).toBe('Round Trip');

    // …and the navigation is observable on the shared spy, with the id.
    expect(navigationSpy.navigate).toHaveBeenCalledTimes(1);
    expect(navigationSpy.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'T2',
    });
  });

  it('a press on the first sorted row queues with startIndex 0', async () => {
    mockGetAlbum.mockResolvedValue(ALBUM);
    await mount();

    const tapped = (grid().props.data as Array<Record<string, unknown>>)[0];
    pressTrack(tapped);

    expect(mockSetQueue).toHaveBeenCalledTimes(1);
    expect(mockSetQueue.mock.calls[0][1]).toBe(0);
    expect(navigationSpy.navigate).toHaveBeenCalledTimes(1);
    expect(navigationSpy.navigate).toHaveBeenCalledWith('Player', {
      itemId: 'T1',
    });
  });
});
