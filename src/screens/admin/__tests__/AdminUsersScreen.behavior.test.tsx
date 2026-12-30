/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/admin/__tests__/AdminUsersScreen.behavior.test.tsx
//
// S-mui-001 (finding mobile-ui-001): this screen mutates SERVER state —
// deleting an account, rejecting a pending signup, resetting a password (the
// old one stops working immediately), flipping admin rights, and the create/
// edit writes behind the modal. Nothing pinned the consequence of the confirm
// path. For every destructive control: the tap alone writes nothing; the
// confirm arm calls the store method EXACTLY ONCE with the right arguments
// (toHaveBeenCalledTimes(1) + toHaveBeenCalledWith — never the
// double-call-blind toHaveBeenCalled()); the cancel arm calls it ZERO times.
// The modal-indirected create/update is pinned too: the write lands on the
// modal's Save, never on the row tap that opened it.
//
// Venue: the ONE shared controlled hook host
// (src/__tests__/harness/hookHost.ts, S-mui-012) — no local host class. The
// screen's hooks are useState/useCallback/useEffect; the host's DEFAULT
// (canonical) semantics apply, no boot options needed.

import { HookHost, mockHost } from '../../../__tests__/harness/hookHost';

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
import type { AdminUser } from '../../../types/admin';
import type { ResetPasswordResult } from '../../../api/AdminManager';

interface MockAdminState {
  users: AdminUser[];
  usersLoading: boolean;
  usersError: string | null;
  loadUsers: jest.Mock;
  createUser: jest.Mock;
  updateUser: jest.Mock;
  deleteUser: jest.Mock;
  setUserAdmin: jest.Mock;
  resetPassword: jest.Mock;
  approveUser: jest.Mock;
  disableUser: jest.Mock;
  rejectUser: jest.Mock;
}

