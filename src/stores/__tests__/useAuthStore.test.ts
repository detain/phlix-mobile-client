/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/__tests__/useAuthStore.test.ts
import { useAuthStore } from '../useAuthStore';
import { authManager } from '../../api/AuthManager';
import { syncPlayService } from '../../syncplay/SyncPlayService';
import { notificationService } from '../../services/NotificationService';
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

// M-MOBILE-53: logout now orchestrates cross-subsystem teardown; the store
// test keeps the boundary hermetic and PINS that the teardown legs fire.
jest.mock('../../syncplay/SyncPlayService', () => ({
  syncPlayService: { disconnect: jest.fn() },
}));
jest.mock('../../services/NotificationService', () => ({
  notificationService: { cancelAll: jest.fn() },
}));

// useAuthStore imports apiErrorMessage/onAuthInvalidated from the API client;
// importing the REAL client here would boot ApiClient against the auto-mocked
// settings store (getState() undefined). Stub the two helpers with the same
// shape the client exports.
jest.mock('../../api/client', () => ({
  apiErrorMessage: (
    error: { response?: { data?: { error?: string; code?: string } }; message?: string },
    fallback: string,
  ) => {
    const msg = error?.response?.data?.error;
    const code = error?.response?.data?.code;
    if (msg && code) return `${msg} (${code})`;
    return msg ?? error?.message ?? fallback;
  },
  onAuthInvalidated: jest.fn(() => () => undefined),
}));

const mockedAuthManager = authManager as jest.Mocked<typeof authManager>;
const mockedSettingsStore = useSettingsStore as jest.Mocked<typeof useSettingsStore>;
const mockedSyncPlay = syncPlayService as jest.Mocked<typeof syncPlayService>;
const mockedNotifications = notificationService as jest.Mocked<typeof notificationService>;

const mockUser = { id: 'u1', username: 'bob' };

