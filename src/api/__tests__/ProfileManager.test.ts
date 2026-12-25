/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/__tests__/ProfileManager.test.ts
//
// M-MOBILE-07 repointed this manager from the admin-scoped
// `/admin/users/{userId}/profiles` lane to the server's SELF-SERVICE
// `/profiles` routes (identity = bearer token, no admin hat, no userId in any
// path). These pins are the law: the exact path + body each leg puts on the
// wire, and the named envelope key each leg unwraps.
import { profileManager } from '../ProfileManager';
import apiClient, { getApiBaseUrl } from '../client';
import {
  setCleartextConfirmer,
  confirmCleartextCredentialTarget,
  __resetCleartextConfirmForTests,
} from '../../hub/HubAuthService';
import type { Profile } from '../../types/profile';

jest.mock('../client');

const mockedClient = apiClient as jest.Mocked<typeof apiClient>;

const sampleProfile: Profile = {
  id: 'p1',
  user_id: 'u1',
  name: 'Kids',
  avatar_url: null,
  is_active: true,
  is_admin: false,
  created_at: '2026-06-27T00:00:00Z',
  updated_at: null,
  settings: {
    content_rating: 'PG',
    pin_required_for_admin: false,
    max_daily_watch_time: 120,
    allow_unrated: false,
  },
};

