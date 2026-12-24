/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/useAuthStore.ts
import { create } from 'zustand';
import { authManager, User, LoginResponse } from '../api/AuthManager';
import { apiErrorMessage, onAuthInvalidated } from '../api/client';
import { syncPlayService } from '../syncplay/SyncPlayService';
// S-native-22 (finding phlix-mobile-native-024): the top-level
// `notificationService` import lived here and pulled the notification module
// (and, under the old eager constructor, its notifee bridge work) into this
// store's boot graph. The teardown body below needs the singleton only at the
// moment a sign-out actually runs, so it is an inline require there now — the
// same idiom SyncPlayService.ts uses for the reverse (store) edge.
import { secureStorage } from '../services/SecureStorage';
import { useSettingsStore } from './useSettingsStore';
import { themeManager } from '../api/ThemeManager';
import { useConnectionSecurityStore } from './useConnectionSecurityStore';
import { hostOf } from '../utils/serverHost';
import { resetServerScopedState } from '../store/serverScope';

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;

  // Actions
  login: (serverUrl: string, username: string, password: string) => Promise<void>;
  register: (
    serverUrl: string,
    username: string,
    email: string,
    password: string
  ) => Promise<{ outcome: 'authenticated' } | { outcome: 'pending'; message: string }>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
  refreshMe: () => Promise<void>;
  setUser: (user: User) => void;
}

// MW-009 (review mobile__exploiter #2): store-level re-entry guard for the
// login dispatch. The keyboard "Go" path (and any double-tap that slips past
// the button's disabled={isLoading}) used to fire a CONCURRENT second
// POST /auth/login. A second login() while one is in flight now no-ops and
// lets the in-flight dispatch own the outcome (its promise still resolves).
//
// Why a dedicated flag instead of gating on isLoading: the store BOOTS
// isLoading: true for hydration (initial-state law pinned by
// useAuthStore.test.ts), so an isLoading guard would treat boot hydration as a
// login in flight and could dead-key the form during a slow boot.
let loginDispatchInFlight = false;

// S-data-28 (finding phlix-mobile-data-040): the same MW-009 law applied to
// the signup path. Double-tapping Register used to fan out into concurrent
// POST /auth/register round-trips with last-resolved-wins store state — the
// exact pattern this guard was introduced to kill for login. A second
// register() while one is in flight no-ops and lets the in-flight dispatch
// own the outcome; its caller sees the go-silent 'authenticated' arm (the
// LoginScreen signup handler routes only 'pending' from the result, and the
// real gate transition comes from the dispatch that owns the POST).
// Like login's, this is a dedicated flag, not an isLoading check: the store
// boots isLoading: true for hydration, so an isLoading gate would dead-key
// the form during a slow boot.
let registerDispatchInFlight = false;

