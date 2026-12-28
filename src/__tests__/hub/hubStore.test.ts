/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/hub/hubStore.test.ts
// Gate category [S-mui-016 / finding mobile-ui-018]: the source-read legs in
// this suite are STRUCTURAL conduit + absence-census pins (wiring and
// attribute laws a mock tree cannot convict); the behavioral laws are driven
// directly by the rest of the file.

import {
  useHubStore,
  hubSessionAccessLapsed,
  healLapsedHubSession,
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
// S-mdata-006 (finding mobile-data-032): the store's expiry verdict now runs
// through the REAL `hubSessionIsExpired`/`monotonicNowMs` — the suite pins
// that behavior, so a blanket automock (which would stub them to `undefined`
// and silently disable the revive arm) is replaced by a factory that mocks
// only the wire singleton's methods and keeps the pure helpers actual.
jest.mock('../../hub/HubAuthService', () => ({
  ...jest.requireActual('../../hub/HubAuthService'),
  hubAuthService: {
    signIn: jest.fn(),
    listServers: jest.fn(),
    refresh: jest.fn(),
    signOut: jest.fn(),
  },
}));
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

  // S-mdata-006 (finding mobile-data-032): hydration RE-ANCHORS a restored
  // session — the sanitized blob carries no anchor at all (a persisted
  // `monoIssuedMs` would be meaningless: the monotonic clock is PROCESS
  // uptime), so `loadPersistedState` stamps the pair itself. Every restore
  // pin below therefore expects the blob session PLUS the two anchor
  // fields. The exact values are pinned with both clocks frozen by the
  // S-mdata-006 suite at the end of this file.
  const anchored = (session: Record<string, unknown>) => ({
    ...session,
    issuedAt: expect.any(Number),
    monoIssuedMs: expect.any(Number),
  });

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
      lastHydrationError: null,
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

      await useHubStore.getState().setActiveServer('server-2');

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

      // S-mdata-003: the actions persist BEFORE they commit, so the flip is
      // only observable once the awaited write settles.
      await useHubStore.getState().setConnectionMode('relay');
      await useHubStore.getState().setActiveServer('server-1');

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
      await useHubStore.getState().setActiveServer('nonexistent');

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

      await useHubStore.getState().setActiveServer('server-lan');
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

        await useHubStore.getState().setActiveServer('server-evil');
        expect(useHubStore.getState().effectiveServerUrl).toBe('');

        // MW-022 era note: the roster no longer carries any relay string to
        // be poisoned (there was never a `relay_hostname` on the hub wire —
        // the old fixture arm was fiction). The relay lane is BUILT from the
        // parsed serverId with the secnet-m8 encode law, so switching modes
        // on the same row lands on the estate-pinned, id-encoded URL.
        await useHubStore.getState().setConnectionMode('relay');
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

      await useHubStore.getState().setConnectionMode('relay');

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
      await useHubStore.getState().setConnectionMode('relay');

      await useHubStore.getState().setConnectionMode('direct');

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
      expect(state.session).toEqual(anchored(mockSession));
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
      expect(state.session).toEqual(anchored(mockSession));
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
      expect(state.session).toEqual(anchored(mockSession));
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
      expect(midFrame!.session).toEqual(anchored(mockSession));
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

      it('refreshes an expired envelope first and sweeps only when the refresh proves death', async () => {
        // S-data-08 (finding phlix-mobile-data-004): MOB-52 is now
        // refresh-BEFORE-discard. A hub answer that proves the pair is dead
        // (4xx) keeps the old sweep — nothing is restored, the marker and the
        // vault are both dropped, and no roster wire is spent.
        arm({ session: { ...mockSession, expiresAt: Math.floor(Date.now() / 1000) - 5 } });
        mockedHubAuthService.hubAuthService.refresh.mockRejectedValue(
          Object.assign(new Error('Request failed with status code 401'), {
            isAxiosError: true,
            response: { status: 401 },
          })
        );
        await useHubStore.getState().loadPersistedState();
        expect(mockedHubAuthService.hubAuthService.refresh).toHaveBeenCalledWith(
          'https://hub.example.com',
          mockSession.refreshToken
        );
        expect(mockedHubAuthService.hubAuthService.listServers).not.toHaveBeenCalled();
        expect(useHubStore.getState().session).toBeNull();
        expect(AsyncStorage.removeItem).toHaveBeenCalledWith('phlix_hub_session');
        expect(await secureStorage.getHubAccessToken()).toBeNull();
      });

      it('sweeps an expired foreign-host blob with NO refresh leg (MOB-8 pin precedes the wire)', async () => {
        // S-data-08 ordering teeth: the revive posts the refresh token to the
        // hub, so it may only ever run for a blob that PASSED the pin check.
        arm({
          hubUrl: 'https://evil.example.net',
          session: { ...mockSession, expiresAt: Math.floor(Date.now() / 1000) - 5 },
        });
        mockedHubAuthService.hubAuthService.refresh.mockResolvedValue({
          ...mockSession,
          expiresAt: Math.floor(Date.now() / 1000) + 3600,
        });
        await useHubStore.getState().loadPersistedState();
        expect(mockedHubAuthService.hubAuthService.refresh).not.toHaveBeenCalled();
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

    // S-mdata-039 (finding mobile-data-043): the fail-soft availability
    // choice of data-020 stands — an offline cold boot still commits the
    // session and hydrates `servers` empty — but the silence ends: the
    // roster failure populates the hydration slot the ui lane's banner
    // consumes, and the next successful load retires the notice.
    describe('lastHydrationError slot (S-mdata-039 / data-043)', () => {
      const blob = JSON.stringify({
        hubUrl: 'https://hub.example.com',
        session: mockSession,
        activeServerId: 'server-2',
        connectionMode: 'direct' as const,
      });

      it('a roster fetch failure populates the slot while the fail-soft commit stands', async () => {
        (AsyncStorage.getItem as jest.Mock).mockResolvedValue(blob);
        mockedHubAuthService.hubAuthService.listServers.mockRejectedValue(
          new Error('Network Error')
        );

        await expect(
          useHubStore.getState().loadPersistedState()
        ).resolves.toBeUndefined();

        const state = useHubStore.getState();
        // The availability choice is unchanged: session committed, roster
        // empty, URL unreadable-as-unselected. Only the silence ends.
        expect(state.session).toEqual(anchored(mockSession));
        expect(state.servers).toEqual([]);
        expect(state.lastHydrationError).toBe('Network Error');
      });

      it('the next successful roster fill clears the notice the failed boot left', async () => {
        (AsyncStorage.getItem as jest.Mock).mockResolvedValue(blob);
        mockedHubAuthService.hubAuthService.listServers.mockRejectedValue(
          new Error('Network Error')
        );
        await useHubStore.getState().loadPersistedState();
        expect(useHubStore.getState().lastHydrationError).toBe('Network Error');

        // Fresh cold boot (the memo is once-per-process), this time the
        // roster answers: the fill frame retires the stale notice.
        __resetHubHydrationForTests();
        mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
        await useHubStore.getState().loadPersistedState();

        const state = useHubStore.getState();
        expect(state.servers).toEqual(mockServers);
        expect(state.lastHydrationError).toBeNull();
      });

      it('a clean boot never touches the slot', async () => {
        (AsyncStorage.getItem as jest.Mock).mockResolvedValue(blob);
        mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);

        await useHubStore.getState().loadPersistedState();

        expect(useHubStore.getState().lastHydrationError).toBeNull();
      });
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
      // S-data-08: only a hub-REJECTED credential (401) earns a heal wire — a
      // plain transport failure must never spend the refresh token.
      expect(mockedHubAuthService.hubAuthService.refresh).not.toHaveBeenCalled();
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
      expect(useHubStore.getState().session).toEqual(anchored(mockSession));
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

      expect(useHubStore.getState().session).toEqual(anchored(mockSession));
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
      expect(useHubStore.getState().session).toEqual(anchored(mockSession));
      expect(
        mockedHubAuthService.hubAuthService.listServers
      ).toHaveBeenCalledWith('https://hub.example.com', anchored(mockSession));
      // …and the row survives untouched — no sanitize rewrite, no sweep of a
      // recoverable session. Deleting the try/catch in loadPersistedState so
      // the throw falls through to the unsalvageable sweep reddens this pair
      // (silent token-loss loop). S-mdata-004: the census is scoped to the
      // blob key — the budgeted retry also spends one counter write, which
      // is custody bookkeeping, not a rewrite of the row.
      expect(
        (AsyncStorage.setItem as jest.Mock).mock.calls.filter(
          ([key]) => key === BLOB_KEY
        )
      ).toHaveLength(0);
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
  // S-mdata-004 (finding phlix-mobile-data-010): the retry BUDGET. M-MOBILE-12
  // (4) and M-MOBILE-20 both end in the same posture — the plaintext blob
  // stays resident and "the next read finishes the move" — with no ceiling
  // anywhere. A device whose keychain is permanently broken never finishes
  // it: the hub JWTs sat in AsyncStorage indefinitely and CLAUDE.md's
  // "Auth JWTs never live in AsyncStorage" was silently dead from failure #1
  // on. The deferral is now counted on disk (so the budget spans boots) with
  // an in-process backstop for a dead storage layer; the Nth failure
  // ABANDONS the migration: sanitized rewrite (or removal when the write
  // path itself is dead), vault sweep, memory discharged, and the visible
  // disclosure rides the S-mdata-039 hydration slot.
  // ---------------------------------------------------------------------------
  describe('vault-migration retry budget (S-mdata-004 / data-010)', () => {
    const keychainMock = jest.requireMock('react-native-keychain') as {
      __resetKeychainMock: () => void;
      setGenericPassword: jest.Mock;
    };
    const HUB_ACCESS_SERVICE = 'com.phlix.mobile.hub.access';
    const BLOB_KEY = 'phlix_hub_session';
    const FAILURE_KEY = 'phlix_hub_migration_failures';

    // Captured before any swap in this suite, exactly like the M-MOBILE-12
    // block above, so a poisoned implementation can never leak.
    const innerKeychainWrite = keychainMock.setGenericPassword.getMockImplementation();

    const legacyBlob = JSON.stringify({
      hubUrl: 'https://hub.example.com',
      session: mockSession,
      activeServerId: 'server-2',
      connectionMode: 'relay',
    });

    const residueBlob = JSON.stringify({
      hubUrl: 'https://hub.example.com',
      // STALE plaintext pair, distinct from the vault values, so the
      // hydrated session proves which copy the store read.
      session: { ...mockSession, accessToken: 'stale-plain-access', refreshToken: 'stale-plain-refresh' },
      activeServerId: 'server-2',
      connectionMode: 'relay',
    });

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

    /**
     * A Map-backed AsyncStorage stand-in. The file's blanket
     * `mockResolvedValue(blob)` stub answers EVERY key with the same value,
     * so a counter written on one boot is never read back on the next — and
     * the persisted leg of this budget is exactly that cross-boot carry, the
     * acceptance case. These legs need a store that actually stores.
     * `failWrites` names keys whose setItem dies — the disk refuses NEW
     * bytes (the migration-rewrite and counter-write shapes), while erases
     * still land, which is what the abandonment fallback needs to prove.
     */
    function statefulStorage(
      seed: Record<string, string>,
      failWrites: string[] = []
    ): Map<string, string> {
      const store = new Map<string, string>(Object.entries(seed));
      (AsyncStorage.getItem as jest.Mock).mockImplementation(async (key: string) =>
        store.has(key) ? (store.get(key) as string) : null
      );
      (AsyncStorage.setItem as jest.Mock).mockImplementation(
        async (key: string, value: string) => {
          if (failWrites.includes(key)) {
            throw new Error('async storage busy');
          }
          store.set(key, value);
        }
      );
      (AsyncStorage.removeItem as jest.Mock).mockImplementation(async (key: string) => {
        store.delete(key);
      });
      return store;
    }

    /**
     * Simulate a process kill: re-arm the hydration memo AND the in-process
     * budget leg (both are process-lifetime state behind the seam), and drop
     * the call records so every assertion after this line speaks about the
     * boot it follows. The stateful storage map is deliberately NOT touched
     * — it is the disk the next boot reads.
     */
    function reboot(): void {
      __resetHubHydrationForTests();
      (AsyncStorage.setItem as jest.Mock).mockClear();
      (AsyncStorage.getItem as jest.Mock).mockClear();
      (AsyncStorage.removeItem as jest.Mock).mockClear();
    }

    beforeEach(() => {
      keychainMock.__resetKeychainMock();
      mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mockServers);
    });

    afterEach(() => {
      keychainMock.setGenericPassword.mockImplementation(innerKeychainWrite!);
    });

    it('the first deferral still counts: one failure stays honest degradation, blob untouched, counter persisted at 1', async () => {
      const disk = statefulStorage({ [BLOB_KEY]: legacyBlob });
      failHubVaultWrites();

      await useHubStore.getState().loadPersistedState();

      // M-MOBILE-12 (4) unchanged for the first failure…
      expect(useHubStore.getState().session).toEqual(anchored(mockSession));
      expect(disk.get(BLOB_KEY)).toBe(legacyBlob);
      // …but the retry is now counted on disk, so the budget spans boots.
      expect(disk.get(FAILURE_KEY)).toBe('1');
    });

    it('the second boot still seeing deferred migration ends plaintext custody: tokens gone from the blob, vault swept, re-auth demanded', async () => {
      const disk = statefulStorage({ [BLOB_KEY]: legacyBlob });
      failHubVaultWrites();

      // Boot 1: counted deferral, session usable, plaintext stays (the
      // leg above pins that shape).
      await useHubStore.getState().loadPersistedState();
      expect(useHubStore.getState().session).not.toBeNull();
      expect(disk.get(FAILURE_KEY)).toBe('1');

      // Boot 2 — the acceptance case. The persisted counter says this is
      // failure #2: custody ends here.
      reboot();
      await useHubStore.getState().loadPersistedState();

      // The blob was REWRITTEN through the sanitizer: metadata rides
      // along, neither JWT does.
      const sanitized = disk.get(BLOB_KEY) as string;
      expect(sanitized).not.toBe(legacyBlob);
      expect(sanitized).not.toContain(mockSession.accessToken);
      expect(sanitized).not.toContain(mockSession.refreshToken);
      const parsed = JSON.parse(sanitized);
      expect(parsed.activeServerId).toBe('server-2');
      expect(parsed.connectionMode).toBe('relay');
      expect(parsed.session).toEqual({
        expiresAt: mockSession.expiresAt,
        userId: mockSession.userId,
      });
      // Exactly one blob write this boot — the sanitizer, not a re-migration.
      expect(
        (AsyncStorage.setItem as jest.Mock).mock.calls.filter(([key]) => key === BLOB_KEY)
      ).toHaveLength(1);
      // The vault copy is swept (a half-migrated pair must not survive as
      // a revive source) and the count retires with the episode.
      expect(await secureStorage.getHubAccessToken()).toBeNull();
      expect(await secureStorage.getHubRefreshToken()).toBeNull();
      expect(disk.has(FAILURE_KEY)).toBe(false);
      // Forced hub re-auth, honestly signposted: memory signed-out, no
      // roster wire spent on the dead pair, disclosure in the visible
      // hydration slot.
      expect(useHubStore.getState().session).toBeNull();
      expect(useHubStore.getState().hubUrl).toBeNull();
      expect(useHubStore.getState().lastHydrationError).toBe(
        'Your hub sign-in could not be moved into secure storage, so it was discarded. Please sign in to your Hub again.'
      );
      expect(mockedHubAuthService.hubAuthService.listServers).toHaveBeenCalledTimes(1);
      // Mutation teeth: deleting the budget branch leaves the plaintext
      // blob resident and the session hydrated on boot 2 — the sanitized
      // rewrite, token-absence and session-null pins all redden. Replacing
      // the sanitizer with removeItem(BLOB_KEY) reddens the metadata pins.
    });

    it('a completed migration retires the count: the next episode gets a fresh budget', async () => {
      const disk = statefulStorage({ [BLOB_KEY]: legacyBlob });
      failHubVaultWrites();

      await useHubStore.getState().loadPersistedState();
      expect(disk.get(FAILURE_KEY)).toBe('1');

      // Platform recovers; boot 2 completes the move.
      reboot();
      keychainMock.setGenericPassword.mockImplementation(innerKeychainWrite!);
      await useHubStore.getState().loadPersistedState();

      expect(await secureStorage.getHubAccessToken()).toBe(mockSession.accessToken);
      expect(disk.has(FAILURE_KEY)).toBe(false);
      // The move landed: the blob is sanitized.
      expect(disk.get(BLOB_KEY)).not.toContain(mockSession.accessToken);

      // A fresh episode: seed a NEW plaintext custody (boot 2's completed
      // move sanitized the blob, so there is no deferral left to count
      // without one). The retired counter means this next failure counts
      // 1 again, not 2.
      reboot();
      await secureStorage.clearHubTokens();
      const disk2 = statefulStorage({ [BLOB_KEY]: legacyBlob });
      failHubVaultWrites();
      await useHubStore.getState().loadPersistedState();

      expect(useHubStore.getState().session).toEqual(anchored(mockSession));
      expect(disk2.get(FAILURE_KEY)).toBe('1');
    });

    it('crash-residue sweep failures are budgeted too: second boot discharges a vault-hydrated session and removes the plaintext blob', async () => {
      // Seed the vault through the real seam, then put the disk in the
      // residue shape: the sanitizing rewrite key dies (the blob), the
      // counter key stays writable (the first failure is a counted
      // deferral — the M-MOBILE-20 fail-soft law this leg budgets).
      await secureStorage.storeHubTokens('vault-access', 'vault-refresh', 'https://hub.example.com');
      const disk = statefulStorage({ [BLOB_KEY]: residueBlob }, [BLOB_KEY]);

      // Boot 1: the vault pair hydrates, the blob stays for the retry, the
      // failure is counted (the existing fail-soft pin owns that shape).
      await useHubStore.getState().loadPersistedState();
      expect(useHubStore.getState().session?.accessToken).toBe('vault-access');
      expect(disk.get(BLOB_KEY)).toBe(residueBlob);
      expect(disk.get(FAILURE_KEY)).toBe('1');

      // Boot 2: budget spent. The sanitizer cannot be trusted on a disk
      // whose writes keep dying, so the blob is REMOVED — the plaintext
      // half is gone, and the vault pair it attested goes with it.
      reboot();
      await useHubStore.getState().loadPersistedState();

      expect(disk.has(BLOB_KEY)).toBe(false);
      expect(await secureStorage.getHubAccessToken()).toBeNull();
      expect(await secureStorage.getHubRefreshToken()).toBeNull();
      // The session the FIRST boot hydrated is discharged in memory too:
      // the store must not keep serving credentials whose vault copy this
      // boot destroyed (their refresh leg can never succeed again).
      expect(useHubStore.getState().session).toBeNull();
      expect(useHubStore.getState().lastHydrationError).toBe(
        'Your hub sign-in could not be moved into secure storage, so it was discarded. Please sign in to your Hub again.'
      );
      expect(disk.has(FAILURE_KEY)).toBe(false);
    });

    it('a dead storage layer cannot hide the pair: uncountable deferrals spend the in-process budget and the blob is removed', async () => {
      failHubVaultWrites();
      // Whole-test swap: EVERY AsyncStorage write dies — the migration's
      // sanitized rewrite AND the counter write that would bound it, so
      // only the in-process leg of the budget can end the episode.
      const disk = statefulStorage({ [BLOB_KEY]: legacyBlob }, [BLOB_KEY, FAILURE_KEY]);

      // Read 1: the deferral cannot be counted, but the in-process leg
      // charges it — the session hydrates, plaintext stays for the retry.
      await useHubStore.getState().loadPersistedState();
      expect(useHubStore.getState().session).toEqual(anchored(mockSession));

      // Read 2 (the Settings-mount belt riding the re-armed memo, the
      // same-process twin of a reboot): the uncountable retry just spent
      // the budget. Custody ends NOW — the sanitizer is skipped on a disk
      // whose writes are what keep failing, and the blob is REMOVED (an
      // erase lands where a write cannot).
      await useHubStore.getState().loadPersistedState();

      expect(AsyncStorage.removeItem).toHaveBeenCalledWith(BLOB_KEY);
      expect(disk.has(BLOB_KEY)).toBe(false);
      expect(disk.get(FAILURE_KEY)).toBeUndefined();
      expect(useHubStore.getState().session).toBeNull();
      expect(useHubStore.getState().hubUrl).toBeNull();
      expect(useHubStore.getState().lastHydrationError).toBe(
        'Your hub sign-in could not be moved into secure storage, so it was discarded. Please sign in to your Hub again.'
      );
      // Mutation tooth: countMigrationDeferral returning `false` from its
      // catch (the pre-backstop fail-closed shape) leaves this memo
      // permanently re-armed — the second read hydrates again and the
      // session-null/disclosure pins all redden.
    });

    it('a foreign value under the counter key is not arithmetic: the episode restarts at this failure', async () => {
      // NON-numeric seed: the numeric leg (a stale '99999' would be
      // trusted arithmetic and abandon on the FIRST failure) is a
      // different law — this one pins that a foreign value is never
      // parsed into the budget at all.
      const disk = statefulStorage({
        [BLOB_KEY]: legacyBlob,
        [FAILURE_KEY]: 'yes',
      });
      failHubVaultWrites();

      await useHubStore.getState().loadPersistedState();

      // First real failure of the episode, not a garbage-derived count:
      // honest degradation stands and the persisted value is reset to 1.
      expect(useHubStore.getState().session).toEqual(anchored(mockSession));
      expect(disk.get(FAILURE_KEY)).toBe('1');
    });

    it('source pin: the deferred arms funnel through the counted budget and the disclosure rides the hydration slot', () => {
      // Honest fs source-read pin (Gate category [S-mui-016 / finding
      // mobile-ui-018] — STRUCTURAL): the behavioral legs above convict the
      // verdicts; this one convicts the WIRING the mocks cannot see — that
      // BOTH deferred arms (migration and residue sweep) run the SAME
      // counted law, and that neither can regress into the unbounded
      // `deferred = true` posture the finding names.
      const hub = fs.readFileSync(path.resolve(__dirname, '../../store/hubStore.ts'), 'utf8');
      expect(hub.match(/await countMigrationDeferral\(\)/g)).toHaveLength(2);
      expect(hub.match(/await discardPlaintextCustody\(/g)).toHaveLength(2);
      // The budget is a named constant, not a magic number at two sites.
      expect(hub).toContain('const MIGRATION_FAILURE_BUDGET = 2;');
      // The abandonment disclosure lands in the S-mdata-039 slot (the
      // sanctioned visible channel), never in the transient `error` slot.
      expect(hub).toContain('lastHydrationError: HUB_MIGRATION_ABANDONED_COPY');
      expect(hub).toContain("const HUB_MIGRATION_FAILURE_KEY = 'phlix_hub_migration_failures';");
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
      const hydrated = anchored({
        accessToken: 'vault-access',
        refreshToken: 'vault-refresh',
        expiresAt: mockSession.expiresAt,
        userId: mockSession.userId,
      });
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
      // (S-mdata-004: scoped to the blob key; the deferral counter's own
      // write attempt rides the same dead storage and is the second call.)
      expect(
        (AsyncStorage.setItem as jest.Mock).mock.calls.filter(
          ([key]) => key === 'phlix_hub_session'
        )
      ).toHaveLength(1);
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
      await useHubStore.getState().setActiveServer('server-2');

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

      await useHubStore.getState().setActiveServer('server-1'); // already active

      expect(mockResetServerScopedState).not.toHaveBeenCalled();
      expect(useHubStore.getState().serverGeneration).toBe(1); // unchanged
      expect(useHubStore.getState().activeServerId).toBe('server-1');
      expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    });

    it('an unknown serverId never wakes the law (not-found guard precedes it)', async () => {
      await signIn();
      mockResetServerScopedState.mockClear();

      await useHubStore.getState().setActiveServer('nonexistent');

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

      await useHubStore.getState().setConnectionMode('relay');
      await useHubStore.getState().setConnectionMode('direct');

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
      lastHydrationError: null,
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
      lastHydrationError: null,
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
      lastHydrationError: null,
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

// ============================================================================
// S-data-08 (finding phlix-mobile-data-004): the hub access-token refresh path
// is WIRED. Before this step refreshHubSession had zero production callers and
// MOB-52 discarded an expired envelope on sight — a device that slept past
// expiry lost the pair even though the refresh token was still valid. Now:
//   - boot (loadPersistedState) attempts a refresh BEFORE discarding: a live
//     revive rewrites vault-then-marker and hydration proceeds; a 4xx-class
//     death keeps the old sweep; a transport-class blip DEFERS (nothing swept,
//     nothing committed, next read retries). The MOB-8 pin precedes the wire,
//     so a foreign-host blob never sees the refresh token.
//   - roster 401 (fetchServers) heals once and replays.
//   - the relay lane (HubRelayConsumer) fires the single-flight heal on a null
//     mint paired with a lapsed store stamp, and re-arms on foreground.
//   - refreshHubSession is single-flight (concurrent heals ride one leg) and
//     classifies before disposing (the S-data-20 estate law, twin-shaped).
// Runs last in the file on purpose — like S-data-11 its vault seeding cannot
// leak into the law suites above, and its beforeEach pins every input.
// ============================================================================
describe('hub access-token refresh wiring (S-data-08)', () => {
  const keychainMock = jest.requireMock('react-native-keychain') as {
    __resetKeychainMock: () => void;
  };

  const pastExpiresAt = () => Math.floor(Date.now() / 1000) - 5;
  const futureExpiresAt = () => Math.floor(Date.now() / 1000) + 3600;

  // Healthy sanitized marker whose advertised access token has LAPSED.
  const expiredMarker = () =>
    JSON.stringify({
      hubUrl: 'https://hub.example.com',
      session: { expiresAt: pastExpiresAt(), userId: 'user-123', displayName: 'ada' },
      activeServerId: 'server-2',
      connectionMode: 'relay',
    });

  const warmSession = (expiresAt: number) => ({
    accessToken: 'hub-access-token',
    refreshToken: 'hub-refresh-token',
    expiresAt,
    userId: 'user-123',
  });

  // The hub's answer deliberately OMITS displayName — the MW-025 keep-old law
  // must carry 'ada' (from the marker) across the revive.
  const revivedSession = (expiresAt: number) => ({
    accessToken: 'new-access',
    refreshToken: 'new-refresh',
    expiresAt,
    userId: 'user-123',
  });

  const unauthorized = () =>
    Object.assign(new Error('Request failed with status code 401'), {
      isAxiosError: true,
      response: { status: 401 },
    });

  const transportBlip = () =>
    Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' });

  const rosterServer = [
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
      lastHydrationError: null,
    });
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
    (AsyncStorage.removeItem as jest.Mock).mockResolvedValue(undefined);
    // Boot resolves the JWT pair vault-first; every case starts from a
    // pinned, live vault pair under the lapsed marker. Tripwire below keeps
    // the seeding honest.
    await secureStorage.storeHubTokens(
      'hub-access-token',
      'hub-refresh-token',
      'https://hub.example.com'
    );
    expect(await secureStorage.getHubAccessToken()).toBe('hub-access-token');
  });

  const markerWrites = () =>
    (AsyncStorage.setItem as jest.Mock).mock.calls.filter(
      ([key]) => key === 'phlix_hub_session'
    );

  it('boot revives an expired envelope whose refresh token is still live', async () => {
    // MOB-52 refresh-BEFORE-discard, happy path: a valid pair is PRESERVED,
    // not discarded. Vault is rewritten first, marker last (S-data-11 order).
    const expiresAt = futureExpiresAt();
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(expiredMarker());
    mockedHubAuthService.hubAuthService.refresh.mockResolvedValue(revivedSession(expiresAt));
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(rosterServer);

    await useHubStore.getState().loadPersistedState();

    const state = useHubStore.getState();
    expect(state.session).toEqual({ ...revivedSession(expiresAt), displayName: 'ada' });
    expect(await secureStorage.getHubAccessToken()).toBe('new-access');
    expect(await secureStorage.getHubRefreshToken()).toBe('new-refresh');
    expect(AsyncStorage.removeItem).not.toHaveBeenCalledWith('phlix_hub_session');

    const writes = markerWrites();
    expect(writes.length).toBeGreaterThanOrEqual(1);
    const payload = writes[writes.length - 1][1] as string;
    // The marker stays token-free (S447 hygiene) and carries the NEW expiry.
    expect(payload).not.toContain('new-access');
    expect(payload).not.toContain('new-refresh');
    expect(payload).toContain(String(expiresAt));
    expect(payload).toContain('"displayName":"ada"');

    expect(mockedHubAuthService.hubAuthService.listServers).toHaveBeenCalledWith(
      'https://hub.example.com',
      expect.objectContaining({ accessToken: 'new-access' })
    );
  });

  it('boot DEFERS on a transport blip: nothing swept, nothing committed, next read retries', async () => {
    // A network-class refresh failure proves NOTHING about the credential.
    // Sweeping would discard a possibly-fine pair; committing a stale stamp
    // would re-hydrate a lapsed session. The honest answer is a clean retry.
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(expiredMarker());
    mockedHubAuthService.hubAuthService.refresh.mockRejectedValue(transportBlip());
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(rosterServer);

    await useHubStore.getState().loadPersistedState();

    expect(useHubStore.getState().session).toBeNull();
    expect(AsyncStorage.removeItem).not.toHaveBeenCalledWith('phlix_hub_session');
    expect(markerWrites()).toHaveLength(0);
    // The vault pair survived untouched — the retry has something to spend.
    expect(await secureStorage.getHubAccessToken()).toBe('hub-access-token');

    const expiresAt = futureExpiresAt();
    mockedHubAuthService.hubAuthService.refresh.mockResolvedValue(revivedSession(expiresAt));
    await useHubStore.getState().loadPersistedState();
    expect(useHubStore.getState().session?.accessToken).toBe('new-access');
    expect(mockedHubAuthService.hubAuthService.refresh).toHaveBeenCalledTimes(2);
  });

  it('boot sweeps on a death-class refresh answer (4xx) — marker and vault both drop', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(expiredMarker());
    mockedHubAuthService.hubAuthService.refresh.mockRejectedValue(unauthorized());
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(rosterServer);

    await useHubStore.getState().loadPersistedState();

    expect(mockedHubAuthService.hubAuthService.refresh).toHaveBeenCalledWith(
      'https://hub.example.com',
      'hub-refresh-token'
    );
    expect(useHubStore.getState().session).toBeNull();
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith('phlix_hub_session');
    expect(await secureStorage.getHubAccessToken()).toBeNull();
    // The pair is dead — no roster wire is spent on it.
    expect(mockedHubAuthService.hubAuthService.listServers).not.toHaveBeenCalled();
  });

  // S-mdata-001 (finding mobile-data-001): PROMPT-OR-DIE contract for the two
  // hubStore refresh callers. The MOB-31 gate now lives inside
  // HubAuthService.refresh (src/hub/HubAuthService.ts) and throws a SHAPELESS
  // Error ('… cancelled/refused: … not encrypted') with ZERO POSTs when the
  // cleartext prompt is declined or no confirmer is installed. HubAuthService
  // is fully mocked in this file, so what these pins own is the STORE half of
  // the law: such a throw — no `response`, no transport `code` — falls into
  // hubRefreshProvesDeath's fail-closed arm, and BOTH heal callers treat it
  // as session death. Pre-cure the same http:// hubUrl rode refresh silently
  // in cleartext; the honest cure is refusal, and a refusal must never leave
  // a live-looking session behind.
  const gateRefusal = () =>
    new Error('Token refresh cancelled: the hub connection is not encrypted.');

  it('S-mdata-001: a cleartext-gate refusal in refreshHubSession disposes the pair (prompt-or-die)', async () => {
    useHubStore.setState({ hubUrl: 'http://hub.lan:8800', session: warmSession(futureExpiresAt()) });
    mockedHubAuthService.hubAuthService.refresh.mockRejectedValue(gateRefusal());

    await expect(useHubStore.getState().refreshHubSession()).rejects.toThrow(/not encrypted/);

    // Shapeless throw = fail-closed death: the pair is gone and the teardown
    // fired — a declined cleartext prompt can never read as a transport blip
    // (which would keep the session for a silent retry over http).
    expect(useHubStore.getState().session).toBeNull();
    expect(mockedHubAuthService.hubAuthService.signOut).toHaveBeenCalledTimes(1);
  });

  it('S-mdata-001: a cleartext-gate refusal at boot revive sweeps marker and vault (prompt-or-die)', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(expiredMarker());
    mockedHubAuthService.hubAuthService.refresh.mockRejectedValue(gateRefusal());
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(rosterServer);

    await useHubStore.getState().loadPersistedState();

    // Death-class sweep, exactly like the 4xx arm above: nothing survives to
    // be re-offered over the unencrypted lane on the next boot.
    expect(useHubStore.getState().session).toBeNull();
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith('phlix_hub_session');
    expect(await secureStorage.getHubAccessToken()).toBeNull();
    expect(mockedHubAuthService.hubAuthService.listServers).not.toHaveBeenCalled();
  });

  it('refreshHubSession: concurrent heals ride ONE wire (single-flight memo)', async () => {
    // Two triggers at the same instant (e.g. a mint failure and a foreground
    // wake) must NOT double-POST /auth/refresh: token rotation kills the
    // second leg and a false death would sign the user out of a live pair.
    const expiresAt = futureExpiresAt();
    useHubStore.setState({ hubUrl: 'https://hub.example.com', session: warmSession(pastExpiresAt()) });
    let release!: (value: ReturnType<typeof revivedSession>) => void;
    mockedHubAuthService.hubAuthService.refresh.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      })
    );

    const first = useHubStore.getState().refreshHubSession();
    const second = useHubStore.getState().refreshHubSession();
    release(revivedSession(expiresAt));
    await Promise.all([first, second]);

    expect(mockedHubAuthService.hubAuthService.refresh).toHaveBeenCalledTimes(1);
    expect(useHubStore.getState().session).toEqual({
      ...revivedSession(expiresAt),
      displayName: undefined,
    });
  });

  it('refreshHubSession: a transport-class failure KEEPS the session (no sign-out)', async () => {
    // S-data-20 twin law: blips prove nothing. The session must stand for the
    // next dial/ladder rung to try through — only the error propagates.
    useHubStore.setState({ hubUrl: 'https://hub.example.com', session: warmSession(futureExpiresAt()) });
    mockedHubAuthService.hubAuthService.refresh.mockRejectedValue(transportBlip());

    await expect(useHubStore.getState().refreshHubSession()).rejects.toThrow('Network Error');

    expect(useHubStore.getState().session?.accessToken).toBe('hub-access-token');
    expect(mockedHubAuthService.hubAuthService.signOut).not.toHaveBeenCalled();
  });

  it('refreshHubSession: a 4xx answer disposes the pair (death leg unchanged, fail-closed)', async () => {
    // The pinned plain-Error death legs elsewhere in this file stay green
    // through the classifier (shapeless throw = fail-closed); this is the
    // explicit HTTP-shape leg.
    useHubStore.setState({ hubUrl: 'https://hub.example.com', session: warmSession(futureExpiresAt()) });
    mockedHubAuthService.hubAuthService.refresh.mockRejectedValue(unauthorized());

    await expect(useHubStore.getState().refreshHubSession()).rejects.toThrow(
      'Request failed with status code 401'
    );

    expect(useHubStore.getState().session).toBeNull();
    expect(mockedHubAuthService.hubAuthService.signOut).toHaveBeenCalledTimes(1);
  });

  // S-mdata-010 (finding phlix-mobile-data-013) KEEP CLASS, hub mirror: a 429
  // from /auth/refresh is the hub rate-limiting a heal burst — the hub fronts
  // every relayed device, so it throttles harder than the server — NOT a
  // revocation. The session stands for the next dial; only the error
  // propagates. Same verdict the server lane's refreshProvesDeath now gives.
  const rateLimited = (retryAfter?: string) =>
    Object.assign(new Error('Request failed with status code 429'), {
      isAxiosError: true,
      response: {
        status: 429,
        ...(retryAfter === undefined ? {} : { headers: { 'Retry-After': retryAfter } }),
      },
    });

  const requestTimeout = (retryAfter?: string) =>
    Object.assign(new Error('Request failed with status code 408'), {
      isAxiosError: true,
      response: {
        status: 408,
        ...(retryAfter === undefined ? {} : { headers: { 'Retry-After': retryAfter } }),
      },
    });

  it('refreshHubSession: a 429 slow-down KEEPS the session (no hub sweep)', async () => {
    useHubStore.setState({ hubUrl: 'https://hub.example.com', session: warmSession(futureExpiresAt()) });
    mockedHubAuthService.hubAuthService.refresh.mockRejectedValue(rateLimited('30'));

    await expect(useHubStore.getState().refreshHubSession()).rejects.toThrow(
      'Request failed with status code 429'
    );

    expect(useHubStore.getState().session?.accessToken).toBe('hub-access-token');
    expect(mockedHubAuthService.hubAuthService.signOut).not.toHaveBeenCalled();
    expect(AsyncStorage.removeItem).not.toHaveBeenCalledWith('phlix_hub_session');
  });

  it('refreshHubSession: a Retry-After-bearing 408 KEEPS the session; a bare 408 still dies', async () => {
    useHubStore.setState({ hubUrl: 'https://hub.example.com', session: warmSession(futureExpiresAt()) });
    mockedHubAuthService.hubAuthService.refresh.mockRejectedValue(requestTimeout('120'));

    await expect(useHubStore.getState().refreshHubSession()).rejects.toThrow(
      'Request failed with status code 408'
    );

    expect(useHubStore.getState().session?.accessToken).toBe('hub-access-token');
    expect(mockedHubAuthService.hubAuthService.signOut).not.toHaveBeenCalled();

    // The exclusion is narrow: a 408 that names no window is still the
    // blanket 4xx revocation leg.
    mockedHubAuthService.hubAuthService.refresh.mockRejectedValue(requestTimeout());
    await expect(useHubStore.getState().refreshHubSession()).rejects.toThrow(
      'Request failed with status code 408'
    );
    expect(useHubStore.getState().session).toBeNull();
    expect(mockedHubAuthService.hubAuthService.signOut).toHaveBeenCalledTimes(1);
  });

  it('refresh storm: 429 keeps the pair, the NEXT heal revives it', async () => {
    // The finding's scenario on the hub lane: concurrent triggers coalesce
    // (single-flight memo), the hub throttles the leg, and the storm must
    // walk away with a live session — then heal on the next attempt.
    useHubStore.setState({ hubUrl: 'https://hub.example.com', session: warmSession(pastExpiresAt()) });
    mockedHubAuthService.hubAuthService.refresh.mockRejectedValueOnce(rateLimited('5'));

    const first = healLapsedHubSession();
    const second = healLapsedHubSession();
    await expect(Promise.all([first, second])).resolves.toEqual([false, false]);

    // One wire spent by the storm, the pair untouched.
    expect(mockedHubAuthService.hubAuthService.refresh).toHaveBeenCalledTimes(1);
    expect(mockedHubAuthService.hubAuthService.signOut).not.toHaveBeenCalled();
    expect(useHubStore.getState().session?.accessToken).toBe('hub-access-token');

    // The throttle passes; the next leg's refresh heals.
    mockedHubAuthService.hubAuthService.refresh.mockResolvedValueOnce(
      revivedSession(futureExpiresAt())
    );
    await expect(healLapsedHubSession()).resolves.toBe(true);
    expect(useHubStore.getState().session?.accessToken).toBe('new-access');
  });

  it('boot: a 429 on the revive leg DEFERS like a transport blip (no sweep)', async () => {
    // Death-class failure keeps the legacy sweep; a slow-down must NOT —
    // the marker and vault stand and the memo re-arms for the next read.
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(expiredMarker());
    mockedHubAuthService.hubAuthService.refresh.mockRejectedValue(rateLimited('60'));
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(rosterServer);

    await useHubStore.getState().loadPersistedState();

    expect(useHubStore.getState().session).toBeNull();
    expect(AsyncStorage.removeItem).not.toHaveBeenCalledWith('phlix_hub_session');
    expect(await secureStorage.getHubAccessToken()).toBe('hub-access-token');

    // Retry budget intact: the next read runs the revive through.
    const expiresAt = futureExpiresAt();
    mockedHubAuthService.hubAuthService.refresh.mockResolvedValueOnce(revivedSession(expiresAt));
    await useHubStore.getState().loadPersistedState();
    expect(useHubStore.getState().session?.accessToken).toBe('new-access');
  });

  it('fetchServers: a roster 401 heals once and REPLAYS with the revived pair', async () => {
    // Mid-life expiry between boot and use: the hub rejected the access
    // token we presented — refresh and retry the SAME roster once.
    const expiresAt = futureExpiresAt();
    useHubStore.setState({ hubUrl: 'https://hub.example.com', session: warmSession(futureExpiresAt()) });
    mockedHubAuthService.hubAuthService.listServers
      .mockRejectedValueOnce(unauthorized())
      .mockResolvedValue(rosterServer);
    mockedHubAuthService.hubAuthService.refresh.mockResolvedValue(revivedSession(expiresAt));

    await useHubStore.getState().fetchServers();

    expect(mockedHubAuthService.hubAuthService.refresh).toHaveBeenCalledTimes(1);
    expect(mockedHubAuthService.hubAuthService.refresh).toHaveBeenCalledWith(
      'https://hub.example.com',
      'hub-refresh-token'
    );
    const rosterCalls = (mockedHubAuthService.hubAuthService.listServers as jest.Mock).mock.calls;
    expect(rosterCalls).toHaveLength(2);
    expect(rosterCalls[1][1]).toEqual(expect.objectContaining({ accessToken: 'new-access' }));
    expect(useHubStore.getState().session?.accessToken).toBe('new-access');
    expect(useHubStore.getState().servers).toEqual(rosterServer);
  });

  it('fetchServers: a 401 with a DEAD refresh surfaces the original error and the sign-out', async () => {
    useHubStore.setState({ hubUrl: 'https://hub.example.com', session: warmSession(futureExpiresAt()) });
    mockedHubAuthService.hubAuthService.listServers.mockRejectedValueOnce(unauthorized());
    mockedHubAuthService.hubAuthService.refresh.mockRejectedValue(unauthorized());

    await expect(useHubStore.getState().fetchServers()).rejects.toThrow(
      'Request failed with status code 401'
    );

    // The heal disposed the pair; no replay is attempted on a dead credential.
    expect(useHubStore.getState().session).toBeNull();
    expect(useHubStore.getState().error).not.toBeNull();
    expect(mockedHubAuthService.hubAuthService.listServers).toHaveBeenCalledTimes(1);
  });

  it('healLapsedHubSession: no session → false, no wire spent', async () => {
    await expect(healLapsedHubSession()).resolves.toBe(false);
    expect(hubSessionAccessLapsed()).toBe(false);
    expect(mockedHubAuthService.hubAuthService.refresh).not.toHaveBeenCalled();
  });

  it('healLapsedHubSession: fresh session → false (blips are the ladder, not the store)', async () => {
    useHubStore.setState({ hubUrl: 'https://hub.example.com', session: warmSession(futureExpiresAt()) });
    await expect(healLapsedHubSession()).resolves.toBe(false);
    expect(hubSessionAccessLapsed()).toBe(false);
    expect(mockedHubAuthService.hubAuthService.refresh).not.toHaveBeenCalled();
  });

  it('healLapsedHubSession: lapsed session + live refresh → true, pair revived', async () => {
    const expiresAt = futureExpiresAt();
    useHubStore.setState({ hubUrl: 'https://hub.example.com', session: warmSession(pastExpiresAt()) });
    mockedHubAuthService.hubAuthService.refresh.mockResolvedValue(revivedSession(expiresAt));

    await expect(healLapsedHubSession()).resolves.toBe(true);
    expect(useHubStore.getState().session?.accessToken).toBe('new-access');
  });

  it('healLapsedHubSession: lapsed session + death-class refresh → false, pair disposed', async () => {
    useHubStore.setState({ hubUrl: 'https://hub.example.com', session: warmSession(pastExpiresAt()) });
    mockedHubAuthService.hubAuthService.refresh.mockRejectedValue(unauthorized());

    await expect(healLapsedHubSession()).resolves.toBe(false);
    expect(useHubStore.getState().session).toBeNull();
  });

  it('source pin: the heal triggers are WIRED in production paths (never dead code again)', () => {
    // finding phlix-mobile-data-004 was exactly "the refresh path exists but
    // nothing calls it". Pin the call sites at source level.
    const consumer = fs.readFileSync(
      path.resolve(__dirname, '../../syncplay/HubRelayConsumer.ts'),
      'utf8'
    );
    // Two trigger LEGS: the null-mint arm and the foreground re-arm. The mint
    // leg counts twice because hubRelay's MW-122 sync fast-path contract
    // forbids deferring a plain-token connect, so the wrapper arms the heal
    // on BOTH mint shapes (Promise result and plain result).
    expect(consumer.match(/hubSessionAccessLapsed\(\)/g)).toHaveLength(3);
    expect(consumer.match(/void healLapsedHubSession\(\);/g)).toHaveLength(3);

    const store = fs.readFileSync(
      path.resolve(__dirname, '../../store/hubStore.ts'),
      'utf8'
    );
    expect(store).toContain('hubAuthService.refresh(hubUrl, hydrated.refreshToken)');
    expect(store).toContain('await get().refreshHubSession()');
  });
});

