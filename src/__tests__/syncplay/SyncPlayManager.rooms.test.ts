/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/syncplay/SyncPlayManager.rooms.test.ts
//
// MW-026 (review mobile__exploiter #7) — epoch hygiene at the SyncPlay REST
// boundary. `isoFromUnixSeconds` guarded only `Number.isFinite` before
// building the Date: a hostile/stale epoch (1e20 is finite) passed the guard
// and `toISOString()` threw RangeError — one junk value sunk the whole
// result. The law now: values outside the Date buildable span degrade to `''`
// exactly like the non-finite lane did; one junk row never sinks anything.
//
// w07L2 wire-truth correction (review w06L3 minor): this file's original
// story claimed a hostile `created_at` on a ROOM-LIST row reddened the list.
// The live list wire — server `SyncPlaySnapshotService::listGroups`
// (re-anchored at phlix-server a63dc0db, src/Session/SyncPlay/
// SyncPlaySnapshotService.php:127-160) — emits per row ONLY
// {id, name, member_count, has_password, current_media, is_playing}: NO
// `created_at`, and rows use the SHORT `id` spelling (no `group_id`). On
// that path the mapRoom epoch arm is belt (defensive): an unknown key must
// degrade and never throw — pinned below exactly that way. The guard's
// PRODUCTION conviction arm is `group.members[].joined_at` on the
// create/join envelope: `GroupState::getState` (:1059-1067) serializes each
// member as {id, name, is_host, joined_at} with joined_at from server
// `time()` — so the out-of-range conviction suite drives joinRoom here.

import apiClient from '../../api/client';
import { syncPlayManager, SyncPlayCreateError } from '../../api/SyncPlayManager';
import { hashGroupPassword } from '../../syncplay/sha256';

jest.mock('../../api/client', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
  getApiBaseUrl: jest.fn(() => 'https://api.invalid'),
}));

const mockGet = (apiClient as unknown as { get: jest.Mock }).get;
const mockPost = (apiClient as unknown as { post: jest.Mock }).post;

/** One row EXACTLY as the list wire emits it (listGroups@a63dc0db) —
 *  short `id`, and no timestamp field exists to forge on this leg. */
function listRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'g1',
    name: 'Movie night',
    member_count: 2,
    has_password: false,
    current_media: null,
    is_playing: false,
    ...overrides,
  };
}

/** The `{success, group}` create/join envelope (SyncPlayGroupResponse);
 *  `getState`-shape group: full `group_id` spelling + members dict keyed
 *  by member id. */
function envelope(
  members: Record<string, Record<string, unknown>>,
  groupOverrides: Record<string, unknown> = {}
) {
  return {
    success: true,
    group: {
      group_id: 'g1',
      playback_state: 'playing',
      playback_position: 42_000,
      last_activity_at: 1_700_000_100,
      members,
      ...groupOverrides,
    },
  };
}

const HONEST_MEMBER = { id: 'm-1', name: 'Ada', is_host: true, joined_at: 1_700_000_000 };
const HONEST_ISO = '2023-11-14T22:13:20.000Z';

describe('SyncPlayManager.getPublicRooms — the list wire as emitted', () => {
  it('maps the real row shape; createdAt stays empty because the list carries no timestamp', async () => {
    mockGet.mockResolvedValueOnce({ groups: [listRow()] });

    const [room] = await syncPlayManager.getPublicRooms();

    expect(room).toMatchObject({
      id: 'g1',
      name: 'Movie night',
      memberCount: 2,
      isPublic: true,
      hasPassword: false,
      createdAt: '',
    });
  });

  it('belt law: a fabricated out-of-range created_at degrades to an empty stamp and never throws', async () => {
    // Not reachable on the live list wire — pinned as the defensive arm:
    // if a server (or middlebox) ever smuggles the field, the row survives.
    mockGet.mockResolvedValueOnce({
      groups: [
        listRow({ group_id: 'junk', created_at: 1e20 }),
        listRow({ group_id: 'good' }),
      ],
    });

    const rooms = await syncPlayManager.getPublicRooms();

    expect(rooms).toHaveLength(2);
    expect(rooms[0].createdAt).toBe('');
    expect(rooms[0].id).toBe('junk'); // `group_id` keeps precedence over `id`
    expect(rooms[1].createdAt).toBe(''); // the honest spelling carries none
  });
});

