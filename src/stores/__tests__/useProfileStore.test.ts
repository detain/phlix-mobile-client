/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/__tests__/useProfileStore.test.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useProfileStore } from '../useProfileStore';
import { profileManager } from '../../api/ProfileManager';
import { secureStorage } from '../../services/SecureStorage';
import type { Profile } from '../../types/profile';

jest.mock('../../api/ProfileManager', () => ({
  profileManager: {
    listProfiles: jest.fn(),
    getProfile: jest.fn(),
    createProfile: jest.fn(),
    updateProfile: jest.fn(),
    deleteProfile: jest.fn(),
    setPin: jest.fn(),
    clearPin: jest.fn(),
    // S-mobile-once-09: the real switch + server PIN verify legs.
    verifyPin: jest.fn(),
    switchProfile: jest.fn(),
  },
}));

// The vault is the observable seam: selecting a profile must WRITE the scoped
// pair returned by /switch through storeTokens (same call shape AuthManager
// uses at login), so "browse differs per profile" is provable at request-time
// without a live server: the token that rides every later request differs.
jest.mock('../../services/SecureStorage', () => ({
  secureStorage: { storeTokens: jest.fn() },
}));

const mockedManager = profileManager as jest.Mocked<typeof profileManager>;
const mockedVault = secureStorage as jest.Mocked<typeof secureStorage>;

const makeProfile = (overrides: Partial<Profile> = {}): Profile => ({
  id: 'p1',
  user_id: 'u1',
  name: 'Primary',
  avatar_url: null,
  is_active: true,
  is_admin: true,
  created_at: null,
  updated_at: null,
  ...overrides,
});

/** The envelope the server's POST /profiles/{id}/switch returns (subset). */
const makeScoped = (tag: string) => ({
  access_token: `access-${tag}`,
  refresh_token: `refresh-${tag}`,
  token_type: 'Bearer',
  expires_in: 3600,
  profile_id: tag,
});

const resetStore = () => {
  useProfileStore.setState({
    profiles: [],
    activeProfile: null,
    activeProfileId: null,
    isLoading: false,
    error: null,
  });
};

