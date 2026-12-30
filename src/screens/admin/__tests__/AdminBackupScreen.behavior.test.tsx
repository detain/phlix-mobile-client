/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/admin/__tests__/AdminBackupScreen.behavior.test.tsx
//
// S-mui-001 (finding mobile-ui-001): this screen mutates SERVER state — a
// restore overwrites the live database and configuration, a delete is
// irreversible — and nothing pinned what the confirmation dialog actually
// does. These are CONSEQUENCE pins, not render pins. For every destructive
// control: the row tap alone writes nothing, the confirm arm calls the store
// method EXACTLY ONCE with the row's id (toHaveBeenCalledTimes(1) +
// toHaveBeenCalledWith — never the double-call-blind toHaveBeenCalled()), and
// the cancel arm calls it ZERO times.
//
// Venue: the ONE shared controlled hook host (src/__tests__/harness/hookHost.ts,
// S-mui-012). The repo has no React renderer in its test deps, so the REAL
// screen function runs against the host and the element tree it returns is
// walked as inert data. Default boot options: the screen's hooks are
// useState/useCallback/useEffect only and its effect cleanups must run, which
// is the host's canonical (default) semantics — no opt-in flag applies here.

import { HookHost, mockHost } from '../../../__tests__/harness/hookHost';

// `mock`-prefixed bindings only: babel-plugin-jest-hoist lets a jest.mock
// factory reference module bindings named mock*/jest*/unmock*.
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

// ── store doubles ──────────────────────────────────────────────────────────
// The screens subscribe through selectors, so the double is a selector-applied
// hook over a fixed state object; every action is a jest.fn so the call COUNT
// and the ARGUMENTS are what the pins read.

import type { Backup, BackupSchedule } from '../../../types/admin';

interface MockAdminState {
  backups: Backup[];
  backupsLoading: boolean;
  backupsError: string | null;
  loadBackups: jest.Mock;
  createBackup: jest.Mock;
  deleteBackup: jest.Mock;
  restoreBackup: jest.Mock;
  uploadBackupS3: jest.Mock;
  backupSchedule: BackupSchedule | null;
  backupScheduleLoading: boolean;
  loadBackupSchedule: jest.Mock;
  updateBackupSchedule: jest.Mock;
}

const mockAdminState: MockAdminState = {
  backups: [],
  backupsLoading: false,
  backupsError: null,
  loadBackups: jest.fn(async () => undefined),
  createBackup: jest.fn(),
  deleteBackup: jest.fn(async () => undefined),
  restoreBackup: jest.fn(async () => undefined),
  uploadBackupS3: jest.fn(async () => undefined),
  backupSchedule: null,
  backupScheduleLoading: false,
  loadBackupSchedule: jest.fn(async () => undefined),
  updateBackupSchedule: jest.fn(),
};

jest.mock('../../../stores/useAdminStore', () => ({
  useAdminStore: (sel: (s: unknown) => unknown) => sel(mockAdminState),
}));

const mockAuthState = {
  user: { id: 'admin-1', username: 'admin', is_admin: true },
};
jest.mock('../../../stores/useAuthStore', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel(mockAuthState),
}));

// The REST error door is pinned in src/api/__tests__/client.test.ts; here its
// catalog is collapsed to the caller's fallback so the failure-body assertions
// read the screen's own sentence (same simplification as the sibling
// watch-history failure pins).
jest.mock('../../../api/client', () => ({
  apiErrorMessage: (_err: unknown, fallback: string) => fallback,
}));

import { Alert, FlatList, Text, TouchableOpacity } from 'react-native';
import AdminBackupScreen from '../AdminBackupScreen';

// ── tree helpers (elements are never evaluated; we walk them) ──────────────
type El = { type: unknown; props: Record<string, unknown> };
type AlertBtn = { text: string; style?: string; onPress?: () => unknown };

const isEl = (n: unknown): n is El =>
  typeof n === 'object' && n !== null && 'props' in (n as El);

const findEls = (
  node: unknown,
  pred: (el: El) => boolean,
  acc: El[] = [],
): El[] => {
  if (Array.isArray(node)) {
    for (const child of node) findEls(child, pred, acc);
    return acc;
  }
  if (isEl(node)) {
    if (pred(node)) acc.push(node);
    findEls(node.props.children, pred, acc);
  }
  return acc;
};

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

// Microtask flush for the awaited store calls inside the alert arms.
const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

let host: HookHost;

const mount = (): unknown => {
  host = new HookHost();
  host.render(() => (AdminBackupScreen as unknown as () => unknown)());
  return host.rerender();
};

/** Run the screen's own renderItem to obtain the real card for `item`. */
const backupCard = (item: Backup): El => {
  const lists = findEls(host.tree, (el) => el.type === FlatList);
  expect(lists).toHaveLength(1);
  return (lists[0].props.renderItem as (o: { item: Backup }) => El)({ item });
};