describe('SyncPlayManager.joinRoom — MW-026 epoch conviction (live arm)', () => {
  it('maps an honest member joined_at to the ISO stamp the member view expects', async () => {
    mockPost.mockResolvedValueOnce(envelope({ 'm-1': HONEST_MEMBER }));

    const { members } = await syncPlayManager.joinRoom('g1');

    expect(members).toHaveLength(1);
    expect(members[0]).toEqual({ id: 'm-1', name: 'Ada', isHost: true, joinedAt: HONEST_ISO });
  });

  it.each([
    ['a far-future epoch', 1e20],
    ['a far-past epoch', -1e20],
    ['just past the Date millisecond ceiling', 8.641e12],
  ])('degrades a hostile member %s to an empty stamp instead of throwing', async (_label, joinedAt) => {
    mockPost.mockResolvedValueOnce(
      envelope({ 'm-1': HONEST_MEMBER, 'm-2': { id: 'm-2', name: 'Eve', is_host: false, joined_at: joinedAt } })
    );

    const { members } = await syncPlayManager.joinRoom('g1');

    expect(members.find((m) => m.id === 'm-2')?.joinedAt).toBe('');
    // The guard is per-field: the honest member's stamp survives alongside.
    expect(members.find((m) => m.id === 'm-1')?.joinedAt).toBe(HONEST_ISO);
  });

  it('one out-of-range member never reddens the join', async () => {
    mockPost.mockResolvedValueOnce(
      envelope({
        'm-1': HONEST_MEMBER,
        'm-2': { id: 'm-2', name: 'Eve', is_host: false, joined_at: 1e20 },
        'm-3': { id: 'm-3', name: 'Bob', is_host: false, joined_at: 'not-a-number' },
      })
    );

    const { members } = await syncPlayManager.joinRoom('g1');

    expect(members).toHaveLength(3);
    expect(members.map((m) => m.joinedAt)).toEqual([HONEST_ISO, '', '']);
  });
});

// S-data-19 — the outbound gate arms of room CREATE (phlix-mobile-data-030).
// Same law as the join leg above: the gate must ride SPEC §4 `password_hash`
// (lowercase SHA-256 hex), with the plaintext arm only behind the compat flag.
describe('SyncPlayManager.createRoom — S-data-19 gate arms (SPEC §4 password_hash)', () => {
  const DIGEST_OF_SECRET =
    '2bb80d537b1da3e38bd30361aa855686bde0eacd7162fef6a25fe97bf527a25b';

  const originalCompat = syncPlayManager.sendLegacyPlaintextPassword;
  afterEach(() => {
    syncPlayManager.sendLegacyPlaintextPassword = originalCompat;
    jest.clearAllMocks();
  });

  function createBody(): Record<string, unknown> {
    expect(mockPost).toHaveBeenCalledWith('/syncplay/groups', expect.anything());
    return mockPost.mock.calls[mockPost.mock.calls.length - 1][1] as Record<string, unknown>;
  }

  it('stamps password_hash (KAT) plus the legacy arm while compat is on; name/is_public survive', async () => {
    mockPost.mockResolvedValueOnce(envelope({ 'm-1': HONEST_MEMBER }));

    await syncPlayManager.createRoom({ name: 'Movie night', isPublic: false, password: 'secret' });

    const body = createBody();
    expect(body.name).toBe('Movie night');
    expect(body.is_public).toBe(false);
    expect(body.password_hash).toBe(DIGEST_OF_SECRET);
    expect(body.password_hash).toBe(hashGroupPassword('secret'));
    expect(body.password).toBe('secret');
  });

  it('sends the digest with no plaintext when the compat flag is off', async () => {
    syncPlayManager.sendLegacyPlaintextPassword = false;
    mockPost.mockResolvedValueOnce(envelope({ 'm-1': HONEST_MEMBER }));

    await syncPlayManager.createRoom({ name: 'Movie night', isPublic: true, password: 'secret' });

    const body = createBody();
    expect(body.password_hash).toBe(DIGEST_OF_SECRET);
    expect('password' in body).toBe(false);
  });

  it('an ungated create (no password) carries neither arm', async () => {
    mockPost.mockResolvedValueOnce(envelope({ 'm-1': HONEST_MEMBER }));

    await syncPlayManager.createRoom({ name: 'Movie night', isPublic: true, password: undefined });

    const body = createBody();
    expect('password_hash' in body).toBe(false);
    expect('password' in body).toBe(false);
  });

  it('an empty-string create password is treated as ungated (omits both arms)', async () => {
    mockPost.mockResolvedValueOnce(envelope({ 'm-1': HONEST_MEMBER }));

    await syncPlayManager.createRoom({ name: 'Movie night', isPublic: true, password: '' });

    const body = createBody();
    expect('password_hash' in body).toBe(false);
    expect('password' in body).toBe(false);
  });
});

