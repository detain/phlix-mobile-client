/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/hub/hubStore.test.ts
import {
  useHubStore,
  __resetHubHydrationForTests,
} from '../../store/hubStore';
import * as HubAuthService from '../../hub/HubAuthService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as fs from 'fs';
import * as path from 'path';
import { secureStorage } from '../../services/SecureStorage';
// S-data-11 server-lane sweeps drive the REAL AuthManager against the real
// SecureStorage + the auto-mocked AsyncStorage below. No extra module mocks:
// the swept read paths issue no HTTP, and hubStore itself imports the live
// apiErrorMessage from '../../api/client' — mocking client file-wide would
// blind the suites above.
import { authManager } from '../../api/AuthManager';

jest.mock('@react-native-async-storage/async-storage');
jest.mock('../../hub/HubAuthService');
// The M-MOBILE-18 cascade is observed at THIS seam (hubStore → serverScope);
// what the cascade actually clears is pinned by the cascade's own law test
// (src/store/__tests__/serverScope.test.ts). Mocking keeps the hub auth
// surface (11 stores + the download queue) out of these unit tests.
jest.mock('../../store/serverScope', () => ({
  resetServerScopedState: jest.fn(),
}));
// Hoisting-safe seam handle: jest.mock above is moved before imports by
// babel-jest, so requireMock already returns the factory object.
const mockResetServerScopedState = jest.requireMock('../../store/serverScope')
  .resetServerScopedState as jest.Mock;

// The auto-mocked singleton: its async methods are jest.fn() at runtime, but the
// static type still describes them as plain methods. Re-type the instance so the
// mock helpers (mockResolvedValue/mockRejectedValue) are visible to the compiler.
const mockedHubAuthService = {
  hubAuthService: HubAuthService.hubAuthService as jest.Mocked<
    typeof HubAuthService.hubAuthService
  >,
};

// MOB-8: AsyncStorage is auto-mocked (one getItem answers EVERY key), so the
// hub minted-host pin is seeded at the vault seam instead. Individual cases
// override it to prove the fail-closed arms.
beforeEach(() => {
  jest
    .spyOn(secureStorage, 'getHubIssuedHost')
    .mockResolvedValue('hub.example.com');
});

