/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/components/syncplay/SyncPlayModal.inflight.test.tsx
//
// MW-023 (review mobile__exploiter #3) + MW-026 (review mobile__exploiter #7),
// renderer-free per the SeekBar/SkipButton doctrine (no React renderer in
// test deps): a slot-backed hook host stands in for the dispatcher, so
// re-invoking the component reads back the mutated state slots.
//
//   MW-023 — the Refresh button fired `loadPublicRooms` with no disabled /
//   in-flight gate: two GET /syncplay/groups raced and the LATER-ARRIVING
//   (possibly older) response overwrote the fresher one. Cure: the button is
//   disabled while a load is in flight AND every load carries a monotonic
//   sequence token — only the most-recently-STARTED request may write rooms,
//   clear the error, or lower the spinner.
//   MW-026 — the modal dialed `connectWithRoom` even when the create/join
//   answer carried NO group id: an empty `group_id` rides the socket join and
//   silently strands the viewer outside their own party. Cure: refuse the
//   dial with a named error (both from a blank create answer and from a
//   blank-id list row).
//
// S-ui-27 (reviews mobile-ui-033 + mobile-ui-044): the refusals and the
// share-code affordance spoke in wire anatomy ("room ID", "server version",
// "malformed response") to end users; the copy is now plain sentences and the
// diagnosis rides console.warn — the sweep at the bottom of this file pins
// that law. The join / create / leave dial legs also get real render coverage
// here (they were only regex-pinned at call sites before), so stripping the
// REST→digest→clear→close chain now reddens a render test, not a grep.

import type { ReactElement } from 'react';
import { ActivityIndicator } from 'react-native';
import { hashGroupPassword } from '../../../syncplay/sha256';

// ── slot-backed hook host (useState/useRef; useEffect/useCallback stubs) ───
class SlotHost {
  private slots: Array<{ value: unknown }> = [];
  private cursor = 0;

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
    const [box] = this.useState({ current: init });
    return box;
  }

  render<R>(fn: () => R): R {
    this.cursor = 0;
    mockHost.current = this;
    try {
      return fn();
    } finally {
      mockHost.current = null;
    }
  }
}

const mockHost: { current: SlotHost | null } = { current: null };

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) => mockHost.current!.useState(init as never),
    useRef: (init: unknown) => mockHost.current!.useRef(init),
    // The mount effect (visible → first load) is NOT what these pins drive —
    // handlers are pressed directly, mirroring the user's taps.
    useEffect: () => undefined,
    useCallback: (fn: unknown) => fn,
  };
});

// Import AFTER the hook mock is registered (jest hoists the mock call).
import SyncPlayModal from '../../../components/syncplay/SyncPlayModal';

// ── seams the two findings ride ─────────────────────────────────────────────
import { syncPlayManager } from '../../../api/SyncPlayManager';
import { syncPlayService } from '../../../syncplay/SyncPlayService';

jest.mock('../../../api/SyncPlayManager', () => ({
  syncPlayManager: {
    getPublicRooms: jest.fn(),
    createRoom: jest.fn(),
    joinRoom: jest.fn(),
  },
}));
jest.mock('../../../syncplay/SyncPlayService', () => ({
  syncPlayService: { connectWithRoom: jest.fn(), leaveGroup: jest.fn() },
}));
jest.mock('../../../utils/haptics', () => ({ fireHaptic: jest.fn() }));
// S-ui-27 (ui-044): the leave leg drives the IN-GROUP branch, so the store
// slots became a mutable seam. The root reset below restores the browse-tab
// default ahead of every test (root hooks run before describe-level ones).
let mockStoreState: Record<string, unknown> = {
  currentGroup: null,
  isHost: false,
  timeSyncStable: true,
};

jest.mock('../../../store/syncplayStore', () => ({
  // The modal reads its three store slots through selector hooks.
  useSyncplayStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector(mockStoreState),
}));

beforeEach(() => {
  mockStoreState = { currentGroup: null, isHost: false, timeSyncStable: true };
});

const mockGetPublicRooms = syncPlayManager.getPublicRooms as jest.Mock;
const mockCreateRoom = syncPlayManager.createRoom as jest.Mock;
const mockJoinRoom = syncPlayManager.joinRoom as jest.Mock;
const mockConnectWithRoom = syncPlayService.connectWithRoom as jest.Mock;
const mockLeaveGroup = syncPlayService.leaveGroup as jest.Mock;