// S-mdata-016 (finding mobile-data-045): the write-side of the create leg —
// the envelope this method RETURNS flows straight into the WS dial. The old
// body answered a group id-less 2xx with `roomId: ''`, so the only thing
// standing between a contract-violating server and a socket join of a
// nameless group was each caller remembering to re-check. createRoom now
// fail-louds with the typed SyncPlayCreateError; the empty string can never
// leave the method.
describe('SyncPlayManager.createRoom — fail-loud on a missing/empty group id (S-mdata-016)', () => {
  afterEach(() => jest.clearAllMocks());

  const createArgs = { name: 'Movie night', isPublic: true } as const;

  it.each([
    ['no group at all', {}],
    ['group present, no id keys', { group: { playback_state: 'playing' } }],
    ['group_id undefined', { group: { group_id: undefined, id: undefined } }],
    ['group_id empty string', { group: { group_id: '' } }],
    ['group_id empty, id absent', { group: { group_id: '', id: undefined } }],
    ['id empty string', { group: { id: '' } }],
    ['group_id a non-string (junk)', { group: { group_id: 12345 } }],
  ])('refuses a 2xx create whose envelope carries %s', async (_label, response) => {
    mockPost.mockResolvedValueOnce(response);

    const err = await syncPlayManager
      .createRoom(createArgs)
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(SyncPlayCreateError);
    expect((err as SyncPlayCreateError).refusalCode).toBe('missing_group_id');
  });

  it('a refused create POSTs the group exactly once and hands back no room', async () => {
    mockPost.mockResolvedValueOnce({ success: true, group: {} });

    await expect(syncPlayManager.createRoom(createArgs)).rejects.toBeInstanceOf(
      SyncPlayCreateError
    );

    // The refusal is downstream of the request (the server answered 2xx with
    // junk) — one POST left, and no second attempt is built on the bad id.
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it('an honest create still returns the group id as roomId AND sessionId', async () => {
    mockPost.mockResolvedValueOnce(envelope({ 'm-1': HONEST_MEMBER }));

    const room = await syncPlayManager.createRoom(createArgs);

    expect(room.roomId).toBe('g1');
    expect(room.sessionId).toBe('g1');
  });

  it('the short id spelling still satisfies the gate (list-shape row on create)', async () => {
    mockPost.mockResolvedValueOnce({ success: true, group: { id: 'g-short' } });

    await expect(syncPlayManager.createRoom(createArgs)).resolves.toMatchObject({
      roomId: 'g-short',
    });
  });
});
