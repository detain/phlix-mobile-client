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
import { useConnectionSecurityStore } from '../useConnectionSecurityStore';
import { secureStorage } from '../../services/SecureStorage';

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

// S-data-07 (finding phlix-mobile-data-003): useAuthStore now wires the
// M-MOBILE-18 server-scoped sweep into logout and the host-change teardown.
// Mock the cascade module (same posture as hubStore.test.ts) so this unit
// suite stays hermetic from the eleven cascaded stores — the sweep's own
// behaviour is pinned in src/store/__tests__/serverScope.test.ts; the two
// tests below pin that THE WIRING FIRES.
jest.mock('../../store/serverScope', () => ({
  resetServerScopedState: jest.fn(),
}));

const mockedAuthManager = authManager as jest.Mocked<typeof authManager>;
const mockedSettingsStore = useSettingsStore as jest.Mocked<typeof useSettingsStore>;
const mockedSyncPlay = syncPlayService as jest.Mocked<typeof syncPlayService>;
const mockedNotifications = notificationService as jest.Mocked<typeof notificationService>;
// Hoisting-safe seam handle (same idiom as src/__tests__/hub/hubStore.test.ts):
// jest.mock above is moved before imports by babel-jest, so requireMock
// already returns the factory object.
const mockedResetScoped = jest.requireMock('../../store/serverScope')
  .resetServerScopedState as jest.Mock;

// The host-change subscription is installed at MODULE LOAD on the
// auto-mocked settings store. Capture the callback here — file scope, before
// the suite's first jest.clearAllMocks() erases the recorded call — so the
// S-data-07 host-change test can fire the real handler.
const settingsSubscribe = (useSettingsStore as unknown as { subscribe?: jest.Mock }).subscribe;
const hostChangeHandler: ((state: { serverUrl: string }) => void) | null =
  typeof settingsSubscribe?.mock?.calls?.[0]?.[0] === 'function'
    ? (settingsSubscribe.mock.calls[0][0] as (state: { serverUrl: string }) => void)
    : null;