// S-data-24 (finding phlix-mobile-data-016): logout's cross-subsystem
// dismissal, extracted so the onAuthInvalidated rail runs the SAME body.
// Before this, the rail only dropped the store slots: a session that died via
// the refresh flow left the viewer "in the room" server-side (live SyncPlay
// socket), kept scheduled local notifications armed, retained the current
// cleartext-lane verdicts, and stranded the account's server-scoped caches
// for whoever signs in next — every hazard logout had already been hardened
// against, unfired on the rail's path. The leg order and error posture below
// are logout's ORIGINAL, unchanged:
//   - M-MOBILE-53b/c (review): the live SyncPlay socket (group presence,
//     position reporting) and any scheduled local notifications both outlive
//     the credential wipe unless dismissed here. Both legs are best-effort
//     and precede the async wipe so a failed network revoke later in logout
//     cannot skip them.
//   - M-MOBILE-51: the next session resolves its lanes fresh — forget the
//     current cleartext verdicts at sign-out (banner goes with them).
//   - S-data-07 (finding phlix-mobile-data-003): sign-out is an account
//     swap — the same M-MOBILE-18 sweep the hub switch runs must run here
//     too, or the next account on this device inherits the previous one's
//     favorites/history/library caches (and a queued download/play write
//     still holding the old account's ids). Bare like hubStore's call: a
//     throwing cascade must fail loud, not silently strand the old rows.
//     On the rail's path a throw here surfaces through the client's listener
//     catch (api/client.ts logs it) — and the rail drops the store slots
//     BEFORE calling this, so the M3 signed-out view is never gated behind a
//     throwing sweep leg (the same order the checkAuth catch and the
//     host-change subscription already follow).
function runSignOutTeardown(): void {
  try {
    syncPlayService.disconnect();
  } catch {
    // A dead socket tearing down twice is fine; never block sign-out.
  }
  try {
    // S-native-22 (finding phlix-mobile-native-024): required HERE, at the
    // first moment sign-out actually wants it, instead of via a top-level
    // import that pulled the notification module into the store's boot
    // graph. Synchronous require preserves the leg's original position in
    // the teardown order (M-MOBILE-53b/c law: both dismissal legs precede
    // the async wipe and are best-effort) — a module that cannot even
    // evaluate lands in the same catch the old code already had.
    const { notificationService } =
      require('../services/NotificationService') as typeof import('../services/NotificationService');
    notificationService.cancelAll();
  } catch {
    // Notification platform may be unavailable (e.g. tests) — best-effort.
  }
  useConnectionSecurityStore.getState().resetLanes();
  resetServerScopedState();
  // S-mobile-once-38: an account swap also drops the previous account's
  // LIVE theme paint (the serverTheme id mirror stays — device-global like
  // serverUrl; the next verified boot/login re-applies the new authority).
  useSettingsStore.getState().resetServerThemeLive();
  // S-mdata-022 (finding phlix-mobile-data-019): and it invalidates any
  // applyEffectiveTheme leg still mid-flight — without this bump, a slow
  // settings/gallery read from the OLD session could land after the next
  // login's apply and paint the previous account's theme over the new one,
  // poisoning the persisted serverTheme mirror. The bump rides the manager
  // singleton this module already imports (no new edge); the login doors at
  // the applyEffectiveTheme call sites above stay untouched.
  themeManager.bumpApplyGeneration();
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  isLoading: true,
  error: null,

  login: async (serverUrl: string, username: string, password: string) => {
    if (loginDispatchInFlight) {
      return; // MW-009: a login is already dispatching; it owns the outcome.
    }
    loginDispatchInFlight = true;
    set({ isLoading: true, error: null });
    try {
      // The connection target is an INPUT, not part of the auth response —
      // persist it in settings before authenticating so the API client targets
      // the right server.
      if (serverUrl && serverUrl.trim() !== '') {
        useSettingsStore.getState().setServerUrl(serverUrl.trim());
      }

      const response = await authManager.login(serverUrl, username, password);

      set({
        user: response.user,
        isAuthenticated: true,
        isLoading: false,
      });
      // S-mobile-once-38 (finding phlix-mobile-once-038): the effective theme
      // is applied AT LOGIN — fire-and-forget by the same law as the vault
      // wipe in checkAuth's catch: a slow or unreachable /users/me/settings
      // read must never gate post-sign-in navigation, and applyEffectiveTheme
      // owns its failures (never rejects, degrades to the boot palette).
      // eslint-disable-next-line no-void -- intentional fire-and-forget (theme door)
      void themeManager.applyEffectiveTheme();
    } catch (error) {
      // Surface the server's contract error (`{ error, code }` body), not the
      // axios transport string (audit M2).
      set({
        error: apiErrorMessage(error, 'Login failed'),
        isLoading: false,
      });
      throw error;
    } finally {
      loginDispatchInFlight = false;
    }
  },

  register: async (
    serverUrl: string,
    username: string,
    email: string,
    password: string
  ): Promise<{ outcome: 'authenticated' } | { outcome: 'pending'; message: string }> => {
    if (registerDispatchInFlight) {
      // S-data-28: a register is already dispatching; it owns the outcome.
      // 'authenticated' is the caller's go-silent arm (see the flag comment).
      return { outcome: 'authenticated' };
    }
    registerDispatchInFlight = true;
    set({ isLoading: true, error: null });
    try {
      // Same input law as login: the connection target is persisted BEFORE
      // the call so the API client dials the chosen server (M-MOBILE-05).
      if (serverUrl && serverUrl.trim() !== '') {
        useSettingsStore.getState().setServerUrl(serverUrl.trim());
      }

      const response = await authManager.register(serverUrl, username, email, password);
      if ('access_token' in response) {
        const loginResponse = response as LoginResponse;
        set({
          user: loginResponse.user,
          isAuthenticated: true,
          isLoading: false,
        });
        return { outcome: 'authenticated' };
      }
      // Server gating answered `{ status:'pending' }` (signup_mode / admin
      // approval): honest terminal — no session yet, the message is the
      // server's own.
      set({ isLoading: false });
      return { outcome: 'pending', message: response.message };
    } catch (error) {
      set({
        error: apiErrorMessage(error, 'Account creation failed'),
        isLoading: false,
      });
      throw error;
    } finally {
      registerDispatchInFlight = false;
    }
  },

  logout: async () => {
    set({ isLoading: true });
    try {
      // S-data-24: the dismissal legs (M-MOBILE-53b/c socket + notifications,
      // M-MOBILE-51 lane verdicts, S-data-07 server-scoped sweep) now live in
      // the shared runSignOutTeardown() body so the auth-invalidation rail
      // fires the identical teardown — the ordering and best-effort laws
      // documented there are the ones this path has always followed.
      runSignOutTeardown();
      await authManager.logout();
    } finally {
      set({
        user: null,
        isAuthenticated: false,
        isLoading: false,
      });
    }
  },

  checkAuth: async () => {
    set({ isLoading: true });
    try {
      // M-MOBILE-33 — the biometric toggle is now a real gate, not a stored
      // preference: when the OS-protected marker slot exists (armed via
      // Settings → Biometric authentication), the vault is unreadable this
      // launch until the biometric passes. A denial leaves the credentials
      // untouched — the next launch (or re-entry into checkAuth) can prompt
      // again; nothing here wipes a session the user merely failed to
      // authenticate into right now.
      if (!(await secureStorage.authenticateWithBiometric())) {
        set({ user: null, isAuthenticated: false, isLoading: false });
        return;
      }
      const isAuth = await authManager.isAuthenticated();
      if (isAuth) {
        const cached = await authManager.getCurrentUser();
        // MOB-26: the AsyncStorage profile is an UNVERIFIED snapshot — it can
        // carry a stale or tampered `is_admin`. Admin gates read this store,
        // so the cached copy never grants admin; the server-verified
        // /auth/me answer (refreshMe below) restores the real flag. The server
        // stays the authority on every admin call regardless.
        const user = cached ? { ...cached, is_admin: false } : cached;
        set({
          user,
          isAuthenticated: true,
          isLoading: false,
        });
        // Non-fatal: on failure the user stays non-admin until a verified read.
        await get().refreshMe();
        // S-mobile-once-38: the restored-session arm of "effective theme
        // applied at login" — a cold boot that finds a live vault lands here,
        // and this is the ONLY door that repaints it. Same never-gates-boot
        // law as the login arm above.
        // eslint-disable-next-line no-void -- intentional fire-and-forget (theme door)
        void themeManager.applyEffectiveTheme();
      } else {
        set({ isAuthenticated: false, isLoading: false });
      }
    } catch {
      // S-data-26 (finding phlix-mobile-data-032): reaching this arm means the
      // vault view could not be trusted at all — the old body set
      // `isAuthenticated: false` while leaving `user` rendered and the live
      // credentials in the vault. That silent signed-out was the dishonest
      // half-state: the next launch read the same tokens straight back into
      // "authenticated" and the UI never said anything went wrong. Mirror the
      // host-change subscription's teardown instead (review mobile__exploiter
      // M1, plus its S-data-07 sweep): drop the profile and session slots,
      // sweep the server-scoped caches, wipe the vault, and fill the error
      // slot the sign-in screen renders (same shape as the M3
      // onAuthInvalidated handler). A biometric DENIAL never lands here —
      // authenticateWithBiometric answers false and the early-return arm
      // above leaves the session intact (M-MOBILE-33).
      set({
        user: null,
        isAuthenticated: false,
        isLoading: false,
        error: 'Authentication check failed. Please sign in again.',
      });
      resetServerScopedState();
      // Fire-and-forget by law: the keychain leg must not gate the boot path
      // it is tearing down, and the vault write-chain already orders this
      // wipe against any later issuance (same posture as the subscription).
      // eslint-disable-next-line no-void -- intentional fire-and-forget (vault chain serializes it)
      void secureStorage.clearTokens();
    }
  },

  refreshMe: async () => {
    try {
      const user = await authManager.getMe();
      set({ user });
    } catch {
      // Non-fatal: keep the cached user.
    }
  },

  setUser: (user) => set({ user }),
}));