// ============================================================================
// S-mdata-006 (finding phlix-mobile-data-032): the hub session's expiry is
// judged on ELAPSED MONOTONIC time (Hermes `performance.now()`), not on the
// wall clock. Pre-cure, both verdict sites in this file (`hubSessionAccess-
// Lapsed` and the boot revive arm) compared `expiresAt` against a fresh
// `Date.now()` read — so local trust was a function of a clock the user
// owns: a FORWARD jump expired a live session early (forced re-auth, and
// the revive arm re-ran the MOB-31 cleartext gate); a BACKWARD jump
// extended trust past the session's real server expiry. The session now
// carries an `issuedAt` + `monoIssuedMs` anchor pair (stamped by
// HubAuthService.parseSession at issuance, and RE-ANCHORED here at boot —
// the monotonic clock is process uptime, so the sanitized blob
// deliberately persists neither field), and every verdict runs through the
// shared `hubSessionIsExpired`. These cases freeze the monotonic anchor and
// shift `Date.now()` ±1h to prove both arms.
// ============================================================================
describe('hub session expiry re-anchors to elapsed monotonic time (S-mdata-006)', () => {
  const keychainMock = jest.requireMock('react-native-keychain') as {
    __resetKeychainMock: () => void;
  };

  const HOUR_MS = 3_600_000;
  const BASE_WALL_MS = 1_780_000_000_000;
  const BASE_MONO_MS = 250_000;

  let wallSpy: jest.SpyInstance<number, []>;
  let monoSpy: jest.SpyInstance<number, []>;

  const wallSeconds = () => BASE_WALL_MS / 1000;

  // A sanitized marker (the shape buildSanitizedHubBlob writes: expiresAt +
  // identity ONLY — no anchor fields, no tokens).
  const markerWith = (expiresAt: number) =>
    JSON.stringify({
      hubUrl: 'https://hub.example.com',
      session: { expiresAt, userId: 'user-123' },
      activeServerId: 'server-2',
      connectionMode: 'direct',
    });

  const rosterServer = [
    {
      serverId: 'server-2',
      serverName: 'Other Server',
      version: '0.9.0',
      status: 'online' as const,
      hostname: 'https://192.168.1.101:32400',
    },
  ];

  // A session in the shape parseSession now produces: anchored pair present.
  const anchoredSession = (expiresAt: number) => ({
    accessToken: 'hub-access-token',
    refreshToken: 'hub-refresh-token',
    expiresAt,
    issuedAt: wallSeconds(),
    monoIssuedMs: BASE_MONO_MS,
    userId: 'user-123',
  });

  beforeAll(() => {
    // Run-time installation (not collection) keeps every earlier suite in
    // this file on the real clock.
    wallSpy = jest.spyOn(Date, 'now').mockReturnValue(BASE_WALL_MS);
    monoSpy = jest.spyOn(globalThis.performance, 'now').mockReturnValue(BASE_MONO_MS);
  });

  afterAll(() => {
    wallSpy.mockRestore();
    monoSpy.mockRestore();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    wallSpy.mockReturnValue(BASE_WALL_MS);
    monoSpy.mockReturnValue(BASE_MONO_MS);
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
      lastHydrationError: null,
    });
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
    (AsyncStorage.removeItem as jest.Mock).mockResolvedValue(undefined);
    await secureStorage.storeHubTokens(
      'hub-access-token',
      'hub-refresh-token',
      'https://hub.example.com'
    );
  });

  it('hubSessionAccessLapsed: forward wall jump does NOT lapse an anchored session', () => {
    useHubStore.setState({
      hubUrl: 'https://hub.example.com',
      session: anchoredSession(wallSeconds() + 3600),
    });
    expect(hubSessionAccessLapsed()).toBe(false);

    // Owner moves the clock forward a full hour; only 60s truly elapsed.
    // Pre-cure this flipped the heal trigger and forced a re-auth leg.
    wallSpy.mockReturnValue(BASE_WALL_MS + HOUR_MS);
    monoSpy.mockReturnValue(BASE_MONO_MS + 60_000);
    expect(hubSessionAccessLapsed()).toBe(false);
  });

  it('hubSessionAccessLapsed: backward wall jump does NOT extend trust past the real TTL', () => {
    useHubStore.setState({
      hubUrl: 'https://hub.example.com',
      session: anchoredSession(wallSeconds() + 3600),
    });

    // The clock steps BACK an hour (pre-cure: the deadline recedes with it
    // and the client rides a dead bearer until the 401 heal catches it),
    // while the monotonic clock says the hour is actually up.
    wallSpy.mockReturnValue(BASE_WALL_MS - HOUR_MS);
    monoSpy.mockReturnValue(BASE_MONO_MS + HOUR_MS + 1);
    expect(hubSessionAccessLapsed()).toBe(true);
  });

  it('healLapsedHubSession: a forward-jump-only session spends NO refresh leg', async () => {
    useHubStore.setState({
      hubUrl: 'https://hub.example.com',
      session: anchoredSession(wallSeconds() + 3600),
    });
    wallSpy.mockReturnValue(BASE_WALL_MS + HOUR_MS);
    monoSpy.mockReturnValue(BASE_MONO_MS + 60_000);

    await expect(healLapsedHubSession()).resolves.toBe(false);
    expect(mockedHubAuthService.hubAuthService.refresh).not.toHaveBeenCalled();
  });

  it('boot RE-ANCHORS a restored session: the blob carries no pair, hydration stamps one', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
      markerWith(wallSeconds() + 3600)
    );
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(rosterServer);

    await useHubStore.getState().loadPersistedState();

    const session = useHubStore.getState().session;
    expect(session).not.toBeNull();
    // Anchor = the boot wall clock + the monotonic reading of the same frame.
    expect(session!.issuedAt).toBe(wallSeconds());
    expect(session!.monoIssuedMs).toBe(BASE_MONO_MS);
    expect(HubAuthService.hubSessionIsExpired(session!)).toBe(false);

    // The whole point of the re-anchor: AFTER boot, the wall clock may do
    // anything — the verdict follows the monotonic elapsed span only.
    wallSpy.mockReturnValue(BASE_WALL_MS + HOUR_MS);
    monoSpy.mockReturnValue(BASE_MONO_MS + 60_000);
    expect(hubSessionAccessLapsed()).toBe(false);

    wallSpy.mockReturnValue(BASE_WALL_MS - HOUR_MS);
    monoSpy.mockReturnValue(BASE_MONO_MS + HOUR_MS + 1);
    expect(hubSessionAccessLapsed()).toBe(true);
  });

  it('boot revive arm still fires on a genuinely lapsed envelope (anchor elapsed = 0, TTL already negative)', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
      markerWith(wallSeconds() - 5)
    );
    mockedHubAuthService.hubAuthService.refresh.mockResolvedValue({
      ...anchoredSession(wallSeconds() + 3600),
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
    });
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(rosterServer);

    await useHubStore.getState().loadPersistedState();

    expect(mockedHubAuthService.hubAuthService.refresh).toHaveBeenCalledTimes(1);
    expect(useHubStore.getState().session?.accessToken).toBe('new-access');
  });

  it('source pin: hubStore.ts carries NO raw wall-clock expiry comparison anymore', () => {
    const store = fs.readFileSync(
      path.resolve(__dirname, '../../store/hubStore.ts'),
      'utf8'
    );
    expect(store).not.toMatch(/expiresAt\s*<=\s*Math\.floor\(Date\.now\(\)/);
    expect(store).toContain('hubSessionIsExpired(hydrated)');
    expect(store).toContain('hubSessionIsExpired(session)');
  });
});

