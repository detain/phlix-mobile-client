/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/__tests__/useAuthStore.theme.test.ts
//
// S-mobile-once-38 (finding phlix-mobile-once-038): the LOGIN half of the
// acceptance law — "effective theme applied at login". Mocks mirror
// useAuthStore.test.ts verbatim (the file is left untouched for everything
// else) plus a ThemeManager spy. Pins: the verified login arm and the
// verified checkAuth arm each open the theme door EXACTLY once; the failed
// login never does; sign-out drops the live theme paint through the store's
// resetServerThemeLive (so the next account can't inherit the previous
// one's rendering) while keeping the device-global id mirror.

import { useAuthStore } from '../useAuthStore';
import { authManager } from '../../api/AuthManager';
import { themeManager } from '../../api/ThemeManager';
import { useSettingsStore } from '../useSettingsStore';

jest.mock('../../api/AuthManager', () => ({
  authManager: {
    login: jest.fn(),
    logout: jest.fn(),
    register: jest.fn(),
    isAuthenticated: jest.fn(),
    getCurrentUser: jest.fn(),
    getMe: jest.fn(),
  },
}));

jest.mock('../useSettingsStore');

// S-mobile-once-38: the door under test — a spy, never the real module.
// S-mdata-022: runSignOutTeardown now also bumps the apply generation
// through this same handle, so the mock carries that seam too.
jest.mock('../../api/ThemeManager', () => ({
  themeManager: {
    applyEffectiveTheme: jest.fn(async () => undefined),
    bumpApplyGeneration: jest.fn(),
  },
}));

jest.mock('../../syncplay/SyncPlayService', () => ({
  syncPlayService: { disconnect: jest.fn() },
}));
jest.mock('../../services/NotificationService', () => ({
  notificationService: { cancelAll: jest.fn() },
}));
jest.mock('../../api/client', () => ({
  apiErrorMessage: (err: unknown, fallback: string) =>
    err instanceof Error ? err.message : fallback,
  onAuthInvalidated: jest.fn(() => () => undefined),
}));
jest.mock('../../store/serverScope', () => ({
  resetServerScopedState: jest.fn(),
}));

const mockedAuthManager = authManager as jest.Mocked<typeof authManager>;
const mockedSettingsStore = useSettingsStore as jest.Mocked<typeof useSettingsStore>;
const mockedTheme = themeManager as jest.Mocked<typeof themeManager>;

const mockUser = { id: 'u1', username: 'bob' };

let resetThemeLiveMock: jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({
    user: null,
    isAuthenticated: false,
    isLoading: true,
    error: null,
  });
  resetThemeLiveMock = jest.fn();
  mockedSettingsStore.getState = jest.fn(() => ({
    setServerUrl: jest.fn(),
    resetServerThemeLive: resetThemeLiveMock,
  })) as never;
});

describe('useAuthStore — theme door wiring (S-mobile-once-38)', () => {
  it('a successful login applies the effective theme exactly once', async () => {
    mockedAuthManager.login.mockResolvedValue({
      user: mockUser,
      token_type: 'Bearer',
    } as never);

    await useAuthStore.getState().login('https://srv', 'bob', 'pw');

    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(mockedTheme.applyEffectiveTheme).toHaveBeenCalledTimes(1);
  });

  it('a FAILED login never opens the door', async () => {
    mockedAuthManager.login.mockRejectedValue(new Error('bad creds'));

    await expect(
      useAuthStore.getState().login('https://srv', 'bob', 'bad')
    ).rejects.toThrow('bad creds');

    expect(mockedTheme.applyEffectiveTheme).not.toHaveBeenCalled();
  });

  it('the verified checkAuth arm applies the effective theme once', async () => {
    mockedAuthManager.isAuthenticated.mockResolvedValue(true as never);
    mockedAuthManager.getCurrentUser.mockResolvedValue(mockUser as never);
    mockedAuthManager.getMe.mockResolvedValue(mockUser as never);

    await useAuthStore.getState().checkAuth();

    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(mockedTheme.applyEffectiveTheme).toHaveBeenCalledTimes(1);
  });

  it('the unverified checkAuth arm stays shut', async () => {
    mockedAuthManager.isAuthenticated.mockResolvedValue(false as never);

    await useAuthStore.getState().checkAuth();

    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(mockedTheme.applyEffectiveTheme).not.toHaveBeenCalled();
  });

  it('logout drops the LIVE theme paint through resetServerThemeLive', async () => {
    mockedAuthManager.logout.mockResolvedValue(undefined as never);
    useAuthStore.setState({ user: mockUser, isAuthenticated: true });

    await useAuthStore.getState().logout();

    expect(resetThemeLiveMock).toHaveBeenCalledTimes(1);
  });

  // S-mdata-022 (finding phlix-mobile-data-019): the teardown must ALSO
  // invalidate any applyEffectiveTheme leg still mid-flight — the bump is
  // what makes the manager's generation guard fire on a real sign-out.
  it('logout bumps the apply generation (stale legs self-drop)', async () => {
    mockedAuthManager.logout.mockResolvedValue(undefined as never);
    useAuthStore.setState({ user: mockUser, isAuthenticated: true });

    await useAuthStore.getState().logout();

    expect(mockedTheme.bumpApplyGeneration).toHaveBeenCalledTimes(1);
  });

  it('the live reset still fires when the API revoke fails', async () => {
    mockedAuthManager.logout.mockRejectedValue(new Error('network error'));
    useAuthStore.setState({ user: mockUser, isAuthenticated: true });

    await expect(
      useAuthStore.getState().logout()
    ).rejects.toThrow('network error');

    expect(resetThemeLiveMock).toHaveBeenCalledTimes(1);
  });
});
