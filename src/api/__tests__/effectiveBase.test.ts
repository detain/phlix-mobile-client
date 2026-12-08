/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/__tests__/effectiveBase.test.ts
// S-data-23 (findings phlix-mobile-data-009/027) — the single effective REST
// base. Before this seam, session-create/progress/catalog REST legs dialed
// the LOGIN server (settings.serverUrl) while the syncplay WS lane dialed the
// hub-active server; a watch party on another host split its lanes and its
// signed URLs verified against a host that never minted them. The dead
// hubAwareClient.ts phantom (no consumers, bare global axios, no timeout) is
// deleted by the same step. These pins hold the three resolution arms:
//   1. relay mode            → the hub relay-proxy root, hub bearer only;
//   2. direct same-origin    → the roster URL, vault token keeps riding;
//   3. everything else       → the login root, fail-closed, legacy untouched.
// Fix1 (review r1 MAJOR): the IDENTITY PLANE (/auth/**, webauthn and quick-
// connect included) is exempt from arms 1/2 at both doors, and the SYNC door
// is login-pure — a persisted relay state can never strand sign-in or the
// vault refresh leg on a proxy that structurally 403s auth verbs. MINOR-2:
// the awaited door reports its resolved root through the M-MOBILE-51 seam.
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  setActiveSessionId,
  setRestBaseAuthority,
  getApiBaseUrl,
  buildRequestHeaders,
  absolutizeApiPathAsync,
  refreshAccessToken,
  type RestBaseAuthority,
} from '../client';
import { secureStorage } from '../../services/SecureStorage';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useConnectionSecurityStore } from '../../stores/useConnectionSecurityStore';

const mockedAxios = axios as jest.Mocked<typeof axios>;

const keychainMock = jest.requireMock('react-native-keychain') as {
  __resetKeychainMock: () => void;
};

const PROXY_ROOT = 'https://hub.example/api/v1/servers/srv-1/proxy';

// The ApiClient is constructed at import time; capture its interceptors the
// same way client.test.ts does (BEFORE any clearAllMocks wipes the records).
let requestInterceptor: (config: any) => Promise<any>;
let responseErrorInterceptor: (error: any) => Promise<any>;
beforeAll(() => {
  const instance = mockedAxios.create();
  requestInterceptor = (
    instance.interceptors.request.use as unknown as jest.Mock
  ).mock.calls[0][0];
  responseErrorInterceptor = (
    instance.interceptors.response.use as unknown as jest.Mock
  ).mock.calls[0][1];
});

const makeHeaders = () => {
  const headerStore: Record<string, string> = {};
  return {
    headers: {
      set: (obj: Record<string, string>) => Object.assign(headerStore, obj),
      Authorization: undefined as string | undefined,
      _store: headerStore,
    },
  };
};

const relayAuthority = (overrides: Partial<RestBaseAuthority> = {}): RestBaseAuthority => ({
  hubProxyRoot: () => PROXY_ROOT,
  activeServerRoot: () => null,
  hubAccessToken: () => 'hub-bearer-1',
  refreshHubToken: async () => null,
  vaultMatchesActiveHost: async () => false,
  ...overrides,
});

const legacyAuthority = (root: string | null, sameHost: boolean): RestBaseAuthority => ({
  hubProxyRoot: () => null,
  activeServerRoot: () => root,
  hubAccessToken: () => null,
  refreshHubToken: async () => null,
  vaultMatchesActiveHost: async () => sameHost,
});