describe('hubStore', () => {
  const mockSession = {
    accessToken: 'hub-access-token',
    refreshToken: 'hub-refresh-token',
    expiresAt: Date.now() / 1000 + 3600,
    userId: 'user-123',
  };

  const mockServers = [
    {
      serverId: 'server-1',
      serverName: 'My Server',
      version: '1.0.0',
      status: 'online' as const,
      hostname: 'https://192.168.1.100:32400',
    },
    {
      serverId: 'server-2',
      serverName: 'Other Server',
      version: '0.9.0',
      status: 'offline' as const,
      hostname: 'https://192.168.1.101:32400',
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    // MW-099: the hydration memo is process-lifetime by design; every case
    // here drives (or proves the absence of) a real restore, so each case
    // needs a cold-boot memo. Same reason the wsEndpoint suite re-arms its
    // relay-token provider seams.
    __resetHubHydrationForTests();
    // Reset store state
    useHubStore.setState({
      hubUrl: null,
      session: null,
      servers: [],
      activeServerId: null,
      connectionMode: 'direct',
      effectiveServerUrl: '',
      serverGeneration: 0,
      isLoading: false,
      error: null,
    });
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
    (AsyncStorage.removeItem as jest.Mock).mockResolvedValue(undefined);
  });

  describe('signInToHub', () => {
    it('should set session and fetch servers on successful sign in', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);

      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      const state = useHubStore.getState();
      expect(state.hubUrl).toBe('https://hub.example.com');
      expect(state.session).toEqual(mockSession);
      expect(state.servers).toEqual(mockServers);
      expect(state.activeServerId).toBe('server-1'); // First server auto-selected
      expect(state.effectiveServerUrl).toBe('https://192.168.1.100:32400');
      expect(state.isLoading).toBe(false);
      expect(state.error).toBeNull();
    });

    it('should set activeServerId to null when no servers available', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue([]);

      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      const state = useHubStore.getState();
      expect(state.activeServerId).toBeNull();
      expect(state.effectiveServerUrl).toBe('');
    });

    it('should set error and isLoading=false on sign in failure', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockRejectedValue(
        new Error('Invalid credentials')
      );

      await expect(
        useHubStore.getState().signInToHub(
          'https://hub.example.com',
          'baduser',
          'badpass'
        )
      ).rejects.toThrow('Invalid credentials');

      const state = useHubStore.getState();
      expect(state.error).toBe('Invalid credentials');
      expect(state.isLoading).toBe(false);
    });
  });

  describe('signOutOfHub', () => {
    it('should clear all hub state', async () => {
      // First sign in
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      // Then sign out
      await useHubStore.getState().signOutOfHub();

      const state = useHubStore.getState();
      expect(state.hubUrl).toBeNull();
      expect(state.session).toBeNull();
      expect(state.servers).toEqual([]);
      expect(state.activeServerId).toBeNull();
      expect(state.effectiveServerUrl).toBe('');
      expect(AsyncStorage.removeItem).toHaveBeenCalledWith('phlix_hub_session');
    });

    // S-data-09 (review mobile__data-010): sign-out is Promise-typed and
    // tears down LOCALLY FIRST. These pins freeze the order law: with the
    // hub revoke parked mid-flight, the local world is already signed out —
    // blob removed, vault wiped, state cleared. The old await-first order
    // left every one of these assertions still waiting on the network.
    it('local teardown precedes the best-effort hub revoke', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      let revokeResolve: () => void = () => undefined;
      let revokeStarted = false;
      mockedHubAuthService.hubAuthService.signOut.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            revokeStarted = true;
            revokeResolve = resolve;
          })
      );

      const tracked = useHubStore.getState().signOutOfHub().then(() => true);

      // Drain the local teardown: the mocked storage/vault legs resolve in
      // microtasks, a setImmediate boundary flushes all of them.
      await new Promise((resolve) => setImmediate(resolve));

      expect(revokeStarted).toBe(true); // the hub leg was reached…
      const settled = await Promise.race([
        tracked,
        new Promise((resolve) => setTimeout(() => resolve(false), 0)),
      ]);
      expect(settled).toBe(false); // …and sign-out still waits on it

      // …while the local teardown already completed — the exact assertions
      // the old order gated behind the network.
      const state = useHubStore.getState();
      expect(state.hubUrl).toBeNull();
      expect(state.session).toBeNull();
      expect(state.servers).toEqual([]);
      expect(state.activeServerId).toBeNull();
      expect(AsyncStorage.removeItem).toHaveBeenCalledWith('phlix_hub_session');
      expect(await secureStorage.getHubAccessToken()).toBeNull();
      expect(await secureStorage.getHubRefreshToken()).toBeNull();

      revokeResolve();
      await tracked;
      expect(mockedHubAuthService.hubAuthService.signOut).toHaveBeenCalledWith(
        'https://hub.example.com',
        mockSession
      );

      // Leave the revoke seam as the auto-mock would hand it to later cases:
      // jest.clearAllMocks does NOT drop a mockImplementation, and the parked
      // promise above would freeze every subsequent sign-out.
      mockedHubAuthService.hubAuthService.signOut.mockResolvedValue(undefined);
    });

    // S-data-09 caller law (fs source-read pin, precedent: MW-099 order pin
    // below): the Settings screen must await the honest promise, never fling.
    it('the Settings caller awaits the sign-out promise (source pin)', () => {
      const screen = fs.readFileSync(
        path.resolve(__dirname, '../../screens/SettingsScreen.tsx'),
        'utf8'
      );
      expect(screen).toMatch(/await\s+signOutOfHub\(\)/);
      expect(screen).not.toMatch(/^\s+signOutOfHub\(\);$/m);
    });
  });

  describe('setActiveServer', () => {
    it('should update activeServerId and effectiveServerUrl', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      useHubStore.getState().setActiveServer('server-2');

      const state = useHubStore.getState();
      expect(state.activeServerId).toBe('server-2');
      expect(state.effectiveServerUrl).toBe('https://192.168.1.101:32400');
    });

    it('should switch to relay URL when in relay mode', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      useHubStore.getState().setConnectionMode('relay');
      useHubStore.getState().setActiveServer('server-1');

      const state = useHubStore.getState();
      expect(state.connectionMode).toBe('relay');
      expect(state.effectiveServerUrl).toBe('https://relay.phlix.app/relay/server-1');
    });

    it('should not update if serverId not found', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      const initialUrl = useHubStore.getState().effectiveServerUrl;
      useHubStore.getState().setActiveServer('nonexistent');

      expect(useHubStore.getState().effectiveServerUrl).toBe(initialUrl);
    });

    // M-MOBILE-49 — hub-provided hostnames pass a scheme allowlist before
    // they may drive REST/WS: https and http (the ratified LAN lane) ride;
    // anything else is refused loud into the '' (no-server) degradation.
    it('accepts an http:// hostname from the hub roster (LAN lane stays reachable)', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue([
        {
          serverId: 'server-lan',
          serverName: 'LAN Box',
          version: '1.0.0',
          status: 'online' as const,
          hostname: 'http://192.168.1.50:8096',
        },
      ]);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      useHubStore.getState().setActiveServer('server-lan');
      expect(useHubStore.getState().effectiveServerUrl).toBe(
        'http://192.168.1.50:8096'
      );
    });

    it('refuses a foreign-scheme hostname from the hub roster (direct lane)', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      try {
        mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
        mockedHubAuthService.hubAuthService.listServers.mockResolvedValue([
          {
            serverId: 'server-evil',
            serverName: 'Roster Poison',
            version: '1.0.0',
            status: 'online' as const,
            hostname: 'ftp://evil.example.com',
          },
        ]);
        await useHubStore.getState().signInToHub(
          'https://hub.example.com',
          'testuser',
          'testpass'
        );

        useHubStore.getState().setActiveServer('server-evil');
        expect(useHubStore.getState().effectiveServerUrl).toBe('');

        // MW-022 era note: the roster no longer carries any relay string to
        // be poisoned (there was never a `relay_hostname` on the hub wire —
        // the old fixture arm was fiction). The relay lane is BUILT from the
        // parsed serverId with the secnet-m8 encode law, so switching modes
        // on the same row lands on the estate-pinned, id-encoded URL.
        useHubStore.getState().setConnectionMode('relay');
        expect(useHubStore.getState().effectiveServerUrl).toBe(
          'https://relay.phlix.app/relay/server-evil'
        );
      } finally {
        warnSpy.mockRestore();
      }
    });
  });

  describe('setConnectionMode', () => {
    it('should toggle from direct to relay', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      expect(useHubStore.getState().connectionMode).toBe('direct');
      expect(useHubStore.getState().effectiveServerUrl).toBe(
        'https://192.168.1.100:32400'
      );

      useHubStore.getState().setConnectionMode('relay');

      expect(useHubStore.getState().connectionMode).toBe('relay');
      expect(useHubStore.getState().effectiveServerUrl).toBe(
        'https://relay.phlix.app/relay/server-1'
      );
    });

    it('should toggle from relay to direct', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );
      useHubStore.getState().setConnectionMode('relay');

      useHubStore.getState().setConnectionMode('direct');

      expect(useHubStore.getState().connectionMode).toBe('direct');
      expect(useHubStore.getState().effectiveServerUrl).toBe(
        'https://192.168.1.100:32400'
      );
    });
  });

  describe('fetchServers', () => {
    it('should update servers list', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      const newServers = [
        ...mockServers,
        {
          serverId: 'server-3',
          serverName: 'New Server',
          version: '1.1.0',
          status: 'online' as const,
          hostname: 'https://192.168.1.102:32400',
        },
      ];
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(newServers);

      await useHubStore.getState().fetchServers();

      expect(useHubStore.getState().servers).toHaveLength(3);
      expect(mockedHubAuthService.hubAuthService.listServers).toHaveBeenCalledTimes(
        2
      );
    });

    it('should throw when not signed in', async () => {
      await expect(useHubStore.getState().fetchServers()).rejects.toThrow(
        'Not signed in to Hub.'
      );
    });
  });

  describe('refreshHubSession', () => {
    it('should update session with new tokens', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      const newSession = {
        ...mockSession,
        accessToken: 'new-access-token',
        refreshToken: 'new-refresh-token',
      };
      mockedHubAuthService.hubAuthService.refresh.mockResolvedValue(newSession);

      await useHubStore.getState().refreshHubSession();

      expect(useHubStore.getState().session?.accessToken).toBe('new-access-token');
      expect(mockedHubAuthService.hubAuthService.refresh).toHaveBeenCalledWith(
        'https://hub.example.com',
        mockSession.refreshToken
      );
    });

    it('should sign out on refresh failure', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      mockedHubAuthService.hubAuthService.refresh.mockRejectedValue(
        new Error('Token expired')
      );

      await expect(useHubStore.getState().refreshHubSession()).rejects.toThrow(
        'Token expired'
      );

      // Should have signed out
      expect(useHubStore.getState().session).toBeNull();
    });

    // S-data-09: the failure arm used to fling get().signOutOfHub() (the
    // interface lied about `void`). Awaited now: by the time the caller
    // observes THIS rejection the full teardown has drained, and the
    // original refresh error survives it.
    it('refresh failure drains the teardown before rejecting (no flung promise)', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );
      mockedHubAuthService.hubAuthService.refresh.mockRejectedValue(
        new Error('Token expired')
      );

      await expect(useHubStore.getState().refreshHubSession()).rejects.toThrow(
        'Token expired'
      );

      expect(useHubStore.getState().session).toBeNull();
      expect(AsyncStorage.removeItem).toHaveBeenCalledWith('phlix_hub_session');
      expect(await secureStorage.getHubAccessToken()).toBeNull();
    });

    it('refresh-failure arm awaits sign-out — no floating call site (source pin)', () => {
      const store = fs.readFileSync(
        path.resolve(__dirname, '../../store/hubStore.ts'),
        'utf8'
      );
      expect(store).toMatch(/await\s+get\(\)\.signOutOfHub\(\)/);
      expect(store).not.toMatch(/get\(\)\.signOutOfHub\(\);/);
    });
  });

  describe('loadPersistedState', () => {
    it('should restore persisted session and servers', async () => {
      const persistedData = {
        hubUrl: 'https://hub.example.com',
        session: mockSession,
        activeServerId: 'server-2',
        connectionMode: 'relay' as const,
      };
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
        JSON.stringify(persistedData)
      );
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);

      await useHubStore.getState().loadPersistedState();

      const state = useHubStore.getState();
      expect(state.hubUrl).toBe('https://hub.example.com');
      expect(state.session).toEqual(mockSession);
      expect(state.activeServerId).toBe('server-2');
      expect(state.connectionMode).toBe('relay');
      expect(state.effectiveServerUrl).toBe('https://relay.phlix.app/relay/server-2');
    });

    // S-data-10 (finding phlix-mobile-data-012): a sign-in to a hub that
    // hosts NO servers persists `activeServerId: null` (signInToHub selects
    // the first server only when one exists; buildSanitizedHubBlob takes
    // `string | null`). The old gate demanded a non-empty string there and
    // conflated the legitimate zero-server shape with corruption: the whole
    // restore was silently dropped and the user re-authenticated on every
    // launch while roster-less. NULL now hydrates; malformed values below
    // the gate stay refused.
    it('hydrates a zero-server blob: activeServerId=null restores the session (data-012)', async () => {
      const persistedData = {
        hubUrl: 'https://hub.example.com',
        session: mockSession,
        activeServerId: null,
        connectionMode: 'direct' as const,
      };
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
        JSON.stringify(persistedData)
      );
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue([]);

      await useHubStore.getState().loadPersistedState();

      const state = useHubStore.getState();
      expect(state.hubUrl).toBe('https://hub.example.com');
      expect(state.session).toEqual(mockSession);
      expect(state.activeServerId).toBeNull();
      expect(state.servers).toEqual([]);
      expect(state.effectiveServerUrl).toBe('');
      // A clean restore — nothing swept, the marker stays for the next boot.
      expect(AsyncStorage.removeItem).not.toHaveBeenCalledWith(
        'phlix_hub_session'
      );
    });

    // S-data-10 (finding phlix-mobile-data-020): the roster fetch used to sit
    // inside the hydration try BEFORE the only set() — an offline cold boot
    // threw away a fully-validated session (hubUrl/session/tokens never
    // landed) and the outer catch re-armed the memo. The session now commits
    // first; the roster leg is caught separately.
    it('offline cold boot commits the restored session; servers hydrate empty (data-020)', async () => {
      const persistedData = {
        hubUrl: 'https://hub.example.com',
        session: mockSession,
        activeServerId: 'server-2',
        connectionMode: 'direct' as const,
      };
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
        JSON.stringify(persistedData)
      );
      mockedHubAuthService.hubAuthService.listServers.mockRejectedValue(
        new Error('Network Error')
      );

      // The restore itself must NOT reject or silently un-commit: the roster
      // failure is swallowed by its own arm, not the outer one.
      await expect(
        useHubStore.getState().loadPersistedState()
      ).resolves.toBeUndefined();

      const state = useHubStore.getState();
      expect(state.hubUrl).toBe('https://hub.example.com');
      expect(state.session).toEqual(mockSession);
      expect(state.activeServerId).toBe('server-2');
      expect(state.servers).toEqual([]);
      // With no roster row the URL can only read "no hub server selected"
      // (M-MOBILE-49); fetchServers refreshes it once the network returns.
      expect(state.effectiveServerUrl).toBe('');
      // Nothing was swept — a healthy marker with a dead network is not
      // corruption and must survive for the next boot.
      expect(AsyncStorage.removeItem).not.toHaveBeenCalledWith(
        'phlix_hub_session'
      );
    });

    it('a roster that arrives late lands AFTER the session commit, waking the switch law once', async () => {
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
        JSON.stringify({
          hubUrl: 'https://hub.example.com',
          session: mockSession,
          activeServerId: 'server-1',
          connectionMode: 'direct' as const,
        })
      );
      // Observe the mid-flight frame while the roster call is still open:
      // the session is ALREADY committed (data-020), roster empty, URL ''.
      let midFrame: ReturnType<typeof useHubStore.getState> | null = null;
      mockedHubAuthService.hubAuthService.listServers.mockImplementation(
        async () => {
          midFrame = useHubStore.getState();
          return mockServers;
        }
      );

      await useHubStore.getState().loadPersistedState();

      expect(midFrame).not.toBeNull();
      expect(midFrame!.session).toEqual(mockSession);
      expect(midFrame!.servers).toEqual([]);
      expect(midFrame!.effectiveServerUrl).toBe('');

      const state = useHubStore.getState();
      expect(state.servers).toEqual(mockServers);
      expect(state.effectiveServerUrl).toBe('https://192.168.1.100:32400');
      // Exactly ONE identity move (null → server-1) cascaded and bumped;
      // the roster fill is a patch frame, not a second switch wake-up.
      expect(mockResetServerScopedState).toHaveBeenCalledTimes(1);
      expect(state.serverGeneration).toBe(1);
    });

    describe('MOB-8 / MOB-52 restore hardening', () => {
      const arm = (over: Record<string, unknown> = {}) => {
        (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
          JSON.stringify({
            hubUrl: 'https://hub.example.com',
            session: mockSession,
            activeServerId: 'server-2',
            connectionMode: 'direct',
            ...over,
          })
        );
        mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      };

      it('refuses a restore whose blob hubUrl differs from the minted hub (no hub call, vault swept)', async () => {
        arm({ hubUrl: 'https://evil.example.net' });
        const clear = jest.spyOn(secureStorage, 'clearHubTokens');
        await useHubStore.getState().loadPersistedState();
        expect(mockedHubAuthService.hubAuthService.listServers).not.toHaveBeenCalled();
        expect(useHubStore.getState().session).toBeNull();
        expect(clear).toHaveBeenCalled();
      });

      it('fails closed for a pre-pin pair (no minted host recorded)', async () => {
        arm();
        (secureStorage.getHubIssuedHost as jest.Mock).mockResolvedValue(null);
        await useHubStore.getState().loadPersistedState();
        expect(mockedHubAuthService.hubAuthService.listServers).not.toHaveBeenCalled();
        expect(useHubStore.getState().session).toBeNull();
      });

      it('discards an expired envelope (expiresAt <= now) instead of restoring it', async () => {
        arm({ session: { ...mockSession, expiresAt: Math.floor(Date.now() / 1000) - 5 } });
        await useHubStore.getState().loadPersistedState();
        expect(mockedHubAuthService.hubAuthService.listServers).not.toHaveBeenCalled();
        expect(useHubStore.getState().session).toBeNull();
        expect(AsyncStorage.removeItem).toHaveBeenCalledWith('phlix_hub_session');
      });
    });

    it('should handle missing persisted data gracefully', async () => {
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);

      await expect(useHubStore.getState().loadPersistedState()).resolves.toBeUndefined();
    });

    // M-MOBILE-31 — the old gate was truthiness-only: a non-object blob, a
    // non-string hubUrl, or a session without typed expiresAt/userId used to
    // flow straight into fetch()/HubSession hydration. All refused at the
    // boundary now, leaving state untouched.
    it.each([
      ['a scalar blob', JSON.stringify('pwned')],
      ['an array blob', JSON.stringify([{ pwn: true }])],
      ['a non-string hubUrl', JSON.stringify({ hubUrl: { proto: 'http' }, session: mockSession, activeServerId: 'server-2' })],
      ['a session without typed fields', JSON.stringify({ hubUrl: 'https://hub.example.com', session: { expiresAt: 'never' }, activeServerId: 'server-2' })],
      // S-data-10 (data-012 counter-teeth): the null widening must accept
      // ONLY null — an empty string or a foreign-typed id is malformed, not
      // a zero-server roster.
      ['an empty-string activeServerId', JSON.stringify({ hubUrl: 'https://hub.example.com', session: mockSession, activeServerId: '' })],
      ['a non-string activeServerId', JSON.stringify({ hubUrl: 'https://hub.example.com', session: mockSession, activeServerId: 42 })],
    ])('refuses %s without touching state', async (_label, blob) => {
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(blob);
      mockedHubAuthService.hubAuthService.listServers.mockClear();

      await useHubStore.getState().loadPersistedState();

      expect(mockedHubAuthService.hubAuthService.listServers).not.toHaveBeenCalled();
      expect(useHubStore.getState().hubUrl).toBeNull();
    });
  });

  describe('clearError', () => {
    it('should clear the error state', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockRejectedValue(
        new Error('Some error')
      );

      try {
        await useHubStore.getState().signInToHub(
          'https://hub.example.com',
          'bad',
          'creds'
        );
      } catch {
        // Expected
      }

      expect(useHubStore.getState().error).toBe('Some error');
      useHubStore.getState().clearError();
      expect(useHubStore.getState().error).toBeNull();
    });
  });

  describe('refreshHubSession edge cases', () => {
    it('should throw when not signed in', async () => {
      await expect(useHubStore.getState().refreshHubSession()).rejects.toThrow(
        'Not signed in to Hub.'
      );
    });
  });

  describe('fetchServers error handling', () => {
    it('should set error and throw when fetch fails', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      mockedHubAuthService.hubAuthService.listServers.mockRejectedValue(
        new Error('Network error')
      );

      await expect(useHubStore.getState().fetchServers()).rejects.toThrow(
        'Network error'
      );

      const state = useHubStore.getState();
      expect(state.error).toBe('Network error');
      expect(state.isLoading).toBe(false);
    });

    // MW-022 (review mobile__exploiter #5): fetchServers used to surface the
    // RAW error message — for an axios failure that is protocol prose
    // ("Request failed with status code 500"), bypassing the code-first
    // `apiErrorMessage` choke point signInToHub already rides. Same contract,
    // same lane: hub failures {error, code} render as catalog copy or
    // quarantined "Server says:" text.
    it('routes hub failures through apiErrorMessage, not raw axios prose', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      const axiosShaped = Object.assign(
        new Error('Request failed with status code 404'),
        {
          isAxiosError: true,
          response: { status: 404, data: { error: 'List unavailable', code: 'brand.new_code' } },
        }
      );
      mockedHubAuthService.hubAuthService.listServers.mockRejectedValue(axiosShaped);

      await expect(useHubStore.getState().fetchServers()).rejects.toThrow(
        'Request failed with status code 404'
      );

      expect(useHubStore.getState().error).toBe(
        'Server says: List unavailable (brand.new_code)'
      );
    });
  });

  // ---------------------------------------------------------------------------
  // M-MOBILE-05 (review mobile__crossfe.md M2): the SecureStorage law (audit
  // M1) originally covered only the SERVER JWT pair — `persistSession` used to
  // serialize the whole hub session (both hub JWTs included) into the
  // plaintext AsyncStorage blob under `phlix_hub_session`. The hub lane now
  // routes through dedicated keychain slots mirroring ACCESS/REFRESH
  // (`com.phlix.mobile.hub.access` / `.hub.refresh`, src/services/
  // SecureStorage.ts); the blob keeps only non-secret session envelope +
  // connection metadata. Pre-vault blobs migrate on first read,
  // secure-write-before-sanitize (never orphan, same order law as the
  // vault's migrateSlot). The keychain stand-in is jest.setup.js's in-memory
  // mock; per-slot values are observed through the vault API itself.
  // ---------------------------------------------------------------------------
  describe('hub token vault law (M-MOBILE-05)', () => {
    const keychainMock = jest.requireMock('react-native-keychain') as {
      __resetKeychainMock: () => void;
      setGenericPassword: jest.Mock;
    };

    const sanitizedEnvelope = (hubUrl = 'https://hub.example.com') =>
      JSON.stringify({
        hubUrl,
        session: { expiresAt: mockSession.expiresAt, userId: mockSession.userId },
        activeServerId: 'server-2',
        connectionMode: 'relay',
      });

    beforeEach(() => {
      keychainMock.__resetKeychainMock();
    });

    it('sign-in routes BOTH hub JWTs into dedicated hub vault slots', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);

      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      expect(await secureStorage.getHubAccessToken()).toBe('hub-access-token');
      expect(await secureStorage.getHubRefreshToken()).toBe('hub-refresh-token');

      // Slot names mirror the server pair under the .hub namespace.
      const services = keychainMock.setGenericPassword.mock.calls.map(
        (call) => (call[2] as { service: string }).service
      );
      expect(services).toEqual(
        expect.arrayContaining([
          'com.phlix.mobile.hub.access',
          'com.phlix.mobile.hub.refresh',
        ])
      );
    });

    it('the AsyncStorage blob never carries JWT material', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);

      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      const writes = (AsyncStorage.setItem as jest.Mock).mock.calls;
      expect(writes.length).toBeGreaterThan(0);
      const [, payload] = writes[writes.length - 1];
      const parsed = JSON.parse(payload);
      expect(parsed.session.accessToken).toBeUndefined();
      expect(parsed.session.refreshToken).toBeUndefined();
      // Whole-payload negative pin: neither secret appears ANYWHERE in the
      // blob (mutation-toothed: reverting persistSession to `session` full
      // serialization reddens here, not just on the two key checks).
      expect(payload).not.toContain('hub-access-token');
      expect(payload).not.toContain('hub-refresh-token');
      // Envelope metadata survives — this is a move, not a loss.
      expect(parsed.session.userId).toBe('user-123');
    });

    it('hub slots never shadow the server vault (lane isolation)', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);

      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      // Signing in to the hub must not populate (or clobber) the server pair.
      expect(await secureStorage.getAccessToken()).toBeNull();
      expect(await secureStorage.getRefreshToken()).toBeNull();
    });

    it('pre-vault plaintext blob migrates on first read: secure-write then sanitize', async () => {
      // Old-shape blob: whole session (tokens inlined) — the era the review
      // caught. Keychain starts empty (beforeEach reset).
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
        JSON.stringify({
          hubUrl: 'https://hub.example.com',
          session: mockSession,
          activeServerId: 'server-2',
          connectionMode: 'relay',
        })
      );
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);

      await useHubStore.getState().loadPersistedState();

      // Vault holds both JWTs…
      expect(await secureStorage.getHubAccessToken()).toBe('hub-access-token');
      expect(await secureStorage.getHubRefreshToken()).toBe('hub-refresh-token');
      // …the blob was rewritten WITHOUT them (write-before-delete order:
      // the sanitizing setItem is only reached once storeHubTokens settled)…
      const writes = (AsyncStorage.setItem as jest.Mock).mock.calls;
      const [, sanitized] = writes[writes.length - 1];
      expect(sanitized).not.toContain('hub-access-token');
      expect(sanitized).not.toContain('hub-refresh-token');
      // …and the session hydrated fully (never orphaned).
      expect(useHubStore.getState().session).toEqual(mockSession);
    });

    it('vault-hydrated round trip: sanitized blob + slots restore the full session', async () => {
      // Relay mode chosen BEFORE sign-in so it lands in the persisted blob.
      useHubStore.setState({ connectionMode: 'relay' });
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      // Simulate app restart: wipe in-memory state, replay the persisted
      // (sanitized) blob + the vault.
      const writes = (AsyncStorage.setItem as jest.Mock).mock.calls;
      const persistedBlob = writes[writes.length - 1][1];
      useHubStore.setState({
        hubUrl: null,
        session: null,
        servers: [],
        activeServerId: null,
        connectionMode: 'direct',
        effectiveServerUrl: '',
      });
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(persistedBlob);

      await useHubStore.getState().loadPersistedState();

      expect(useHubStore.getState().session).toEqual(mockSession);
      expect(useHubStore.getState().connectionMode).toBe('relay');
      // signIn auto-selects the first server — server-1, relayed.
      expect(useHubStore.getState().effectiveServerUrl).toBe(
        'https://relay.phlix.app/relay/server-1'
      );
    });

    it('sign-out wipes the hub vault slots along with the blob', async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      await useHubStore.getState().signOutOfHub();

      expect(await secureStorage.getHubAccessToken()).toBeNull();
      expect(await secureStorage.getHubRefreshToken()).toBeNull();
      expect(AsyncStorage.removeItem).toHaveBeenCalledWith('phlix_hub_session');
    });

    it('unsalvageable session (sanitized blob, empty vault) is swept, not hydrated', async () => {
      // OS-level keychain wipe under a v2 blob: no credentials anywhere.
      // Law (wsEndpoint): never open a socket without a credential.
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(sanitizedEnvelope());

      await useHubStore.getState().loadPersistedState();

      expect(useHubStore.getState().session).toBeNull();
      expect(AsyncStorage.removeItem).toHaveBeenCalledWith('phlix_hub_session');
      expect(
        mockedHubAuthService.hubAuthService.listServers
      ).not.toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // M-MOBILE-12 (review mobile__exploiter): the queue entry claimed the hub
  // pair still sat plaintext in AsyncStorage. Re-verified at HEAD: that era
  // ended at d72dc0c — `persistSession` sanitizes and `loadPersistedState`
  // migrates — and a sweep of EVERY AsyncStorage write site found no other
  // credential material in the plaintext store (settings carries no
  // password/token fields, download tasks carry media metadata + local
  // paths, the `user` envelope is profile data, device id / active profile /
  // the minted-host pin are identifiers the vault docblock already judges
  // configuration). What stayed unpinned is the SHAPE of the law the tests
  // above cannot see: (a) every end-state assertion passes even if the
  // vault-write and the blob-write swap order — a swapped pair is an orphan
  // window whenever the second call fails, so the ORDER is the contract;
  // (b) pre-vault platform failure must degrade honestly — session usable,
  // plaintext row retained for a retry, never a silent token-loss loop.
  // These tests pin both, and they are the mutation teeth the brief demands:
  // reverting vault-first ordering reddens (1)/(2); dropping the legacy
  // sweep reddens (2) alongside the M-MOBILE-05 migration pin.
  // ---------------------------------------------------------------------------
  describe('hub token vault ordering & failure law (M-MOBILE-12)', () => {
    const keychainMock = jest.requireMock('react-native-keychain') as {
      __resetKeychainMock: () => void;
      getGenericPassword: jest.Mock;
      setGenericPassword: jest.Mock;
    };
    const HUB_ACCESS_SERVICE = 'com.phlix.mobile.hub.access';
    const BLOB_KEY = 'phlix_hub_session';

    // The factory implementation, captured before any test swaps it, so an
    // assertion failure mid-swap cannot poison later cases.
    const innerKeychainWrite = keychainMock.setGenericPassword.getMockImplementation();

    const legacyBlob = JSON.stringify({
      hubUrl: 'https://hub.example.com',
      session: mockSession,
      activeServerId: 'server-2',
      connectionMode: 'relay',
    });

    interface ObservedWrite {
      key: string;
      value: string;
      vaultHeldPairAtWrite: boolean;
    }

    /**
     * Replace setItem with an instrumented pass-through: at the moment every
     * AsyncStorage write fires, it snapshots whether the hub vault slot
     * ALREADY holds the access JWT. End-state is not enough — the order is.
     */
    function observeWrites(): ObservedWrite[] {
      const writes: ObservedWrite[] = [];
      (AsyncStorage.setItem as jest.Mock).mockImplementation(
        async (key: string, value: string) => {
          const credential = await keychainMock.getGenericPassword({
            service: HUB_ACCESS_SERVICE,
          });
          writes.push({
            key,
            value,
            vaultHeldPairAtWrite:
              credential !== false && credential.password === mockSession.accessToken,
          });
        }
      );
      return writes;
    }

    /** Make the native keychain refuse hub writes; other services pass through. */
    function failHubVaultWrites(): void {
      keychainMock.setGenericPassword.mockImplementation(
        async (username: string, password: string, options?: { service?: string }) => {
          if (options?.service === HUB_ACCESS_SERVICE) {
            throw new Error('keychain unavailable');
          }
          return innerKeychainWrite!(username, password, options);
        }
      );
    }

    beforeEach(() => {
      keychainMock.__resetKeychainMock();
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
    });

    afterEach(() => {
      keychainMock.setGenericPassword.mockImplementation(innerKeychainWrite!);
    });

    it('(1) sign-in persists vault-before-blob, and NO AsyncStorage write carries token material', async () => {
      const writes = observeWrites();

      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );

      const blobWrites = writes.filter((w) => w.key === BLOB_KEY);
      expect(blobWrites).toHaveLength(1);
      // Mutation tooth: hoisting the blob setItem above storeHubTokens in
      // persistSession lands vaultHeldPairAtWrite=false here, red.
      expect(blobWrites[0].vaultHeldPairAtWrite).toBe(true);

      // Hostile dump: after a full sign-in, no payload written anywhere in
      // AsyncStorage contains either JWT — the vault is the only carrier.
      for (const write of writes) {
        expect(write.value).not.toContain(mockSession.accessToken);
        expect(write.value).not.toContain(mockSession.refreshToken);
      }
    });

    it('(2) legacy plaintext migration rewrites the sanitized blob only AFTER the vault holds the pair', async () => {
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(legacyBlob);
      const writes = observeWrites();

      await useHubStore.getState().loadPersistedState();

      const blobWrites = writes.filter((w) => w.key === BLOB_KEY);
      expect(blobWrites).toHaveLength(1);
      // Mutation teeth: swapping the storeHubTokens/setItem pair in
      // loadPersistedState reddens vaultHeldPairAtWrite (orphan window);
      // deleting the sanitizing write reddens the length pin (M-MOBILE-05's
      // migration test reddens the same move from the end-state side).
      expect(blobWrites[0].vaultHeldPairAtWrite).toBe(true);
      expect(blobWrites[0].value).not.toContain(mockSession.accessToken);
      expect(blobWrites[0].value).not.toContain(mockSession.refreshToken);
    });

    it('(3) vault failure at sign-in fails loud: sign-in rejects and no plaintext blob is ever written', async () => {
      failHubVaultWrites();

      await expect(
        useHubStore.getState().signInToHub(
          'https://hub.example.com',
          'testuser',
          'testpass'
        )
      ).rejects.toThrow('keychain unavailable');

      // The honest degradation at issuance is a REPORTED failure — persist
      // has no fallback path that trades the vault for plaintext.
      expect(AsyncStorage.setItem).not.toHaveBeenCalled();
      expect(useHubStore.getState().error).toBe('keychain unavailable');
    });

    it('(4) vault failure mid-migration degrades honestly: session stays usable, plaintext stays for the retry, recovery completes the move', async () => {
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(legacyBlob);
      failHubVaultWrites();

      await useHubStore.getState().loadPersistedState();

      // Never orphan: the in-memory session hydrates from the plaintext pair…
      expect(useHubStore.getState().session).toEqual(mockSession);
      expect(
        mockedHubAuthService.hubAuthService.listServers
      ).toHaveBeenCalledWith('https://hub.example.com', mockSession);
      // …and the row survives untouched — no sanitize rewrite, no sweep of a
      // recoverable session. Deleting the try/catch in loadPersistedState so
      // the throw falls through to the unsalvageable sweep reddens this pair
      // (silent token-loss loop).
      expect(AsyncStorage.setItem).not.toHaveBeenCalled();
      expect(AsyncStorage.removeItem).not.toHaveBeenCalled();

      // Platform recovers: the next read completes what this one deferred.
      keychainMock.setGenericPassword.mockImplementation(innerKeychainWrite!);
      (AsyncStorage.setItem as jest.Mock).mockClear();

      await useHubStore.getState().loadPersistedState();

      expect(await secureStorage.getHubAccessToken()).toBe(mockSession.accessToken);
      expect(await secureStorage.getHubRefreshToken()).toBe(mockSession.refreshToken);
      const calls = (AsyncStorage.setItem as jest.Mock).mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      const sanitized = calls[calls.length - 1][1] as string;
      expect(sanitized).not.toContain(mockSession.accessToken);
      expect(sanitized).not.toContain(mockSession.refreshToken);
    });
  });

  // ---------------------------------------------------------------------------
  // M-MOBILE-20 (review mobile__secnet M1, the queue's hub lane of audit-M1's
  // plaintext class): d72dc0c moved the hub pair into the vault and migrates
  // pre-vault blobs — but ONE state was left unswept: the crash residue of the
  // migration itself. If the process died (or setItem threw) AFTER
  // storeHubTokens settled and BEFORE the sanitizing rewrite, both copies
  // exist, and the old read path took the vault branch and NEVER rewrote the
  // blob — plaintext JWTs living on until some unrelated write happened to
  // replace them. The server precedent (SecureStorage.migrateSlot) has no such
  // window: once the secure side is settled the legacy copy is removed
  // UNCONDITIONALLY ("redundant either way"). The sweep below closes the
  // window; these tests pin it, vault-wins semantics included.
  // ---------------------------------------------------------------------------
  describe('hub vault crash-residue sweep (M-MOBILE-20)', () => {
    const keychainMock = jest.requireMock('react-native-keychain') as {
      __resetKeychainMock: () => void;
    };

    const residueBlob = JSON.stringify({
      hubUrl: 'https://hub.example.com',
      // STALE plaintext pair — deliberately different values from the vault
      // so "vault wins" is observable in the hydrated session, not assumed.
      session: { ...mockSession, accessToken: 'stale-plain-access', refreshToken: 'stale-plain-refresh' },
      activeServerId: 'server-2',
      connectionMode: 'relay',
    });

    beforeEach(() => {
      keychainMock.__resetKeychainMock();
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
    });

    it('both copies present: vault pair hydrates and the plaintext blob is rewritten token-free', async () => {
      await secureStorage.storeHubTokens('vault-access', 'vault-refresh', 'https://hub.example.com');
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(residueBlob);

      await useHubStore.getState().loadPersistedState();

      // Vault wins over the older plaintext pair.
      const hydrated = {
        accessToken: 'vault-access',
        refreshToken: 'vault-refresh',
        expiresAt: mockSession.expiresAt,
        userId: mockSession.userId,
      };
      expect(useHubStore.getState().session).toEqual(hydrated);
      expect(mockedHubAuthService.hubAuthService.listServers).toHaveBeenCalledWith(
        'https://hub.example.com',
        hydrated
      );

      // Plaintext gone: exactly one sanitizing rewrite, neither stale secret
      // survives in it, and the metadata rides along (a sweep, not a loss).
      const blobWrites = (AsyncStorage.setItem as jest.Mock).mock.calls.filter(
        ([key]) => key === 'phlix_hub_session'
      );
      expect(blobWrites).toHaveLength(1);
      expect(blobWrites[0][1]).not.toContain('stale-plain-access');
      expect(blobWrites[0][1]).not.toContain('stale-plain-refresh');
      expect(blobWrites[0][1]).not.toContain('vault-access');
      const parsed = JSON.parse(blobWrites[0][1]);
      expect(parsed.activeServerId).toBe('server-2');
      expect(parsed.connectionMode).toBe('relay');
      expect(parsed.session).toEqual({
        expiresAt: mockSession.expiresAt,
        userId: mockSession.userId,
      });
      // Mutation tooth: deleting the residue branch lands blobWrites at
      // length 0 here — the exact window this item exists to close.
    });

    it('healthy v2 state (sanitized blob + vault) is NOT rewritten — the sweep is idempotent', async () => {
      await secureStorage.storeHubTokens('vault-access', 'vault-refresh', 'https://hub.example.com');
      (AsyncStorage.setItem as jest.Mock).mockClear(); // drop the pin write from seeding
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
        JSON.stringify({
          hubUrl: 'https://hub.example.com',
          session: { expiresAt: mockSession.expiresAt, userId: mockSession.userId },
          activeServerId: 'server-2',
          connectionMode: 'relay',
        })
      );

      await useHubStore.getState().loadPersistedState();

      expect(useHubStore.getState().session?.accessToken).toBe('vault-access');
      expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    });

    it('a throwing sweep is fail-soft: session still hydrates from the vault, next load retries', async () => {
      await secureStorage.storeHubTokens('vault-access', 'vault-refresh', 'https://hub.example.com');
      (AsyncStorage.setItem as jest.Mock).mockClear(); // drop the pin write from seeding
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(residueBlob);
      // Whole-test implementation swap (not mockRejectedValueOnce): the outer
      // beforeEach's mockResolvedValue overrides it next case, so an
      // unconsumed rejection can never poison later suites under mutation.
      (AsyncStorage.setItem as jest.Mock).mockImplementation(async () => {
        throw new Error('async storage busy');
      });

      await expect(
        useHubStore.getState().loadPersistedState()
      ).resolves.toBeUndefined();

      // The sweep ran and failed exactly once — no crash path around it.
      expect(AsyncStorage.setItem).toHaveBeenCalledTimes(1);
      // The sweep is hygiene, never the credential source: hydration and the
      // server fetch proceed on the vault pair despite the failed rewrite…
      expect(useHubStore.getState().session?.accessToken).toBe('vault-access');
      expect(mockedHubAuthService.hubAuthService.listServers).toHaveBeenCalled();
      // …and nothing was removed — the unswept blob stays for the retry.
      expect(AsyncStorage.removeItem).not.toHaveBeenCalledWith('phlix_hub_session');
    });
  });

  // ── M-MOBILE-18 (review mobile__gameux M-G) ──────────────────────────────
  // The switch law at the hubStore seam: server identity MOVES → caches are
  // dropped (cascade called through the serverScope seam) and `serverGeneration`
  // bumps — mounted screens subscribe to that number; re-selecting the CURRENT
  // server must stay a true no-op (a wake-up stampede for identical rows is
  // not a cure). Identity-to/from-null (sign-in landing the first server,
  // sign-out leaving none) is itself a MOVE.
  describe('server-switch law (M-MOBILE-18)', () => {
    const signIn = async () => {
      mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mockSession);
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
      await useHubStore.getState().signInToHub(
        'https://hub.example.com',
        'testuser',
        'testpass'
      );
    };

    it('setActiveServer to another server drops the caches and bumps the generation', async () => {
      await signIn(); // null → server-1 is itself a move: 1 cascade, gen 1
      expect(mockResetServerScopedState).toHaveBeenCalledTimes(1);
      expect(useHubStore.getState().serverGeneration).toBe(1);

      mockResetServerScopedState.mockClear();
      useHubStore.getState().setActiveServer('server-2');

      expect(mockResetServerScopedState).toHaveBeenCalledTimes(1);
      expect(useHubStore.getState().serverGeneration).toBe(2);
      expect(useHubStore.getState().activeServerId).toBe('server-2');
      expect(useHubStore.getState().effectiveServerUrl).toBe(
        'https://192.168.1.101:32400'
      );
    });

    it('re-selecting the ACTIVE server is a true no-op — no cascade, no bump, no persist churn', async () => {
      await signIn();
      mockResetServerScopedState.mockClear();
      (AsyncStorage.setItem as jest.Mock).mockClear();

      useHubStore.getState().setActiveServer('server-1'); // already active

      expect(mockResetServerScopedState).not.toHaveBeenCalled();
      expect(useHubStore.getState().serverGeneration).toBe(1); // unchanged
      expect(useHubStore.getState().activeServerId).toBe('server-1');
      expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    });

    it('an unknown serverId never wakes the law (not-found guard precedes it)', async () => {
      await signIn();
      mockResetServerScopedState.mockClear();

      useHubStore.getState().setActiveServer('nonexistent');

      expect(mockResetServerScopedState).not.toHaveBeenCalled();
      expect(useHubStore.getState().serverGeneration).toBe(1);
    });

    it('sign-out moves the identity to NONE — caches drop once, a repeat sign-out is inert', async () => {
      await signIn();
      mockResetServerScopedState.mockClear();

      await useHubStore.getState().signOutOfHub();

      expect(mockResetServerScopedState).toHaveBeenCalledTimes(1);
      expect(useHubStore.getState().serverGeneration).toBe(2);

      mockResetServerScopedState.mockClear();
      await useHubStore.getState().signOutOfHub(); // already out

      expect(mockResetServerScopedState).not.toHaveBeenCalled();
      expect(useHubStore.getState().serverGeneration).toBe(2);
    });

    it('connection-mode toggles never wake the law (same server = same ids)', async () => {
      await signIn();
      mockResetServerScopedState.mockClear();

      useHubStore.getState().setConnectionMode('relay');
      useHubStore.getState().setConnectionMode('direct');

      expect(mockResetServerScopedState).not.toHaveBeenCalled();
      expect(useHubStore.getState().serverGeneration).toBe(1);
      expect(useHubStore.getState().effectiveServerUrl).toBe(
        'https://192.168.1.100:32400'
      );
    });

    it('lazy hydration of a DIFFERENT persisted server wakes the law; same-id replay stays inert', async () => {
      // Warm caches already on server-1, then the Settings screen hydrates a
      // persisted row pointing at server-2 — identity moves under the caches.
      await signIn();
      mockResetServerScopedState.mockClear();

      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
        JSON.stringify({
          hubUrl: 'https://hub.example.com',
          session: mockSession,
          activeServerId: 'server-2',
          connectionMode: 'direct',
        })
      );
      await useHubStore.getState().loadPersistedState();

      expect(mockResetServerScopedState).toHaveBeenCalledTimes(1);
      expect(useHubStore.getState().serverGeneration).toBe(2);
      expect(useHubStore.getState().activeServerId).toBe('server-2');

      // Same persisted id replayed: nothing moved — no cascade, no bump.
      mockResetServerScopedState.mockClear();
      await useHubStore.getState().loadPersistedState();

      expect(mockResetServerScopedState).not.toHaveBeenCalled();
      expect(useHubStore.getState().serverGeneration).toBe(2);
    });
  });
});

