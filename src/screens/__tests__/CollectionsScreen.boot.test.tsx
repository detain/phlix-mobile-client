/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/CollectionsScreen.boot.test.tsx
//
// S-mui-015 (finding mobile-ui-017): neither collections screen had a boot
// test. This file pins the LIST screen's lifecycle (skeleton → content → error,
// the hold-to-delete destructive arms, the create sheet's write door) and the
// seat's priority "CollectionDetail delete leg" — the detail screen's
// remove-item arms ride here because the two screens share one store and the
// list's press leg NAVIGATES to the detail the remove leg operates on.
//
// Venue: the ONE shared controlled hook host (S-mui-012) + the S-mui-017
// module-stable navigation spy (press → navigate is read off the shared pair).
// The create-sheet LIBRARY-LOAD failure Alert is already pinned by
// collectionsCreateSheetFailure.test.tsx (S-mui-009) — not re-pinned here.
//
// Destructive-action law (S-mui-001 / convention): every confirm arm asserts
// toHaveBeenCalledTimes(1) WITH the id argument (a bare toHaveBeenCalled()
// passes on a double-call bug); every cancel arm asserts ZERO calls.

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
    useMemo: (fn: () => unknown) => fn(),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

// ── store double (one object serves both collection screens) ───────────────
interface MockCollectionState {
  // list screen
  collections: Collection[];
  collectionsLoading: boolean;
  collectionsError: string | null;
  loadCollections: jest.Mock;
  createCollection: jest.Mock;
  deleteCollection: jest.Mock;
  // detail screen
  currentCollection: Collection | null;
  currentItems: MediaItem[];
  currentLoading: boolean;
  currentError: string | null;
  loadCollection: jest.Mock;
  removeItem: jest.Mock;
  refresh: jest.Mock;
}

const mockStore: { current: MockCollectionState } = { current: null as never };

jest.mock('../../stores/useCollectionStore', () => ({
  useCollectionStore: (selector: (s: MockCollectionState) => unknown) =>
    selector(mockStore.current),
}));

// ── types (import type only — erased at runtime) ───────────────────────────
import type { Collection } from '../../types/collection';
import type { MediaItem } from '../../types/media';

const mockGetLibraries = jest.fn();
jest.mock('../../api/LibraryManager', () => ({
  libraryManager: { getLibraries: (...a: unknown[]) => mockGetLibraries(...a) },
}));

// The REST error door: fallback copy only (pinned in api/__tests__/client.test.ts).
jest.mock('../../api/client', () => ({
  apiErrorMessage: (_err: unknown, fallback: string) => fallback,
}));

const mockRouteParams: { current: Record<string, unknown> } = { current: {} };
// Route params need a local override (the global setup mock hands out
// `params: {}`); useNavigation still resolves to the ONE S-mui-017 spy pair.
jest.mock('@react-navigation/native', () => ({
  useNavigation: () =>
    require('../../__tests__/harness/navigationSpy').navigationSpy,
  useRoute: () => ({ params: mockRouteParams.current }),
}));

jest.mock('../../utils/useFocusRefetch', () => ({
  useFocusRefetch: (_fn: () => unknown) => undefined,
}));
const mockFireHaptic = jest.fn();
jest.mock('../../utils/haptics', () => ({
  fireHaptic: (...a: unknown[]) => mockFireHaptic(...a),
}));
jest.mock('../../components/layout', () => ({
  SafeContainer: () => null,
}));
jest.mock('../../components/ui/LoadingSpinner', () => ({
  LoadingSpinner: () => null,
}));
jest.mock('../../components/ui/ErrorView', () => ({ ErrorView: () => null }));
jest.mock('../../components/ui/EmptyState', () => ({ EmptyState: () => null }));
jest.mock('../../components/ui/ModalSheet', () => ({
  __esModule: true,
  default: ({ children }: { children: unknown }) => children,
}));
jest.mock('../../components/media/MediaCard', () => ({
  MediaCard: () => null,
}));

import { Alert, FlatList, TouchableOpacity, TextInput } from 'react-native';
import { navigationSpy } from '../../__tests__/harness/navigationSpy';
import CollectionsScreen from '../CollectionsScreen';
import CollectionDetailScreen from '../CollectionDetailScreen';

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
const MediaCardStub = (
  jest.requireMock('../../components/media/MediaCard') as { MediaCard: unknown }
).MediaCard;

