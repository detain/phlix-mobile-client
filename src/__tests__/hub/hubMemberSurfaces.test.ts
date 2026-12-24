/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/hub/hubMemberSurfaces.test.ts
//
// S-mobile-once-10 (phlix-mobile-once-008): the hub member-surface rails —
// `GET /api/v1/me/shares` (incoming roster), the invite redeem leg, and the
// media-request queue's list/approve/deny legs.
//
// These are HUB routes (phlix-hub src/Application.php), never media-server
// ones: src/hub/HubAuthService.ts is excluded from the S280 server-route
// gate precisely because its axios instance speaks the hub root. The
// fixtures below are copied from the hub controllers' actual payloads
// (LibraryShareController::listShares → SharedLibraryDto::toPayload();
// InviteLinkController::redeem → LibraryShare::toPayload(); RequestManager
// hydrateRequest rows), not invented shapes — the MW-022 lesson. That law
// binds the VALUES as much as the key set: `server_liveness` carries the
// ShareServerLiveness vocabulary (`reachable`/`unreachable`/`unknown`,
// phlix-hub src/Hub/ShareServerLiveness.php:58/64/71) and NOT the roster's
// `online`/`offline`, and `library_item_count` is the literal 0 the hub
// actually sends for every incoming row (LibrarySharingHandler.php:685).
//
// Boundary law pinned here (MW-022): identity fields fail loud, labels
// degrade per row, and the '' all-libraries sentinel (tunnel-033) survives
// the parse as a wildcard, never as a thrown contract violation.

import { HubAuthService } from '../../hub/HubAuthService';

// axios is mocked globally in jest.setup.js; the service's instance IS the
// shared mock instance (axios.create returns it).
import axios from 'axios';

const mockGet = (axios as unknown as { get: jest.Mock }).get;
const mockPost = (axios as unknown as { post: jest.Mock }).post;

const session = {
  accessToken: 'hub-access',
  refreshToken: 'hub-refresh',
  expiresAt: Math.floor(Date.now() / 1000) + 3600,
  userId: 'user-123',
};

/**
 * One SharedLibraryDto::toPayload() row, verbatim key set — and verbatim
 * VALUES where the hub hardcodes them: `library_item_count: 0` is what the
 * incoming arm really carries (LibrarySharingHandler.php:685 passes the
 * literal 0 for every row), and `server_liveness` speaks the
 * ShareServerLiveness vocabulary `reachable`/`unreachable`/`unknown`
 * (ShareServerLiveness.php:58/64/71, wire contract at
 * SharedLibraryDto.php:41-43) — NOT the servers-roster `online`/`offline`.
 */
const incomingRow = {
  share_id: 'share-1',
  owner_user_id: 'owner-9',
  owner_name: 'Ada',
  server_id: 'srv-1',
  server_name: 'Ada Server',
  library_id: 'lib-1',
  library_name: 'Movies',
  library_item_count: 0,
  permission_level: 'read',
  access_urls: ['https://10.0.0.5:8096'],
  created_at: 1780000000,
  expires_at: null,
  server_liveness: 'reachable',
  server_last_seen_at: 1780000100,
  server_relay_active: true,
};