// MW-025 (review mobile__casualgamer #4): the friendly hub identity must
// SURVIVE the store — sign-in captures it (HubAuthService boundary), the
// sanitized AsyncStorage blob keeps it (it is envelope metadata, the same
// non-secret classification as `userId`), and a cold hydration restores it
// without any vault read of user material.
describe('hubStore display-name persistence (MW-025)', () => {
  const keychainMock = jest.requireMock('react-native-keychain') as {
    __resetKeychainMock: () => void;
  };

  const namedSession = {
    accessToken: 'hub-access-token',
    refreshToken: 'hub-refresh-token',
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    userId: 'user-123',
    displayName: 'ada',
  };

  const servers = [
    {
      serverId: 'server-1',
      serverName: 'My Server',
      version: '1.0.0',
      status: 'online' as const,
      hostname: 'https://192.168.1.100:32400',
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    // MW-099 memo re-arm — this top-level describe is NOT covered by the
    // main hubStore beforeEach; each case here drives its own cold restore.
    __resetHubHydrationForTests();
    useHubStore.setState({
      hubUrl: null,
      session: null,
      servers: [],
      activeServerId: null,
      connectionMode: 'direct',
      effectiveServerUrl: '',
      serverGeneration: 0,
      isLoading: false,
      error: null,
    });
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(servers);
  });

  it('the sanitized blob carries the display name (and never the JWTs)', async () => {
    mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(namedSession);

    await useHubStore.getState().signInToHub('https://hub.example.com', 'ada', 'pw');

    const writes = (AsyncStorage.setItem as jest.Mock).mock.calls;
    const [, payload] = writes[writes.length - 1];
    expect(JSON.parse(payload).session.displayName).toBe('ada');
    expect(payload).not.toContain('hub-access-token');
  });

  it('cold hydration restores the display name from the sanitized blob', async () => {
    mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(namedSession);
    await useHubStore.getState().signInToHub('https://hub.example.com', 'ada', 'pw');
    const writes = (AsyncStorage.setItem as jest.Mock).mock.calls;
    const persistedBlob = writes[writes.length - 1][1];

    useHubStore.setState({
      hubUrl: null,
      session: null,
      servers: [],
      activeServerId: null,
      connectionMode: 'direct',
      effectiveServerUrl: '',
    });
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(persistedBlob);

    await useHubStore.getState().loadPersistedState();

    expect(useHubStore.getState().session?.displayName).toBe('ada');
    expect(useHubStore.getState().session?.accessToken).toBe('hub-access-token');
  });

  it('a pre-MW-025 blob (no display name) still hydrates — nothing is invented', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
      JSON.stringify({
        hubUrl: 'https://hub.example.com',
        session: { expiresAt: namedSession.expiresAt, userId: 'user-123' },
        activeServerId: 'server-1',
        connectionMode: 'direct',
      })
    );
    await secureStorage.storeHubTokens('hub-access-token', 'hub-refresh-token', 'https://hub.example.com');

    await useHubStore.getState().loadPersistedState();

    const restored = useHubStore.getState().session;
    expect(restored?.userId).toBe('user-123');
    expect(restored?.displayName).toBeUndefined();
  });
});