// ── tree helpers (shared idiom: watchHistoryFailures.test.tsx) ─────────────
type El = { type: unknown; props: Record<string, unknown> };
type AlertBtn = { text: string; style?: string; onPress?: () => unknown };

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

const collectPieces = (node: unknown, acc: string[] = []): string[] => {
  if (typeof node === 'string' || typeof node === 'number') {
    acc.push(String(node));
  } else if (Array.isArray(node)) {
    for (const child of node) collectPieces(child, acc);
  } else if (isEl(node)) {
    collectPieces(node.props.children, acc);
  }
  return acc;
};

const flush = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
};

const dialog = (index: number): { title: string; message: string; buttons: AlertBtn[] } => {
  const call = alertSpy.mock.calls[index] as [string, string, AlertBtn[]];
  expect(Array.isArray(call[2])).toBe(true);
  return { title: call[0], message: call[1], buttons: call[2] };
};

const confirmArm = (index: number, text: string): AlertBtn => {
  const found = dialog(index).buttons.filter((b) => b.text === text);
  expect(found).toHaveLength(1);
  expect(typeof found[0].onPress).toBe('function');
  return found[0];
};

const pressCancelArm = async (index: number): Promise<void> => {
  const found = dialog(index).buttons.filter((b) => b.style === 'cancel');
  expect(found).toHaveLength(1);
  expect(found[0].text).toBe('Cancel');
  if (typeof found[0].onPress === 'function') {
    await found[0].onPress!();
  }
  await flush();
};

const COLLECTION = (id: string, name: string, over: Partial<Collection> = {}): Collection => ({
  id,
  name,
  library_id: 'L1',
  smart_playlist_id: null,
  parent_id: null,
  sort_order: 0,
  is_smart: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
  ...over,
});

const ITEM = (id: string, name: string): MediaItem => ({ id, name, type: 'movie' });

const MANUAL = COLLECTION('C1', 'Watch Later');
const SMART = COLLECTION('C2', 'Recent Hits', {
  is_smart: true,
  smart_playlist_id: 'SP1',
});

let host: HookHost;
let alertSpy: jest.SpyInstance;

async function mount(screen: unknown) {
  host = new HookHost();
  host.render(() => (screen as unknown as () => unknown)());
  await flush();
  return host.rerender();
}

const grid = (): El => {
  const hits = findEls(host.tree, (el) => el.type === FlatList);
  expect(hits).toHaveLength(1);
  return hits[0];
};

/** The list screen's row cell for `collection`, from its live renderItem. */
const collectionRow = (collection: Collection): El =>
  (grid().props.renderItem as (o: { item: Collection }) => El)({
    item: collection,
  });

/** The detail screen's card cell for `item`, from its live renderItem. */
const detailCell = (item: MediaItem): El =>
  (grid().props.renderItem as (o: { item: MediaItem }) => El)({ item });

const rowButton = (root: unknown, label: string): El => {
  const hits = findEls(
    root,
    (el) =>
      el.type === TouchableOpacity &&
      typeof el.props.onPress === 'function' &&
      collectPieces(el.props.children).join('') === label,
  );
  expect(hits).toHaveLength(1);
  return hits[0];
};

beforeEach(() => {
  mockStore.current = {
    collections: [MANUAL, SMART],
    collectionsLoading: false,
    collectionsError: null,
    loadCollections: jest.fn(async () => undefined),
    createCollection: jest.fn(async () => MANUAL),
    deleteCollection: jest.fn(async () => undefined),
    currentCollection: MANUAL,
    currentItems: [ITEM('M1', 'Alpha'), ITEM('M2', 'Beta')],
    currentLoading: false,
    currentError: null,
    loadCollection: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
    refresh: jest.fn(async () => undefined),
  };
  mockGetLibraries.mockReset();
  mockGetLibraries.mockResolvedValue([{ id: 'L1', name: 'Movies', type: 'movie' }]);
  mockFireHaptic.mockReset();
  mockRouteParams.current = {};
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  alertSpy.mockRestore();
  (console.error as jest.Mock).mockRestore();
  host?.unmount();
});