// ============================================================================
// S-mdata-003 (findings phlix-mobile-data-003 + phlix-mobile-data-049): hub
// commit discipline. Every persisted hub flip — sign-in, active-server
// switch, connection-mode toggle — now funnels through ONE awaited
// persist-commit helper in hubStore, and the durable write LEADS the memory
// patch. Pre-cure, `setActiveServer` committed the flip and then FLUNG
// `persistSession()` un-awaited, so a vault rejection was an unhandled
// rejection sitting on a half-commit (memory on the new server, disk on the
// old), and `setConnectionMode` never persisted at all, so a direct↔relay
// choice died with the process and the next boot silently re-dialed the other
// lane. The cases below drive the end state the findings demand (S-data-04
// doctrine): on reject, memory never moved, the error slot fills, and memory
// and disk agree.
// ============================================================================
describe('hubStore persist-commit discipline (S-mdata-003)', () => {
  const keychainMock = jest.requireMock('react-native-keychain') as {
    __resetKeychainMock: () => void;
    setGenericPassword: jest.Mock;
  };
  // Captured at collection time, before any case swaps it (the M-MOBILE-12
  // precedent): an assertion failure mid-swap must not poison later cases.
  const innerKeychainWrite = keychainMock.setGenericPassword.getMockImplementation();
  const HUB_ACCESS_SERVICE = 'com.phlix.mobile.hub.access';
  const BLOB_KEY = 'phlix_hub_session';

  const flipSession = {
    accessToken: 'hub-access-token',
    refreshToken: 'hub-refresh-token',
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    userId: 'user-123',
  };

  const flipRoster = [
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
      status: 'online' as const,
      hostname: 'https://192.168.1.101:32400',
    },
  ];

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

  /** The marker currently on disk, parsed (the LAST blob write). */
  function diskMarker(): Record<string, unknown> {
    const calls = (AsyncStorage.setItem as jest.Mock).mock.calls.filter(
      (c) => c[0] === BLOB_KEY
    );
    expect(calls.length).toBeGreaterThan(0);
    return JSON.parse(calls[calls.length - 1][1] as string) as Record<string, unknown>;
  }

  const signIn = async () => {
    mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(flipSession);
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(flipRoster);
    await useHubStore.getState().signInToHub(
      'https://hub.example.com',
      'testuser',
      'testpass'
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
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
      lastHydrationError: null,
    });
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
    (AsyncStorage.removeItem as jest.Mock).mockResolvedValue(undefined);
  });

  afterEach(() => {
    keychainMock.setGenericPassword.mockImplementation(innerKeychainWrite!);
  });

  it('a vault rejection on an active-server switch never moves memory (no half-commit)', async () => {
    await signIn();
    expect(useHubStore.getState().activeServerId).toBe('server-1');
    mockResetServerScopedState.mockClear();

    failHubVaultWrites();
    await useHubStore.getState().setActiveServer('server-2');

    // Memory: still the server we were on. Pre-cure this read 'server-2' —
    // the flip committed first and the write trailed it, un-awaited.
    const state = useHubStore.getState();
    expect(state.activeServerId).toBe('server-1');
    expect(state.effectiveServerUrl).toBe('https://192.168.1.100:32400');
    expect(state.serverGeneration).toBe(1);
    // The switch law stayed asleep: no cascade, no wake-up stampede for a
    // flip that never became the app's truth.
    expect(mockResetServerScopedState).not.toHaveBeenCalled();
    // The error slot carries the reason (S-data-04: never a silent loss).
    expect(state.error).toBe('keychain unavailable');
    // Disk: no marker rewrite, so it still names server-1 — memory and disk
    // agree, with no restoring code and no half-commit window.
    expect(diskMarker().activeServerId).toBe('server-1');
    expect(JSON.stringify(diskMarker())).not.toContain('server-2');
  });

  it('a successful switch rewrites the marker, so disk follows memory', async () => {
    await signIn();
    await useHubStore.getState().setActiveServer('server-2');

    expect(useHubStore.getState().activeServerId).toBe('server-2');
    expect(diskMarker().activeServerId).toBe('server-2');
    // The mode rides along unchanged: a server flip is not a mode write.
    expect(diskMarker().connectionMode).toBe('direct');
  });

  it('setConnectionMode persists through the same helper: a relay choice survives a simulated restart', async () => {
    await signIn();
    await useHubStore.getState().setConnectionMode('relay');

    // finding phlix-mobile-data-049: the toggle now WRITES. Pre-cure the blob
    // said 'direct' forever and the next boot re-dialed the LAN lane.
    const marker = diskMarker();
    expect(marker.connectionMode).toBe('relay');
    expect(marker.activeServerId).toBe('server-1');

    // Simulated process kill: memory gone, disk + vault intact.
    useHubStore.setState({
      hubUrl: null,
      session: null,
      servers: [],
      activeServerId: null,
      connectionMode: 'direct',
      effectiveServerUrl: '',
      serverGeneration: 0,
      error: null,
    });
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(JSON.stringify(marker));
    await useHubStore.getState().loadPersistedState();

    expect(useHubStore.getState().connectionMode).toBe('relay');
    expect(useHubStore.getState().effectiveServerUrl).toBe(
      'https://relay.phlix.app/relay/server-1'
    );
  });

  it('a vault rejection on a mode toggle leaves memory and disk on the previous lane', async () => {
    await signIn();
    failHubVaultWrites();
    await useHubStore.getState().setConnectionMode('relay');

    const state = useHubStore.getState();
    expect(state.connectionMode).toBe('direct');
    expect(state.effectiveServerUrl).toBe('https://192.168.1.100:32400');
    expect(state.error).toBe('keychain unavailable');
    expect(diskMarker().connectionMode).toBe('direct');
  });

  it('signInToHub awaits the persist BEFORE committing the store patch (order exemplar)', async () => {
    let memoryAtWrite: unknown = 'no-write';
    (AsyncStorage.setItem as jest.Mock).mockImplementation(async () => {
      // The moment the marker fires, memory must still be the PRE-sign-in
      // state — the write leads, the patch trails (useAuthStore.ts:146-152
      // is the exemplar this bullet names).
      memoryAtWrite = useHubStore.getState().session;
    });
    mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(flipSession);
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(flipRoster);

    await useHubStore.getState().signInToHub('https://hub.example.com', 'u', 'p');

    expect(memoryAtWrite).toBeNull();
    // …and once the awaited write settles, the patch is in.
    expect(useHubStore.getState().session).toEqual(flipSession);
    expect(useHubStore.getState().activeServerId).toBe('server-1');
  });

  it('a vault rejection at sign-in leaves memory signed out, the error slot filled, and no marker written', async () => {
    mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(flipSession);
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(flipRoster);
    failHubVaultWrites();

    await expect(
      useHubStore.getState().signInToHub('https://hub.example.com', 'u', 'p')
    ).rejects.toThrow('keychain unavailable');

    const state = useHubStore.getState();
    expect(state.hubUrl).toBeNull();
    expect(state.session).toBeNull();
    expect(state.activeServerId).toBeNull();
    expect(state.effectiveServerUrl).toBe('');
    expect(state.error).toBe('keychain unavailable');
    expect(state.isLoading).toBe(false);
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    // The hub answer never became the app's session, so the switch law never
    // fired either (pre-cure the cascade ran BEFORE the write, so a rejected
    // sign-in dropped every cached row for a session that did not exist).
    expect(mockResetServerScopedState).not.toHaveBeenCalled();
  });

  it('re-selecting the active server or the current mode writes nothing (no persist churn)', async () => {
    await signIn();
    (AsyncStorage.setItem as jest.Mock).mockClear();

    await useHubStore.getState().setActiveServer('server-1');
    await useHubStore.getState().setConnectionMode('direct');

    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    expect(useHubStore.getState().activeServerId).toBe('server-1');
    expect(useHubStore.getState().connectionMode).toBe('direct');
  });

  it('source pin: all three persisted flips funnel through ONE awaited persist-commit helper', () => {
    const store = fs.readFileSync(
      path.resolve(__dirname, '../../store/hubStore.ts'),
      'utf8'
    );
    // Three store actions, one seam, every leg awaited.
    expect(store.match(/await persistCommit\(/g)).toHaveLength(3);
    // `persistSession` is awaited DIRECTLY exactly once — by
    // refreshHubSession, the credential-taxonomy leg documented on
    // persistCommit (its catch owns the disposal).
    expect(store.match(/await persistSession\(/g)).toHaveLength(1);
    // The S-mdata-003 bug shape: a `persistSession(...)` STATEMENT with no
    // await in front of it (the flung half-commit) is gone.
    expect(store).not.toMatch(/^\s*persistSession\(/m);
    // Honest async signatures — the interface no longer lies about `void`,
    // which is what made the floating call site invisible (S-data-09).
    expect(store).toContain('setActiveServer: (serverId: string) => Promise<void>;');
    expect(store).toContain('setConnectionMode: (mode: ConnectionMode) => Promise<void>;');
    // The mode is a PARAMETER of the writer, never a live read inside it:
    // the write trails nothing now, so a live read would stamp the blob with
    // the lane the flip is trying to leave behind.
    expect(store).not.toContain('const { connectionMode } = useHubStore.getState();');
  });

  it('source pin: the UI doors discharge the now-async actions instead of floating them', () => {
    const switcher = fs.readFileSync(
      path.resolve(__dirname, '../../components/ServerSwitcher.tsx'),
      'utf8'
    );
    const settings = fs.readFileSync(
      path.resolve(__dirname, '../../screens/SettingsScreen.tsx'),
      'utf8'
    );
    expect(switcher.match(/void setActiveServer\(/g)).toHaveLength(2);
    expect(switcher.match(/void setConnectionMode\(/g)).toHaveLength(2);
    expect(settings.match(/void setConnectionMode\(/g)).toHaveLength(2);
    // No bare (floating) call survives at either door.
    expect(switcher).not.toMatch(/^\s*setActiveServer\(/m);
    expect(switcher).not.toMatch(/\(\) => setConnectionMode\(/);
    expect(settings).not.toMatch(/\(\) => setConnectionMode\(/);
  });
});

// ============================================================================
// S-mdata-005 (findings mobile-data-018 + mobile-data-046): the hub origin is
// PARSED AT THE STORE BOUNDARY. Pre-cure, hubStore persisted whatever raw
// string the caller typed: a scheme-less 'hub.example.com' rode into the
// marker and came back next boot as the baseURL join `hub.example.com/api/…`
// (invalid), and the class-side belt's case-sensitive prefix compare turned
// 'HTTP://host' into the garbage 'https://HTTP://host'. The cure: signInToHub
// runs the exported normalizeHubUrl before ANY wire leg, persist, or state
// commit, and the restore gate runs restoredHubUrl — scheme-less legacy blobs
// self-heal, foreign-scheme blobs are refused, and the committed state only
// ever holds a normalized http(s) origin, which is what
// hubRestAuthority.hubProxyRoot() joins into config.baseURL (client.ts).
// ============================================================================
describe('hub origin parsed at the store boundary (S-mdata-005)', () => {
  const keychainMock = jest.requireMock('react-native-keychain') as {
    __resetKeychainMock: () => void;
  };
  const BLOB_KEY = 'phlix_hub_session';

  const mSession = {
    accessToken: 'hub-access-token',
    refreshToken: 'hub-refresh-token',
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    userId: 'user-123',
  };

  const mRoster = [
    {
      serverId: 'server-1',
      serverName: 'My Server',
      version: '1.0.0',
      status: 'online' as const,
      hostname: 'https://192.168.1.100:32400',
    },
  ];

  /** The marker currently on disk, parsed (the LAST blob write). */
  function diskMarker(): Record<string, unknown> {
    const calls = (AsyncStorage.setItem as jest.Mock).mock.calls.filter(
      (c) => c[0] === BLOB_KEY
    );
    expect(calls.length).toBeGreaterThan(0);
    return JSON.parse(calls[calls.length - 1][1] as string) as Record<string, unknown>;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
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
      lastHydrationError: null,
    });
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
    (AsyncStorage.removeItem as jest.Mock).mockResolvedValue(undefined);
    jest.spyOn(secureStorage, 'getHubIssuedHost').mockResolvedValue('hub.example.com');
  });

  it("sign-in with a scheme-less 'hub.example.com' persists and commits 'https://hub.example.com'", async () => {
    mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mSession);
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mRoster);
    // The vault write is observed (jest spies keep the real implementation)
    // so the PIN argument can be pinned: the minted-origin stamp must ride
    // the NORMALIZED origin, or the next boot's MOB-8 check would refuse it.
    const storeSpy = jest.spyOn(secureStorage, 'storeHubTokens');

    await useHubStore.getState().signInToHub('hub.example.com', 'u', 'p');

    // The wire legs run against the NORMALIZED origin, not the typed string.
    expect(mockedHubAuthService.hubAuthService.signIn).toHaveBeenCalledWith(
      'https://hub.example.com',
      'u',
      'p'
    );
    const state = useHubStore.getState();
    expect(state.hubUrl).toBe('https://hub.example.com');
    // The marker holds the normalized origin, so the next boot's
    // hubProxyRoot() join is a valid https root.
    expect(diskMarker().hubUrl).toBe('https://hub.example.com');
    expect(storeSpy.mock.calls[0][2]).toBe('https://hub.example.com');
  });

  it("sign-in with 'HTTP://hub.example.com' normalizes the scheme (no 'https://HTTP://host' garbage)", async () => {
    mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mSession);
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mRoster);

    await useHubStore.getState().signInToHub('HTTP://hub.example.com', 'u', 'p');

    // Case-insensitive prefix compare: the explicit http scheme survives,
    // lower-cased — it is NOT treated as scheme-less and re-prefixed. The
    // pre-cure garbage shape was 'https://HTTP://host'.
    const state = useHubStore.getState();
    expect(state.hubUrl).toBe('http://hub.example.com');
    expect(state.hubUrl).not.toMatch(/^https:\/\/HTTP/i);
    expect(diskMarker().hubUrl).toBe('http://hub.example.com');
    expect(mockedHubAuthService.hubAuthService.signIn).toHaveBeenCalledWith(
      'http://hub.example.com',
      'u',
      'p'
    );
  });

  it('relay-mode hubProxyRoot joins a valid origin after a scheme-less sign-in', async () => {
    mockedHubAuthService.hubAuthService.signIn.mockResolvedValue(mSession);
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mRoster);
    await useHubStore.getState().signInToHub('hub.example.com', 'u', 'p');
    await useHubStore.getState().setConnectionMode('relay');

    // hubRestAuthority.hubProxyRoot() is `trimTrailingSlash(state.hubUrl) +
    // '/api/v1/servers/{id}/proxy'` — with the boundary-normalized state it
    // can only ever produce an absolute http(s) root for client.ts:636's
    // baseURL join.
    const proxyRoot =
      useHubStore.getState().hubUrl!.replace(/\/+$/, '') +
      '/api/v1/servers/' +
      encodeURIComponent(useHubStore.getState().activeServerId!) +
      '/proxy';
    expect(proxyRoot).toBe(
      'https://hub.example.com/api/v1/servers/server-1/proxy'
    );
  });

  it("a legacy scheme-less blob self-heals at restore: 'hub.example.com' → 'https://hub.example.com'", async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
      JSON.stringify({
        hubUrl: 'hub.example.com',
        session: mSession,
        activeServerId: 'server-1',
        connectionMode: 'direct',
      })
    );
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mRoster);

    await useHubStore.getState().loadPersistedState();

    const state = useHubStore.getState();
    expect(state.session).not.toBeNull();
    expect(state.hubUrl).toBe('https://hub.example.com');
    // The legacy-pair migration rewrite puts the healed origin back on disk.
    expect(diskMarker().hubUrl).toBe('https://hub.example.com');
  });

  it("an 'HTTP://' blob normalizes at restore (lower-cased scheme, no double prefix)", async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
      JSON.stringify({
        hubUrl: 'HTTP://hub.example.com',
        session: mSession,
        activeServerId: 'server-1',
        connectionMode: 'direct',
      })
    );
    mockedHubAuthService.hubAuthService.listServers.mockResolvedValue(mRoster);

    await useHubStore.getState().loadPersistedState();

    expect(useHubStore.getState().hubUrl).toBe('http://hub.example.com');
  });

  it('the restore gate REFUSES a foreign-scheme hubUrl (no session, no wire)', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
      JSON.stringify({
        hubUrl: 'ftp://hub.example.com',
        session: mSession,
        activeServerId: 'server-1',
        connectionMode: 'direct',
      })
    );

    await useHubStore.getState().loadPersistedState();

    const state = useHubStore.getState();
    expect(state.hubUrl).toBeNull();
    expect(state.session).toBeNull();
    expect(mockedHubAuthService.hubAuthService.listServers).not.toHaveBeenCalled();
  });

  it('source pin: both store-boundary writes run the shared belt, never the raw string', () => {
    const store = fs.readFileSync(
      path.resolve(__dirname, '../../store/hubStore.ts'),
      'utf8'
    );
    // Sign-in normalizes BEFORE signIn/listServers/persist/commit.
    expect(store).toContain('const normalizedHubUrl = normalizeHubUrl(hubUrl);');
    expect(store).toContain('hubAuthService.signIn(normalizedHubUrl');
    expect(store).toContain('persistSession(normalizedHubUrl');
    expect(store).toContain('hubUrl: normalizedHubUrl,');
    // Restore parses through the gate helper; the raw value never reaches the
    // envelope body.
    expect(store).toContain('const hubUrl = restoredHubUrl(rawHubUrl);');
    expect(store).toContain('hubUrl !== null &&');
    // The old raw-string gate is gone.
    expect(store).not.toMatch(/typeof hubUrl === 'string' &&\s*hubUrl !== ''/);
  });
});