// ── element-tree helpers (renderer-free: props are invoked directly) ───────
type El = ReactElement<Record<string, any>>;

function findEl(node: unknown, pred: (el: El) => boolean): El | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findEl(child, pred);
      if (hit) return hit;
    }
    return null;
  }
  if (node && typeof node === 'object' && 'props' in (node as El)) {
    const el = node as El;
    if (pred(el)) return el;
    return findEl(el.props.children, pred);
  }
  return null;
}

function textLabels(node: unknown, acc: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const child of node) textLabels(child, acc);
    return acc;
  }
  if (node && typeof node === 'object' && 'props' in (node as El)) {
    const el = node as El;
    if (typeof el.props.children === 'string') acc.push(el.props.children);
    textLabels(el.props.children, acc);
  }
  return acc;
}

const findRefresh = (tree: unknown): El => {
  const el = findEl(tree, (e) => e.props.testID === 'syncplay-refresh');
  if (!el) throw new Error('Refresh control (testID=syncplay-refresh) not rendered');
  return el;
};

const findRoomRow = (tree: unknown): El => {
  const el = findEl(tree, (e) => e.props.testID === 'syncplay-room-row');
  if (!el) throw new Error('Room row (testID=syncplay-room-row) not rendered');
  return el;
};

const findButtonByText = (tree: unknown, label: string): El => {
  // Leaf-button match: a direct, single Text child carrying the label. A
  // subtree-wide text search would match the tap-outside overlay (it contains
  // every label) and press the wrong responder.
  const el = findEl(tree, (e) => {
    if (typeof e.props.onPress !== 'function' || Array.isArray(e.props.children)) {
      return false;
    }
    const child = e.props.children as El | undefined;
    return (
      !!child &&
      typeof child.props === 'object' &&
      child.props !== null &&
      typeof child.props.children === 'string' &&
      child.props.children.trim() === label
    );
  });
  if (!el) throw new Error(`Button "${label}" not rendered`);
  return el;
};

const findInputByPlaceholder = (tree: unknown, placeholder: string): El => {
  const el = findEl(tree, (e) => e.props.placeholder === placeholder);
  if (!el) throw new Error(`Input "${placeholder}" not rendered`);
  return el;
};

function allCopy(node: unknown, acc: string[] = []): string[] {
  // ui-033 sweep scope: EVERY user-visible string in the tree — Text
  // children, input placeholders, and accessibility labels alike.
  if (Array.isArray(node)) {
    for (const child of node) allCopy(child, acc);
    return acc;
  }
  if (node && typeof node === 'object' && 'props' in (node as El)) {
    const el = node as El;
    if (typeof el.props.children === 'string') acc.push(el.props.children);
    if (typeof el.props.placeholder === 'string') acc.push(el.props.placeholder);
    if (typeof el.props.accessibilityLabel === 'string')
      acc.push(el.props.accessibilityLabel);
    allCopy(el.props.children, acc);
  }
  return acc;
}