// ── CollectionsScreen: boot lifecycle ──────────────────────────────────────
describe('S-mui-015 — CollectionsScreen boot lifecycle (mobile-ui-017)', () => {
  it('cold load: skeleton up, request drains once, content replaces the spinner', async () => {
    mockStore.current.collections = [];
    mockStore.current.collectionsLoading = true;
    await mount(CollectionsScreen);

    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(1);
    expect(mockStore.current.loadCollections).toHaveBeenCalledTimes(1);

    mockStore.current.collectionsLoading = false;
    mockStore.current.collections = [MANUAL];
    host.rerender();
    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(0);
    expect((grid().props.data as unknown[]).length).toBe(1);

    // Drain law: a plain re-render fires no second load.
    host.rerender();
    expect(mockStore.current.loadCollections).toHaveBeenCalledTimes(1);
  });

  it('a failed load lands on ErrorView whose retry re-runs loadCollections', async () => {
    mockStore.current.collections = [];
    mockStore.current.collectionsError = 'Collections are unreachable.';
    await mount(CollectionsScreen);

    const views = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(views).toHaveLength(1);
    expect(views[0].props.message).toBe('Collections are unreachable.');
    (views[0].props.onRetry as () => void)();
    expect(mockStore.current.loadCollections).toHaveBeenCalledTimes(2);
  });

  it('no collections yet is an honest empty state with the create affordance', async () => {
    mockStore.current.collections = [];
    await mount(CollectionsScreen);

    // ListEmptyComponent is a FlatList PROP — read it off the element.
    const empty = grid().props.ListEmptyComponent as El;
    expect(empty.type).toBe(EmptyStateStub);
    expect(empty.props.title).toBe('No collections');
    expect(empty.props.message).toBe('Create a collection to group media items.');
    expect(empty.props.actionLabel).toBe('New Collection');
  });

  it('the M-MOBILE-41 delete hint ships once rows exist', async () => {
    await mount(CollectionsScreen);
    expect(
      findEls(host.tree, (el) =>
        collectPieces(el.props.children).join('') === 'Hold a collection to delete it',
      ).length,
    ).toBeGreaterThan(0);
  });

  it('S-mui-017 spy leg: a row press navigates to CollectionDetail with id + title', async () => {
    await mount(CollectionsScreen);
    (collectionRow(SMART).props.onPress as () => void)();

    expect(navigationSpy.navigate).toHaveBeenCalledTimes(1);
    expect(navigationSpy.navigate).toHaveBeenCalledWith('CollectionDetail', {
      collectionId: 'C2',
      title: 'Recent Hits',
    });
  });

  it('hold-to-delete: the hold fires the destructive haptic, opens the dialog, writes NOTHING', async () => {
    await mount(CollectionsScreen);
    (collectionRow(MANUAL).props.onLongPress as () => void)();

    expect(mockFireHaptic).toHaveBeenCalledTimes(1);
    expect(mockFireHaptic).toHaveBeenCalledWith('destructive');
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(dialog(0).title).toBe('Delete Collection');
    expect(dialog(0).message).toBe('Delete "Watch Later"? This cannot be undone.');
    expect(mockStore.current.deleteCollection).toHaveBeenCalledTimes(0);
  });

  it('delete confirm calls deleteCollection EXACTLY ONCE with the id', async () => {
    await mount(CollectionsScreen);
    (collectionRow(SMART).props.onLongPress as () => void)();
    const arm = confirmArm(0, 'Delete');
    expect(arm.style).toBe('destructive');
    await arm.onPress!();
    await flush();

    expect(mockStore.current.deleteCollection).toHaveBeenCalledTimes(1);
    expect(mockStore.current.deleteCollection).toHaveBeenCalledWith('C2');
    // Success is silent — the only alert is the confirm dialog.
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('delete cancel calls deleteCollection ZERO times', async () => {
    await mount(CollectionsScreen);
    (collectionRow(MANUAL).props.onLongPress as () => void)();
    await pressCancelArm(0);

    expect(mockStore.current.deleteCollection).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('a rejected delete raises the exact "Delete Failed" copy', async () => {
    mockStore.current.deleteCollection = jest.fn(async () => {
      throw new Error('server exploded');
    });
    await mount(CollectionsScreen);
    (collectionRow(MANUAL).props.onLongPress as () => void)();
    await confirmArm(0, 'Delete').onPress!();
    await flush();

    expect(mockStore.current.deleteCollection).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(2);
    const failed = alertSpy.mock.calls[1] as [string, string];
    expect(failed[0]).toBe('Delete Failed');
    expect(failed[1]).toBe('Failed to delete.');
  });

  it('create sheet: opening loads libraries and writes nothing; the single library auto-selects', async () => {
    await mount(CollectionsScreen);
    (rowButton(host.tree, '+ New').props.onPress as () => void)();
    await flush();
    host.rerender();

    expect(mockGetLibraries).toHaveBeenCalledTimes(1);
    expect(mockStore.current.createCollection).toHaveBeenCalledTimes(0);

    // One library on the server → pre-selected: the picker option is active
    // (its fill style joined the array) and Create proceeds without a tap.
    const option = rowButton(host.tree, 'Movies');
    expect(option.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ backgroundColor: '#0066cc' })]),
    );
  });

  it('create sheet: validation refuses blank name / no library BEFORE createCollection', async () => {
    mockGetLibraries.mockResolvedValue([]);
    await mount(CollectionsScreen);
    (rowButton(host.tree, '+ New').props.onPress as () => void)();
    await flush();
    host.rerender();

    (rowButton(host.tree, 'Create').props.onPress as () => void)();
    await flush();

    expect(mockStore.current.createCollection).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect((alertSpy.mock.calls[0] as [string])[0]).toBe('Error');
    expect((alertSpy.mock.calls[0] as [string, string])[1]).toBe(
      'Please enter a collection name.',
    );
  });

  it('create sheet: Create writes EXACTLY ONCE with the trimmed name + chosen library', async () => {
    await mount(CollectionsScreen);
    (rowButton(host.tree, '+ New').props.onPress as () => void)();
    await flush();
    host.rerender();

    const input = findEls(host.tree, (el) => el.type === TextInput)[0];
    (input.props.onChangeText as (t: string) => void)('  Road Trip  ');
    host.rerender();
    (rowButton(host.tree, 'Create').props.onPress as () => void)();
    await flush();

    expect(mockStore.current.createCollection).toHaveBeenCalledTimes(1);
    expect(mockStore.current.createCollection).toHaveBeenCalledWith({
      name: 'Road Trip',
      library_id: 'L1',
    });
    expect(alertSpy).toHaveBeenCalledTimes(0);
  });

  it('create sheet: Cancel calls createCollection ZERO times', async () => {
    await mount(CollectionsScreen);
    (rowButton(host.tree, '+ New').props.onPress as () => void)();
    await flush();
    host.rerender();
    (rowButton(host.tree, 'Cancel').props.onPress as () => void)();
    await flush();

    expect(mockStore.current.createCollection).toHaveBeenCalledTimes(0);
  });
});