/** The single row action whose visible label is exactly `label`. */
const rowAction = (card: El, label: string): El => {
  const hits = findEls(
    card,
    (el) =>
      el.type === TouchableOpacity &&
      typeof el.props.onPress === 'function' &&
      collectPieces(el.props.children).join('') === label,
  );
  expect(hits).toHaveLength(1);
  return hits[0];
};

/** The title/message of the Alert captured at `index` (any shape). */
const alertAt = (index: number): { title: string; message: string } => {
  const call = alertSpy.mock.calls[index] as [string, string];
  return { title: call[0], message: call[1] };
};

/** A captured Alert that carries a button array (a confirm dialog). */
const dialog = (index: number): { title: string; message: string; buttons: AlertBtn[] } => {
  const call = alertSpy.mock.calls[index] as [string, string, AlertBtn[]];
  expect(Array.isArray(call[2])).toBe(true);
  return { title: call[0], message: call[1], buttons: call[2] };
};

/** The arm marked destructive (the confirm arm). */
const confirmArm = (index: number): AlertBtn => {
  const found = dialog(index).buttons.filter((b) => b.style === 'destructive');
  expect(found).toHaveLength(1);
  expect(typeof found[0].onPress).toBe('function');
  return found[0];
};

/** The arm marked cancel. Its onPress is optional — invoking it is exactly
 *  what the user does by tapping Cancel, and afterwards the write must not
 *  have happened. */
const pressCancelArm = async (index: number): Promise<void> => {
  const found = dialog(index).buttons.filter((b) => b.style === 'cancel');
  expect(found).toHaveLength(1);
  expect(found[0].text).toBe('Cancel');
  if (typeof found[0].onPress === 'function') {
    await found[0].onPress!();
  }
  await flush();
};

const BACKUP: Backup = {
  id: 'bk-1',
  created_at: '2026-12-01T00:00:00Z',
  label: 'pre-upgrade',
  size: 1048576,
};

let alertSpy: jest.SpyInstance;

