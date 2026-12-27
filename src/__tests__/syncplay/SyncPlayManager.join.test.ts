/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/syncplay/SyncPlayManager.join.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: the source-read legs in
// this suite are STRUCTURAL conduit + absence-census pins (wiring and
// attribute laws a mock tree cannot convict); the behavioral laws are driven
// directly by the rest of the file.
//
// S441 (finish-S293) — the REST join leg of the SyncPlay protocol boundary.
// The wire speaks MILLISECONDS; `joinRoom()`'s `currentState` is consumed as
// app-internal SECONDS. These fixtures are 1000×-sensitive in BOTH directions:
// an undecoded passthrough lands 42 500, a double decode lands 0.0425 — every
// assertion below goes red for either mistake.

import * as fs from 'fs';
import * as path from 'path';
import apiClient from '../../api/client';
import {
  syncPlayManager,
  LEGACY_PLAINTEXT_PASSWORD_EXIT,
} from '../../api/SyncPlayManager';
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

// S-mdata-032 (finding mobile-data-036) — the REST join leg decodes playback
// state through the SAME whitelist the WS lane pinned after MW-011: the
// library's 4-member SPEC §4 union, so `buffering` survives instead of being
// erased to `stopped` for every REST-joining member, and the position is
// floored at the decode like every service-side leg (M-MOBILE-27).
describe('SyncPlayManager.joinRoom — S-mdata-032 playback-set parity + position floor', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("round-trips 'buffering' — a REST-joining member sees 'buffering', not 'stopped'", async () => {
    mockPost.mockResolvedValueOnce(
      joinedGroup({ playback_state: 'buffering', playback_position: 12_300 }),
    );

    const result = await syncPlayManager.joinRoom('g1');

    expect(result.currentState.playbackState).toBe('buffering');
    // The unit decode stays single-pass: 12 300 ms is 12.3 s, not 12 300.
    expect(result.currentState.position).toBe(12.3);
  });

  it('floors a negative wire position to 0 s like every service-side decode', async () => {
    mockPost.mockResolvedValueOnce(
      joinedGroup({ playback_state: 'playing', playback_position: -42_500 }),
    );

    const result = await syncPlayManager.joinRoom('g1');

    expect(result.currentState.position).toBe(0);
    expect(result.currentState.playbackState).toBe('playing');
  });

  it('still degrades a rogue state to stopped — reusing the whitelist keeps the M-MOBILE-26/54 law', async () => {
    mockPost.mockResolvedValueOnce(joinedGroup({ playback_state: 'playing-fast' }));

    const result = await syncPlayManager.joinRoom('g1');

    expect(result.currentState.playbackState).toBe('stopped');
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

// mobile-data-040 (S-mdata-033) — the plaintext arm's VISIBLE EXIT PATH. The
// flag's docblock always narrated an exit criterion; nothing measured it. Now
// the default DERIVES from the dated tracking constant LEGACY_PLAINTEXT_
// PASSWORD_EXIT, whose docblock states the measurable criterion (minimum
// deployed phlix-server parsing password_hash on the REST rails — server
// precedent 9d8664a2 cited) and carries a review date. These pins keep the
// debt greppable: the census token must survive in the source, the constant
// must stay dated, and the flag must stay a derivation — never a bare
// literal again.
describe('SyncPlayManager — LEGACY_PLAINTEXT_PASSWORD_EXIT dated debt pin (mobile-data-040)', () => {
  const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

  function lastJoinBody(): Record<string, unknown> {
    return mockPost.mock.calls[mockPost.mock.calls.length - 1][1] as Record<string, unknown>;
  }

  it('the compat flag default derives from the constant, not a bare literal', () => {
    // The singleton's live value must track the constant's measurement —
    // the bare `= true` literal is gone, so this is the derivation's teeth.
    expect(syncPlayManager.sendLegacyPlaintextPassword).toBe(
      !LEGACY_PLAINTEXT_PASSWORD_EXIT.criterionMet,
    );
  });

  it('the constant is dated: opened + reviewBy are ISO dates and reviewBy is not before opened', () => {
    expect(LEGACY_PLAINTEXT_PASSWORD_EXIT.opened).toMatch(ISO_DATE);
    expect(LEGACY_PLAINTEXT_PASSWORD_EXIT.reviewBy).toMatch(ISO_DATE);
    expect(
      Date.parse(LEGACY_PLAINTEXT_PASSWORD_EXIT.reviewBy),
    ).toBeGreaterThanOrEqual(Date.parse(LEGACY_PLAINTEXT_PASSWORD_EXIT.opened));
  });

  it('criterion is measured UNMET as of the pin date — plaintext arm still rides (flip criterionMet to retire it)', async () => {
    expect(LEGACY_PLAINTEXT_PASSWORD_EXIT.criterionMet).toBe(false);
    // Belt: with the measurement false, gateArms still emits BOTH arms — the
    // exit path is the constant, and flipping it is the only way out.
    mockPost.mockResolvedValueOnce(joinedGroup({}));

    await syncPlayManager.joinRoom('g1', 'movie-night');

    const body = lastJoinBody();
    expect(body.password_hash).toBeDefined();
    expect(body.password).toBe('movie-night');
  });

  it('source census: the exit token is greppable and the docblock names the criterion + server precedent', () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, '../../api/SyncPlayManager.ts'),
      'utf8',
    );
    // Census hits: docblock lead-in, export, flag derivation, gateArms note.
    const hits = src.match(/LEGACY_PLAINTEXT_PASSWORD_EXIT/g) ?? [];
    expect(hits.length).toBeGreaterThanOrEqual(4);
    expect(src).toContain('9d8664a2');
    expect(src).toContain('password_hash');
    // The flag line itself must stay a derivation, never a bare literal.
    expect(src).toContain(
      'sendLegacyPlaintextPassword = !LEGACY_PLAINTEXT_PASSWORD_EXIT.criterionMet;',
    );
    expect(src).not.toMatch(/sendLegacyPlaintextPassword = true;/);
  });
});