// M3 — when the API client's refresh flow proves the session dead it wipes the
// vault and fires this. Drop the store to signed-out TOO: previously the token
// removal left `isAuthenticated` true, so the UI kept rendering authenticated
// screens while every request 401'd. This runs once per process (the client is
// a module singleton), so no unsubscribe is retained.
onAuthInvalidated(() => {
  useAuthStore.setState({
    user: null,
    isAuthenticated: false,
    isLoading: false,
    error: 'Your session expired. Please sign in again.',
  });
  // S-data-24 (finding phlix-mobile-data-016): the store drop above used to be
  // the rail's whole job. It now runs logout's full cross-subsystem teardown
  // too (shared runSignOutTeardown() body): a session proven dead by the
  // refresh flow must not leave the viewer "in the room" server-side, keep
  // notifications armed, or strand the lane verdicts and the account's
  // server-scoped caches. State drops FIRST (M3 law) so a throwing sweep leg
  // can never gate the honest signed-out view. The server-side revoke leg is
  // NOT part of this path: the client has already wiped the vault (it awaits
  // secureStorage.clearTokens() before firing this) and the session is proven
  // dead, so there is nothing left to revoke.
  runSignOutTeardown();
});

// Target-change session teardown (review mobile__exploiter M1): the moment
// the dial target's HOST changes — a typed login address (even if the login
// then FAILS), a re-entered scheme, anything — the previous host's
// credentials stop existing: the vault is wiped and the store drops to
// signed-out, so a stale A-token pair can never ride along to a new host B
// even in the window before the first request. The interceptor's per-origin
// pin check (api/client.ts) is the belt for calls that race this async
// wipe; this subscription is the suspenders that also clears the UI state.
// Identity is judged by the SHARED `hostOf` parser — the same anchor the
// vault pin and the direct SyncPlay lane use; no second host law exists.
// The `getState?.()` / `subscribe === 'function'` guards are for hermetic
// suites that mock the settings store: a mocked-out store must not make this
// module-level wiring throw (its law is pinned live in authTargetWipe).
function currentServerHost(): string {
  const state = useSettingsStore.getState?.() as { serverUrl?: unknown } | undefined;
  return hostOf(typeof state?.serverUrl === 'string' ? state.serverUrl : '');
}
let boundServerHost = currentServerHost();
if (typeof useSettingsStore.subscribe === 'function') {
  useSettingsStore.subscribe((state) => {
    const nextHost = hostOf(state.serverUrl);
    if (nextHost === boundServerHost) {
      return;
    }
    boundServerHost = nextHost;
    useAuthStore.setState({ user: null, isAuthenticated: false });
    // S-data-07 (finding phlix-mobile-data-003): a host change is also an
    // account/server swap — the old host's cached rows (favorites, history,
    // library, queued old-id writes) must drop in the same frame as the
    // credentials, exactly as the hub switch's M-MOBILE-18 sweep does. The
    // vault wipe below only clears tokens; without this sweep the caches
    // would render the OLD host's data as if it belonged to the new one.
    // Bare like hubStore's call: a throwing cascade must fail loud.
    resetServerScopedState();
    // Fire-and-forget by law: a zustand subscriber cannot await, and the
    // vault write-chain already orders this wipe against any later issuance.
    // eslint-disable-next-line no-void -- intentional fire-and-forget (vault chain serializes it)
    void secureStorage.clearTokens();
  });
}