describe('S-data-23 — relay arm: REST dials the hub relay-proxy', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    secureStorage.__resetMigrationLatchForTests();
    await AsyncStorage.clear();
    setActiveSessionId(undefined);
    await useSettingsStore.getState().setServerUrl('https://login.example');
    await secureStorage.storeTokens('vault-tok', 'vault-ref', 'https://login.example');
  });

  afterEach(() => {
    setRestBaseAuthority(null);
  });

  it('a path call re-resolves baseURL to the hub proxy and carries the HUB bearer, not the vault', async () => {
    setRestBaseAuthority(relayAuthority());
    const config: any = { url: '/playback/sessions', method: 'post', ...makeHeaders() };

    await requestInterceptor(config);

    expect(config.baseURL).toBe(`${PROXY_ROOT}/api/v1`);
    // The vault SERVER JWT stays home: the hub-proxy route authenticates with
    // the hub SESSION bearer (and the hub strips client Authorization at the
    // tunnel boundary anyway — there is nothing legit to ride).
    expect(config.headers._store.Authorization).toBe('Bearer hub-bearer-1');
    // Non-credential device law still applies on the proxy lane.
    expect(config.headers._store['X-Phlix-Device-Type']).toBeTruthy();
  });

  it('the sync door stays LOGIN-PURE under a relay authority (r1 MAJOR law)', () => {
    // Identity/raw lanes (AuthManager base pin, /auth/logout, the Live TV
    // resolve) ride the sync door; a relay-arm re-home there strands the
    // whole identity plane on a proxy that 403s auth verbs — permanently,
    // because the hub session persists independently of the vault.
    setRestBaseAuthority(relayAuthority());
    expect(getApiBaseUrl()).toBe('https://login.example/api/v1');
  });

  it('identity-plane path legs keep the LOGIN root and the vault pin — the hub bearer never arms on them', async () => {
    setRestBaseAuthority(relayAuthority());
    const legs = [
      '/auth/login',
      '/auth/register',
      '/auth/refresh',
      '/auth/me',
      '/auth/webauthn/login/options',
      '/auth/quick-connect/AB12/status',
    ];
    for (const url of legs) {
      const config: any = { url, method: 'post', ...makeHeaders() };
      await requestInterceptor(config);
      expect(config.baseURL).toBe('https://login.example/api/v1');
      expect(config.headers._store.Authorization).toBe('Bearer vault-tok');
    }
  });

  it('the vault refresh leg still dials the login root under a relay authority (aggravator regression)', async () => {
    // Pre-cure, hostOf(getBaseUrl()) resolved to the HUB host in relay mode,
    // so the per-origin check threw a local refusal — which
    // refreshProvesDeath() classes as proof of death — wiping a healthy vault
    // on an unrelated 401. Post-cure the leg is login-pure: it refreshes,
    // re-pins to the login base, and never touches the hub.
    setRestBaseAuthority(relayAuthority());
    mockedAxios.post.mockResolvedValueOnce({
      data: { access_token: 'acc-rot', refresh_token: 'ref-rot' },
    });

    await expect(refreshAccessToken()).resolves.toBe('acc-rot');

    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    expect(mockedAxios.post.mock.calls[0][0]).toBe(
      'https://login.example/api/v1/auth/refresh',
    );
    expect(await secureStorage.getAccessToken()).toBe('acc-rot');
  });

  it('the awaited door reports its resolved root through the connection-security seam (r1 MINOR-2)', async () => {
    // An http:// hub-proxy root is exactly the cleartext fact the M-MOBILE-51
    // banner exists to surface — the async door must mark it, not only the
    // sync login lane.
    useConnectionSecurityStore.getState().resetLanes();
    setRestBaseAuthority(
      relayAuthority({ hubProxyRoot: () => 'http://hub.example/api/v1/servers/srv-1/proxy' }),
    );
    const config: any = { url: '/libraries', method: 'get', ...makeHeaders() };

    await requestInterceptor(config);

    expect(useConnectionSecurityStore.getState().cleartext.rest).toBe(true);
  });

  it('server-relative signed paths absolutize onto the proxy host (signed-URL hosts match)', async () => {
    setRestBaseAuthority(relayAuthority());
    const signed = '/hls/28ca880d/job/media_v0.m3u8?exp=1800000000&sig=dGVzdA';

    await expect(absolutizeApiPathAsync(signed)).resolves.toBe(`${PROXY_ROOT}${signed}`);
  });

  it('a 401 on a proxy leg rotates the HUB session through the authority — the vault refresh leg never fires', async () => {
    const refreshHubToken = jest.fn(async () => 'hub-bearer-2');
    setRestBaseAuthority(relayAuthority({ refreshHubToken }));
    const original = {
      url: '/playback/sessions/s1/progress',
      method: 'post',
      baseURL: `${PROXY_ROOT}/api/v1`,
      headers: {
        Authorization: 'Bearer hub-bearer-1',
        delete(this: Record<string, unknown>, key: string) {
          delete this[key];
        },
      },
    };

    // The mocked instance is not callable, so the re-dispatch itself fails
    // and the ORIGINAL error surfaces — the repo's existing 401 pins share
    // this shape. What is under test is the ROUTING before the replay.
    await expect(
      responseErrorInterceptor({ response: { status: 401 }, config: original }),
    ).rejects.toBeTruthy();

    expect(refreshHubToken).toHaveBeenCalledTimes(1);
    // The vault `/auth/refresh` POST (global axios mock) must NOT fire on a
    // proxy 401 — the server refresh pair is not this lane's business.
    expect(mockedAxios.post).not.toHaveBeenCalled();
    // The stale bearer was dropped so the replay re-arms through the
    // request interceptor instead of pinning a dead credential.
    expect(original.headers.Authorization).toBeUndefined();
  });

  it('a refused hub rotation rejects with the original error and leaves the vault intact', async () => {
    setRestBaseAuthority(relayAuthority({ refreshHubToken: async () => null }));
    const original = {
      url: '/playback/sessions/s1/progress',
      method: 'post',
      baseURL: `${PROXY_ROOT}/api/v1`,
      headers: {
        Authorization: 'Bearer hub-bearer-1',
        delete(this: Record<string, unknown>, key: string) {
          delete this[key];
        },
      },
    };
    const err = { response: { status: 401 }, config: original };

    await expect(responseErrorInterceptor(err)).rejects.toBe(err);
    expect(await secureStorage.getAccessToken()).toBe('vault-tok');
    expect(mockedAxios.post).not.toHaveBeenCalled();
  });
});