describe('ProfileManager (self-service /profiles lane)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('listProfiles GETs /profiles and unwraps { profiles }', async () => {
    mockedClient.get.mockResolvedValue({ profiles: [sampleProfile] });

    const profiles = await profileManager.listProfiles();

    expect(mockedClient.get).toHaveBeenCalledWith('/profiles');
    expect(profiles).toHaveLength(1);
    expect(profiles[0].id).toBe('p1');
  });

  it('getProfile GETs /profiles/{id} and unwraps { profile }', async () => {
    mockedClient.get.mockResolvedValue({ profile: sampleProfile });

    const profile = await profileManager.getProfile('p1');

    expect(mockedClient.get).toHaveBeenCalledWith('/profiles/p1');
    expect(profile.name).toBe('Kids');
  });

  it('createProfile POSTs /profiles with the label-shaped body and unwraps { profile_id }', async () => {
    mockedClient.post.mockResolvedValue({ profile_id: 'p2', message: 'Profile created' });

    const id = await profileManager.createProfile({ name: 'Teen', content_rating: 'PG-13' });

    expect(mockedClient.post).toHaveBeenCalledWith('/profiles', {
      name: 'Teen',
      content_rating: 'PG-13',
    });
    expect(id).toBe('p2');
  });

  it('updateProfile PUTs /profiles/{id} with the partial body', async () => {
    mockedClient.put.mockResolvedValue({ message: 'Profile updated' });

    await profileManager.updateProfile('p1', { name: 'Family', content_rating: 'PG' });

    expect(mockedClient.put).toHaveBeenCalledWith('/profiles/p1', {
      name: 'Family',
      content_rating: 'PG',
    });
  });

  it('deleteProfile DELETEs /profiles/{id}', async () => {
    mockedClient.delete.mockResolvedValue({ message: 'ok' });

    await profileManager.deleteProfile('p1');

    expect(mockedClient.delete).toHaveBeenCalledWith('/profiles/p1');
  });

  it('setPin POSTs /profiles/{id}/pin with { pin }', async () => {
    mockedClient.post.mockResolvedValue({ message: 'ok' });

    await profileManager.setPin('p1', '1234');

    expect(mockedClient.post).toHaveBeenCalledWith('/profiles/p1/pin', {
      pin: '1234',
    });
  });

  it('clearPin DELETEs /profiles/{id}/pin', async () => {
    mockedClient.delete.mockResolvedValue({ message: 'ok' });

    await profileManager.clearPin('p1');

    expect(mockedClient.delete).toHaveBeenCalledWith('/profiles/p1/pin');
  });

  // S-mobile-once-09 (phlix-mobile-once-009): the two legs that make profile
  // switching REAL. Both paths exist in server-route-manifest.json already;
  // these pins keep the wire shape honest (the routeManifest gate proves the
  // call sites consume manifest tuples, not invented routes).

  it('verifyPin POSTs /profiles/{id}/pin/verify with { pin } and reads the server verdict', async () => {
    mockedClient.post.mockResolvedValue({ verified: true });

    await expect(profileManager.verifyPin('p1', '1234')).resolves.toBe(true);

    expect(mockedClient.post).toHaveBeenCalledWith('/profiles/p1/pin/verify', {
      pin: '1234',
    });
  });

  it('verifyPin returns false only when the server says verified is not true', async () => {
    // Defensive: the 200 arm emits {verified:true}; any other body must NOT
    // be coerced into a pass (no truthiness guessing at the gate).
    mockedClient.post.mockResolvedValue({ verified: false });

    await expect(profileManager.verifyPin('p1', '0000')).resolves.toBe(false);
  });

  it('verifyPin propagates the server refusal (403/409/429) untouched', async () => {
    // The store's catch arm renders the code-first copy; the manager must
    // not swallow the failure into a boolean.
    mockedClient.post.mockRejectedValue(
      new Error('profile.pin_mismatch')
    );

    await expect(profileManager.verifyPin('p1', '0000')).rejects.toThrow(
      'profile.pin_mismatch'
    );
  });

  it('switchProfile POSTs /profiles/{id}/switch and hands back the scoped envelope', async () => {
    const envelope = {
      access_token: 'access-kid',
      refresh_token: 'refresh-kid',
      token_type: 'Bearer',
      expires_in: 3600,
      profile_id: 'p2',
    };
    mockedClient.post.mockResolvedValue(envelope);

    await expect(profileManager.switchProfile('p2')).resolves.toEqual(envelope);

    expect(mockedClient.post).toHaveBeenCalledWith('/profiles/p2/switch');
  });

  it('never puts an admin path or a userId segment on the wire', async () => {
    // The M-MOBILE-07 law: this manager is the SELF-SERVICE lane. A regression
    // back to `/admin/...` (or a `{userId}` path) re-gates family management
    // behind the server-admin hat, so the shape is pinned across every leg.
    mockedClient.get.mockResolvedValue({ profiles: [] });
    mockedClient.post.mockResolvedValue({ profile_id: 'x', message: 'ok' });
    mockedClient.put.mockResolvedValue({ message: 'ok' });
    mockedClient.delete.mockResolvedValue({ message: 'ok' });

    await profileManager.listProfiles();
    await profileManager.getProfile('p1');
    await profileManager.createProfile({ name: 'Kid' });
    await profileManager.updateProfile('p1', { name: 'Kid 2' });
    await profileManager.deleteProfile('p1');
    await profileManager.setPin('p1', '1234');
    await profileManager.clearPin('p1');

    const urls: string[] = [
      ...mockedClient.get.mock.calls.map((call) => String(call[0])),
      ...mockedClient.post.mock.calls.map((call) => String(call[0])),
      ...mockedClient.put.mock.calls.map((call) => String(call[0])),
      ...mockedClient.delete.mock.calls.map((call) => String(call[0])),
    ];
    expect(urls).toHaveLength(7);
    for (const url of urls) {
      expect(url).not.toMatch(/^\/admin\//);
      expect(url).not.toMatch(/\/users\//);
    }
  });

  // ── S-mdata-008 (finding mobile-data-009): the PIN legs are credential
  // POSTs and run the shared MOB-31 cleartext gate before the dispatch, keyed
  // by the SAME server root AuthManager uses. These pins are the census
  // closure: no PIN may ride http:// without the user's recorded acceptance.
  describe('cleartext PIN gate (S-mdata-008)', () => {
    beforeEach(() => {
      __resetCleartextConfirmForTests();
    });
    afterEach(() => {
      __resetCleartextConfirmForTests();
    });

    it('setPin on an http:// root consults the gate with the server root; a decline throws with ZERO POSTs', async () => {
      (getApiBaseUrl as jest.Mock).mockReturnValue('http://lan.example/api/v1');
      const confirm = jest.fn(async (_url: string) => false);
      setCleartextConfirmer(confirm);

      await expect(profileManager.setPin('p1', '1234')).rejects.toThrow(/not encrypted/);

      // Root, not the /api/v1 base — the same key the login leg accepts under.
      expect(confirm).toHaveBeenCalledWith('http://lan.example');
      expect(mockedClient.post).not.toHaveBeenCalled();
    });

    it('verifyPin runs the same gate; a decline throws with ZERO POSTs', async () => {
      (getApiBaseUrl as jest.Mock).mockReturnValue('http://lan.example/api/v1');
      const confirm = jest.fn(async (_url: string) => false);
      setCleartextConfirmer(confirm);

      await expect(profileManager.verifyPin('p1', '1234')).rejects.toThrow(
        /Profile PIN cancelled/
      );

      expect(confirm).toHaveBeenCalledWith('http://lan.example');
      expect(mockedClient.post).not.toHaveBeenCalled();
    });

    it('one acceptance covers both PIN legs to the same root (no second prompt)', async () => {
      (getApiBaseUrl as jest.Mock).mockReturnValue('http://lan.example/api/v1');
      const confirm = jest.fn(async (_url: string) => true);
      setCleartextConfirmer(confirm);
      mockedClient.post.mockResolvedValue({ message: 'ok' });

      await profileManager.setPin('p1', '1234');
      await profileManager.verifyPin('p1', '1234');

      expect(confirm).toHaveBeenCalledTimes(1);
      expect(mockedClient.post).toHaveBeenCalledTimes(2);
    });

    it('an acceptance recorded by ANY credential leg skips the PIN prompt (shared set)', async () => {
      (getApiBaseUrl as jest.Mock).mockReturnValue('http://lan.example/api/v1');
      // Simulate the sign-in leg having already cleared this root…
      setCleartextConfirmer(async () => true);
      await confirmCleartextCredentialTarget('http://lan.example', 'Sign-in', 'server');
      // …then remove the prompt entirely: a gate that consults the set and
      // HITS must still pass, while a miss would fail closed.
      setCleartextConfirmer(null);
      mockedClient.post.mockResolvedValue({ message: 'ok' });

      await expect(profileManager.verifyPin('p1', '1234')).resolves.toBe(false);
      expect(mockedClient.post).toHaveBeenCalledWith('/profiles/p1/pin/verify', {
        pin: '1234',
      });
    });

    it('FAILS CLOSED with no confirmer installed — no prompt, no cleartext PIN', async () => {
      (getApiBaseUrl as jest.Mock).mockReturnValue('http://lan.example/api/v1');
      setCleartextConfirmer(null);

      await expect(profileManager.setPin('p1', '1234')).rejects.toThrow(
        /no cleartext confirmation prompt is installed/
      );

      expect(mockedClient.post).not.toHaveBeenCalled();
    });

    it('https roots never touch the confirmer (both PIN legs pass through)', async () => {
      (getApiBaseUrl as jest.Mock).mockReturnValue('https://login.example/api/v1');
      const confirm = jest.fn(async (_url: string) => false);
      setCleartextConfirmer(confirm);
      mockedClient.post.mockResolvedValue({ message: 'ok' });

      await profileManager.setPin('p1', '1234');
      await profileManager.verifyPin('p1', '1234');

      expect(confirm).not.toHaveBeenCalled();
      expect(mockedClient.post).toHaveBeenCalledTimes(2);
    });
  });
});