// S-data-24: the auth-invalidation rail subscribes through the mocked API
// client at MODULE LOAD. Capture its callback the same file-scope way as the
// host-change handler above — before the suite's first jest.clearAllMocks()
// erases the recorded call — so the rail tests can fire the REAL handler.
const mockedClient = jest.requireMock('../../api/client') as { onAuthInvalidated: jest.Mock };
const authInvalidatedHandler: (() => void) | null =
  typeof mockedClient.onAuthInvalidated?.mock?.calls?.[0]?.[0] === 'function'
    ? (mockedClient.onAuthInvalidated.mock.calls[0][0] as () => void)
    : null;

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
      // S-mobile-once-38: logout teardown now drops the live theme paint too.
      resetServerThemeLive: jest.fn(),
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

    // S-data-07 (finding phlix-mobile-data-003): logout is an account swap —
    // the M-MOBILE-18 server-scoped sweep (nine caches + the two queued-write
    // legs) must fire, or the next account on this device sees the previous
    // one's favorites/history/library rows.
    it('resets server-scoped state on logout (S-data-07)', async () => {
      mockedAuthManager.logout.mockResolvedValue(undefined);
      useAuthStore.setState({ user: mockUser, isAuthenticated: true });

      await useAuthStore.getState().logout();

      expect(mockedResetScoped).toHaveBeenCalledTimes(1);
    });

    it('still resets server-scoped state when the API revoke fails (S-data-07)', async () => {
      mockedAuthManager.logout.mockRejectedValue(new Error('network error'));
      useAuthStore.setState({ user: mockUser, isAuthenticated: true });

      await expect(useAuthStore.getState().logout()).rejects.toThrow('network error');

      expect(mockedResetScoped).toHaveBeenCalledTimes(1);
    });

    // S-data-07: the other missing call site — the host-change teardown
    // subscription (review mobile__exploiter M1) must sweep the previous
    // host's caches in the same frame it drops auth state. Fires the REAL
    // handler captured at module load; same-host re-entry is checked FIRST
    // and must not sweep (a retried login to the same machine keeps caches).
    it('resets server-scoped state when the dialled host changes (S-data-07)', () => {
      expect(hostChangeHandler).not.toBeNull();
      useAuthStore.setState({ user: mockUser, isAuthenticated: true });

      hostChangeHandler?.({ serverUrl: 'https://s-data-07.example' });

      expect(mockedResetScoped).toHaveBeenCalledTimes(1);
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().user).toBeNull();
    });

    it('does NOT reset server-scoped state for a same-host re-entry (S-data-07)', () => {
      expect(hostChangeHandler).not.toBeNull();
      // Bind a fresh host (this call sweeps — host moved), then re-enter the
      // SAME machine identity with a port hop: hostOf ignores ports, so the
      // identity check must short-circuit and NOT sweep again.
      hostChangeHandler?.({ serverUrl: 'https://reentry.example' });
      mockedResetScoped.mockClear();

      hostChangeHandler?.({ serverUrl: 'https://reentry.example:8443' });

      expect(mockedResetScoped).not.toHaveBeenCalled();
    });
  });

  // S-data-24 (finding phlix-mobile-data-016): the onAuthInvalidated rail used
  // to drop ONLY the store slots. logout's cross-subsystem dismissal (live
  // SyncPlay socket, scheduled notifications, cleartext-lane verdicts, the
  // S-data-07 server-scoped sweep) must fire on the rail's path too — a
  // session that dies via the refresh flow otherwise strands every one of
  // them. The rail callback is the REAL handler captured at module load.
  describe('auth-invalidation rail', () => {
    it('fires the full sign-out teardown and drops the store to signed-out', () => {
      expect(authInvalidatedHandler).not.toBeNull();
      // Spy the lane-reset leg on the REAL connection-security store (not
      // mocked here by design — same posture as the logout tests above, which
      // have always executed this leg for real); no-op so the test stays
      // hermetic from the store's internals while the CALL is pinned.
      const resetLanes = jest
        .spyOn(useConnectionSecurityStore.getState(), 'resetLanes')
        .mockImplementation(() => {});
      useAuthStore.setState({ user: mockUser, isAuthenticated: true });

      authInvalidatedHandler?.();

      expect(mockedSyncPlay.disconnect).toHaveBeenCalledTimes(1);
      expect(mockedNotifications.cancelAll).toHaveBeenCalledTimes(1);
      expect(resetLanes).toHaveBeenCalledTimes(1);
      expect(mockedResetScoped).toHaveBeenCalledTimes(1);
      // The M3 store-drop law stays intact; it runs FIRST so a throwing sweep
      // leg can never gate the honest signed-out view.
      expect(useAuthStore.getState().user).toBeNull();
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().isLoading).toBe(false);
      expect(useAuthStore.getState().error).toBe(
        'Your session expired. Please sign in again.'
      );
      // No server-side revoke leg on this path: the client wiped the vault and
      // the session is proven dead (finding scope is the LOCAL dismissal).
      expect(mockedAuthManager.logout).not.toHaveBeenCalled();
      resetLanes.mockRestore();
    });

    // The equivalence the finding demands, made executable: leg-for-leg, the
    // rail stacks up exactly the counts logout does.
    it('tears down exactly what logout tears down (leg-for-leg)', async () => {
      expect(authInvalidatedHandler).not.toBeNull();
      mockedAuthManager.logout.mockResolvedValue(undefined);
      const resetLanes = jest
        .spyOn(useConnectionSecurityStore.getState(), 'resetLanes')
        .mockImplementation(() => {});

      await useAuthStore.getState().logout();
      const logoutLegs = {
        disconnect: mockedSyncPlay.disconnect.mock.calls.length,
        cancelAll: mockedNotifications.cancelAll.mock.calls.length,
        resetLanes: resetLanes.mock.calls.length,
        scopedSweep: mockedResetScoped.mock.calls.length,
      };
      mockedSyncPlay.disconnect.mockClear();
      mockedNotifications.cancelAll.mockClear();
      resetLanes.mockClear();
      mockedResetScoped.mockClear();

      authInvalidatedHandler?.();
      const railLegs = {
        disconnect: mockedSyncPlay.disconnect.mock.calls.length,
        cancelAll: mockedNotifications.cancelAll.mock.calls.length,
        resetLanes: resetLanes.mock.calls.length,
        scopedSweep: mockedResetScoped.mock.calls.length,
      };
      resetLanes.mockRestore();

      expect(logoutLegs).toEqual({
        disconnect: 1,
        cancelAll: 1,
        resetLanes: 1,
        scopedSweep: 1,
      });
      expect(railLegs).toEqual(logoutLegs);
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

    // S-data-26 (finding phlix-mobile-data-032): the outer catch used to set
    // `isAuthenticated: false` while leaving the vault's live credentials and
    // the rendered user in place — a silent signed-out that the NEXT launch
    // silently flipped back to "authenticated". Reaching this arm means the
    // vault view cannot be trusted, so it must mirror the host-change
    // subscription's teardown: drop the profile/session slots, sweep the
    // server-scoped caches, wipe the vault, and fill the error slot.
    it('outer catch wipes the vault and surfaces an error instead of a silent signed-out (S-data-26)', async () => {
      const clearTokens = jest
        .spyOn(secureStorage, 'clearTokens')
        .mockResolvedValue(undefined);
      useAuthStore.setState({ user: mockUser, isAuthenticated: true });
      mockedAuthManager.isAuthenticated.mockRejectedValue(new Error('vault unreadable'));

      await useAuthStore.getState().checkAuth();

      expect(useAuthStore.getState().user).toBeNull();
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().isLoading).toBe(false);
      expect(useAuthStore.getState().error).toBe(
        'Authentication check failed. Please sign in again.'
      );
      expect(mockedResetScoped).toHaveBeenCalledTimes(1);
      expect(clearTokens).toHaveBeenCalledTimes(1);
      clearTokens.mockRestore();
    });

    // The M-MOBILE-33 boundary the catch teardown must NOT swallow: a biometric
    // DENIAL is the early-return arm (authenticateWithBiometric answers false,
    // never throws) — a failure to authenticate now is not a broken vault, so
    // no wipe fires and the session stays restorable for the next prompt.
    it('biometric denial does NOT trip the S-data-26 catch teardown (no wipe, no sweep, no error)', async () => {
      const clearTokens = jest
        .spyOn(secureStorage, 'clearTokens')
        .mockResolvedValue(undefined);
      const keychain = jest.requireMock('react-native-keychain') as {
        getGenericPassword: jest.Mock;
      };
      keychain.getGenericPassword.mockRejectedValueOnce(new Error('biometry denied'));

      await useAuthStore.getState().checkAuth();

      expect(clearTokens).not.toHaveBeenCalled();
      expect(mockedResetScoped).not.toHaveBeenCalled();
      expect(useAuthStore.getState().error).toBeNull();
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(mockedAuthManager.isAuthenticated).not.toHaveBeenCalled();
      clearTokens.mockRestore();
    });

    // Companion honesty at the store seam: a snapshot the AuthManager gate
    // reads as null (absent/corrupt — finding phlix-mobile-data-031's caller)
    // with LIVE credentials must keep the session authenticated, not degrade
    // to signed-out — the profile just arrives late via refreshMe.
    it('null cached snapshot keeps the live session authenticated (S-data-26)', async () => {
      mockedAuthManager.isAuthenticated.mockResolvedValue(true);
      mockedAuthManager.getCurrentUser.mockResolvedValue(null);
      mockedAuthManager.getMe.mockRejectedValue(new Error('offline'));

      await useAuthStore.getState().checkAuth();

      expect(useAuthStore.getState().user).toBeNull();
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(useAuthStore.getState().isLoading).toBe(false);
      expect(useAuthStore.getState().error).toBeNull();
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