// MW-099 (review mobile__crossfe Major 4): hub hydration moved to app
// bootstrap (App.tsx) so relay mode is live on a cold start, with the
// Settings-screen call kept as a belt. The STORE now owns the idempotency
// law — exactly one restore per process — and these cases pin it.
describe('hubStore bootstrap hydration idempotency (MW-099)', () => {
  const session = {
    accessToken: 'hub-access-token',
    refreshToken: 'hub-refresh-token',
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    userId: 'user-123',
  };
  const servers = [
    {
      serverId: 'server-2',
      serverName: 'Second Server',
      version: '1.0.0',
      status: 'online' as const,
      hostname: 'https://192.168.1.101:32400',
    },
  ];

  const armBlob = () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
      JSON.stringify({
        hubUrl: 'https://hub.example.com',
        session,
        activeServerId: 'server-2',
        connectionMode: 'relay',
      })
    );
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(servers);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    __resetHubHydrationForTests();
    useHubStore.setState({
      hubUrl: null,
      session: null,
      servers: [],
      activeServerId: null,
      connectionMode: 'direct',
      effectiveServerUrl: '',
      serverGeneration: 0,
      isLoading: false,
      error: null,
    });
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
    (AsyncStorage.removeItem as jest.Mock).mockResolvedValue(undefined);
  });

  it('restores AT MOST ONCE per process: two callers share one round-trip', async () => {
    armBlob();

    const first = useHubStore.getState().loadPersistedState();
    const second = useHubStore.getState().loadPersistedState();

    // Same promise object — the memo hands the second caller the FIRST
    // restore, not a parallel one.
    expect(first).toBe(second);

    await Promise.all([first, second]);

    expect(mockedHubAuthService.hubAuthService.listServers).toHaveBeenCalledTimes(1);
    expect(AsyncStorage.getItem as jest.Mock).toHaveBeenCalledTimes(1);
    expect(useHubStore.getState().activeServerId).toBe('server-2');
  });

  it('the swallowed-error branch RE-ARMS: the next read retries (M-MOBILE-12 deferral law)', async () => {
    // The vault-deferral precedent: when the restore throws INTERNALLY
    // (caught, swallowed), the memo must not seal the half-done migration
    // away forever. getItem failing once is the minimal injected defect.
    (AsyncStorage.getItem as jest.Mock)
      .mockRejectedValueOnce(new Error('transient disk fault'))
      .mockResolvedValue(
        JSON.stringify({
          hubUrl: 'https://hub.example.com',
          session,
          activeServerId: 'server-2',
          connectionMode: 'relay',
        })
      );
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(servers);

    await expect(useHubStore.getState().loadPersistedState()).resolves.toBeUndefined();
    expect(mockedHubAuthService.hubAuthService.listServers).not.toHaveBeenCalled();

    await useHubStore.getState().loadPersistedState();
    expect(mockedHubAuthService.hubAuthService.listServers).toHaveBeenCalledTimes(1);
    expect(useHubStore.getState().activeServerId).toBe('server-2');
  });

  it('the test seam re-arms the memo (cold boot again)', async () => {
    armBlob();
    await useHubStore.getState().loadPersistedState();
    __resetHubHydrationForTests();
    await useHubStore.getState().loadPersistedState();

    expect(mockedHubAuthService.hubAuthService.listServers).toHaveBeenCalledTimes(2);
  });

  it('App.tsx hydrates at bootstrap BEFORE the relay consumer starts (source pin)', () => {
    // Honest fs source-read pin (precedent: keyboardAndSkeleton suite):
    // MW-099 is a LOAD-ORDER law — hydration must be fired before
    // startHubRelayConsumer so the consumer's store subscription sees the
    // restore land, and the call must live in the boot initialize() flow.
    const app = fs.readFileSync(
      path.resolve(__dirname, '../../App.tsx'),
      'utf8'
    );
    const hydrateAt = app.indexOf('loadPersistedState()');
    const consumerAt = app.indexOf('startHubRelayConsumer({');
    expect(hydrateAt).toBeGreaterThan(-1);
    expect(consumerAt).toBeGreaterThan(-1);
    expect(hydrateAt).toBeLessThan(consumerAt);
    expect(app).toContain('useHubStore.getState().loadPersistedState();');
  });
});