describe('useAuthStore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAuthStore.setState({
      user: null,
      isAuthenticated: false,
      isLoading: true,
      error: null,
    });
    mockedSettingsStore.getState = jest.fn(() => ({
      setServerUrl: jest.fn(),
    })) as any;
  });

  describe('initial state', () => {
    it('has correct initial values', () => {
      expect(useAuthStore.getState().user).toBeNull();
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().isLoading).toBe(true);
      expect(useAuthStore.getState().error).toBeNull();
    });
  });

  describe('login', () => {
    it('sets server URL and authenticates successfully', async () => {
      mockedAuthManager.login.mockResolvedValue({
        user: mockUser,
        token_type: 'Bearer',
      } as never);
      const setServerUrlMock = jest.fn();
      mockedSettingsStore.getState = jest.fn(() => ({
        setServerUrl: setServerUrlMock,
      })) as any;

      await useAuthStore.getState().login('https://srv', 'bob', 'pw');

      expect(setServerUrlMock).toHaveBeenCalledWith('https://srv');
      expect(mockedAuthManager.login).toHaveBeenCalledWith('https://srv', 'bob', 'pw');
      expect(useAuthStore.getState().user).toEqual(mockUser);
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(useAuthStore.getState().isLoading).toBe(false);
      expect(useAuthStore.getState().error).toBeNull();
    });

    it('trims server URL before saving', async () => {
      mockedAuthManager.login.mockResolvedValue({
        user: mockUser,
        token_type: 'Bearer',
      } as never);
      const setServerUrlMock = jest.fn();
      mockedSettingsStore.getState = jest.fn(() => ({
        setServerUrl: setServerUrlMock,
      })) as any;

      await useAuthStore.getState().login('  https://srv  ', 'bob', 'pw');

      expect(setServerUrlMock).toHaveBeenCalledWith('https://srv');
    });

    it('does not set server URL when empty', async () => {
      mockedAuthManager.login.mockResolvedValue({
        user: mockUser,
        token_type: 'Bearer',
      } as never);
      const setServerUrlMock = jest.fn();
      mockedSettingsStore.getState = jest.fn(() => ({
        setServerUrl: setServerUrlMock,
      })) as any;

      await useAuthStore.getState().login('', 'bob', 'pw');

      expect(setServerUrlMock).not.toHaveBeenCalled();
    });

    it('sets error and throws on login failure', async () => {
      mockedAuthManager.login.mockRejectedValue(new Error('bad creds'));

      await expect(
        useAuthStore.getState().login('https://srv', 'bob', 'bad')
      ).rejects.toThrow('bad creds');

      expect(useAuthStore.getState().error).toBe('bad creds');
      expect(useAuthStore.getState().isLoading).toBe(false);
    });

    // MW-009 (review mobile__exploiter #2): the keyboard 'Go' path bypasses
    // the button's disabled={isLoading}, so a spam could fan out into
    // concurrent POST /auth/login dispatches. Shape chosen: NO-OP on re-entry
    // — while one dispatch owns the state machine a second call returns
    // immediately (the first call's outcome drives the UI). The deviating
    // variant — an `isLoading` guard — is rejected ON PURPOSE: the store
    // boots `isLoading: true` for hydration (and the initial-state law above
    // pins it), which would silently dead-key the login form during a slow
    // boot with no feedback. A dedicated in-flight flag separates "a login is
    // dispatching" from "the store is loading".
    it('re-entry guard: a second concurrent login() no-ops instead of double-dispatching', async () => {
      let releaseLogin: (value: unknown) => void = () => {};
      mockedAuthManager.login.mockImplementation(
        () =>
          new Promise((resolve) => {
            releaseLogin = resolve as (value: unknown) => void;
          })
      );

      const first = useAuthStore.getState().login('https://srv', 'bob', 'pw');
      const second = useAuthStore.getState().login('https://srv', 'bob', 'pw');

      expect(mockedAuthManager.login).toHaveBeenCalledTimes(1);

      releaseLogin({ user: mockUser, token_type: 'Bearer' });
      await Promise.all([first, second]);

      // The in-flight call's outcome lands exactly as before…
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(useAuthStore.getState().user).toEqual(mockUser);

      // …and the guard unwinds: a later login dispatches again.
      mockedAuthManager.login.mockImplementation(() =>
        Promise.resolve({ user: mockUser, token_type: 'Bearer' } as never)
      );
      await useAuthStore.getState().login('https://srv', 'bob', 'pw');
      expect(mockedAuthManager.login).toHaveBeenCalledTimes(2);
    });
  });

  describe('logout', () => {
    it('clears auth state after logout', async () => {
      mockedAuthManager.logout.mockResolvedValue(undefined);
      useAuthStore.setState({ user: mockUser, isAuthenticated: true });

      await useAuthStore.getState().logout();

      expect(mockedAuthManager.logout).toHaveBeenCalled();
      // M-MOBILE-53b/c: sign-out must dismiss live group presence and any
      // scheduled notifications, not just the credentials.
      expect(mockedSyncPlay.disconnect).toHaveBeenCalled();
      expect(mockedNotifications.cancelAll).toHaveBeenCalled();
      expect(useAuthStore.getState().user).toBeNull();
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
    });

    it('clears state even if logout throws', async () => {
      mockedAuthManager.logout.mockRejectedValue(new Error('network error'));
      useAuthStore.setState({ user: mockUser, isAuthenticated: true });

      try {
        await useAuthStore.getState().logout();
      } catch (_e) {
        // Expected - logout throws when API fails
      }

      expect(useAuthStore.getState().user).toBeNull();
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
    });
  });

  describe('checkAuth', () => {
    it('sets user when authenticated', async () => {
      mockedAuthManager.isAuthenticated.mockResolvedValue(true);
      mockedAuthManager.getCurrentUser.mockResolvedValue(mockUser);
      mockedAuthManager.getMe.mockResolvedValue(mockUser);

      await useAuthStore.getState().checkAuth();

      expect(useAuthStore.getState().user).toEqual(mockUser);
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(useAuthStore.getState().isLoading).toBe(false);
    });

    // MOB-26: the cached AsyncStorage profile never grants admin by itself.
    it('does not trust a cached is_admin when /auth/me is unreachable', async () => {
      mockedAuthManager.isAuthenticated.mockResolvedValue(true);
      mockedAuthManager.getCurrentUser.mockResolvedValue({ ...mockUser, is_admin: true });
      mockedAuthManager.getMe.mockRejectedValue(new Error('offline'));

      await useAuthStore.getState().checkAuth();

      expect(useAuthStore.getState().user?.is_admin).toBe(false);
    });

    it('takes is_admin from the server-verified /auth/me snapshot', async () => {
      mockedAuthManager.isAuthenticated.mockResolvedValue(true);
      mockedAuthManager.getCurrentUser.mockResolvedValue({ ...mockUser, is_admin: false });
      mockedAuthManager.getMe.mockResolvedValue({ ...mockUser, is_admin: true });

      await useAuthStore.getState().checkAuth();

      expect(useAuthStore.getState().user?.is_admin).toBe(true);
    });

    it('sets unauthenticated when not authenticated', async () => {
      mockedAuthManager.isAuthenticated.mockResolvedValue(false);

      await useAuthStore.getState().checkAuth();

      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().isLoading).toBe(false);
    });

    it('sets unauthenticated on error', async () => {
      mockedAuthManager.isAuthenticated.mockRejectedValue(new Error('token expired'));

      await useAuthStore.getState().checkAuth();

      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().isLoading).toBe(false);
    });

    // M-MOBILE-33 — when the OS biometric marker read throws (prompt armed and
    // denied/cancelled), checkAuth must NOT reach authManager: the vault stays
    // closed this launch and the session is left intact (no wipe).
    it('is gated by the biometric marker when armed and denied', async () => {
      const keychain = jest.requireMock('react-native-keychain') as {
        getGenericPassword: jest.Mock;
      };
      keychain.getGenericPassword.mockRejectedValueOnce(new Error('biometry denied'));
      mockedAuthManager.isAuthenticated.mockClear();

      await useAuthStore.getState().checkAuth();

      expect(mockedAuthManager.isAuthenticated).not.toHaveBeenCalled();
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().isLoading).toBe(false);
    });
  });

  describe('register', () => {
    // M-MOBILE-05 — the signup path: token envelope lands the session and
    // persists the target host first; `{status:'pending'}` reports the
    // server's approval notice without authenticating.
    it('authenticates on a token response', async () => {
      const tokenResponse = {
        access_token: 'a',
        refresh_token: 'r',
        token_type: 'Bearer',
        expires_in: 3600,
        user: mockUser,
      };
      mockedAuthManager.register.mockResolvedValue(tokenResponse);

      const result = await useAuthStore
        .getState()
        .register('https://box.test:8096', 'alice', 'a@x.test', 'pw12345');

      expect(result).toEqual({ outcome: 'authenticated' });
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(useAuthStore.getState().user).toEqual(mockUser);
    });

    it('reports the server notice on a pending approval', async () => {
      mockedAuthManager.register.mockResolvedValue({
        status: 'pending',
        message: 'Ask an admin to approve your account.',
      });

      const result = await useAuthStore
        .getState()
        .register('https://box.test:8096', 'bob', 'b@x.test', 'pw12345');

      expect(result).toEqual({
        outcome: 'pending',
        message: 'Ask an admin to approve your account.',
      });
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
    });

    // S-data-28 (finding phlix-mobile-data-040): MW-009 symmetry for the
    // signup path. Double-tapping Register used to fan out into concurrent
    // POST /auth/register round-trips with last-resolved-wins store state.
    // Same shape as the login guard above: NO-OP on re-entry — the in-flight
    // dispatch owns the outcome, while the suppressed call resolves to the
    // go-silent 'authenticated' arm immediately (LoginScreen routes only
    // 'pending' from the result; the gate transition rides the store update
    // the first call performs).
    it('re-entry guard: a second concurrent register() no-ops instead of double-dispatching', async () => {
      let releaseRegister: (value: unknown) => void = () => {};
      mockedAuthManager.register.mockImplementation(
        () =>
          new Promise((resolve) => {
            releaseRegister = resolve as (value: unknown) => void;
          })
      );

      const first = useAuthStore
        .getState()
        .register('https://box.test:8096', 'alice', 'a@x.test', 'pw12345');
      const second = useAuthStore
        .getState()
        .register('https://box.test:8096', 'alice', 'a@x.test', 'pw12345');

      expect(mockedAuthManager.register).toHaveBeenCalledTimes(1);

      // The suppressed arm is immediate: it resolves before the POST lands.
      await expect(second).resolves.toEqual({ outcome: 'authenticated' });
      expect(mockedAuthManager.register).toHaveBeenCalledTimes(1);

      releaseRegister({
        access_token: 'a',
        refresh_token: 'r',
        token_type: 'Bearer',
        expires_in: 3600,
        user: mockUser,
      });

      // The in-flight call's outcome lands exactly as before…
      await expect(first).resolves.toEqual({ outcome: 'authenticated' });
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(useAuthStore.getState().user).toEqual(mockUser);

      // …and the guard unwinds: a later register dispatches again.
      mockedAuthManager.register.mockResolvedValue({
        status: 'pending',
        message: 'Ask an admin to approve your account.',
      });
      const third = await useAuthStore
        .getState()
        .register('https://box.test:8096', 'bob', 'b@x.test', 'pw12345');
      expect(mockedAuthManager.register).toHaveBeenCalledTimes(2);
      expect(third).toEqual({
        outcome: 'pending',
        message: 'Ask an admin to approve your account.',
      });
    });

    // The flag must unwind on the FAILURE path too — a rejected dispatch that
    // left the guard set would permanently dead-key the Register button
    // (the exact hazard the flag-comment pair documents).
    it('re-entry guard: the flag unwinds after a failed register()', async () => {
      mockedAuthManager.register.mockRejectedValueOnce(new Error('username taken'));
      await expect(
        useAuthStore
          .getState()
          .register('https://box.test:8096', 'alice', 'a@x.test', 'pw12345')
      ).rejects.toThrow('username taken');

      mockedAuthManager.register.mockResolvedValueOnce({
        status: 'pending',
        message: 'Ask an admin to approve your account.',
      });
      const result = await useAuthStore
        .getState()
        .register('https://box.test:8096', 'alice', 'a@x.test', 'pw12345');
      expect(mockedAuthManager.register).toHaveBeenCalledTimes(2);
      expect(result).toEqual({
        outcome: 'pending',
        message: 'Ask an admin to approve your account.',
      });
    });
  });

  describe('refreshMe', () => {
    it('updates user from /auth/me', async () => {
      const updatedUser = { id: 'u1', username: 'bob Updated' };
      mockedAuthManager.getMe.mockResolvedValue(updatedUser);

      await useAuthStore.getState().refreshMe();

      expect(useAuthStore.getState().user).toEqual(updatedUser);
    });

    it('keeps current user on error (non-fatal)', async () => {
      useAuthStore.setState({ user: mockUser });
      mockedAuthManager.getMe.mockRejectedValue(new Error('server error'));

      await useAuthStore.getState().refreshMe();

      // User should remain unchanged
      expect(useAuthStore.getState().user).toEqual(mockUser);
    });
  });

  describe('setUser', () => {
    it('directly sets the user', () => {
      useAuthStore.getState().setUser(mockUser);
      expect(useAuthStore.getState().user).toEqual(mockUser);
    });
  });
});