describe('HubAuthService.listSharedWithMe (GET /api/v1/me/shares)', () => {
  let service: HubAuthService;

  beforeEach(() => {
    service = new HubAuthService();
    jest.clearAllMocks();
  });

  it('reads the incoming arm through the hub bearer and maps the wire row', async () => {
    mockGet.mockResolvedValueOnce({ data: { incoming: [incomingRow], outgoing: [] } });

    const result = await service.listSharedWithMe('https://hub.example.com', session);

    expect(mockGet).toHaveBeenCalledWith('https://hub.example.com/api/v1/me/shares', {
      headers: { Authorization: 'Bearer hub-access' },
    });
    expect(result).toEqual([
      {
        shareId: 'share-1',
        serverId: 'srv-1',
        libraryId: 'lib-1',
        ownerName: 'Ada',
        serverName: 'Ada Server',
        libraryName: 'Movies',
        permissionLevel: 'read',
        // The hub's incoming arm hardcodes 0 (LibrarySharingHandler.php:685);
        // the parse mirrors the wire and the screen refuses to render it.
        itemCount: 0,
        expiresAt: null,
        // ShareServerLiveness::REACHABLE — the hub's actual word for this
        // field, not the servers-roster 'online'.
        serverLiveness: 'reachable',
      },
    ]);
  });

  it('passes the hub\'s own reachable/unreachable/unknown trio through verbatim', async () => {
    mockGet.mockResolvedValueOnce({
      data: {
        incoming: [
          { ...incomingRow, share_id: 's-reach', server_liveness: 'reachable' },
          { ...incomingRow, share_id: 's-unreach', server_liveness: 'unreachable' },
          { ...incomingRow, share_id: 's-unknown', server_liveness: 'unknown' },
        ],
      },
    });

    const result = await service.listSharedWithMe('https://hub.example.com', session);

    expect(result.map((s) => s.serverLiveness)).toEqual([
      'reachable',
      'unreachable',
      'unknown',
    ]);
  });

  it('floors the FOREIGN servers-roster words to unknown — online is not a liveness value', async () => {
    // MW-022 conflation guard: `online`/`offline` belong to
    // GET /api/v1/me/servers `status` (HubServer.status), NOT to
    // server_liveness, whose vocabulary is ShareServerLiveness
    // reachable/unreachable/unknown. Accepting 'online' here would read a
    // value the hub never emits as a live server.
    mockGet.mockResolvedValueOnce({
      data: {
        incoming: [
          { ...incomingRow, share_id: 's-online', server_liveness: 'online' },
          { ...incomingRow, share_id: 's-offline', server_liveness: 'offline' },
        ],
      },
    });

    const result = await service.listSharedWithMe('https://hub.example.com', session);

    expect(result.map((s) => s.serverLiveness)).toEqual(['unknown', 'unknown']);
  });

  it('treats an absent server_liveness (pre-liveness hub) as unknown, never false-live', async () => {
    const legacy = { ...incomingRow } as Record<string, unknown>;
    delete legacy.server_liveness;
    mockGet.mockResolvedValueOnce({ data: { incoming: [legacy] } });

    const result = await service.listSharedWithMe('https://hub.example.com', session);

    expect(result[0].serverLiveness).toBe('unknown');
  });

  it('keeps the tunnel-033 all-libraries sentinel as the empty string, not an error', async () => {
    mockGet.mockResolvedValueOnce({
      data: { incoming: [{ ...incomingRow, share_id: 'share-wild', library_id: '' }] },
    });

    const result = await service.listSharedWithMe('https://hub.example.com', session);

    expect(result[0].libraryId).toBe('');
  });

  it('collapses a foreign server_liveness convention to the honest tri-state', async () => {
    mockGet.mockResolvedValueOnce({
      data: { incoming: [{ ...incomingRow, server_liveness: 'claiming' }] },
    });

    const result = await service.listSharedWithMe('https://hub.example.com', session);

    expect(result[0].serverLiveness).toBe('unknown');
  });

  it('degrades a missing/foreign label row per row instead of sinking the roster', async () => {
    mockGet.mockResolvedValueOnce({
      data: {
        incoming: [
          { ...incomingRow, share_id: 's-blank', server_name: '', owner_name: null },
          { ...incomingRow, share_id: 's-junk', library_item_count: 'not-a-number' },
        ],
      },
    });

    const result = await service.listSharedWithMe('https://hub.example.com', session);

    // serverName falls back to the row's server identity (HubServer idiom);
    // the owner label degrades to '' (nothing invented); junk count → null.
    expect(result.map((s) => s.serverName)).toEqual(['srv-1', 'Ada Server']);
    expect(result[0].ownerName).toBe('');
    expect(result[1].itemCount).toBeNull();
  });

  it('fails loud when the body carries no incoming array', async () => {
    mockGet.mockResolvedValueOnce({ data: {} });

    await expect(
      service.listSharedWithMe('https://hub.example.com', session)
    ).rejects.toThrow(/incoming.*array|array.*incoming/i);
  });

  it('fails loud on a row without a usable share_id', async () => {
    mockGet.mockResolvedValueOnce({
      data: { incoming: [{ ...incomingRow, share_id: undefined }] },
    });

    await expect(
      service.listSharedWithMe('https://hub.example.com', session)
    ).rejects.toThrow(/share_id/);
  });

  it('normalizes the hub URL (trailing slashes, implicit https)', async () => {
    mockGet.mockResolvedValueOnce({ data: { incoming: [] } });

    await service.listSharedWithMe('hub.example.com///', session);

    expect(mockGet).toHaveBeenCalledWith('https://hub.example.com/api/v1/me/shares', {
      headers: { Authorization: 'Bearer hub-access' },
    });
  });
});