describe('S-data-23 — direct arm: roster URL only when it IS the vault host', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    secureStorage.__resetMigrationLatchForTests();
    await AsyncStorage.clear();
    setActiveSessionId(undefined);
  });

  afterEach(() => {
    setRestBaseAuthority(null);
  });

  it('same-origin roster URL re-points the base and the vault token keeps riding under the existing pin', async () => {
    await useSettingsStore.getState().setServerUrl('https://old.example');
    // The vault was minted by the SAME server the hub roster lists under
    // another URL — a legit re-address, not a credential ride.
    await secureStorage.storeTokens('vault-tok', 'vault-ref', 'https://roster.example:8096');
    setRestBaseAuthority(legacyAuthority('https://roster.example:8096', true));
    const config: any = { url: '/media/1', method: 'get', ...makeHeaders() };

    await requestInterceptor(config);

    expect(config.baseURL).toBe('https://roster.example:8096/api/v1');
    expect(config.headers._store.Authorization).toBe('Bearer vault-tok');
  });

  it('a foreign direct host does NOT capture the base — the login root keeps serving and the vault never leaves its minting host', async () => {
    await useSettingsStore.getState().setServerUrl('https://login.example');
    await secureStorage.storeTokens('vault-tok', 'vault-ref', 'https://login.example');
    setRestBaseAuthority(legacyAuthority('https://other.example', false));
    const config: any = { url: '/libraries', method: 'get', ...makeHeaders() };

    await requestInterceptor(config);

    expect(config.baseURL).toBe('https://login.example/api/v1');
    expect(config.headers._store.Authorization).toBe('Bearer vault-tok');
  });
});

describe('S-data-23 — back-compat: no authority installed = pure legacy base', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    secureStorage.__resetMigrationLatchForTests();
    await AsyncStorage.clear();
    setActiveSessionId(undefined);
    await useSettingsStore.getState().setServerUrl('https://login.example');
    await secureStorage.storeTokens('vault-tok', 'vault-ref', 'https://login.example');
    setRestBaseAuthority(null);
  });

  it('interceptor output is the old login base + vault pin, byte for byte', async () => {
    const config: any = { url: '/playback/sessions', method: 'post', ...makeHeaders() };

    await requestInterceptor(config);

    expect(config.baseURL).toBe('https://login.example/api/v1');
    expect(config.headers._store.Authorization).toBe('Bearer vault-tok');
  });

  it('the raw fetch door stays on its per-origin pin untouched by the seam', async () => {
    const headers = await buildRequestHeaders('https://attacker.example/x');
    expect(headers.Authorization).toBeUndefined();
    const sameHost = await buildRequestHeaders('https://login.example/x');
    expect(sameHost.Authorization).toBe('Bearer vault-tok');
  });
});
