/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/admin/__tests__/AdminLogsScreen.boot.test.tsx
//
// S-mui-015 (finding mobile-ui-017): the log browser had NO behavioral test.
// It is a two-tree screen (file list vs the selected file's tail) with its own
// skeleton/content/error door per tree, and the tail door is the one an operator
// actually stares at when the server is sick — none of it pinned. The admin-hat
// refusal is pinned too: a non-admin must not put a single /logs URL on the
// wire.
//
// Venue: the ONE shared controlled hook host (src/__tests__/harness/hookHost.ts,
// S-mui-012) with its DEFAULT canonical semantics (the screen's hooks are
// useState/useEffect/useCallback). No navigation on this screen, so no S-mui-017
// spy leg. The catalog copy comes from the REAL i18n module (S-mui-011) — the
// assertions read the rendered bytes, so a catalog edit moves this file.

import { HookHost, mockHost } from '../../../__tests__/harness/hookHost';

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

jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  FlatList: 'FlatList',
  ScrollView: 'ScrollView',
  RefreshControl: 'RefreshControl',
  TouchableOpacity: 'TouchableOpacity',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
}));

// ── store doubles (house idiom: selector-applied hook over mutable state) ──
interface MockAdminState {
  logFiles: Array<{ name: string; size: number; modified_at: string }>;
  logFilesLoading: boolean;
  logFilesError: string | null;
  loadLogFiles: jest.Mock;
  currentTail: { lines: string[]; truncated: boolean } | null;
  tailLoading: boolean;
  tailError: string | null;
  tailLog: jest.Mock;
  tailAllLogs: jest.Mock;
}

const mockStore: { current: MockAdminState } = { current: null as never };

jest.mock('../../../stores/useAdminStore', () => ({
  useAdminStore: (selector: (s: MockAdminState) => unknown) =>
    selector(mockStore.current),
}));

const mockAuthState: { current: { user: { is_admin: boolean } | null } } = {
  current: { user: { is_admin: true } },
};
jest.mock('../../../stores/useAuthStore', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector(mockAuthState.current),
}));

jest.mock('../../../components/layout', () => ({
  SafeContainer: () => null,
}));
// The screen imports the ui trio through the barrel.
jest.mock('../../../components/ui', () => ({
  LoadingSpinner: () => null,
  ErrorView: () => null,
  EmptyState: () => null,
}));

import { FlatList, TouchableOpacity } from 'react-native';
import AdminLogsScreen from '../AdminLogsScreen';
import { LOG_LINE_OPTIONS } from '../adminScreenHelpers';
import { t } from '../../../i18n';

const SpinnerStub = (
  jest.requireMock('../../../components/ui') as { LoadingSpinner: unknown }
).LoadingSpinner;
const ErrorViewStub = (
  jest.requireMock('../../../components/ui') as { ErrorView: unknown }
).ErrorView;
const EmptyStateStub = (
  jest.requireMock('../../../components/ui') as { EmptyState: unknown }
).EmptyState;

// ── tree helpers ───────────────────────────────────────────────────────────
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

const FILE_A = {
  name: 'phlix-server.log',
  size: 2048,
  modified_at: '2026-12-20 03:04:05',
};
const FILE_B = { name: 'access.log', size: 1073741824, modified_at: '2026-12-28' };

let host: HookHost;

async function mount() {
  host = new HookHost();
  host.render(() => (AdminLogsScreen as unknown as () => unknown)());
  await flush();
  return host.rerender();
}

const grid = (): El => {
  const hits = findEls(host.tree, (el) => el.type === FlatList);
  expect(hits).toHaveLength(1);
  return hits[0];
};

/** A press on the element whose whole visible label is `label`, under `root`. */
const pressByLabel = (label: string, root: unknown = host.tree): void => {
  const hits = findEls(
    root,
    (el) => {
      if (el.type !== TouchableOpacity || typeof el.props.onPress !== 'function') {
        return false;
      }
      // Rows carry a trailing chevron glyph; the label is everything else.
      const text = collectPieces(el.props.children).join('').replace(/›/g, '');
      return text === label;
    },
  );
  expect(hits).toHaveLength(1);
  (hits[0].props.onPress as () => void)();
};

/** The list tree's ListHeaderComponent element (a FlatList PROP — the tree
 *  walker never descends into props, so the header is read off the element). */
const listHeader = (): unknown => grid().props.ListHeaderComponent;

/** Press a file row through the screen's live renderItem. */
const pressFileRow = (file: MockAdminState['logFiles'][number]): void => {
  const cell = (grid().props.renderItem as (o: { item: unknown }) => El)({
    item: file,
  });
  (cell.props.onPress as () => void)();
};