const mockAdminState: MockAdminState = {
  users: [],
  usersLoading: false,
  usersError: null,
  loadUsers: jest.fn(async () => undefined),
  createUser: jest.fn(async () => undefined),
  updateUser: jest.fn(async () => undefined),
  deleteUser: jest.fn(async () => undefined),
  setUserAdmin: jest.fn(async () => undefined),
  resetPassword: jest.fn(),
  approveUser: jest.fn(async () => undefined),
  disableUser: jest.fn(async () => undefined),
  rejectUser: jest.fn(async () => undefined),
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
// catalog collapses to the caller's fallback so the failure-body assertions
// read the screen's own sentence (the catalog copy behind the t() titles is
// pinned by the i18n checker; the titles below are the rendered bytes).
jest.mock('../../../api/client', () => ({
  apiErrorMessage: (_err: unknown, fallback: string) => fallback,
}));

import { Alert, FlatList, TouchableOpacity, TextInput } from 'react-native';
import AdminUsersScreen from '../../AdminUsersScreen';

// ── tree helpers ───────────────────────────────────────────────────────────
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

const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

let host: HookHost;

const mount = (): void => {
  host = new HookHost();
  host.render(() => (AdminUsersScreen as unknown as () => unknown)());
  host.rerender();
};

/** Run the screen's own renderItem to obtain the real card for `item`. */
const userCard = (item: AdminUser): El => {
  const lists = findEls(host.tree, (el) => el.type === FlatList);
  expect(lists).toHaveLength(1);
  return (lists[0].props.renderItem as (o: { item: AdminUser }) => El)({
    item,
  });
};

/** The single row action whose visible label is exactly `label`. The root is
 *  `unknown` because pins call it both on a card and on the whole host.tree. */
const rowAction = (card: unknown, label: string): El => {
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

/** The alertAt/dialog/confirm/cancel trio — see the backup file's comments. */
const alertAt = (index: number): { title: string; message: string } => {
  const call = alertSpy.mock.calls[index] as [string, string];
  return { title: call[0], message: call[1] };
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

const alice = (over: Partial<AdminUser> = {}): AdminUser => ({
  id: 'u-alice',
  username: 'alice',
  email: 'alice@example.com',
  display_name: 'Alice',
  is_admin: false,
  status: 'active',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: null,
  last_login: null,
  ...over,
});

const PENDING: AdminUser = alice({
  id: 'u-bob',
  username: 'bob',
  email: 'bob@example.com',
  display_name: null,
  status: 'pending',
});

const ADMIN = alice({
  id: 'u-carol',
  username: 'carol',
  email: 'carol@example.com',
  display_name: 'Carol',
  is_admin: true,
});

/** Fill the create/edit modal's fields through its real onChangeText props. */
const fillModal = (fields: {
  username?: string;
  email?: string;
  password?: string;
}): void => {
  const inputs = findEls(host.tree, (el) => el.type === TextInput);
  // The modal always carries its three fields (username/email/password).
  expect(inputs).toHaveLength(3);
  const byPlaceholder = (ph: string): El => {
    const hit = inputs.filter((el) => el.props.placeholder === ph);
    expect(hit).toHaveLength(1);
    return hit[0];
  };
  if (fields.username !== undefined) {
    (byPlaceholder('Username').props.onChangeText as (t: string) => void)(
      fields.username,
    );
  }
  if (fields.email !== undefined) {
    (byPlaceholder('Email').props.onChangeText as (t: string) => void)(
      fields.email,
    );
  }
  if (fields.password !== undefined) {
    (byPlaceholder('Password').props.onChangeText as (t: string) => void)(
      fields.password,
    );
  }
  host.rerender();
};

/** True while the modal is in EDIT mode (the password placeholder names it). */
const editing = (): boolean =>
  findEls(
    host.tree,
    (el) =>
      el.type === TextInput &&
      el.props.placeholder === 'New password (leave blank to keep)',
  ).length === 1;

const modalSave = (): El => {
  const hits = findEls(
    host.tree,
    (el) =>
      el.type === TouchableOpacity &&
      typeof el.props.onPress === 'function' &&
      collectPieces(el.props.children).join('') === 'Save',
  );
  expect(hits).toHaveLength(1);
  return hits[0];
};

const modalCancel = (): El => {
  const hits = findEls(
    host.tree,
    (el) =>
      el.type === TouchableOpacity &&
      typeof el.props.onPress === 'function' &&
      collectPieces(el.props.children).join('') === 'Cancel',
  );
  expect(hits).toHaveLength(1);
  return hits[0];
};

let alertSpy: jest.SpyInstance;

beforeEach(() => {
  Object.assign(mockAdminState, {
    users: [alice(), PENDING, ADMIN],
    usersLoading: false,
    usersError: null,
    loadUsers: jest.fn(async () => undefined),
    createUser: jest.fn(async () => undefined),
    updateUser: jest.fn(async () => undefined),
    deleteUser: jest.fn(async () => undefined),
    setUserAdmin: jest.fn(async () => undefined),
    resetPassword: jest.fn(async (): Promise<ResetPasswordResult> => ({
      message: 'ok',
      new_password: 'Tmp-Pw-42!',
    })),
    approveUser: jest.fn(async () => undefined),
    disableUser: jest.fn(async () => undefined),
    rejectUser: jest.fn(async () => undefined),
  });
  mockAuthState.user = { id: 'admin-1', username: 'admin', is_admin: true };
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

afterEach(() => {
  host?.unmount();
  alertSpy.mockRestore();
});

describe('AdminUsersScreen — destructive arms (S-mui-001 / mobile-ui-001)', () => {
  it('Delete: the row tap opens the dialog and writes NOTHING', () => {
    mount();
    const card = userCard(PENDING);

    (rowAction(card, 'Delete').props.onPress as () => void)();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const opened = dialog(0);
    expect(opened.title).toBe('Delete user');
    expect(opened.message).toBe(
      'Permanently delete "bob"? This cannot be undone.',
    );
    expect(mockAdminState.deleteUser).toHaveBeenCalledTimes(0);
  });

  it('Delete confirm calls deleteUser EXACTLY ONCE with the user id', async () => {
    mount();
    const card = userCard(PENDING);
    (rowAction(card, 'Delete').props.onPress as () => void)();

    const arm = confirmArm(0, 'Delete');
    expect(arm.style).toBe('destructive');
    await arm.onPress!();
    await flush();

    expect(mockAdminState.deleteUser).toHaveBeenCalledTimes(1);
    expect(mockAdminState.deleteUser).toHaveBeenCalledWith('u-bob');
    expect(mockAdminState.deleteUser).not.toHaveBeenCalledWith('bob');
    // Success is silent — the only alert is the confirm dialog.
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('Delete cancel calls deleteUser ZERO times', async () => {
    mount();
    const card = userCard(PENDING);
    (rowAction(card, 'Delete').props.onPress as () => void)();

    await pressCancelArm(0);

    expect(mockAdminState.deleteUser).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('a rejected delete raises the exact "Delete failed" copy', async () => {
    mockAdminState.deleteUser = jest.fn(async (_id: string) => {
      throw new Error('cannot delete yourself');
    });
    mount();
    const card = userCard(alice());
    (rowAction(card, 'Delete').props.onPress as () => void)();
    await confirmArm(0, 'Delete').onPress!();
    await flush();

    expect(mockAdminState.deleteUser).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(2);
    expect(alertAt(1).title).toBe('Delete failed');
    expect(alertAt(1).message).toBe('Could not delete user.');
  });

  it('Reject: confirm calls rejectUser EXACTLY ONCE with the id; cancel ZERO', async () => {
    mount();
    const card = userCard(PENDING);
    (rowAction(card, 'Reject').props.onPress as () => void)();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const opened = dialog(0);
    expect(opened.title).toBe('Reject user');
    expect(opened.message).toBe(
      'Reject and remove the pending account "bob"?',
    );
    expect(mockAdminState.rejectUser).toHaveBeenCalledTimes(0);

    const arm = confirmArm(0, 'Reject');
    expect(arm.style).toBe('destructive');
    await arm.onPress!();
    await flush();

    expect(mockAdminState.rejectUser).toHaveBeenCalledTimes(1);
    expect(mockAdminState.rejectUser).toHaveBeenCalledWith('u-bob');
  });

  it('Reject cancel calls rejectUser ZERO times', async () => {
    mount();
    const card = userCard(PENDING);
    (rowAction(card, 'Reject').props.onPress as () => void)();

    await pressCancelArm(0);

    expect(mockAdminState.rejectUser).toHaveBeenCalledTimes(0);
    expect(mockAdminState.rejectUser).not.toHaveBeenCalledWith('u-bob');
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('Reset password: the write happens only on the confirm arm, once, with the id', async () => {
    mount();
    const card = userCard(alice());
    (rowAction(card, 'Reset password').props.onPress as () => void)();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const opened = dialog(0);
    expect(opened.title).toBe('Reset password');
    expect(opened.message).toBe(
      'Generate a new password for "alice"? The old password stops working immediately.',
    );
    expect(mockAdminState.resetPassword).toHaveBeenCalledTimes(0);

    await confirmArm(0, 'Reset').onPress!();
    await flush();

    expect(mockAdminState.resetPassword).toHaveBeenCalledTimes(1);
    expect(mockAdminState.resetPassword).toHaveBeenCalledWith('u-alice');
    // The one-time password surfacing: the NEW password rides in alert #2.
    expect(alertSpy).toHaveBeenCalledTimes(2);
    expect(alertAt(1).title).toBe('New password');
    expect(alertAt(1).message).toBe(
      'Tmp-Pw-42!\n\nCopy this now — it will not be shown again.',
    );
  });

  it('Reset password cancel calls resetPassword ZERO times', async () => {
    mount();
    const card = userCard(alice());
    (rowAction(card, 'Reset password').props.onPress as () => void)();

    await pressCancelArm(0);

    expect(mockAdminState.resetPassword).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('the admin-rights toggle is a WRITE: it fires setUserAdmin exactly once with the FLIPPED flag', async () => {
    mount();
    // Non-admin row: the action reads "Set admin" and must write true.
    const card = userCard(alice());
    (rowAction(card, 'Set admin').props.onPress as () => void)();

    expect(mockAdminState.setUserAdmin).toHaveBeenCalledTimes(1);
    expect(mockAdminState.setUserAdmin).toHaveBeenCalledWith('u-alice', true);
    // No confirm dialog guards this arm (report-only observation, seat is
    // read-only): the write lands on the tap itself.
    expect(alertSpy).toHaveBeenCalledTimes(0);

    // Admin row: "Unset admin" writes false — the flip is computed from the
    // row's CURRENT flag, never a constant.
    (rowAction(userCard(ADMIN), 'Unset admin').props.onPress as () => void)();

    expect(mockAdminState.setUserAdmin).toHaveBeenCalledTimes(2);
    expect(mockAdminState.setUserAdmin).toHaveBeenLastCalledWith(
      'u-carol',
      false,
    );
  });

  it('a rejected admin-status write raises the catalog copy, exactly', async () => {
    mockAdminState.setUserAdmin = jest.fn(async (_id: string, _v: boolean) => {
      throw new Error('last admin');
    });
    mount();
    (rowAction(userCard(ADMIN), 'Unset admin').props.onPress as () => void)();
    await flush();

    expect(mockAdminState.setUserAdmin).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertAt(0).title).toBe('Change admin status failed');
    expect(alertAt(0).message).toBe(
      'Could not change the admin status for this user.',
    );
  });

  it('Disable writes disableUser(id) exactly once with no dialog; Approve likewise', async () => {
    mount();

    (rowAction(userCard(alice()), 'Disable').props.onPress as () => void)();
    await flush();
    expect(mockAdminState.disableUser).toHaveBeenCalledTimes(1);
    expect(mockAdminState.disableUser).toHaveBeenCalledWith('u-alice');

    (rowAction(userCard(PENDING), 'Approve').props.onPress as () => void)();
    await flush();
    expect(mockAdminState.approveUser).toHaveBeenCalledTimes(1);
    expect(mockAdminState.approveUser).toHaveBeenCalledWith('u-bob');

    expect(alertSpy).toHaveBeenCalledTimes(0);
  });

  it('a rejected disable raises the catalog "Disable failed" copy', async () => {
    mockAdminState.disableUser = jest.fn(async (_id: string) => {
      throw new Error('server exploded');
    });
    mount();
    (rowAction(userCard(alice()), 'Disable').props.onPress as () => void)();
    await flush();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertAt(0).title).toBe('Disable failed');
    expect(alertAt(0).message).toBe('Could not disable this user.');
  });

  it('Create: the modal Save is the ONLY write door — opening writes nothing', async () => {
    mount();
    const addBtn = rowAction(host.tree, '+ Add User');

    (addBtn.props.onPress as () => void)();
    host.rerender();

    expect(mockAdminState.createUser).toHaveBeenCalledTimes(0);
    expect(mockAdminState.updateUser).toHaveBeenCalledTimes(0);

    fillModal({ username: 'dave', email: 'dave@example.com', password: 'pw123' });
    (modalSave().props.onPress as () => void)();
    await flush();

    expect(mockAdminState.createUser).toHaveBeenCalledTimes(1);
    expect(mockAdminState.createUser).toHaveBeenCalledWith({
      username: 'dave',
      email: 'dave@example.com',
      password: 'pw123',
      is_admin: false,
    });
    // The create path must never touch the update rails.
    expect(mockAdminState.updateUser).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(0);
  });

  it('Create with a blank password is refused BEFORE createUser', async () => {
    mount();
    (rowAction(host.tree, '+ Add User').props.onPress as () => void)();
    host.rerender();

    fillModal({ username: 'dave', email: 'dave@example.com', password: '' });
    (modalSave().props.onPress as () => void)();
    await flush();

    expect(mockAdminState.createUser).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertAt(0).title).toBe('Password is required');
    expect(alertAt(0).message).toBe('A password is required for a new user.');
  });

  it('Create with a blank username is refused BEFORE createUser', async () => {
    mount();
    (rowAction(host.tree, '+ Add User').props.onPress as () => void)();
    host.rerender();

    fillModal({ username: '   ', email: 'dave@example.com', password: 'pw' });
    (modalSave().props.onPress as () => void)();
    await flush();

    expect(mockAdminState.createUser).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertAt(0).title).toBe('Username is required');
    expect(alertAt(0).message).toBe(
      'Enter a username before saving the user.',
    );
  });

  it('Edit: updateUser fires exactly once on the modal Save with the row id and trimmed fields, password omitted when blank', async () => {
    mount();
    (rowAction(userCard(alice()), 'Edit').props.onPress as () => void)();
    host.rerender();

    // The row tap that opened the modal wrote nothing.
    expect(mockAdminState.updateUser).toHaveBeenCalledTimes(0);
    expect(editing()).toBe(true);

    fillModal({ username: '  alice2  ', email: 'alice2@example.com' });
    (modalSave().props.onPress as () => void)();
    await flush();

    expect(mockAdminState.updateUser).toHaveBeenCalledTimes(1);
    expect(mockAdminState.updateUser).toHaveBeenCalledWith('u-alice', {
      username: 'alice2',
      email: 'alice2@example.com',
    });
    // A blank password on an edit must NOT send a password key at all.
    const call = mockAdminState.updateUser.mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect('password' in call[1]).toBe(false);
    expect(mockAdminState.createUser).toHaveBeenCalledTimes(0);
  });

  it('Edit cancel (modal Cancel) calls updateUser ZERO times', async () => {
    mount();
    (rowAction(userCard(alice()), 'Edit').props.onPress as () => void)();
    host.rerender();

    fillModal({ username: 'ghost', email: 'ghost@example.com' });
    (modalCancel().props.onPress as () => void)();
    await flush();

    expect(mockAdminState.updateUser).toHaveBeenCalledTimes(0);
    expect(mockAdminState.createUser).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(0);
  });

  it('a rejected save raises the exact "Save failed" copy and keeps the modal open', async () => {
    mockAdminState.updateUser = jest.fn(async () => {
      throw new Error('username taken');
    });
    mount();
    (rowAction(userCard(alice()), 'Edit').props.onPress as () => void)();
    host.rerender();
    fillModal({ username: 'taken', email: 'x@example.com' });
    (modalSave().props.onPress as () => void)();
    await flush();

    expect(mockAdminState.updateUser).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertAt(0).title).toBe('Save failed');
    expect(alertAt(0).message).toBe('Could not save user.');
  });

  it('a non-admin never reaches any write surface', () => {
    mockAuthState.user = { id: 'u2', username: 'viewer', is_admin: false };
    mount();

    expect(findEls(host.tree, (el) => el.type === FlatList)).toHaveLength(0);
    expect(mockAdminState.deleteUser).toHaveBeenCalledTimes(0);
    expect(mockAdminState.setUserAdmin).toHaveBeenCalledTimes(0);
    expect(mockAdminState.resetPassword).toHaveBeenCalledTimes(0);
  });
});