// ── CollectionDetailScreen: the seat's priority delete leg ─────────────────
describe('S-mui-015 — CollectionDetailScreen delete leg (priority)', () => {
  beforeEach(() => {
    mockRouteParams.current = { collectionId: 'C1', title: 'Watch Later' };
  });

  it('boot: loadCollection drains exactly once with the route id', async () => {
    await mount(CollectionDetailScreen);
    expect(mockStore.current.loadCollection).toHaveBeenCalledTimes(1);
    expect(mockStore.current.loadCollection).toHaveBeenCalledWith('C1');
    host.rerender();
    expect(mockStore.current.loadCollection).toHaveBeenCalledTimes(1);
  });

  it('cold load: skeleton → content', async () => {
    mockStore.current.currentCollection = null;
    mockStore.current.currentItems = [];
    mockStore.current.currentLoading = true;
    await mount(CollectionDetailScreen);
    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(1);

    mockStore.current.currentLoading = false;
    mockStore.current.currentCollection = MANUAL;
    mockStore.current.currentItems = [ITEM('M1', 'Alpha')];
    host.rerender();
    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(0);
    expect((grid().props.data as unknown[]).length).toBe(1);
  });

  it('failed load lands on ErrorView whose retry reloads the SAME id', async () => {
    mockStore.current.currentCollection = null;
    mockStore.current.currentError = 'Collection failed to load.';
    await mount(CollectionDetailScreen);

    const views = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(views).toHaveLength(1);
    (views[0].props.onRetry as () => void)();
    expect(mockStore.current.loadCollection).toHaveBeenCalledTimes(2);
    expect(mockStore.current.loadCollection).toHaveBeenLastCalledWith('C1');
  });

  it('S-mui-017 spy leg: a card press navigates to MediaDetail with the item id', async () => {
    await mount(CollectionDetailScreen);
    const cell = detailCell(ITEM('M2', 'Beta'));
    const card = findEls(cell, (el) => el.type === MediaCardStub)[0];
    (card.props.onPressItem as (i: MediaItem) => void)(ITEM('M2', 'Beta'));

    expect(navigationSpy.navigate).toHaveBeenCalledTimes(1);
    expect(navigationSpy.navigate).toHaveBeenCalledWith('MediaDetail', {
      itemId: 'M2',
    });
  });

  it('remove: the ✕ tap opens the dialog and writes NOTHING', async () => {
    await mount(CollectionDetailScreen);
    const cell = detailCell(ITEM('M2', 'Beta'));
    (rowButton(cell, '✕').props.onPress as () => void)();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(dialog(0).title).toBe('Remove Item');
    expect(dialog(0).message).toBe('Remove "Beta" from this collection?');
    expect(mockStore.current.removeItem).toHaveBeenCalledTimes(0);
  });

  it('remove confirm calls removeItem EXACTLY ONCE with (collectionId, itemId)', async () => {
    await mount(CollectionDetailScreen);
    const cell = detailCell(ITEM('M2', 'Beta'));
    (rowButton(cell, '✕').props.onPress as () => void)();

    const arm = confirmArm(0, 'Remove');
    expect(arm.style).toBe('destructive');
    await arm.onPress!();
    await flush();

    expect(mockStore.current.removeItem).toHaveBeenCalledTimes(1);
    expect(mockStore.current.removeItem).toHaveBeenCalledWith('C1', 'M2');
  });

  it('remove cancel calls removeItem ZERO times', async () => {
    await mount(CollectionDetailScreen);
    const cell = detailCell(ITEM('M2', 'Beta'));
    (rowButton(cell, '✕').props.onPress as () => void)();
    await pressCancelArm(0);

    expect(mockStore.current.removeItem).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('a rejected remove raises the exact "Remove Failed" copy', async () => {
    mockStore.current.removeItem = jest.fn(async () => {
      throw new Error('gone server-side');
    });
    await mount(CollectionDetailScreen);
    const cell = detailCell(ITEM('M2', 'Beta'));
    (rowButton(cell, '✕').props.onPress as () => void)();
    await confirmArm(0, 'Remove').onPress!();
    await flush();

    expect(mockStore.current.removeItem).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(2);
    const failed = alertSpy.mock.calls[1] as [string, string];
    expect(failed[0]).toBe('Remove Failed');
    expect(failed[1]).toBe('Failed to remove.');
  });

  it('M law: a SMART collection carries NO remove affordance at all', async () => {
    mockStore.current.currentCollection = SMART;
    await mount(CollectionDetailScreen);

    const cell = detailCell(ITEM('M1', 'Alpha'));
    expect(findEls(cell, (el) => el.type === MediaCardStub)).toHaveLength(1);
    expect(rowButtonOrNull(cell, '✕')).toBeNull();
  });

  it('the smart header carries the Refresh control; pressing it refreshes with the route id', async () => {
    mockStore.current.currentCollection = SMART;
    await mount(CollectionDetailScreen);

    (rowButton(host.tree, 'Refresh').props.onPress as () => void)();
    await flush();
    expect(mockStore.current.refresh).toHaveBeenCalledTimes(1);
    expect(mockStore.current.refresh).toHaveBeenCalledWith('C1');
  });

  it('a manual collection shows NO refresh button (server-evaluated only)', async () => {
    await mount(CollectionDetailScreen);
    expect(rowButtonOrNull(host.tree, 'Refresh')).toBeNull();
  });
});

/** Same lookup as rowButton, but returns null instead of failing the test. */
function rowButtonOrNull(root: unknown, label: string): El | null {
  const hits = findEls(
    root,
    (el) =>
      el.type === TouchableOpacity &&
      typeof el.props.onPress === 'function' &&
      collectPieces(el.props.children).join('') === label,
  );
  return hits.length === 0 ? null : hits[0];
}