/** The tail body: the inner horizontal ScrollView's children carry the lines. */
const tailLineTexts = (): string[] =>
  findEls(host.tree, (el) => el.type === 'Text').map((el) =>
    collectPieces(el.props.children).join(''),
  );

beforeEach(() => {
  mockStore.current = {
    logFiles: [FILE_A, FILE_B],
    logFilesLoading: false,
    logFilesError: null,
    loadLogFiles: jest.fn(async () => undefined),
    currentTail: null,
    tailLoading: false,
    tailError: null,
    tailLog: jest.fn(async () => undefined),
    tailAllLogs: jest.fn(async () => undefined),
  };
  mockAuthState.current = { user: { is_admin: true } };
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  (console.error as jest.Mock).mockRestore();
  host?.unmount();
});

describe('S-mui-015 — AdminLogsScreen boot lifecycle (mobile-ui-017)', () => {
  it('a non-admin sees the access-required state and puts NOTHING on the wire', async () => {
    mockAuthState.current = { user: { is_admin: false } };
    await mount();

    const empties = findEls(host.tree, (el) => el.type === EmptyStateStub);
    expect(empties).toHaveLength(1);
    expect(empties[0].props.title).toBe(t('admin.access_required_title'));
    expect(empties[0].props.message).toBe(t('admin.access_required_body'));
    expect(mockStore.current.loadLogFiles).toHaveBeenCalledTimes(0);
    expect(findEls(host.tree, (el) => el.type === FlatList)).toHaveLength(0);
  });

  it('an unsigned-in visitor is refused by the same door (no crash on a null user)', async () => {
    mockAuthState.current = { user: null };
    await mount();
    expect(findEls(host.tree, (el) => el.type === EmptyStateStub)).toHaveLength(1);
    expect(mockStore.current.loadLogFiles).toHaveBeenCalledTimes(0);
  });

  it('cold load: skeleton → file list, and the boot load drains exactly once', async () => {
    mockStore.current.logFiles = [];
    mockStore.current.logFilesLoading = true;
    await mount();

    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(1);
    expect(mockStore.current.loadLogFiles).toHaveBeenCalledTimes(1);

    mockStore.current.logFilesLoading = false;
    mockStore.current.logFiles = [FILE_A, FILE_B];
    host.rerender();
    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(0);
    expect((grid().props.data as unknown[]).length).toBe(2);

    host.rerender();
    expect(mockStore.current.loadLogFiles).toHaveBeenCalledTimes(1);
  });

  it('a failed list load lands on ErrorView whose retry re-runs loadLogFiles', async () => {
    mockStore.current.logFiles = [];
    mockStore.current.logFilesError = 'Logs are unreachable.';
    await mount();

    const views = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(views).toHaveLength(1);
    expect(views[0].props.message).toBe('Logs are unreachable.');
    (views[0].props.onRetry as () => void)();
    expect(mockStore.current.loadLogFiles).toHaveBeenCalledTimes(2);
  });

  it('a server with no log files is an honest empty state', async () => {
    mockStore.current.logFiles = [];
    await mount();

    const empty = grid().props.ListEmptyComponent as El;
    expect(empty.props.title).toBe(t('admin.logs.empty_title'));
    expect(empty.props.message).toBe(t('admin.logs.empty_body'));
  });

  it('the row subtitle sizes the file through the shared formatter (2 KiB, not raw bytes)', async () => {
    await mount();
    const cell = (grid().props.renderItem as (o: { item: unknown }) => El)({
      item: FILE_A,
    });
    const text = collectPieces(cell).join(' ');
    expect(text).toContain(FILE_A.name);
    expect(text).toContain('2 KB');
    expect(text).not.toContain('2048 ·');
  });

  it('the header carries the pluralized file count', async () => {
    await mount();
    expect(collectPieces(listHeader()).join(' ')).toContain('2 files');
  });

  it('opening a file switches to the tail tree and tails THAT file at the default line count', async () => {
    await mount();
    pressFileRow(FILE_B);
    host.rerender();

    expect(mockStore.current.tailLog).toHaveBeenCalledTimes(1);
    expect(mockStore.current.tailLog).toHaveBeenCalledWith('access.log', 200);
    expect(mockStore.current.tailAllLogs).toHaveBeenCalledTimes(0);
    // The tail tree replaced the list tree.
    expect(findEls(host.tree, (el) => el.type === FlatList)).toHaveLength(0);
    expect(collectPieces(host.tree).join(' ')).toContain('access.log');
  });

  it('"All logs" opens the merged tail through the merged door, not a per-file one', async () => {
    await mount();
    pressByLabel(t('admin.logs.all_label'), listHeader());
    host.rerender();

    expect(mockStore.current.tailAllLogs).toHaveBeenCalledTimes(1);
    expect(mockStore.current.tailAllLogs).toHaveBeenCalledWith(200);
    expect(mockStore.current.tailLog).toHaveBeenCalledTimes(0);
    // The merged view titles itself with the human label, never the __all__ wire token.
    const text = collectPieces(host.tree).join(' ');
    expect(text).toContain(t('admin.logs.all_label'));
    expect(text).not.toContain('__all__');
  });

  it('tail cold load: skeleton while the request is outstanding', async () => {
    await mount();
    mockStore.current.tailLoading = true;
    pressFileRow(FILE_A);
    host.rerender();

    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(1);
    expect(findEls(host.tree, (el) => el.type === ErrorViewStub)).toHaveLength(0);
  });

  it('a landed tail paints its lines verbatim', async () => {
    mockStore.current.currentTail = {
      lines: ['2026-12-20 03:04:05 server up', 'scan finished'],
      truncated: false,
    };
    await mount();
    pressFileRow(FILE_A);
    host.rerender();

    const lines = tailLineTexts();
    expect(lines).toContain('2026-12-20 03:04:05 server up');
    expect(lines).toContain('scan finished');
    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(0);
  });

  it('an empty tail says so, instead of rendering a blank wall', async () => {
    mockStore.current.currentTail = { lines: [], truncated: false };
    await mount();
    pressFileRow(FILE_A);
    host.rerender();

    expect(tailLineTexts()).toContain(t('admin.logs.no_lines'));
  });

  it('a truncated tail is disclosed', async () => {
    mockStore.current.currentTail = { lines: ['x'], truncated: true };
    await mount();
    pressFileRow(FILE_A);
    host.rerender();

    expect(tailLineTexts()).toContain('Truncated');
  });

  it('a failed tail lands on ErrorView whose retry re-tails the SAME file at the SAME count', async () => {
    await mount();
    pressFileRow(FILE_A);
    await flush();

    mockStore.current.tailError = 'Tail failed.';
    mockStore.current.currentTail = null;
    host.rerender();

    const views = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(views).toHaveLength(1);
    expect(views[0].props.message).toBe('Tail failed.');

    mockStore.current.tailLog.mockClear();
    (views[0].props.onRetry as () => void)();
    expect(mockStore.current.tailLog).toHaveBeenCalledTimes(1);
    expect(mockStore.current.tailLog).toHaveBeenCalledWith('phlix-server.log', 200);
  });

  it('a line-count chip re-tails the open file at the chosen count', async () => {
    await mount();
    pressFileRow(FILE_A);
    host.rerender();

    mockStore.current.tailLog.mockClear();
    const wanted = LOG_LINE_OPTIONS[1];
    pressByLabel(String(wanted));
    host.rerender();

    expect(mockStore.current.tailLog).toHaveBeenCalledTimes(1);
    expect(mockStore.current.tailLog).toHaveBeenCalledWith(
      'phlix-server.log',
      wanted,
    );
  });

  it('the chosen line count rides into the NEXT file opened (state survives the back link)', async () => {
    await mount();
    // The chip row is tail-view chrome: the file list carries none of it.
    expect(
      findEls(host.tree, (el) => collectPieces(el.props.children).join('') === String(LOG_LINE_OPTIONS[1])),
    ).toHaveLength(0);

    pressFileRow(FILE_A);
    host.rerender();
    mockStore.current.tailLog.mockClear();
    pressByLabel(String(LOG_LINE_OPTIONS[1]));
    host.rerender();
    expect(mockStore.current.tailLog).toHaveBeenLastCalledWith(
      'phlix-server.log',
      LOG_LINE_OPTIONS[1],
    );

    // Back to the list, then into another file: the count is the chosen one.
    pressByLabel(t('admin.logs.back_link'));
    host.rerender();
    mockStore.current.tailLog.mockClear();
    pressFileRow(FILE_B);
    host.rerender();
    expect(mockStore.current.tailLog).toHaveBeenCalledTimes(1);
    expect(mockStore.current.tailLog).toHaveBeenCalledWith(
      'access.log',
      LOG_LINE_OPTIONS[1],
    );
  });

  it('the back link returns to the file list without re-loading it', async () => {
    await mount();
    pressFileRow(FILE_A);
    host.rerender();

    mockStore.current.loadLogFiles.mockClear();
    pressByLabel(t('admin.logs.back_link'));
    host.rerender();

    expect(findEls(host.tree, (el) => el.type === FlatList)).toHaveLength(1);
    expect(mockStore.current.loadLogFiles).toHaveBeenCalledTimes(0);
  });
});
