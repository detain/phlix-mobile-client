/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/syncplay/SyncPlayManager.join.test.ts
//
// S441 (finish-S293) — the REST join leg of the SyncPlay protocol boundary.
// The wire speaks MILLISECONDS; `joinRoom()`'s `currentState` is consumed as
// app-internal SECONDS. These fixtures are 1000×-sensitive in BOTH directions:
// an undecoded passthrough lands 42 500, a double decode lands 0.0425 — every
// assertion below goes red for either mistake.

import apiClient from '../../api/client';
import {syncPlayManager} from '../../api/SyncPlayManager';
import {hashGroupPassword} from '../../syncplay/sha256';

jest.mock('../../api/client', () => ({
  __esModule: true,
  default: {get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn()},
  getApiBaseUrl: jest.fn(() => 'https://api.invalid'),
}));

const mockPost = (apiClient as unknown as {post: jest.Mock}).post;

function joinedGroup(overrides: Record<string, unknown>) {
  return {
    group: {
      group_id: 'g1',
      group_name: 'Movie night',
      members: {},
      host_id: 'host-1',
      playback_state: 'playing',
      last_activity_at: 1_700_000_000,
      ...overrides,
    },
  };
}

describe('SyncPlayManager.joinRoom — S441 inbound ms→s decode (REST leg)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('decodes a 42 500 ms wire anchor into 42.5 s exactly once', async () => {
    mockPost.mockResolvedValueOnce(joinedGroup({playback_position: 42_500}));

    const result = await syncPlayManager.joinRoom('g1');

    expect(result.sessionId).toBe('g1');
    expect(result.currentState.position).toBe(42.5);
  });

  it('keeps an absent anchor at 0 s (no NaN leak into the seconds contract)', async () => {
    mockPost.mockResolvedValueOnce(joinedGroup({playback_position: undefined}));

    const result = await syncPlayManager.joinRoom('g1');

    expect(result.currentState.position).toBe(0);
  });
});

// S-data-19 — the outbound gate arms of the REST join (phlix-mobile-data-030).
// The join body must speak phlix-syncplay SPEC §4 like the WS lane: the gate
// rides as `password_hash` (unsalted SHA-256 hex, canonical lowercase). The
// raw plaintext `password` is estate wire debt and may only appear behind the
// documented compat flag — which exists because the server's REST controller
// still reads that arm exclusively (a hash-only body today would refuse every
// gated join). These pins are the flag's contract: with it on, BOTH arms ride;
// with it off, NO plaintext ever leaves; and an empty/absent gate omits both.
describe('SyncPlayManager.joinRoom — S-data-19 gate arms (SPEC §4 password_hash)', () => {
  const DIGEST_OF_MOVIE_NIGHT =
    'f8369ebc6457ab81a5c01e08d834979d5e5d7588768cb825f50c5401b4672b04';

  const originalCompat = syncPlayManager.sendLegacyPlaintextPassword;
  afterEach(() => {
    syncPlayManager.sendLegacyPlaintextPassword = originalCompat;
  });

  function joinBody(): Record<string, unknown> {
    expect(mockPost).toHaveBeenCalledWith('/syncplay/groups/g1/join', expect.anything());
    return mockPost.mock.calls[mockPost.mock.calls.length - 1][1] as Record<string, unknown>;
  }

  it('carries password_hash (canonical lowercase digest, KAT-pinned) alongside the legacy arm while compat is on', async () => {
    mockPost.mockResolvedValueOnce(joinedGroup({}));

    await syncPlayManager.joinRoom('g1', 'movie-night');

    expect(joinBody().password_hash).toBe(DIGEST_OF_MOVIE_NIGHT);
    // Cross-checked against the shared WS-lane primitive — one hash, one law.
    expect(joinBody().password_hash).toBe(hashGroupPassword('movie-night'));
    expect(joinBody().password).toBe('movie-night');
  });

  it('drops the plaintext arm entirely when the compat flag is off (spec-only body)', async () => {
    syncPlayManager.sendLegacyPlaintextPassword = false;
    mockPost.mockResolvedValueOnce(joinedGroup({}));

    await syncPlayManager.joinRoom('g1', 'movie-night');

    expect(joinBody().password_hash).toBe(DIGEST_OF_MOVIE_NIGHT);
    expect('password' in joinBody()).toBe(false);
  });

  it('the flag never sends plaintext without the hash (hash is unconditional when a gate exists)', async () => {
    syncPlayManager.sendLegacyPlaintextPassword = false;
    mockPost.mockResolvedValueOnce(joinedGroup({}));

    await syncPlayManager.joinRoom('g1', 'movie-night');

    expect(typeof joinBody().password_hash).toBe('string');
    expect(joinBody().password_hash).toMatch(/^([0-9a-f]{64})$/); // hex-case law, SPEC §4/053
  });

  it.each([
    ['undefined (ungated join)', undefined],
    ['empty string (modal no-gate spelling)', ''],
  ])('omits BOTH arms for gate %s — empty means no gate, and never sends a hash of nothing', async (_label, gate) => {
    mockPost.mockResolvedValueOnce(joinedGroup({}));

    await syncPlayManager.joinRoom('g1', gate);

    expect('password_hash' in joinBody()).toBe(false);
    expect('password' in joinBody()).toBe(false);
  });
});