beforeEach(() => {
  Object.assign(mockAdminState, {
    backups: [BACKUP],
    backupsLoading: false,
    backupsError: null,
    loadBackups: jest.fn(async () => undefined),
    createBackup: jest.fn(),
    deleteBackup: jest.fn(async () => undefined),
    restoreBackup: jest.fn(async () => undefined),
    uploadBackupS3: jest.fn(async () => undefined),
    backupSchedule: null,
    backupScheduleLoading: false,
    loadBackupSchedule: jest.fn(async () => undefined),
    updateBackupSchedule: jest.fn(),
  });
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

afterEach(() => {
  host?.unmount();
  alertSpy.mockRestore();
});

describe('AdminBackupScreen — destructive arms (S-mui-001 / mobile-ui-001)', () => {
  it('Restore: the row tap opens the confirm dialog and writes NOTHING', () => {
    mount();
    const card = backupCard(BACKUP);

    (rowAction(card, 'Restore').props.onPress as () => void)();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const opened = dialog(0);
    expect(opened.title).toBe('Restore backup');
    expect(opened.message).toBe(
      'Restore "pre-upgrade"? This OVERWRITES the current database and configuration. The server may restart.',
    );
    // The gate is the whole point: no store call before the confirm arm.
    expect(mockAdminState.restoreBackup).toHaveBeenCalledTimes(0);
  });

  it('Restore confirm calls restoreBackup EXACTLY ONCE with the backup id', async () => {
    mount();
    const card = backupCard(BACKUP);
    (rowAction(card, 'Restore').props.onPress as () => void)();

    const arm = confirmArm(0);
    expect(arm.text).toBe('Restore');
    await arm.onPress!();
    await flush();

    expect(mockAdminState.restoreBackup).toHaveBeenCalledTimes(1);
    expect(mockAdminState.restoreBackup).toHaveBeenCalledWith('bk-1');
    // The success notice is the SECOND alert, after the write — not before it.
    expect(alertSpy).toHaveBeenCalledTimes(2);
    expect(alertAt(1).title).toBe('Restore started');
    expect(alertAt(1).message).toBe('The backup was restored.');
    // Nothing else on the row mutates server state on this path.
    expect(mockAdminState.deleteBackup).toHaveBeenCalledTimes(0);
    expect(mockAdminState.uploadBackupS3).toHaveBeenCalledTimes(0);
  });

  it('Restore cancel calls restoreBackup ZERO times', async () => {
    mount();
    const card = backupCard(BACKUP);
    (rowAction(card, 'Restore').props.onPress as () => void)();

    await pressCancelArm(0);

    expect(mockAdminState.restoreBackup).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1); // no follow-up alert either
  });

  it('Delete: the row tap opens the confirm dialog and writes NOTHING', () => {
    mount();
    const card = backupCard(BACKUP);

    (rowAction(card, 'Delete').props.onPress as () => void)();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const opened = dialog(0);
    expect(opened.title).toBe('Delete backup');
    expect(opened.message).toBe(
      'Delete "pre-upgrade"? This cannot be undone.',
    );
    expect(mockAdminState.deleteBackup).toHaveBeenCalledTimes(0);
  });

  it('Delete confirm calls deleteBackup EXACTLY ONCE with the backup id', async () => {
    mount();
    const card = backupCard(BACKUP);
    (rowAction(card, 'Delete').props.onPress as () => void)();

    const arm = confirmArm(0);
    expect(arm.text).toBe('Delete');
    await arm.onPress!();
    await flush();

    expect(mockAdminState.deleteBackup).toHaveBeenCalledTimes(1);
    expect(mockAdminState.deleteBackup).toHaveBeenCalledWith('bk-1');
    expect(mockAdminState.restoreBackup).toHaveBeenCalledTimes(0);
    // A successful delete raises nothing: the only alert is the confirm dialog.
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('Delete cancel calls deleteBackup ZERO times', async () => {
    mount();
    const card = backupCard(BACKUP);
    (rowAction(card, 'Delete').props.onPress as () => void)();

    await pressCancelArm(0);

    expect(mockAdminState.deleteBackup).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('a rejected restore raises the exact "Restore failed" copy, once', async () => {
    mockAdminState.restoreBackup = jest.fn(async (_id: string) => {
      throw new Error('server exploded');
    });
    mount();
    const card = backupCard(BACKUP);
    (rowAction(card, 'Restore').props.onPress as () => void)();

    await confirmArm(0).onPress!();
    await flush();

    expect(mockAdminState.restoreBackup).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(2);
    const failed = alertAt(1);
    expect(failed.title).toBe('Restore failed');
    expect(failed.message).toBe('Could not restore the backup.');
    // The success notice must NOT also fire on the rejected path.
    expect(
      alertSpy.mock.calls.map((c) => String(c[0])),
    ).not.toContain('Restore started');
  });

  it('a rejected delete raises the exact "Delete failed" copy and never the success notice', async () => {
    mockAdminState.deleteBackup = jest.fn(async (_id: string) => {
      throw new Error('backup locked');
    });
    mount();
    const card = backupCard(BACKUP);
    (rowAction(card, 'Delete').props.onPress as () => void)();

    await confirmArm(0).onPress!();
    await flush();

    expect(mockAdminState.deleteBackup).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(2);
    expect(alertAt(1).title).toBe('Delete failed');
    expect(alertAt(1).message).toBe('Could not delete the backup.');
  });

  it('the id, not the label, is what reaches the store on both arms', async () => {
    // The row renders `label || id`; a restore keyed on the human label would
    // silently target the wrong (or no) backup.
    mount();
    const card = backupCard(BACKUP);

    (rowAction(card, 'Restore').props.onPress as () => void)();
    await confirmArm(0).onPress!();
    await flush();

    // Alert #1 was the "Restore started" notice; the delete dialog is #2.
    (rowAction(backupCard(BACKUP), 'Delete').props.onPress as () => void)();
    await confirmArm(2).onPress!();
    await flush();

    expect(mockAdminState.restoreBackup).toHaveBeenCalledTimes(1);
    expect(mockAdminState.restoreBackup).toHaveBeenCalledWith('bk-1');
    expect(mockAdminState.restoreBackup).not.toHaveBeenCalledWith('pre-upgrade');
    expect(mockAdminState.deleteBackup).toHaveBeenCalledTimes(1);
    expect(mockAdminState.deleteBackup).toHaveBeenCalledWith('bk-1');
    expect(mockAdminState.deleteBackup).not.toHaveBeenCalledWith('pre-upgrade');
  });

  it('an unlabelled backup still targets its id (label is display-only)', async () => {
    const ANON: Backup = {
      id: 'bk-anon',
      created_at: '2026-12-02T00:00:00Z',
      label: '',
      size: 2048,
    };
    mockAdminState.backups = [ANON];
    mount();
    const card = backupCard(ANON);

    (rowAction(card, 'Restore').props.onPress as () => void)();
    expect(dialog(0).message).toBe(
      'Restore "bk-anon"? This OVERWRITES the current database and configuration. The server may restart.',
    );
    await confirmArm(0).onPress!();
    await flush();

    expect(mockAdminState.restoreBackup).toHaveBeenCalledTimes(1);
    expect(mockAdminState.restoreBackup).toHaveBeenCalledWith('bk-anon');
  });

  it('a non-admin never reaches the destructive row at all', () => {
    mockAuthState.user = { id: 'u2', username: 'viewer', is_admin: false };
    mount();

    expect(findEls(host.tree, (el) => el.type === FlatList)).toHaveLength(0);
    expect(mockAdminState.restoreBackup).toHaveBeenCalledTimes(0);
    expect(mockAdminState.deleteBackup).toHaveBeenCalledTimes(0);

    mockAuthState.user = {
      id: 'admin-1',
      username: 'admin',
      is_admin: true,
    };
  });
});
