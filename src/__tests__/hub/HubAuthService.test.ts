/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/hub/HubAuthService.test.ts
import {
  HubAuthService,
  hubSessionIsExpired,
  monotonicNowMs,
  normalizeHubUrl,
  setCleartextConfirmer,
  __resetCleartextConfirmForTests,
} from '../../hub/HubAuthService';

// Note: axios is mocked globally in jest.setup.js
// We use the mocked instance through direct module access
import axios from 'axios';

const mockPost = (axios as unknown as { post: jest.Mock }).post;
const mockGet = (axios as unknown as { get: jest.Mock }).get;

// S-mdata-005 (findings mobile-data-018 + mobile-data-046): the belt is now
// the exported module function shared by the wire legs and the store
// boundary. These pins hold it directly — the class-side legs below prove
// the call sites, this block proves the parse.
describe('normalizeHubUrl (S-mdata-005)', () => {
  it("scheme-less input defaults to 'https://'", () => {
    expect(normalizeHubUrl('hub.example.com')).toBe('https://hub.example.com');
  });

  it("an explicit 'HTTP://' prefix is recognized case-insensitively and lower-cased (no 'https://HTTP://host')", () => {
    expect(normalizeHubUrl('HTTP://hub.example.com')).toBe('http://hub.example.com');
    expect(normalizeHubUrl('Https://hub.example.com')).toBe('https://hub.example.com');
  });

  it('trailing slashes are stripped before the prefix decision', () => {
    expect(normalizeHubUrl('hub.example.com///')).toBe('https://hub.example.com');
    expect(normalizeHubUrl('HTTP://hub.example.com/')).toBe('http://hub.example.com');
  });

  it('an already-normalized origin passes through unchanged (idempotent)', () => {
    expect(normalizeHubUrl('https://hub.example.com')).toBe('https://hub.example.com');
    expect(normalizeHubUrl('http://hub.example.com')).toBe('http://hub.example.com');
  });
});