// ============================================================================
// S-data-11 (findings phlix-mobile-data-024 / phlix-mobile-data-029) — the
// blob is the COMMIT MARKER. Writes lead with the vault and trail with the
// AsyncStorage marker (hubStore.persistSession, AuthManager.saveCredentials),
// so a vault pair with no marker is crash residue from an interrupted save,
// never a live session. Boot reads now say so: the hub lane sweeps the orphan
// on blob-absent and on corrupt (unparseable / non-object) blobs — the
// corrupt arm previously re-threw or returned every boot forever, leaving
// both corpse and pair resident. signOutOfHub tears down vault-first,
// marker-last so an interrupted teardown strands the harmless direction
// (marker-present / pair-empty), which the boot read's no-credentials arm
// already sweeps. Server lane: getCurrentUser's absent-marker arm sweeps the
// orphaned pair; a PRESENT-but-unreadable marker keeps its tokens (the
// S-data-26 law: refreshMe rewrites the snapshot from GET /auth/me).
// Runs last in the file on purpose — its vault seeding cannot leak into the
// law suites above, and its own beforeEach pins every input it consumes.
// ============================================================================
describe('hub/session blob-vault commit-marker sweeps (S-data-11)', () => {
  const keychainMock = jest.requireMock('react-native-keychain') as {
    __resetKeychainMock: () => void;
  };

  const futureExpiresAt = () => Math.floor(Date.now() / 1000) + 3600;

  const sanitizedMarker = () =>
    JSON.stringify({
      hubUrl: 'https://hub.example.com',
      session: { expiresAt: futureExpiresAt(), userId: 'user-123' },
      activeServerId: 'server-2',
      connectionMode: 'relay',
    });

  const markerServer = [
    {
      serverId: 'server-2',
      serverName: 'Other Server',
      version: '0.9.0',
      status: 'online' as const,
      hostname: 'https://192.168.1.101:32400',
    },
  ];

  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    secureStorage.__resetMigrationLatchForTests();
    __resetHubHydrationForTests();
    useHubStore.setState({
      hubUrl: null,
      session: null,
      servers: [],
      activeServerId: null,
      connectionMode: 'direct',
      effectiveServerUrl: '',
      serverGeneration: 0,
      isLoading: false,
      error: null,
    });
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
    (AsyncStorage.removeItem as jest.Mock).mockResolvedValue(undefined);
    // Every case starts from the residue premise unless it says otherwise:
    // a hub vault pair with NO commit marker (getItem answers null). The
    // seed proof below is a tripwire — if the stand-in ever stops holding
    // pairs, the sweeps would pass vacuously.
    await secureStorage.storeHubTokens(
      'orphan-access',
      'orphan-refresh',
      'https://hub.example.com'
    );
    await expect(secureStorage.getHubAccessToken()).resolves.toBe(
      'orphan-access'
    );
  });

  it('a boot with NO marker sweeps the orphaned vault pair (data-024)', async () => {
    await useHubStore.getState().loadPersistedState();

    expect(await secureStorage.getHubAccessToken()).toBeNull();
    expect(await secureStorage.getHubRefreshToken()).toBeNull();
    expect(useHubStore.getState().hubUrl).toBeNull();
    expect(useHubStore.getState().session).toBeNull();
    expect(mockedHubAuthService.hubAuthService.listServers).not.toHaveBeenCalled();
  });

  it('the blob-absent sweep is idempotent: a genuinely fresh boot stays fresh', async () => {
    await secureStorage.clearHubTokens();

    await useHubStore.getState().loadPersistedState();

    expect(await secureStorage.getHubAccessToken()).toBeNull();
  });

  it.each([
    ['unparseable bytes', '{"hubUrl": "https://hub.example.com", "sess'],
    ['a scalar blob', JSON.stringify('pwned')],
    ['an array blob', JSON.stringify([{ pwn: true }])],
  ])('a corrupt marker (%s) is removed AND its pair swept (data-029)', async (_shape, body) => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(body);

    await expect(
      useHubStore.getState().loadPersistedState()
    ).resolves.toBeUndefined();

    expect(AsyncStorage.removeItem).toHaveBeenCalledWith('phlix_hub_session');
    expect(await secureStorage.getHubAccessToken()).toBeNull();
    expect(await secureStorage.getHubRefreshToken()).toBeNull();
    expect(useHubStore.getState().hubUrl).toBeNull();
    expect(mockedHubAuthService.hubAuthService.listServers).not.toHaveBeenCalled();
  });

  it('a corrupt boot FINALISES the memo — no endless re-parse of the corpse', async () => {
    // Pre-S-data-11 the parse throw reached the outer catch, which RE-ARMS:
    // every later read re-parsed the same corpse. The swept-corpse return is
    // a clean final restore now: disk is hit once for the whole process.
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue('{"broken');

    await useHubStore.getState().loadPersistedState();
    await useHubStore.getState().loadPersistedState();

    expect(AsyncStorage.getItem).toHaveBeenCalledTimes(1);
    // The MARKER is removed once, not once per read (clearHubTokens does its
    // own AsyncStorage hygiene on a different key — filter to the marker).
    expect(
      (AsyncStorage.removeItem as jest.Mock).mock.calls.filter(
        ([key]) => key === 'phlix_hub_session'
      )
    ).toHaveLength(1);
  });

  it('sign-out tears down vault-first, marker-last (commit-marker law)', async () => {
    const order: string[] = [];
    const clearSpy = jest
      .spyOn(secureStorage, 'clearHubTokens')
      .mockImplementation(async () => {
        order.push('vault');
      });
    (AsyncStorage.removeItem as jest.Mock).mockImplementation(async () => {
      order.push('marker');
    });
    useHubStore.setState({
      hubUrl: 'https://hub.example.com',
      session: {
        accessToken: 'hub-access-token',
        refreshToken: 'hub-refresh-token',
        expiresAt: futureExpiresAt(),
        userId: 'user-123',
      },
    });

    await useHubStore.getState().signOutOfHub();

    expect(order).toEqual(['vault', 'marker']);
    clearSpy.mockRestore();
  });

  it('crash marker-last strands marker-present/pair-empty: boot sweeps it', async () => {
    // The ONLY residue shape the inverted teardown can strand — and it was
    // already sweepable by the load gate's no-credentials arm. This pin
    // proves the two halves compose: interrupted sign-out self-heals.
    await secureStorage.clearHubTokens();
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(sanitizedMarker());
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(
      markerServer
    );

    await useHubStore.getState().loadPersistedState();

    expect(AsyncStorage.removeItem).toHaveBeenCalledWith('phlix_hub_session');
    expect(useHubStore.getState().session).toBeNull();
    expect(mockedHubAuthService.hubAuthService.listServers).not.toHaveBeenCalled();
  });

  it('server lane: an orphaned pair with no profile marker is swept on read', async () => {
    await secureStorage.storeTokens(
      'acc-s',
      'ref-s',
      'https://login.example/api/v1'
    );

    await expect(authManager.getCurrentUser()).resolves.toBeNull();

    expect(await secureStorage.getAccessToken()).toBeNull();
    expect(await secureStorage.getRefreshToken()).toBeNull();
  });

  it('server lane: a present-but-corrupt marker KEEPS its tokens (S-data-26 law)', async () => {
    await secureStorage.storeTokens(
      'acc-s',
      'ref-s',
      'https://login.example/api/v1'
    );
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue('{not json');

    await expect(authManager.getCurrentUser()).resolves.toBeNull();

    expect(await secureStorage.getAccessToken()).toBe('acc-s');
  });
});