describe('useProfileStore', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    resetStore();
    // Selection is a switch now; default the happy-path envelope so older
    // tests that just pick a profile keep working after they await.
    mockedManager.switchProfile.mockResolvedValue(makeScoped('p1'));
  });

  it('loadProfiles populates profiles and clears loading', async () => {
    const profiles = [makeProfile(), makeProfile({ id: 'p2', name: 'Kids', is_active: false })];
    mockedManager.listProfiles.mockResolvedValue(profiles);

    await useProfileStore.getState().loadProfiles();

    const state = useProfileStore.getState();
    expect(mockedManager.listProfiles).toHaveBeenCalledWith();
    expect(state.profiles).toHaveLength(2);
    expect(state.isLoading).toBe(false);
    expect(state.error).toBeNull();
  });

  it('loadProfiles sets error on failure without throwing', async () => {
    mockedManager.listProfiles.mockRejectedValue(new Error('forbidden'));

    await useProfileStore.getState().loadProfiles();

    const state = useProfileStore.getState();
    expect(state.error).toBe('forbidden');
    expect(state.isLoading).toBe(false);
  });

  it('loadProfiles falls back to a persisted id when the server marks nothing active', async () => {
    await AsyncStorage.setItem('phlix_active_profile_id', 'p2');
    const profiles = [
      makeProfile({ is_active: false }),
      makeProfile({ id: 'p2', name: 'Kids', is_active: false }),
    ];
    mockedManager.listProfiles.mockResolvedValue(profiles);

    await useProfileStore.getState().loadProfiles();

    expect(useProfileStore.getState().activeProfile?.id).toBe('p2');
  });

  it('S-mobile-once-09: server is_active outranks a stale persisted pin', async () => {
    // This device last picked p1, but the account switched to p2 elsewhere
    // (the server filter now follows the account's active row, not the pin).
    await AsyncStorage.setItem('phlix_active_profile_id', 'p1');
    const profiles = [
      makeProfile({ is_active: false }),
      makeProfile({ id: 'p2', name: 'Kids', is_active: true }),
    ];
    mockedManager.listProfiles.mockResolvedValue(profiles);

    await useProfileStore.getState().loadProfiles();

    expect(useProfileStore.getState().activeProfile?.id).toBe('p2');
  });

  it('S-mdata-025: server is_active outranks a stale in-memory pick — a re-entrant loadProfiles adopts an external switch without a reset', async () => {
    // This device selected p1 (memory holds it); another device then switched
    // the account to p2, so is_active moved server-side. The next loadProfiles
    // must follow the server, not the stale memory — same :103-105 law that
    // keeps the disk pin behind server truth.
    const p1 = makeProfile({ id: 'p1' });
    useProfileStore.setState({ profiles: [p1], activeProfile: p1, activeProfileId: 'p1' });
    await AsyncStorage.setItem('phlix_active_profile_id', 'p1');
    const profiles = [
      makeProfile({ id: 'p1', is_active: false }),
      makeProfile({ id: 'p2', name: 'Kids', is_active: true }),
    ];
    mockedManager.listProfiles.mockResolvedValue(profiles);

    await useProfileStore.getState().loadProfiles();

    const state = useProfileStore.getState();
    expect(state.activeProfile?.id).toBe('p2');
    expect(state.activeProfileId).toBe('p2');
  });

  it('S-mdata-025: with no server-active row the in-memory pick is kept (memory fallback sits behind the server, not below the pin)', async () => {
    // The demotion is only vs. is_active: when nothing is active server-side,
    // the current selection still survives a reload.
    const p1 = makeProfile({ id: 'p1' });
    useProfileStore.setState({ profiles: [p1], activeProfile: p1, activeProfileId: 'p1' });
    const profiles = [
      makeProfile({ id: 'p1', is_active: false }),
      makeProfile({ id: 'p2', name: 'Kids', is_active: false }),
    ];
    mockedManager.listProfiles.mockResolvedValue(profiles);

    await useProfileStore.getState().loadProfiles();

    expect(useProfileStore.getState().activeProfile?.id).toBe('p1');
  });

  it('selectProfile switches server-side and persists the id', async () => {
    const profile = makeProfile({ id: 'p3' });
    mockedManager.switchProfile.mockResolvedValue(makeScoped('p3'));

    await useProfileStore.getState().selectProfile(profile);

    expect(mockedManager.switchProfile).toHaveBeenCalledWith('p3');
    expect(mockedVault.storeTokens).toHaveBeenCalledWith(
      'access-p3',
      'refresh-p3',
      expect.any(String)
    );
    expect(useProfileStore.getState().activeProfile?.id).toBe('p3');
    expect(useProfileStore.getState().activeProfileId).toBe('p3');
    expect(await AsyncStorage.getItem('phlix_active_profile_id')).toBe('p3');
  });

  it('S-mobile-once-09: kids vs adult selection vaults DIFFERENT scoped tokens', async () => {
    // The acceptance lens: browse requests ride whatever token is in the
    // vault, and the server derives the rating filter from that token's
    // profile. Different selection => different minted pair. No live server
    // here, so the filtered-response claim is asserted as request-shape only
    // (the step's documented could-not-verify boundary).
    const adult = makeProfile({ id: 'p1' });
    const kid = makeProfile({ id: 'p2', name: 'Kids', is_active: false });
    mockedManager.switchProfile.mockResolvedValueOnce(makeScoped('p1'));
    mockedManager.switchProfile.mockResolvedValueOnce(makeScoped('p2'));

    await useProfileStore.getState().selectProfile(adult);
    await useProfileStore.getState().selectProfile(kid);

    expect(mockedVault.storeTokens).toHaveBeenNthCalledWith(
      1,
      'access-p1',
      'refresh-p1',
      expect.any(String)
    );
    expect(mockedVault.storeTokens).toHaveBeenNthCalledWith(
      2,
      'access-p2',
      'refresh-p2',
      expect.any(String)
    );
    expect(useProfileStore.getState().activeProfile?.id).toBe('p2');
  });

  it('S-mobile-once-09: a refused switch changes nothing (no vault, no pin, no flip)', async () => {
    const kid = makeProfile({ id: 'p2', name: 'Kids', is_active: false });
    mockedManager.switchProfile.mockRejectedValue(new Error('Profile not found'));

    await expect(useProfileStore.getState().selectProfile(kid)).rejects.toThrow(
      'Profile not found'
    );

    expect(mockedVault.storeTokens).not.toHaveBeenCalled();
    await expect(AsyncStorage.getItem('phlix_active_profile_id')).resolves.toBeNull();
    expect(useProfileStore.getState().activeProfile).toBeNull();
    expect(useProfileStore.getState().activeProfileId).toBeNull();
    expect(useProfileStore.getState().error).toBe('Profile not found');
  });

  it('clearActiveProfile resets state and removes the persisted id', async () => {
    await useProfileStore.getState().selectProfile(makeProfile());

    useProfileStore.getState().clearActiveProfile();

    expect(useProfileStore.getState().activeProfile).toBeNull();
    expect(useProfileStore.getState().activeProfileId).toBeNull();
  });

  it('createProfile delegates to the manager then reloads', async () => {
    mockedManager.createProfile.mockResolvedValue('p9');
    mockedManager.listProfiles.mockResolvedValue([makeProfile({ id: 'p9' })]);

    await useProfileStore.getState().createProfile({ name: 'New', content_rating: 'PG' });

    expect(mockedManager.createProfile).toHaveBeenCalledWith({
      name: 'New',
      content_rating: 'PG',
    });
    expect(mockedManager.listProfiles).toHaveBeenCalledWith();
    expect(useProfileStore.getState().profiles[0].id).toBe('p9');
  });

  it('updateProfile replaces the edited profile in the list', async () => {
    useProfileStore.setState({ profiles: [makeProfile({ id: 'p1', name: 'Old' })] });
    mockedManager.updateProfile.mockResolvedValue(undefined);
    mockedManager.getProfile.mockResolvedValue(makeProfile({ id: 'p1', name: 'New' }));

    await useProfileStore.getState().updateProfile('p1', { name: 'New' });

    expect(useProfileStore.getState().profiles[0].name).toBe('New');
  });

  it('deleteProfile removes the profile and clears it if active', async () => {
    const profile = makeProfile({ id: 'p1' });
    useProfileStore.setState({ profiles: [profile] });
    await useProfileStore.getState().selectProfile(profile);
    mockedManager.deleteProfile.mockResolvedValue(undefined);

    await useProfileStore.getState().deleteProfile('p1');

    const state = useProfileStore.getState();
    expect(state.profiles).toHaveLength(0);
    expect(state.activeProfile).toBeNull();
  });

  it('setPin and clearPin delegate to the manager', async () => {
    mockedManager.setPin.mockResolvedValue(undefined);
    mockedManager.clearPin.mockResolvedValue(undefined);

    await useProfileStore.getState().setPin('p1', '123456');
    await useProfileStore.getState().clearPin('p1');

    expect(mockedManager.setPin).toHaveBeenCalledWith('p1', '123456');
    expect(mockedManager.clearPin).toHaveBeenCalledWith('p1');
  });

  it('S-mobile-once-09: verifyPin returns true only on a server verification', async () => {
    mockedManager.verifyPin.mockResolvedValue(true);

    await expect(useProfileStore.getState().verifyPin('p1', '1234')).resolves.toBe(true);

    expect(mockedManager.verifyPin).toHaveBeenCalledWith('p1', '1234');
    expect(useProfileStore.getState().error).toBeNull();
  });

  it('S-mobile-once-09: a wrong PIN verifies false with the server reason surfaced', async () => {
    mockedManager.verifyPin.mockRejectedValue({
      response: { data: { error: 'That PIN does not match.', code: 'profile.pin_mismatch' } },
    });

    await expect(useProfileStore.getState().verifyPin('p1', '0000')).resolves.toBe(false);

    // Code-first catalog copy (client.ts REST_ERROR_USER_MESSAGES), not
    // the raw server prose.
    expect(useProfileStore.getState().error).toBe('That PIN is not correct.');
  });

  it('createProfile rethrows and sets error on failure', async () => {
    mockedManager.createProfile.mockRejectedValue(new Error('limit reached'));

    await expect(
      useProfileStore.getState().createProfile({ name: 'X' })
    ).rejects.toThrow('limit reached');
    expect(useProfileStore.getState().error).toBe('limit reached');
  });
});
