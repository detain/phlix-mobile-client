/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/__tests__/AuthManager.test.ts
import {
  authManager,
  QuickConnectCodeError,
  AuthEnvelopeError,
  AUTH_USER_KEY,
  LEGACY_AUTH_USER_KEY,
} from '../AuthManager';
import apiClient, { getApiBaseUrl, absolutizeApiPath } from '../client';
import { secureStorage } from '../../services/SecureStorage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  setCleartextConfirmer,
  __resetCleartextConfirmForTests,
} from '../../hub/HubAuthService';

jest.mock('../client');
jest.mock('../deviceIdentity', () => ({
  getDeviceId: jest.fn(async () => 'device-uuid-1'),
}));

const keychainMock = jest.requireMock('react-native-keychain') as {
  __resetKeychainMock: () => void;
};

const mockedClient = apiClient as jest.Mocked<typeof apiClient>;

const tokenEnvelope = {
  access_token: 'acc',
  refresh_token: 'ref',
  token_type: 'Bearer',
  expires_in: 3600,
  user: { id: 'u1', username: 'bob' },
};

describe('AuthManager', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    secureStorage.__resetMigrationLatchForTests();
    // S-mdata-015: the legacy-marker read is one-shot per process; re-arm it
    // so each test sees the boot path a fresh process would.
    authManager.__resetLegacyMarkerLatchForTests();
    await AsyncStorage.clear();
    // The minting origin saveCredentials must pin: whatever base the API
    // client is aimed at when the auth response lands (review M2 pin).
    (getApiBaseUrl as jest.Mock).mockReturnValue('https://login.example/api/v1');
  });

  it('login POSTs /auth/login with body + X-Device-Id header and persists tokens to the vault', async () => {
    mockedClient.post.mockResolvedValue(tokenEnvelope);

    const res = await authManager.login('https://srv', 'bob', 'pw');

    expect(mockedClient.post).toHaveBeenCalledWith(
      '/auth/login',
      { username: 'bob', password: 'pw' },
      { headers: { 'X-Device-Id': 'device-uuid-1' } }
    );
    expect(res.token_type).toBe('Bearer');
    // M1 — the JWTs land in the keychain vault, NOT plaintext AsyncStorage.
    expect(await secureStorage.getAccessToken()).toBe('acc');
    expect(await secureStorage.getRefreshToken()).toBe('ref');
    expect(await AsyncStorage.getItem('access_token')).toBeNull();
    expect(await AsyncStorage.getItem('refresh_token')).toBeNull();
    // Only the non-secret user profile is a plaintext key — and it rides the
    // namespaced marker (S-mdata-015), never the bare legacy name.
    expect(JSON.parse((await AsyncStorage.getItem(AUTH_USER_KEY)) as string).username).toBe('bob');
    expect(await AsyncStorage.getItem(LEGACY_AUTH_USER_KEY)).toBeNull();
    // No `server` is persisted from the response.
    expect(await AsyncStorage.getItem('server')).toBeNull();
    // The pair is pinned to its minting origin — the direct SyncPlay lane may
    // only ever dial THIS host with these tokens (review mobile__exploiter M2).
    expect(await secureStorage.getIssuedHost()).toBe('login.example');
  });

  it('register POSTs /auth/register and handles a pending status without saving tokens', async () => {
    mockedClient.post.mockResolvedValue({ status: 'pending', message: 'awaiting approval' });

    const res = await authManager.register('https://srv', 'bob', 'b@x.com', 'pw');

    expect(mockedClient.post).toHaveBeenCalledWith(
      '/auth/register',
      { username: 'bob', email: 'b@x.com', password: 'pw' },
      { headers: { 'X-Device-Id': 'device-uuid-1' } }
    );
    expect(res).toEqual({ status: 'pending', message: 'awaiting approval' });
    expect(await secureStorage.getAccessToken()).toBeNull();
  });

  it('register saves tokens when the token envelope is returned', async () => {
    mockedClient.post.mockResolvedValue(tokenEnvelope);

    await authManager.register('https://srv', 'bob', 'b@x.com', 'pw');

    expect(await secureStorage.getAccessToken()).toBe('acc');
  });

  it('refresh POSTs /auth/refresh with the refresh token', async () => {
    mockedClient.post.mockResolvedValue(tokenEnvelope);

    await authManager.refresh('ref-old');

    expect(mockedClient.post).toHaveBeenCalledWith('/auth/refresh', { refresh_token: 'ref-old' });
  });

  it('getMe GETs /auth/me and unwraps { user }', async () => {
    mockedClient.get.mockResolvedValue({ user: { id: 'u1', username: 'bob' } });

    const user = await authManager.getMe();

    expect(mockedClient.get).toHaveBeenCalledWith('/auth/me');
    expect(user.username).toBe('bob');
  });

  // S-mdata-013 (finding phlix-mobile-data-008): the pairing code arrives from
  // a scanned QR — untrusted bytes. Both legs shape-gate /^[A-Za-z0-9]{4,12}$/
  // BEFORE fetch (typed refusal, nothing sent) and pass the surviving code
  // through encodeURIComponent, so a QR string carrying '/', '#', '?' can
  // never mutate the effective same-origin path.
  describe('quick-connect code gate + encoding (S-mdata-013)', () => {
    it('status leg GETs the built URL with the code encoded', async () => {
      mockedClient.get.mockResolvedValue({ state: 'pending' });

      const res = await authManager.getQuickConnectStatus('ACDEFG');

      // encodeURIComponent is identity on the shape-gate survivors — the
      // built URL is pinned exactly, and the gate above it is the wall.
      expect(mockedClient.get).toHaveBeenCalledWith(
        `/auth/quick-connect/${encodeURIComponent('ACDEFG')}/status`
      );
      expect(res).toEqual({ state: 'pending' });
    });

    it('approve leg POSTs the built URL with the code encoded and { secret }', async () => {
      mockedClient.post.mockResolvedValue({ state: 'approved' });

      const state = await authManager.approveQuickConnect('ACDEFG', 'sec-1');

      expect(mockedClient.post).toHaveBeenCalledWith(
        `/auth/quick-connect/${encodeURIComponent('ACDEFG')}/approve`,
        { secret: 'sec-1' }
      );
      expect(state).toBe('approved');
    });

    it('the gate is exactly the declared shape: 4 and 12 pass, 3 and 13 refuse', async () => {
      mockedClient.get.mockResolvedValue({ state: 'pending' });

      await authManager.getQuickConnectStatus('ABCD');
      await authManager.getQuickConnectStatus('ABCDEFGHIJKL');
      expect(mockedClient.get).toHaveBeenCalledTimes(2);

      await expect(authManager.getQuickConnectStatus('ABC')).rejects.toBeInstanceOf(
        QuickConnectCodeError
      );
      await expect(
        authManager.getQuickConnectStatus('ABCDEFGHIJKLM')
      ).rejects.toBeInstanceOf(QuickConnectCodeError);
      expect(mockedClient.get).toHaveBeenCalledTimes(2);
    });

    it.each([
      'AC/DE#F?',
      'a/b',
      'a#b',
      'a?b',
      'ab', // too short
      'abcdefghijklm', // too long
      'ab@cd', // authority-forging character class
      '', // empty
      '   ', // whitespace
    ])('a QR code %s is refused with the typed error and NOTHING is fetched', async (code) => {
      await expect(
        authManager.getQuickConnectStatus(code)
      ).rejects.toBeInstanceOf(QuickConnectCodeError);
      await expect(
        authManager.approveQuickConnect(code, 'sec')
      ).rejects.toBeInstanceOf(QuickConnectCodeError);

      // The effective same-origin path is unmutatable: no fetch at all for
      // a hostile string — the built URL never exists.
      expect(mockedClient.get).not.toHaveBeenCalled();
      expect(mockedClient.post).not.toHaveBeenCalled();
    });

    it('the refusal carries the stable machine code', async () => {
      const err = await authManager
        .getQuickConnectStatus('a/b')
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(QuickConnectCodeError);
      expect((err as QuickConnectCodeError).refusalCode).toBe(
        'invalid_pairing_code_shape'
      );
    });
  });

  it('logout POSTs the root-level /auth/logout revoke leg, then clears local credentials', async () => {
    // M-MOBILE-53a flipped the old "no network logout" law: the root-level
    // route (OUTSIDE /api/v1 — hence the absolutized URL) performs real
    // server-side revocation whenever the bearer token is attached.
    await secureStorage.storeTokens('acc', 'ref', 'login.example');
    (absolutizeApiPath as jest.Mock).mockReturnValue('https://login.example/auth/logout');

    await authManager.logout();

    // MW-108 (review mobile__secnet #2): the leg must carry the bearer even
    // when the interceptor cannot ride it automatically — the vault is wiped
    // around this call, and an explicit header removes every ordering
    // dependency on the host-binding interceptor.
    expect(mockedClient.post).toHaveBeenCalledWith(
      'https://login.example/auth/logout',
      {},
      { headers: { Authorization: 'Bearer acc' } }
    );
    expect(await secureStorage.getAccessToken()).toBeNull();
    expect(await secureStorage.getRefreshToken()).toBeNull();
  });

  it('logout revokes at the MINTING origin even after the server URL moved (MW-108)', async () => {
    // The pair is minted against the full API base (the saveCredentials
    // shape), so the vault pins the raw issuing origin too. A change-server-
    // then-logout used to POST the revoke at the NEW host — a no-op for the
    // old one — while the refresh token stayed valid there.
    await secureStorage.storeTokens('acc', 'ref', 'https://old.example/api/v1');
    (absolutizeApiPath as jest.Mock).mockImplementation(
      (p: string) => `https://new.example${p}`
    );

    await authManager.logout();

    expect(mockedClient.post).toHaveBeenCalledWith(
      'https://old.example/auth/logout',
      {},
      { headers: { Authorization: 'Bearer acc' } }
    );
    expect(await secureStorage.getAccessToken()).toBeNull();
  });

  it('logout still wipes the vault when the revoke leg fails (best-effort)', async () => {
    // An offline device or an old server build must never strand the user
    // signed-in locally — the leg is fired for its side effect only.
    await secureStorage.storeTokens('acc', 'ref', 'login.example');
    mockedClient.post.mockRejectedValue(new Error('offline'));

    await authManager.logout();

    expect(await secureStorage.getAccessToken()).toBeNull();
    expect(await AsyncStorage.getItem(AUTH_USER_KEY)).toBeNull();
  });

  it('isAuthenticated follows the vault across logout', async () => {
    await secureStorage.storeTokens('acc', 'ref', 'login.example');
    expect(await authManager.isAuthenticated()).toBe(true);

    await authManager.logout();
    expect(await authManager.isAuthenticated()).toBe(false);
  });

  // S-data-26 (finding phlix-mobile-data-031): the AsyncStorage 'user' value is
  // untrusted bytes. getCurrentUser must answer null — never throw, never hand
  // back an arbitrary parsed object — for anything that is not the declared
  // User shape. checkAuth's snapshot arm was the live victim of the old bare
  // JSON.parse: a corrupt blob threw there and read as an auth failure.
  describe('getCurrentUser snapshot gate', () => {
    it('reads a well-formed snapshot back as the user', async () => {
      await AsyncStorage.setItem(
        AUTH_USER_KEY,
        JSON.stringify({ id: 'u1', username: 'bob', email: 'b@x.test', is_admin: true })
      );

      await expect(authManager.getCurrentUser()).resolves.toEqual({
        id: 'u1',
        username: 'bob',
        email: 'b@x.test',
        is_admin: true,
      });
    });

    it('reads the login-persisted snapshot back through the gate', async () => {
      mockedClient.post.mockResolvedValue(tokenEnvelope);

      await authManager.login('https://srv', 'bob', 'pw');

      await expect(authManager.getCurrentUser()).resolves.toEqual(tokenEnvelope.user);
    });

    it('reads a corrupted JSON blob as null instead of throwing', async () => {
      await AsyncStorage.setItem(AUTH_USER_KEY, '{"id": "u1", "usr');

      await expect(authManager.getCurrentUser()).resolves.toBeNull();
    });

    it('reads an absent key as null', async () => {
      await expect(authManager.getCurrentUser()).resolves.toBeNull();
    });

    it.each([
      '42',
      '"bob"',
      'null',
      '[1,2,3]',
      '{"foo":"bar"}',
      '{"id":42,"username":"bob"}',
      '{"id":"u1"}',
      '{"id":"u1","username":null}',
    ])('reads non-User JSON %s as null', async (blob) => {
      await AsyncStorage.setItem(AUTH_USER_KEY, blob);

      await expect(authManager.getCurrentUser()).resolves.toBeNull();
    });

    it('drops off-contract keys and wrong-typed optionals', async () => {
      await AsyncStorage.setItem(
        AUTH_USER_KEY,
        '{"id":"u1","username":"bob","created_at":"2026-01-01","is_admin":"yes","email":null}'
      );

      await expect(authManager.getCurrentUser()).resolves.toEqual({
        id: 'u1',
        username: 'bob',
      });
    });
  });

  // S-mdata-015 (finding mobile-data-039): the authenticated-boot marker is
  // namespaced to 'phlix_auth_user'. The bare 'user' key gets exactly one
  // legacy look per process (migrates-then-deletes); after that a foreign
  // write to bare 'user' is inert bytes — it can never masquerade as the
  // marker that getCurrentUser trusts.
  describe('auth marker namespace + one-shot legacy read (S-mdata-015)', () => {
    it('fresh boot: login writes ONLY the namespaced marker', async () => {
      mockedClient.post.mockResolvedValue(tokenEnvelope);

      await authManager.login('https://srv', 'bob', 'pw');

      expect(await AsyncStorage.getItem(AUTH_USER_KEY)).not.toBeNull();
      expect(await AsyncStorage.getItem(LEGACY_AUTH_USER_KEY)).toBeNull();
    });

    it('legacy boot: a bare marker from an older build migrates-then-deletes and reads back', async () => {
      // The pre-namespace state an old build leaves: vault pair + bare marker.
      await secureStorage.storeTokens('acc', 'ref', 'https://login.example/api/v1');
      await AsyncStorage.setItem(LEGACY_AUTH_USER_KEY, JSON.stringify(tokenEnvelope.user));

      await expect(authManager.getCurrentUser()).resolves.toEqual(tokenEnvelope.user);

      // Migrated under the new name, the bare key swept on the spot.
      expect(await AsyncStorage.getItem(AUTH_USER_KEY)).not.toBeNull();
      expect(await AsyncStorage.getItem(LEGACY_AUTH_USER_KEY)).toBeNull();
      // And the moved marker survives the now-latched read like any other.
      await expect(authManager.getCurrentUser()).resolves.toEqual(tokenEnvelope.user);
    });

    it('a foreign bare "user" write after the one-shot look cannot masquerade as the marker', async () => {
      // Boot with nothing: the one-shot legacy read runs and latches to null.
      await expect(authManager.getCurrentUser()).resolves.toBeNull();

      // An attacker (or a squatter module) plants a well-formed User at the
      // legacy name over live vault tokens — the old read would have booted
      // authenticated off it.
      await secureStorage.storeTokens('acc', 'ref', 'https://login.example/api/v1');
      await AsyncStorage.setItem(LEGACY_AUTH_USER_KEY, JSON.stringify(tokenEnvelope.user));

      // Inert: the marker read answers the absent arm (and sweeps the vault —
      // S-data-11's crash-residue law), never the foreign blob.
      await expect(authManager.getCurrentUser()).resolves.toBeNull();
      expect(await secureStorage.getAccessToken()).toBeNull();
    });

    it('the legacy read never buries a marker already resident under the new name', async () => {
      mockedClient.post.mockResolvedValue(tokenEnvelope);
      await authManager.login('https://srv', 'bob', 'pw');
      // A bare key reappears AFTER the namespaced marker is live (a squat,
      // not a legacy session) — migrateSlot's pre-write check law: the
      // resident marker wins, the squat is swept unread.
      await AsyncStorage.setItem(
        LEGACY_AUTH_USER_KEY,
        JSON.stringify({ id: 'evil', username: 'mallory' })
      );

      await expect(authManager.getCurrentUser()).resolves.toEqual(tokenEnvelope.user);
      expect(await AsyncStorage.getItem(LEGACY_AUTH_USER_KEY)).toBeNull();
    });

    it('logout sweeps both marker names so no ghost can resurrect', async () => {
      await secureStorage.storeTokens('acc', 'ref', 'login.example');
      await AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(tokenEnvelope.user));
      await AsyncStorage.setItem(LEGACY_AUTH_USER_KEY, JSON.stringify(tokenEnvelope.user));

      await authManager.logout();

      expect(await AsyncStorage.getItem(AUTH_USER_KEY)).toBeNull();
      expect(await AsyncStorage.getItem(LEGACY_AUTH_USER_KEY)).toBeNull();
      // The name promises more than the on-disk sweep: the read AFTER the
      // wipe must answer null. The one-shot latch caches the FACT of the
      // look, never the migrated value, so nothing survives the logout in
      // memory either.
      await expect(authManager.getCurrentUser()).resolves.toBeNull();
    });

    it('a legacy-boot latch cannot resurrect the session after logout', async () => {
      // The resurrection sequence the fact-latch closes: a legacy boot
      // primes the one-shot read (migrates + sweeps the bare key), logout
      // wipes both names, and the next read must answer the S-data-11
      // absent arm — never the pre-logout User from a value-cached latch.
      await secureStorage.storeTokens('acc', 'ref', 'https://login.example/api/v1');
      await AsyncStorage.setItem(LEGACY_AUTH_USER_KEY, JSON.stringify(tokenEnvelope.user));

      await expect(authManager.getCurrentUser()).resolves.toEqual(tokenEnvelope.user);

      await authManager.logout();

      await expect(authManager.getCurrentUser()).resolves.toBeNull();
      expect(await AsyncStorage.getItem(AUTH_USER_KEY)).toBeNull();
      expect(await AsyncStorage.getItem(LEGACY_AUTH_USER_KEY)).toBeNull();
    });

    it('a login landing mid-migration outranks the stale legacy write (epoch guard)', async () => {
      // migrateSlot's write-leg race (review phlix-mobile-native-023): the
      // pre-write check is only honest at the instant it reads. Park the
      // migration at its namespaced read — issued while nothing is resident,
      // RESOLVING after a fresh login's marker write has landed — and the
      // stale move must abort its write, not bury the new session.
      await AsyncStorage.setItem(
        LEGACY_AUTH_USER_KEY,
        JSON.stringify({ id: 'old', username: 'oldbie' })
      );

      // The AsyncStorage jest mock's getItem is itself a jest.fn, and
      // jest.spyOn on an already-mocked property reuses that same function —
      // so the pass-through calls the implementation captured BEFORE the
      // override, never the (overridden) property reference.
      const getItemMock = AsyncStorage.getItem as unknown as jest.Mock;
      const originalImpl = getItemMock.getMockImplementation();
      let releaseGate!: () => void;
      const gate = new Promise<void>((resolve) => {
        releaseGate = resolve;
      });
      let atCheck!: () => void;
      const reachedCheck = new Promise<void>((resolve) => {
        atCheck = resolve;
      });
      let parked = false;
      getItemMock.mockImplementation(async (key: string): Promise<string | null> => {
        if (key === AUTH_USER_KEY && !parked) {
          parked = true;
          atCheck();
          await gate;
          return null; // the stale answer: read issued before the login landed
        }
        return (originalImpl as (k: string) => Promise<string | null>)(key);
      });

      const boot = authManager.getCurrentUser();
      try {
        await reachedCheck;

        mockedClient.post.mockResolvedValue(tokenEnvelope);
        await authManager.login('https://srv', 'bob', 'pw');

        releaseGate();
        await expect(boot).resolves.toEqual(tokenEnvelope.user);
      } finally {
        releaseGate();
        getItemMock.mockImplementation(originalImpl as (...args: unknown[]) => unknown);
      }

      // The fresh session's marker stands; the bare key is swept either way.
      expect(
        JSON.parse((await AsyncStorage.getItem(AUTH_USER_KEY)) as string)
      ).toEqual(tokenEnvelope.user);
      expect(await AsyncStorage.getItem(LEGACY_AUTH_USER_KEY)).toBeNull();
    });
  });

  // S-mdata-016 (finding mobile-data-045): the WRITE side of the snapshot
  // gate. login/register/refresh/getMe used to run JSON.stringify(res.user)
  // raw, so an envelope with a missing or junk `user` persisted undefined /
  // 'undefined' / '{"foo":"bar"}' as the commit marker — and the S-data-11
  // crash-residue law then read that junk back as a live session. Every
  // write leg now narrows through userSnapshot FIRST and refuses with the
  // typed AuthEnvelopeError: no vault pair, no marker, no epoch bump.
  describe('write-side envelope gate (S-mdata-016)', () => {
    const junkUsers: Array<[string, unknown]> = [
      ['missing (undefined)', undefined],
      ['the string "undefined"', 'undefined'],
      ['null', null],
      ['a number', 42],
      ['junk with keys', { foo: 'bar' }],
      ['a wrong-typed id', { id: 42, username: 'bob' }],
    ];

    it.each(junkUsers)(
      'login refuses an envelope whose user is %s and writes NOTHING',
      async (_label, junk) => {
        mockedClient.post.mockResolvedValue({ ...tokenEnvelope, user: junk });

        await expect(
          authManager.login('https://srv', 'bob', 'pw')
        ).rejects.toBeInstanceOf(AuthEnvelopeError);

        // No marker under either name...
        expect(await AsyncStorage.getItem(AUTH_USER_KEY)).toBeNull();
        expect(await AsyncStorage.getItem(LEGACY_AUTH_USER_KEY)).toBeNull();
        // ...and the refusal lands BEFORE the vault leg: the gate is the
        // first statement of saveCredentials, so a junk envelope can never
        // leave the app half-signed-in on a blob it cannot read back.
        expect(await secureStorage.getAccessToken()).toBeNull();
        expect(await secureStorage.getRefreshToken()).toBeNull();
      }
    );

    it('the refusal carries the stable machine code', async () => {
      mockedClient.post.mockResolvedValue({ ...tokenEnvelope, user: 'undefined' });

      const err = await authManager
        .login('https://srv', 'bob', 'pw')
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(AuthEnvelopeError);
      expect((err as AuthEnvelopeError).refusalCode).toBe('invalid_user_envelope');
    });

    it('register refuses a token envelope with a junk user; the pending arm never reaches the gate', async () => {
      mockedClient.post.mockResolvedValue({ ...tokenEnvelope, user: 'undefined' });

      await expect(
        authManager.register('https://srv', 'bob', 'b@x.com', 'pw')
      ).rejects.toBeInstanceOf(AuthEnvelopeError);
      expect(await AsyncStorage.getItem(AUTH_USER_KEY)).toBeNull();
      expect(await secureStorage.getAccessToken()).toBeNull();

      // `{ status: 'pending' }` has no user at all — by design: no session
      // exists yet, nothing persists, and the typed gate must not fire.
      mockedClient.post.mockResolvedValue({ status: 'pending', message: 'awaiting approval' });

      await expect(
        authManager.register('https://srv', 'bob', 'b@x.com', 'pw')
      ).resolves.toEqual({ status: 'pending', message: 'awaiting approval' });
      expect(await AsyncStorage.getItem(AUTH_USER_KEY)).toBeNull();
    });

    it('getMe refuses a junk user and cannot overwrite the resident marker', async () => {
      mockedClient.post.mockResolvedValue(tokenEnvelope);
      await authManager.login('https://srv', 'bob', 'pw');
      const markerBefore = await AsyncStorage.getItem(AUTH_USER_KEY);

      mockedClient.get.mockResolvedValue({ user: { foo: 'bar' } });

      const err = await authManager.getMe().catch((e: unknown) => e);

      expect(err).toBeInstanceOf(AuthEnvelopeError);
      expect((err as AuthEnvelopeError).refusalCode).toBe('invalid_user_envelope');
      // The honest login marker stands: refreshMe's catch keeps the cached
      // user, and the junk answer never touched disk.
      expect(await AsyncStorage.getItem(AUTH_USER_KEY)).toBe(markerBefore);
    });

    it('an honest envelope persists the NARROWED blob — off-contract keys never reach disk', async () => {
      mockedClient.post.mockResolvedValue({
        ...tokenEnvelope,
        user: { id: 'u1', username: 'bob', created_at: '2026-01-01', is_admin: 'yes' },
      });

      await authManager.login('https://srv', 'bob', 'pw');

      // The write side stores exactly what the read side would accept —
      // narrowing happens before stringify, not after parse.
      expect(
        JSON.parse((await AsyncStorage.getItem(AUTH_USER_KEY)) as string)
      ).toEqual({ id: 'u1', username: 'bob' });
    });
  });

  describe('cleartext credential gate (S-data-25 / MOB-31 parity)', () => {
    afterEach(() => {
      __resetCleartextConfirmForTests();
    });

    it('declining the prompt throws and NOTHING is POSTed; the prompt names the server root', async () => {
      (getApiBaseUrl as jest.Mock).mockReturnValue('http://lan.example/api/v1');
      const confirm = jest.fn(async (_url: string) => false);
      setCleartextConfirmer(confirm);

      await expect(authManager.login('http://lan.example', 'bob', 'pw')).rejects.toThrow(
        /not encrypted/
      );

      // Root, not the /api/v1 base — and shared by every credential leg to it.
      expect(confirm).toHaveBeenCalledWith('http://lan.example');
      expect(mockedClient.post).not.toHaveBeenCalled();
    });

    it('an accepted http:// root is remembered: the next credential leg is not re-prompted', async () => {
      (getApiBaseUrl as jest.Mock).mockReturnValue('http://lan.example/api/v1');
      const confirm = jest.fn(async (_url: string) => true);
      setCleartextConfirmer(confirm);
      mockedClient.post.mockResolvedValue(tokenEnvelope);

      await authManager.login('http://lan.example', 'bob', 'pw');
      await authManager.register('http://lan.example', 'bob', 'b@x.com', 'pw');

      expect(confirm).toHaveBeenCalledTimes(1);
      expect(mockedClient.post).toHaveBeenCalledTimes(2);
    });

    it('FAILS CLOSED when no confirmer is installed — no prompt, no cleartext send', async () => {
      (getApiBaseUrl as jest.Mock).mockReturnValue('http://lan.example/api/v1');
      setCleartextConfirmer(null);

      await expect(
        authManager.register('http://lan.example', 'bob', 'b@x.com', 'pw')
      ).rejects.toThrow(/no cleartext confirmation prompt is installed/);

      expect(mockedClient.post).not.toHaveBeenCalled();
    });

    it('token refresh runs the same gate — a cleartext refresh_token is a credential too', async () => {
      (getApiBaseUrl as jest.Mock).mockReturnValue('http://lan.example/api/v1');
      const confirm = jest.fn(async (_url: string) => false);
      setCleartextConfirmer(confirm);

      await expect(authManager.refresh('ref-old')).rejects.toThrow(/Token refresh cancelled/);

      expect(confirm).toHaveBeenCalledWith('http://lan.example');
      expect(mockedClient.post).not.toHaveBeenCalled();
    });

    it('https bases never touch the confirmer (login/register/refresh all pass through)', async () => {
      // beforeEach base is already https://login.example/api/v1.
      const confirm = jest.fn(async (_url: string) => false);
      setCleartextConfirmer(confirm);
      mockedClient.post.mockResolvedValue(tokenEnvelope);

      await authManager.login('https://login.example', 'bob', 'pw');
      await authManager.register('https://login.example', 'bob', 'b@x.com', 'pw');
      await authManager.refresh('ref-old');

      expect(confirm).not.toHaveBeenCalled();
      expect(mockedClient.post).toHaveBeenCalledTimes(3);
    });
  });
});