const findBusyButton = (tree: unknown): El => {
  // A pressed action button swaps its Text label for an ActivityIndicator and
  // disables itself (isCreating / isJoining); the spinner child is the proof.
  const el = findEl(
    tree,
    (e) =>
      typeof e.props.onPress === 'function' &&
      !Array.isArray(e.props.children) &&
      ((e.props.children as El | undefined)?.type as unknown) === ActivityIndicator
  );
  if (!el) throw new Error('no busy (spinner-carrying) action button rendered');
  return el;
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((r) => setImmediate(r));

const room = (overrides: Record<string, unknown>) => ({
  id: 'g1',
  name: 'Movie night',
  isPublic: true,
  hasPassword: false,
  memberCount: 2,
  createdAt: '2023-11-14T22:13:20.000Z',
  hostId: 'host-1',
  hostName: 'host-1',
  ...overrides,
});

describe('SyncPlayModal — MW-023 refresh in-flight discipline', () => {
  let host: SlotHost;
  const render = () =>
    host.render(() =>
      SyncPlayModal({ visible: true, onClose: jest.fn(), itemId: 'media-1' })
    );

  beforeEach(() => {
    host = new SlotHost();
    jest.clearAllMocks();
  });

  it('the Refresh control is disabled for the whole life of a load', async () => {
    const load = deferred<ReturnType<typeof room>[]>();
    mockGetPublicRooms.mockReturnValueOnce(load.promise);

    findRefresh(render()).props.onPress();
    expect(findRefresh(render()).props.disabled).toBe(true);

    load.resolve([]);
    await flush();
    expect(findRefresh(render()).props.disabled).toBe(false);
  });

  it('a late-still-older response can never overwrite the fresher list', async () => {
    // Two overlapping loads (the shape RN's disabled gate prevents from the
    // tap lane, but the store-reopen race reaches it in the real dispatcher):
    // request #2 started AFTER #1, so #2 owns the list whichever lands last.
    const first = deferred<any[]>();
    const second = deferred<any[]>();
    mockGetPublicRooms.mockReturnValueOnce(first.promise);
    mockGetPublicRooms.mockReturnValueOnce(second.promise);

    findRefresh(render()).props.onPress(); // seq 1
    findRefresh(render()).props.onPress(); // seq 2

    second.resolve([room({ id: 'fresh', name: 'Fresh party' })]);
    await flush();
    first.resolve([room({ id: 'stale', name: 'Stale party' })]); // lands last, stale
    await flush();

    const labels = textLabels(render());
    expect(labels).toContain('Fresh party');
    expect(labels).not.toContain('Stale party');
  });

  it('a failed in-flight load still clears the spinner and surfaces the catalog text', async () => {
    const load = deferred<any[]>();
    mockGetPublicRooms.mockReturnValueOnce(load.promise);

    findRefresh(render()).props.onPress();
    expect(findRefresh(render()).props.disabled).toBe(true);

    load.reject({ response: { data: { error_code: 'syncplay.create_failed' } } });
    await flush();

    expect(findRefresh(render()).props.disabled).toBe(false);
    expect(textLabels(render()).join(' ')).toContain('Could not create the watch group');
  });
});

describe('SyncPlayModal — MW-026 refuse the dial with no group id', () => {
  let host: SlotHost;
  const render = () =>
    host.render(() =>
      SyncPlayModal({ visible: true, onClose: jest.fn(), itemId: 'media-1' })
    );

  const toCreateTab = () => {
    findButtonByText(render(), 'Create').props.onPress();
  };
  const fillRoomName = (name: string) => {
    findInputByPlaceholder(render(), 'Enter watch group name').props.onChangeText(name);
  };
  const pressCreateRoom = async () => {
    findButtonByText(render(), 'Create Watch Group').props.onPress();
    await flush();
  };

  beforeEach(() => {
    host = new SlotHost();
    jest.clearAllMocks();
  });

  it('a create answer WITHOUT a group id refuses the socket dial and says why', async () => {
    // A 2xx create whose envelope carries no group id is a contract
    // violation; dialing `connectWithRoom('')` opens a WS join with an empty
    // group_id and silently strands the viewer (the finding's exact class).
    mockCreateRoom.mockResolvedValueOnce({ roomId: '', sessionId: '', serverUrl: '' });

    toCreateTab();
    fillRoomName('Party');
    await pressCreateRoom();

    expect(mockConnectWithRoom).not.toHaveBeenCalled();
    // ui-033: the sheet carries a plain sentence; the wire anatomy (empty
    // group id, server-version advice) rides the console.warn above it.
    expect(textLabels(render()).join(' ')).toContain("We couldn't open your watch group");
  });

  it('a well-formed create still dials (positive control)', async () => {
    mockCreateRoom.mockResolvedValueOnce({
      roomId: 'g42',
      sessionId: 'g42',
      serverUrl: '',
    });

    toCreateTab();
    fillRoomName('Party');
    await pressCreateRoom();

    expect(mockConnectWithRoom).toHaveBeenCalledTimes(1);
    expect(mockConnectWithRoom.mock.calls[0][0]).toBe('g42');
  });

  it('a list row with a blank id cannot be joined (the same junk lands there)', async () => {
    mockGetPublicRooms.mockResolvedValueOnce([room({ id: '', name: 'Ghost party' })]);
    findRefresh(render()).props.onPress();
    await flush();

    findRoomRow(render()).props.onPress();
    await flush();

    expect(mockJoinRoom).not.toHaveBeenCalled();
    // ui-033: plain sentence on screen, malformed-response diagnosis in the log.
    expect(textLabels(render()).join(' ')).toContain("We couldn't open that watch group");
  });
});

describe('SyncPlayModal — S-ui-27 dial legs (join/create/leave) + user-copy law', () => {
  let host: SlotHost;
  let onCloseMock: jest.Mock;
  const render = () =>
    host.render(() =>
      SyncPlayModal({ visible: true, onClose: onCloseMock, itemId: 'media-1' })
    );

  const pressTab = (label: string) => {
    findButtonByText(render(), label).props.onPress();
  };
  const fill = (placeholder: string, value: string) => {
    findInputByPlaceholder(render(), placeholder).props.onChangeText(value);
  };
  const press = (label: string) => {
    findButtonByText(render(), label).props.onPress();
  };

  beforeEach(() => {
    host = new SlotHost();
    onCloseMock = jest.fn();
    jest.clearAllMocks();
  });

  // ── ui-044 leg 1: CREATE ──────────────────────────────────────────────────
  // The old coverage only saw `hashGroupPassword(password)` as a grep in
  // wmin61UiPins; these legs press the button and read the seam calls, so
  // dropping the digest arm, the REST payload shape, the field-clear, or the
  // close is a render-test conviction.

  it('gated create: REST proves the plaintext, the socket carries the SPEC §4 digest', async () => {
    pressTab('Create');
    const toggle = findEl(render(), (e) => typeof e.props.onValueChange === 'function');
    if (!toggle) throw new Error('Public watch group switch not rendered');
    toggle.props.onValueChange(false); // lower the gate field
    fill('Enter watch group name', 'Party');
    fill('Enter password', 'hunter2');
    mockCreateRoom.mockResolvedValueOnce({ roomId: 'g7', sessionId: 'sess-7', serverUrl: '' });

    press('Create Watch Group');
    await flush();

    expect(mockCreateRoom).toHaveBeenCalledWith({
      name: 'Party',
      isPublic: false,
      password: 'hunter2',
    });
    expect(mockConnectWithRoom).toHaveBeenCalledTimes(1);
    expect(mockConnectWithRoom).toHaveBeenCalledWith(
      'g7',
      'sess-7',
      hashGroupPassword('hunter2')
    );
    expect(onCloseMock).toHaveBeenCalledTimes(1);
    // the plaintext must not linger for the next open of the sheet
    expect(findInputByPlaceholder(render(), 'Enter password').props.value).toBe('');
  });

  it('ungated create: no password on the REST wire, no digest on the dial', async () => {
    pressTab('Create');
    fill('Enter watch group name', 'Open party');
    mockCreateRoom.mockResolvedValueOnce({ roomId: 'g8', sessionId: 'sess-8', serverUrl: '' });

    press('Create Watch Group');
    await flush();

    expect(mockCreateRoom).toHaveBeenCalledWith({
      name: 'Open party',
      isPublic: true,
      password: undefined,
    });
    expect(mockConnectWithRoom).toHaveBeenCalledWith('g8', 'sess-8', undefined);
  });

  it('create without a name is refused before the REST leg', async () => {
    pressTab('Create');
    press('Create Watch Group');
    await flush();

    expect(mockCreateRoom).not.toHaveBeenCalled();
    expect(textLabels(render()).join(' ')).toContain('Watch group name is required.');
  });

  // ── ui-044 leg 2: JOIN ────────────────────────────────────────────────────

  it('join by watch group code: plaintext to REST, digest to the socket, gate cleared on success', async () => {
    pressTab('Join');
    fill('Enter watch group code', 'abc123');
    fill('Enter password', 'hunter2');
    mockJoinRoom.mockResolvedValueOnce({ sessionId: 'sess-9' });

    press('Join Watch Group');
    // dial in flight: the pressed button became a disabled spinner
    expect(findBusyButton(render()).props.disabled).toBe(true);
    await flush();

    expect(mockJoinRoom).toHaveBeenCalledWith('abc123', 'hunter2');
    expect(mockConnectWithRoom).toHaveBeenCalledWith(
      'abc123',
      'sess-9',
      hashGroupPassword('hunter2')
    );
    expect(onCloseMock).toHaveBeenCalledTimes(1);
    expect(findInputByPlaceholder(render(), 'Enter password').props.value).toBe('');
  });

  it('a blank join code is refused locally and names the field', async () => {
    pressTab('Join');
    press('Join Watch Group');
    await flush();

    expect(mockJoinRoom).not.toHaveBeenCalled();
    expect(textLabels(render()).join(' ')).toContain('Watch group code is required.');
  });

  it('a failed join surfaces the catalog sentence and clears the busy state', async () => {
    pressTab('Join');
    fill('Enter watch group code', 'abc123');
    mockJoinRoom.mockRejectedValueOnce({
      response: { data: { error_code: 'syncplay.join_failed' } },
    });

    press('Join Watch Group');
    await flush();

    expect(textLabels(render()).join(' ')).toContain('Could not join the watch group');
    expect(mockConnectWithRoom).not.toHaveBeenCalled();
    // the label came back and the button is live again (finally arm ran)
    expect(findButtonByText(render(), 'Join Watch Group').props.disabled).toBe(false);
  });

  // ── ui-044 leg 3: LEAVE ───────────────────────────────────────────────────

  it('in-group panel shows the shareable code; Leave Watch Group disconnects and closes', () => {
    mockStoreState = {
      currentGroup: {
        id: 'g9',
        name: 'Friday night',
        hostId: 'h1',
        members: [
          { id: 'h1', name: 'Ana' },
          { id: 'b2', name: 'Bo' },
        ],
      },
      isHost: true,
      timeSyncStable: true,
    };

    const labels = textLabels(render());
    expect(labels).toContain('Friday night');
    expect(labels).toContain('You are the host');
    expect(labels).toContain('g9'); // M-MOBILE-06: the selectable share code
    expect(labels.join(' ')).toContain('Send the watch group code above to friends');

    press('Leave Watch Group');

    expect(mockLeaveGroup).toHaveBeenCalledTimes(1);
    expect(onCloseMock).toHaveBeenCalledTimes(1);
  });

  // ── ui-033 copy law: no screen of the modal speaks protocol to a user ────

  it('copy sweep: no rendered string carries wire anatomy; refusal details ride the log', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const sweep = () =>
      allCopy(render())
        .join(' ')
        .replace(/\s+/g, ' ')
        .toLowerCase();

    expect(sweep()).not.toContain('group id'); // browse tab
    pressTab('Create');
    expect(sweep()).not.toContain('group id');
    pressTab('Join');
    expect(sweep()).toContain('watch group code'); // the renamed affordance
    press('Join Watch Group'); // blank-code guard arm
    await flush();
    expect(sweep()).toContain('watch group code is required');

    // create refusal arm: sentence on screen, mechanism in the log
    mockCreateRoom.mockResolvedValueOnce({ roomId: '', sessionId: '', serverUrl: '' });
    pressTab('Create');
    fill('Enter watch group name', 'Ghost');
    press('Create Watch Group');
    await flush();
    expect(sweep()).toContain("we couldn't open your watch group");
    expect(sweep()).not.toContain('server version');
    expect(sweep()).not.toContain('contract violation');
    expect(warnSpy.mock.calls.map((c) => String(c[0])).join('\n')).toContain('empty group id');

    // join-row refusal arm: same law
    mockGetPublicRooms.mockResolvedValueOnce([room({ id: '', name: 'Ghost party' })]);
    pressTab('Browse');
    findRefresh(render()).props.onPress();
    await flush();
    findRoomRow(render()).props.onPress();
    await flush();
    expect(sweep()).toContain("we couldn't open that watch group");
    expect(sweep()).not.toContain('malformed');
    expect(sweep()).not.toContain('group id');
    // ui-033 'details to logs' law binds BOTH MW-026 refusals: the join-arm
    // diagnosis must ride its own console.warn, not just the on-screen
    // sentence. 'join refused' / 'malformed server response' are markers
    // unique to the join-arm log (the create-arm above already emits 'empty
    // group id'), so these pins convict exactly a stripped join-arm warn.
    expect(warnSpy.mock.calls.map((c) => String(c[0])).join('\n')).toContain('join refused');
    expect(warnSpy.mock.calls.map((c) => String(c[0])).join('\n')).toContain('malformed server response');

    // in-group panel: the share row is a "watch group code", never a "group ID"
    mockStoreState = {
      currentGroup: { id: 'g9', name: 'Party', hostId: 'h1', members: [] },
      isHost: false,
      timeSyncStable: true,
    };
    expect(sweep()).not.toContain('group id');
    expect(sweep()).toContain('watch group code');

    warnSpy.mockRestore();
  });
});