describe('HubAuthService', () => {
  let service: HubAuthService;

  beforeEach(() => {
    service = new HubAuthService();
    jest.clearAllMocks();
    // S-mdata-001 (finding mobile-data-001): refresh() and signOut() now run
    // the shared MOB-31 gate too, so the process-wide accept memo is live on
    // every leg in this file. Reset it (and the confirmer) before each test
    // so no test inherits a cleartext accept made by an earlier one.
    __resetCleartextConfirmForTests();
  });

  describe('cleartext confirm (MOB-31)', () => {
    const okResponse = {
      data: { access_token: 'a', refresh_token: 'r', expires_in: 3600, user: { id: 'u' } },
    };
    afterEach(() => __resetCleartextConfirmForTests());

    it('declined: throws and sends NO credential POST on an http hub', async () => {
      const confirm = jest.fn().mockResolvedValue(false);
      setCleartextConfirmer(confirm);
      await expect(service.signIn('http://hub.lan:8800', 'u', 'p')).rejects.toThrow(/not encrypted/);
      expect(confirm).toHaveBeenCalledWith('http://hub.lan:8800');
      expect(mockPost).not.toHaveBeenCalled();
    });

    it('accepted: posts once and remembers the host (no second prompt)', async () => {
      const confirm = jest.fn().mockResolvedValue(true);
      setCleartextConfirmer(confirm);
      mockPost.mockResolvedValue(okResponse);
      await service.signIn('http://hub.lan:8800', 'u', 'p');
      await service.signIn('http://hub.lan:8800', 'u', 'p');
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(mockPost).toHaveBeenCalledTimes(2);
    });

    it('https never prompts', async () => {
      const confirm = jest.fn().mockResolvedValue(false);
      setCleartextConfirmer(confirm);
      mockPost.mockResolvedValue(okResponse);
      await service.signIn('https://hub.example.com', 'u', 'p');
      expect(confirm).not.toHaveBeenCalled();
    });

    // S-mdata-001 (finding mobile-data-001): the two credential legs that
    // used to dial an explicit http:// hubUrl ungated. Pre-cure, only
    // signIn() ran the MOB-31 gate here — refresh() POSTed the hub refresh
    // token and signOut() POSTed the refresh token plus bearer JWT to the
    // same cleartext target with zero prompt, while the direct lane's live
    // refresh dial (src/api/client.ts 'Token refresh', S-data-25) was
    // gated. One law for both hosts: the gate docblock's 'Token refresh'
    // subject now fires on the hub lane too.

    it('refresh declined: throws and sends NO refresh-token POST on an http hub', async () => {
      const confirm = jest.fn().mockResolvedValue(false);
      setCleartextConfirmer(confirm);
      await expect(service.refresh('http://hub.lan:8800', 'r')).rejects.toThrow(/not encrypted/);
      expect(confirm).toHaveBeenCalledWith('http://hub.lan:8800');
      expect(mockPost).not.toHaveBeenCalled();
    });

    it('refresh with NO confirmer installed fails closed (zero POSTs)', async () => {
      setCleartextConfirmer(null);
      await expect(service.refresh('http://hub.lan:8800', 'r')).rejects.toThrow(
        /no cleartext confirmation prompt is installed/
      );
      expect(mockPost).not.toHaveBeenCalled();
    });

    it('refresh accepted: posts once and remembers the target (no second prompt)', async () => {
      const confirm = jest.fn().mockResolvedValue(true);
      setCleartextConfirmer(confirm);
      mockPost.mockResolvedValue(okResponse);
      await service.refresh('http://hub.lan:8800', 'r');
      await service.refresh('http://hub.lan:8800', 'r');
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(mockPost).toHaveBeenCalledTimes(2);
    });

    it('signOut declined: revoke leg skipped with ZERO POSTs, sign-out still resolves', async () => {
      const confirm = jest.fn().mockResolvedValue(false);
      setCleartextConfirmer(confirm);
      // The gate throw sits INSIDE signOut's swallow-by-design try: the
      // cleartext wire leg is skipped, but the caller's vault wipe (in
      // hubStore.signOutOfHub) must never be blocked by it.
      await expect(
        service.signOut('http://hub.lan:8800', {
          accessToken: 'a',
          refreshToken: 'r',
          expiresAt: 1,
          userId: 'u',
        })
      ).resolves.toBeUndefined();
      expect(confirm).toHaveBeenCalledWith('http://hub.lan:8800');
      expect(mockPost).not.toHaveBeenCalled();
    });

    it('signOut accepted: posts the revoke leg with the credentials', async () => {
      const confirm = jest.fn().mockResolvedValue(true);
      setCleartextConfirmer(confirm);
      mockPost.mockResolvedValue({ status: 204 });
      await service.signOut('http://hub.lan:8800', {
        accessToken: 'hub-access',
        refreshToken: 'hub-refresh',
        expiresAt: 1,
        userId: 'u',
      });
      expect(mockPost).toHaveBeenCalledWith(
        'http://hub.lan:8800/api/v1/auth/logout',
        { refresh_token: 'hub-refresh' },
        { headers: { Authorization: 'Bearer hub-access' } }
      );
    });

    it('refresh and signOut over https never prompt', async () => {
      const confirm = jest.fn().mockResolvedValue(false);
      setCleartextConfirmer(confirm);
      mockPost.mockResolvedValue(okResponse);
      await service.refresh('https://hub.example.com', 'r');
      await service.signOut('https://hub.example.com', {
        accessToken: 'a',
        refreshToken: 'r',
        expiresAt: 1,
        userId: 'u',
      });
      expect(confirm).not.toHaveBeenCalled();
    });
  });

  describe('signIn', () => {
    it('should return a HubSession on successful sign in', async () => {
      const mockResponse = {
        data: {
          access_token: 'hub-access-token',
          refresh_token: 'hub-refresh-token',
          expires_in: 3600,
          user: { id: 'user-123' },
        },
      };

      mockPost.mockResolvedValueOnce(mockResponse);

      const result = await service.signIn(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      expect(result).toEqual({
        accessToken: 'hub-access-token',
        refreshToken: 'hub-refresh-token',
        expiresAt: expect.any(Number),
        // S-mdata-006 (mobile-data-032): the session now carries its own
        // anchor pair — the TTL start and the monotonic reading taken in the
        // same frame. See the 'monotonic expiry anchor' suite below.
        issuedAt: expect.any(Number),
        monoIssuedMs: expect.any(Number),
        userId: 'user-123',
      });
      expect(result.expiresAt).toBeGreaterThan(Math.floor(Date.now() / 1000));
      expect(mockPost).toHaveBeenCalledWith(
        'https://hub.example.com/api/v1/auth/login',
        { username: 'testuser', password: 'testpass' }
      );
    });

    it('should normalize hub URL by removing trailing slashes', async () => {
      const mockResponse = {
        data: {
          access_token: 'token',
          refresh_token: 'refresh',
          expires_in: 3600,
          user: { id: 'user-123' },
        },
      };

      mockPost.mockResolvedValueOnce(mockResponse);

      await service.signIn('https://hub.example.com///', 'user', 'pass');

      expect(mockPost).toHaveBeenCalledWith(
        'https://hub.example.com/api/v1/auth/login',
        expect.any(Object)
      );
    });

    it('should add https:// prefix if missing', async () => {
      const mockResponse = {
        data: {
          access_token: 'token',
          refresh_token: 'refresh',
          expires_in: 3600,
          user: { id: 'user-123' },
        },
      };

      mockPost.mockResolvedValueOnce(mockResponse);

      await service.signIn('hub.example.com', 'user', 'pass');

      expect(mockPost).toHaveBeenCalledWith(
        'https://hub.example.com/api/v1/auth/login',
        expect.any(Object)
      );
    });

    it('should throw an error on sign in failure', async () => {
      mockPost.mockRejectedValueOnce(new Error('Network error'));

      await expect(
        service.signIn('https://hub.example.com', 'baduser', 'badpass')
      ).rejects.toThrow('Network error');
    });

    // M4 — identity resolution law. The hub's createAuthResponse() nests the
    // row as `user: { id, ... }`; these pins guard the parse order and the
    // fail-loud arm (the old code read a top-level `user_id` that was never on
    // the wire and silently stored `undefined`, blanking SettingsScreen).
    it('falls back to claims.sub when the response carries no user object', async () => {
      mockPost.mockResolvedValueOnce({
        data: {
          access_token: 'a',
          refresh_token: 'r',
          expires_in: 60,
          claims: { sub: 'claim-sub-9' },
        },
      });

      const result = await service.signIn('https://hub.example.com', 'u', 'p');

      expect(result.userId).toBe('claim-sub-9');
    });

    it('accepts the legacy top-level user_id as last resort', async () => {
      mockPost.mockResolvedValueOnce({
        data: {
          access_token: 'a',
          refresh_token: 'r',
          expires_in: 60,
          user_id: 'legacy-1',
        },
      });

      const result = await service.signIn('https://hub.example.com', 'u', 'p');

      expect(result.userId).toBe('legacy-1');
    });

    it('fails loud when the response carries no identity at all', async () => {
      mockPost.mockResolvedValueOnce({
        data: { access_token: 'a', refresh_token: 'r', expires_in: 60 },
      });

      await expect(
        service.signIn('https://hub.example.com', 'u', 'p')
      ).rejects.toThrow('Hub sign-in response carried no user identity');
    });

    // MW-022 (review mobile__exploiter #6) — token boundary law. The hub's
    // `createAuthResponse()` ALWAYS answers `{access_token, refresh_token,
    // token_type, expires_in, user, claims}` (phlix-hub AuthController
    // loginJson/refreshJson at 30012378), but a non-conforming body used to
    // destructure straight into the session: `accessToken: undefined` got
    // persisted and every later call carried `Bearer undefined`. Parse, then
    // fail loud — a clear sign-in error beats a poisoned vault.
    it('fails loud when access_token is missing', async () => {
      mockPost.mockResolvedValueOnce({
        data: { refresh_token: 'r', expires_in: 60, user: { id: 'u1' } },
      });

      await expect(
        service.signIn('https://hub.example.com', 'u', 'p')
      ).rejects.toThrow(/access_token/);
    });

    it('fails loud when a token arrives as a non-string', async () => {
      mockPost.mockResolvedValueOnce({
        data: { access_token: 42, refresh_token: 'r', expires_in: 60, user: { id: 'u1' } },
      });

      await expect(
        service.signIn('https://hub.example.com', 'u', 'p')
      ).rejects.toThrow(/access_token/);
    });

    it('fails loud when expires_in is not a finite number', async () => {
      mockPost.mockResolvedValueOnce({
        data: { access_token: 'a', refresh_token: 'r', user: { id: 'u1' } },
      });

      await expect(
        service.signIn('https://hub.example.com', 'u', 'p')
      ).rejects.toThrow(/expires_in/);
    });
  });

  describe('refresh', () => {
    it('should return a new HubSession on successful refresh', async () => {
      const mockResponse = {
        data: {
          access_token: 'new-access-token',
          refresh_token: 'new-refresh-token',
          expires_in: 7200,
          user: { id: 'user-123' },
        },
      };

      mockPost.mockResolvedValueOnce(mockResponse);

      const result = await service.refresh(
        'https://hub.example.com',
        'old-refresh-token'
      );

      expect(result.accessToken).toBe('new-access-token');
      expect(result.refreshToken).toBe('new-refresh-token');
      expect(mockPost).toHaveBeenCalledWith(
        'https://hub.example.com/api/v1/auth/refresh',
        { refresh_token: 'old-refresh-token' }
      );
    });

    it('should throw an error on refresh failure', async () => {
      mockPost.mockRejectedValueOnce(new Error('Invalid refresh token'));

      await expect(
        service.refresh('https://hub.example.com', 'bad-token')
      ).rejects.toThrow('Invalid refresh token');
    });

    // MW-022 — the refresh leg answers with the SAME envelope (hub
    // refreshJson → createAuthResponse), so it carries the SAME boundary law.
    it('fails loud when the refresh envelope carries no usable refresh_token', async () => {
      mockPost.mockResolvedValueOnce({
        data: { access_token: 'a', expires_in: 60, claims: { sub: 's1' } },
      });

      await expect(
        service.refresh('https://hub.example.com', 'old')
      ).rejects.toThrow(/refresh_token/);
    });
  });

  describe('listServers', () => {
    // MW-022 (review mobile__exploiter #5 + the S181-style body-shape pin the
    // campaign demands): `GET /api/v1/me/servers` answers with
    // `{servers: ServerInfoDto::toPayload()[]}` — CAMEL CASE keys, and the
    // address family on the wire is `hostnameCandidates` (list of full
    // scheme://host:port URLs minted by the server's own HubClient), NOT the
    // snake_case `{server_id, server_name, hostname, relay_hostname,
    // capabilities}` this file used to fabricate. Provenance, all re-read on
    // disk at hub @30012378: ServerListController.php:46-61 (the envelope),
    // vendor/detain/phlix-shared/src/Hub/ServerInfoDto.php:139-153
    // (`toPayload()` — the body), and the hub's own best-direct law
    // "first non-empty candidate" (ServerManageController::bestDirectUrl).
    // The old fixture + mapping were bug-encoding tests: against a REAL hub
    // every field resolved `undefined` and direct-mode sign-in TypeErrored
    // inside resolveEffectiveUrl. Flipped to the wire law; the snake_case
    // spelling is dead — these pins fail loudly if it ever returns.
    const realWireRow = {
      serverId: 'srv-1',
      userId: 'user-123',
      serverName: 'My Server',
      version: '1.0.0',
      lastSeenAt: 1780000000,
      status: 'online',
      hostnameCandidates: ['https://192.168.1.100:32400', 'http://10.0.0.5:8096'],
      relayActive: true,
      libraryCount: 2,
      subdomain: 'my-server',
    };

    it('maps the REAL hub wire body (camelCase ServerInfoDto payload)', async () => {
      const mockSession = {
        accessToken: 'valid-token',
        refreshToken: 'refresh',
        expiresAt: Date.now() / 1000 + 3600,
        userId: 'user-123',
      };

      mockGet.mockResolvedValueOnce({ data: { servers: [realWireRow] } });

      const result = await service.listServers('https://hub.example.com', mockSession);

      expect(result).toEqual([
        {
          serverId: 'srv-1',
          serverName: 'My Server',
          version: '1.0.0',
          status: 'online',
          hostname: 'https://192.168.1.100:32400',
        },
      ]);
      expect(mockGet).toHaveBeenCalledWith(
        'https://hub.example.com/api/v1/me/servers',
        {
          headers: { Authorization: 'Bearer valid-token' },
        }
      );
    });

    it('collapses every non-online hub status convention to offline', async () => {
      // ServerInfoDto documents STATUS_* (online|offline|claiming|disabled)
      // as "conventions NOT gates" — the mobile surface is a two-state union,
      // so the parse maps 'online' through and everything else to 'offline'
      // rather than lying to the type system about an unchecked cast.
      const mockSession = {
        accessToken: 'valid-token',
        refreshToken: 'refresh',
        expiresAt: Date.now() / 1000 + 3600,
        userId: 'user-123',
      };

      mockGet.mockResolvedValueOnce({
        data: {
          servers: [
            { ...realWireRow, serverId: 'srv-claiming', status: 'claiming' },
            { ...realWireRow, serverId: 'srv-disabled', status: 'disabled' },
          ],
        },
      });

      const result = await service.listServers('https://hub.example.com', mockSession);

      expect(result.map((s) => s.status)).toEqual(['offline', 'offline']);
    });

    it('degrades hostname to the empty string when candidates are missing or junk', async () => {
      // No usable candidate => the M-MOBILE-49 scheme gate in
      // resolveEffectiveUrl already owns the ''-means-no-direct-lane law;
      // the parse must hand it '' (a STRING), never undefined.
      const mockSession = {
        accessToken: 'valid-token',
        refreshToken: 'refresh',
        expiresAt: Date.now() / 1000 + 3600,
        userId: 'user-123',
      };

      mockGet.mockResolvedValueOnce({
        data: {
          servers: [
            { ...realWireRow, serverId: 'srv-none', hostnameCandidates: [] },
            { ...realWireRow, serverId: 'srv-junk', hostnameCandidates: null },
          ],
        },
      });

      const result = await service.listServers('https://hub.example.com', mockSession);

      expect(result.map((s) => s.hostname)).toEqual(['', '']);
    });

    it('fails loud when the body carries no servers array', async () => {
      const mockSession = {
        accessToken: 'valid-token',
        refreshToken: 'refresh',
        expiresAt: Date.now() / 1000 + 3600,
        userId: 'user-123',
      };

      mockGet.mockResolvedValueOnce({ data: {} });

      await expect(
        service.listServers('https://hub.example.com', mockSession)
      ).rejects.toThrow(/servers.*array|array.*servers/i);
    });

    it('fails loud on a row without a usable serverId', async () => {
      const mockSession = {
        accessToken: 'valid-token',
        refreshToken: 'refresh',
        expiresAt: Date.now() / 1000 + 3600,
        userId: 'user-123',
      };

      mockGet.mockResolvedValueOnce({
        data: { servers: [{ ...realWireRow, serverId: undefined }] },
      });

      await expect(
        service.listServers('https://hub.example.com', mockSession)
      ).rejects.toThrow(/serverId/);
    });

    it('degrades wire-legal empty label rows per-row instead of aborting the roster', async () => {
      // w05L3 minor (review w05L3 verdict): the boundary was STRICTER than
      // the wire. The hub's own read projection coerces NULL/non-string
      // server_name/version columns to '' BEFORE constructing the DTO
      // (phlix-hub src/Hub/ServerInfoHandler.php:203,205 @8913ae11; the
      // shared ServerInfoDto ctor is a plain readonly string with no
      // non-empty gate), so `''` — and any foreign shape reaching it —
      // is a reachable row value, not a contract violation. Before this
      // law, ONE such row threw inside `servers.map(parseHubServer)` and
      // failed the user's ENTIRE roster: a cosmetic label anomaly became
      // a total hub outage. Identity (serverId) still hard-fails — the
      // pin above owns that law.
      const mockSession = {
        accessToken: 'valid-token',
        refreshToken: 'refresh',
        expiresAt: Date.now() / 1000 + 3600,
        userId: 'user-123',
      };

      mockGet.mockResolvedValueOnce({
        data: {
          servers: [
            { ...realWireRow, serverId: 'srv-blank-name', serverName: '' },
            { ...realWireRow, serverId: 'srv-blank-version', version: '' },
            { ...realWireRow, serverId: 'srv-junk-name', serverName: 42 },
            { ...realWireRow, serverId: 'srv-ok' },
          ],
        },
      });

      const result = await service.listServers('https://hub.example.com', mockSession);

      // Every row survives; the label falls back to the row's guaranteed
      // identity, the version to '' (mirroring the hub's degradation).
      expect(result.map((s) => s.serverName)).toEqual([
        'srv-blank-name',
        'My Server',
        'srv-junk-name',
        'My Server',
      ]);
      expect(result.map((s) => s.version)).toEqual(['1.0.0', '', '1.0.0', '1.0.0']);
    });

    it('should return empty array when user has no servers', async () => {
      const mockSession = {
        accessToken: 'valid-token',
        refreshToken: 'refresh',
        expiresAt: Date.now() / 1000 + 3600,
        userId: 'user-123',
      };

      mockGet.mockResolvedValueOnce({ data: { servers: [] } });

      const result = await service.listServers('https://hub.example.com', mockSession);

      expect(result).toEqual([]);
    });

    it('should throw an error when request fails', async () => {
      const mockSession = {
        accessToken: 'valid-token',
        refreshToken: 'refresh',
        expiresAt: Date.now() / 1000 + 3600,
        userId: 'user-123',
      };

      mockGet.mockRejectedValueOnce(new Error('Unauthorized'));

      await expect(
        service.listServers('https://hub.example.com', mockSession)
      ).rejects.toThrow('Unauthorized');
    });
  });

  describe('signOut', () => {
    // M-MOBILE-53d replaced the literal no-op: sign-out must fire the hub's
    // JSON revocation leg (204; cuts the refresh-token lineage) while
    // swallowing every failure so the caller's local wipe always proceeds.
    const session = {
      accessToken: 'hub-access',
      refreshToken: 'hub-refresh',
      expiresAt: 1234567890,
      userId: 'user-123',
    };

    it('POSTs /api/v1/auth/logout with the refresh token and bearer', async () => {
      mockPost.mockResolvedValueOnce({ status: 204 });

      await expect(
        service.signOut('https://hub.example.com', session)
      ).resolves.toBeUndefined();

      expect(mockPost).toHaveBeenCalledWith(
        'https://hub.example.com/api/v1/auth/logout',
        { refresh_token: 'hub-refresh' },
        { headers: { Authorization: 'Bearer hub-access' } }
      );
    });

    it('swallows a failing revoke leg (offline hub must not block sign-out)', async () => {
      mockPost.mockRejectedValueOnce(new Error('Network error'));

      await expect(
        service.signOut('https://hub.example.com', session)
      ).resolves.toBeUndefined();
    });
  });
});

// MW-025 (review mobile__casualgamer #4): the Settings screen rendered
// "Signed in as {36-char account UUID}" because the session only ever kept
// `user.id`. The hub's createAuthResponse (phlix-hub AuthManager.php:673-688
// at 30012378) nests the CURRENT_USER row minus the password hash — `username`
// and `email` are ON this wire — so the boundary parse carries a friendly
// display name when the hub provides one, and NOTHING is invented when it
// does not (an absent identity stays absent; the UI picks a label).
describe('HubAuthService display identity (MW-025)', () => {
  const identityService = new HubAuthService();

  const authEnvelope = (user: Record<string, unknown>) => ({
    data: {
      access_token: 'a',
      refresh_token: 'r',
      expires_in: 3600,
      user,
    },
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('carries the hub username as the friendly display name', async () => {
    mockPost.mockResolvedValueOnce(
      authEnvelope({ id: 'user-123', username: 'ada', email: 'ada@example.com' })
    );

    const session = await identityService.signIn('https://hub.example.com', 'ada', 'pw');

    expect(session.displayName).toBe('ada');
    expect(session.userId).toBe('user-123');
  });

  it('falls back to the email when the row carries no username', async () => {
    mockPost.mockResolvedValueOnce(
      authEnvelope({ id: 'user-123', email: 'ada@example.com' })
    );

    const session = await identityService.signIn('https://hub.example.com', 'ada', 'pw');

    expect(session.displayName).toBe('ada@example.com');
  });

  it('invents nothing when the hub carries neither name nor email', async () => {
    mockPost.mockResolvedValueOnce(authEnvelope({ id: 'user-123' }));

    const session = await identityService.signIn('https://hub.example.com', 'ada', 'pw');

    expect(session.displayName).toBeUndefined();
  });

  it('the refresh envelope carries it too (same createAuthResponse leg)', async () => {
    mockPost.mockResolvedValueOnce(
      authEnvelope({ id: 'user-123', username: 'ada', email: 'ada@example.com' })
    );

    const session = await identityService.refresh('https://hub.example.com', 'r');

    expect(session.displayName).toBe('ada');
  });
});

// S-mdata-006 (finding phlix-mobile-data-032): hub-session expiry re-anchors
// to ELAPSED MONOTONIC time, not the wall clock. Pre-cure, `parseSession`
// baked `Date.now()/1000 + expires_in` into `expiresAt` and every verdict
// re-read `Date.now()` — so a FORWARD device-clock jump expired a live
// session early (forced re-auth; the boot revive arm re-ran the MOB-31
// cleartext gate) and a BACKWARD jump extended local trust past the real
// server expiry (the client rode a dead bearer until the 401 heal caught
// it). The session now carries its own anchor pair (`issuedAt` +
// `monoIssuedMs`, stamped in one frame at issuance) and
// `hubSessionIsExpired` measures the TTL's passage on `performance.now()`
// (the Hermes monotonic clock), preferring the hub's SERVER-issued window
// (`claims.iat`/`claims.exp`, always on the wire per phlix-hub
// AuthController::tokenResponse → shared JwtClaims::toPayload()) when the
// envelope carries the whole pair. Tests freeze the monotonic anchor and
// shift `Date.now()` ±1h — both arms must not move.
describe('HubAuthService monotonic expiry anchor (S-mdata-006)', () => {
  const HOUR_SECONDS = 3600;
  const HOUR_MS = HOUR_SECONDS * 1000;
  const BASE_WALL_SECONDS = 1_780_000_000;
  const BASE_WALL_MS = BASE_WALL_SECONDS * 1000;
  const BASE_MONO_MS = 500_000;

  const anchorService = new HubAuthService();

  const wallBaseMs = BASE_WALL_MS;
  let wallSpy: jest.SpyInstance<number, []>;
  let monoSpy: jest.SpyInstance<number, []>;

  beforeAll(() => {
    // Installed at run time (not collection) so the suites above observe the
    // real clock while this file is being collected.
    wallSpy = jest.spyOn(Date, 'now').mockReturnValue(wallBaseMs);
    monoSpy = jest.spyOn(globalThis.performance, 'now').mockReturnValue(BASE_MONO_MS);
  });

  beforeEach(() => {
    wallSpy.mockReturnValue(wallBaseMs);
    monoSpy.mockReturnValue(BASE_MONO_MS);
  });

  afterAll(() => {
    wallSpy.mockRestore();
    monoSpy.mockRestore();
  });

  const envelope = (claims?: Record<string, unknown>) => ({
    data: {
      access_token: 'a',
      refresh_token: 'r',
      expires_in: HOUR_SECONDS,
      user: { id: 'u1' },
      ...(claims ? { claims } : {}),
    },
  });

  it('signIn stamps the anchor pair in the same frame as the deadline', async () => {
    mockPost.mockResolvedValueOnce(envelope());

    const session = await anchorService.signIn('https://hub.example.com', 'u', 'p');

    expect(session.issuedAt).toBe(BASE_WALL_SECONDS);
    expect(session.monoIssuedMs).toBe(BASE_MONO_MS);
    expect(session.expiresAt).toBe(BASE_WALL_SECONDS + HOUR_SECONDS);
  });

  it('a forward wall-clock jump no longer forces re-auth (monotonic elapsed wins)', async () => {
    mockPost.mockResolvedValueOnce(envelope());
    const session = await anchorService.signIn('https://hub.example.com', 'u', 'p');

    // The owner sets the clock +1h; the monotonic clock has barely moved.
    wallSpy.mockReturnValue(BASE_WALL_MS + HOUR_MS);
    monoSpy.mockReturnValue(BASE_MONO_MS + 60_000);

    expect(hubSessionIsExpired(session)).toBe(false);
  });

  it('a backward wall-clock jump no longer extends trust past the real TTL', async () => {
    mockPost.mockResolvedValueOnce(envelope());
    const session = await anchorService.signIn('https://hub.example.com', 'u', 'p');

    // The clock steps BACK an hour — the pre-cure verdict read
    // `expiresAt <= Date.now()/1000` and called the session good for two
    // more hours. The monotonic clock says the hour is actually up.
    wallSpy.mockReturnValue(BASE_WALL_MS - HOUR_MS);
    monoSpy.mockReturnValue(BASE_MONO_MS + HOUR_MS + 1000);

    expect(hubSessionIsExpired(session)).toBe(true);
  });

  it('the boundary second itself expires (elapsed >= TTL)', async () => {
    mockPost.mockResolvedValueOnce(envelope());
    const session = await anchorService.signIn('https://hub.example.com', 'u', 'p');

    monoSpy.mockReturnValue(BASE_MONO_MS + HOUR_MS);
    expect(hubSessionIsExpired(session)).toBe(true);

    monoSpy.mockReturnValue(BASE_MONO_MS + HOUR_MS - 1);
    expect(hubSessionIsExpired(session)).toBe(false);
  });

  it('prefers the server-issued absolute window when claims carries iat+exp', async () => {
    // The hub mints iat/exp on ITS clock, 5 minutes ahead of this device.
    const serverSkewSeconds = 300;
    mockPost.mockResolvedValueOnce(
      envelope({
        sub: 'u1',
        iat: BASE_WALL_SECONDS + serverSkewSeconds,
        exp: BASE_WALL_SECONDS + serverSkewSeconds + HOUR_SECONDS,
      })
    );

    const session = await anchorService.signIn('https://hub.example.com', 'u', 'p');

    expect(session.issuedAt).toBe(BASE_WALL_SECONDS + serverSkewSeconds);
    expect(session.expiresAt).toBe(
      BASE_WALL_SECONDS + serverSkewSeconds + HOUR_SECONDS
    );
    // The TTL read off the pair is the window the server actually granted,
    // and the monotonic arm — not the skewed wall numbers — judges it:
    expect(hubSessionIsExpired(session, BASE_MONO_MS + HOUR_MS - 1)).toBe(false);
    expect(hubSessionIsExpired(session, BASE_MONO_MS + HOUR_MS)).toBe(true);
  });

  it('a HALF server window (exp without iat) is refused — both clocks anchor locally', async () => {
    // Mixing a server-issued deadline with a client-issued start is exactly
    // the skew hazard the cure exists to remove: the pair is all-or-nothing.
    mockPost.mockResolvedValueOnce(
      envelope({ sub: 'u1', exp: BASE_WALL_SECONDS + 86_400 })
    );

    const session = await anchorService.signIn('https://hub.example.com', 'u', 'p');

    expect(session.issuedAt).toBe(BASE_WALL_SECONDS);
    expect(session.expiresAt).toBe(BASE_WALL_SECONDS + HOUR_SECONDS);
    monoSpy.mockReturnValue(BASE_MONO_MS + HOUR_MS);
    expect(hubSessionIsExpired(session)).toBe(true);
  });

  it('a HALF server window (iat without exp) is refused too', async () => {
    mockPost.mockResolvedValueOnce(
      envelope({ sub: 'u1', iat: BASE_WALL_SECONDS + 300 })
    );

    const session = await anchorService.signIn('https://hub.example.com', 'u', 'p');

    expect(session.issuedAt).toBe(BASE_WALL_SECONDS);
    expect(session.expiresAt).toBe(BASE_WALL_SECONDS + HOUR_SECONDS);
  });

  it('a non-positive server window (exp <= iat) is refused', async () => {
    mockPost.mockResolvedValueOnce(
      envelope({ sub: 'u1', iat: 2000, exp: 2000 })
    );

    const session = await anchorService.signIn('https://hub.example.com', 'u', 'p');

    expect(session.issuedAt).toBe(BASE_WALL_SECONDS);
    expect(session.expiresAt).toBe(BASE_WALL_SECONDS + HOUR_SECONDS);
  });

  it('refresh stamps the pair too (same parseSession leg)', async () => {
    mockPost.mockResolvedValueOnce(envelope());

    const session = await anchorService.refresh('https://hub.example.com', 'r');

    expect(session.issuedAt).toBe(BASE_WALL_SECONDS);
    expect(session.monoIssuedMs).toBe(BASE_MONO_MS);
  });

  it('a pre-cure session WITHOUT the pair keeps the old wall-clock verdict', async () => {
    // Honest fallback: a blob written before this commit has no anchor to
    // re-derive, so the legacy comparison stands until the boot re-anchor
    // stamps the pair (hubStore hydration).
    const legacy = {
      accessToken: 'a',
      refreshToken: 'r',
      expiresAt: BASE_WALL_SECONDS + HOUR_SECONDS,
      userId: 'u1',
    };

    expect(hubSessionIsExpired(legacy)).toBe(false);

    wallSpy.mockReturnValue(BASE_WALL_MS + HOUR_MS);
    expect(hubSessionIsExpired(legacy)).toBe(true);
  });

  it('monotonicNowMs reads the performance clock', () => {
    monoSpy.mockReturnValue(1234.5);
    expect(monotonicNowMs()).toBe(1234.5);
  });
});