describe('HubAuthService.redeemInviteLink (POST /api/v1/me/invite-links/{token}/redeem)', () => {
  let service: HubAuthService;

  /** LibraryShare::toPayload() — the 201 body of a successful redeem. */
  const redeemedShare = {
    id: 'share-new',
    owner_user_id: 'owner-9',
    collaborator_user_id: 'user-123',
    server_id: 'srv-1',
    library_id: 'lib-1',
    library_name: 'Movies',
    permission_level: 'read',
    created_at: 1780000000,
    expires_at: null,
    revoked_at: null,
    collaborator_name: 'Me',
  };

  beforeEach(() => {
    service = new HubAuthService();
    jest.clearAllMocks();
  });

  it('POSTs the path-encoded token with the hub bearer and parses the share row', async () => {
    mockPost.mockResolvedValueOnce({ status: 201, data: redeemedShare });

    const result = await service.redeemInviteLink(
      'https://hub.example.com',
      session,
      'abc-86._~def'
    );

    expect(mockPost).toHaveBeenCalledWith(
      `https://hub.example.com/api/v1/me/invite-links/${encodeURIComponent('abc-86._~def')}/redeem`,
      {},
      { headers: { Authorization: 'Bearer hub-access' } }
    );
    expect(result).toEqual({
      shareId: 'share-new',
      serverId: 'srv-1',
      libraryId: 'lib-1',
      libraryName: 'Movies',
      permissionLevel: 'read',
    });
  });

  it('propagates the hub refusal (the screen renders it code-first)', async () => {
    mockPost.mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 410'), {
        response: {
          status: 410,
          data: { error: 'That invite has expired', code: 'invite_expired_or_exhausted' },
        },
      })
    );

    await expect(
      service.redeemInviteLink('https://hub.example.com', session, 'tok')
    ).rejects.toThrow(/410|expired|status code/);
  });

  it('fails loud when the 201 body carries no share id', async () => {
    mockPost.mockResolvedValueOnce({ status: 201, data: { server_id: 'srv-1' } });

    await expect(
      service.redeemInviteLink('https://hub.example.com', session, 'tok')
    ).rejects.toThrow(/id/);
  });
});

describe('HubAuthService request queue (GET/POST /api/v1/admin/requests)', () => {
  let service: HubAuthService;

  /** RequestManager::hydrateRequest row. */
  const requestRow = {
    id: 'req-1',
    user_id: 'member-7',
    type: 'movie',
    tmdb_id: 550,
    title: 'Fight Club',
    poster_url: 'https://image.tmdb.org/p.jpg',
    season: null,
    episode: null,
    status: 'pending',
    rejection_reason: null,
    arr_item_id: null,
    created_at: '2026-12-01 10:00:00',
    updated_at: '2026-12-01 10:00:00',
  };

  beforeEach(() => {
    service = new HubAuthService();
    jest.clearAllMocks();
  });

  it('lists the pending queue through the hub bearer', async () => {
    mockGet.mockResolvedValueOnce({ data: { requests: [requestRow], count: 1 } });

    const result = await service.listPendingRequests('https://hub.example.com', session);

    expect(mockGet).toHaveBeenCalledWith(
      'https://hub.example.com/api/v1/admin/requests?status=pending',
      { headers: { Authorization: 'Bearer hub-access' } }
    );
    expect(result).toEqual([
      {
        id: 'req-1',
        title: 'Fight Club',
        type: 'movie',
        status: 'pending',
        season: null,
        episode: null,
      },
    ]);
  });

  it('degrades a label-less row per row and fails loud on a missing id', async () => {
    mockGet.mockResolvedValueOnce({
      data: { requests: [{ ...requestRow, id: 'req-2', title: 42 }] },
    });
    const [row] = await service.listPendingRequests('https://hub.example.com', session);
    expect(row.title).toBe('');

    mockGet.mockResolvedValueOnce({ data: { requests: [{ title: 'orphan' }] } });
    await expect(
      service.listPendingRequests('https://hub.example.com', session)
    ).rejects.toThrow(/id/);
  });

  it('fails loud when the queue body carries no requests array', async () => {
    mockGet.mockResolvedValueOnce({ data: {} });

    await expect(
      service.listPendingRequests('https://hub.example.com', session)
    ).rejects.toThrow(/requests.*array|array.*requests/i);
  });

  it('approve POSTs the hub approve leg with an empty body', async () => {
    mockPost.mockResolvedValueOnce({ status: 200, data: { message: 'ok' } });

    await service.approveRequest('https://hub.example.com', session, 'req 1');

    expect(mockPost).toHaveBeenCalledWith(
      `https://hub.example.com/api/v1/admin/requests/${encodeURIComponent('req 1')}/approve`,
      {},
      { headers: { Authorization: 'Bearer hub-access' } }
    );
  });

  it('deny sends the optional reason sentence, defaulting to empty', async () => {
    mockPost.mockResolvedValueOnce({ status: 200, data: { message: 'ok' } });

    await service.denyRequest('https://hub.example.com', session, 'req-1');
    await service.denyRequest('https://hub.example.com', session, 'req-2', 'not in catalog');

    expect(mockPost).toHaveBeenNthCalledWith(
      1,
      'https://hub.example.com/api/v1/admin/requests/req-1/deny',
      { reason: '' },
      { headers: { Authorization: 'Bearer hub-access' } }
    );
    expect(mockPost).toHaveBeenNthCalledWith(
      2,
      'https://hub.example.com/api/v1/admin/requests/req-2/deny',
      { reason: 'not in catalog' },
      { headers: { Authorization: 'Bearer hub-access' } }
    );
  });
});
