/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/__tests__/proxyReplay.test.ts
// S-mdata-011 (finding phlix-mobile-data-017): the PROXY arm of the 401
// success-replay law. S-data-30 gave the VAULT arm its replay pins by
// replacing the shared jest.setup.js mock with a file-level CALLABLE
// instance (client.ts re-dispatches with `return this.client(originalRequest)`,
// which TypeErrors against the setup mock's plain object). The hub-proxy leg
// — rotate the hub session through the authority, DELETE the stale bearer,
// re-dial so the request interceptor re-arms the FRESH one — has never been
// driven past the rotation: effectiveBase.test.ts pins the ROUTING before the
// replay and explicitly relies on the re-dispatch failing there. This file
// ports client.test.ts's callable-mock shape (same create()→shared-instance
// wiring, same module-level post the vault leg dials) so the proxy success
// leg becomes fundable, and pins:
//   1. refreshHubToken resolves → the ORIGINAL request re-dials EXACTLY ONCE
//      and the second dial carries the FRESH hub bearer (not the deleted/
//      stale header);
//   2. a replay that answers 401 AGAIN stops via the _retry latch — one
//      rotation, one re-dial, the second 401 surfaces to the caller;
//   3. hubRefreshPromise is single-flight, symmetric to the vault branch's
//      refreshPromise pin (S-data-30): concurrent proxy 401s share ONE hub
//      rotation and all still replay.
// Mutation law this suite exists to enforce: a replay that rotates the
// header but never re-dials must REDDEN this file — the re-dial count is
// pinned, not inferred.
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  setActiveSessionId,
  setRestBaseAuthority,
  type RestBaseAuthority,
} from '../client';
import { secureStorage } from '../../services/SecureStorage';
import { useSettingsStore } from '../../stores/useSettingsStore';

// File-level axios mock — ported verbatim from client.test.ts (S-data-30):
// the created instance is itself a callable function (axios's real contract)
// and every replay lands on the observable __replay spy. `axiosMock.post ===
// instance.post`, so the vault refresh leg still dials the observable global
// POST — which the proxy pins below use to prove it NEVER fires.
jest.mock('axios', () => {
  const instance: any = (...args: unknown[]) => instance.__replay(...args);
  instance.get = jest.fn();
  instance.post = jest.fn();
  instance.put = jest.fn();
  instance.delete = jest.fn();
  instance.__replay = jest.fn(async (config: any) => ({
    status: 200,
    data: { replayedWith: config?.headers?.Authorization },
  }));
  instance.interceptors = {
    request: { use: jest.fn() },
    response: { use: jest.fn() },
  };
  const axiosMock: any = jest.fn((...args: unknown[]) => instance(...args));
  axiosMock.create = jest.fn(() => instance);
  axiosMock.post = instance.post; // SAME fn the vault refresh leg dials
  axiosMock.get = instance.get;
  axiosMock.interceptors = instance.interceptors;
  axiosMock.isAxiosError = jest.fn(
    (e: any) => !!(e && typeof e === 'object' && e.isAxiosError === true)
  );
  return axiosMock;
});

const mockedAxios = axios as jest.Mocked<typeof axios>;

const keychainMock = jest.requireMock('react-native-keychain') as {
  __resetKeychainMock: () => void;
};

const PROXY_ROOT = 'https://hub.example/api/v1/servers/srv-1/proxy';

// The live hub bearer behind the authority. The rotation leg flips it; the
// request interceptor re-reads hubAccessToken() per dial, so a RE-DIAL after
// rotation arms the fresh value while the failed original carried the stale
// one — the exact discrimination this suite pins.
let hubBearer = 'hub-bearer-1';

// Importing ../client constructed the ApiClient on the shared mocked instance;
// capture its interceptors the way client.test.ts does (BEFORE any
// clearAllMocks wipes the records).
let requestInterceptor: (config: any) => Promise<any>;
let responseErrorInterceptor: (error: any) => Promise<any>;
beforeAll(() => {
  const instance = mockedAxios.create() as unknown as {
    __replay: jest.Mock;
    interceptors: {
      request: { use: jest.Mock };
      response: { use: jest.Mock };
    };
  };
  requestInterceptor = instance.interceptors.request.use.mock.calls[0][0];
  responseErrorInterceptor = instance.interceptors.response.use.mock.calls[0][1];
  // Unlike client.test.ts's static spy, the replay here PASSES THE CONFIG
  // BACK THROUGH THE REQUEST INTERCEPTOR — what a real `this.client(config)`
  // re-dispatch does: axios re-runs the request interceptors, which re-resolve
  // the base and re-arm credentials through effectiveHeaders. That makes the
  // SECOND dial's Authorization observable, so the pins below can tell the
  // fresh hub bearer from the deleted/stale header instead of trusting the
  // rotation merely happened. (mockClear via clearAllMocks keeps this
  // implementation; only mockReset would drop it.)
  instance.__replay.mockImplementation(async (config: any) => {
    const armed = await requestInterceptor(config);
    const headers = armed?.headers as
      | { _store?: Record<string, string>; Authorization?: string }
      | undefined;
    const dialed = headers?._store?.Authorization ?? headers?.Authorization;
    return { status: 200, data: { dialedWith: dialed } };
  });
});

const relayAuthority = (
  overrides: Partial<RestBaseAuthority> = {},
): RestBaseAuthority => ({
  hubProxyRoot: () => PROXY_ROOT,
  activeServerRoot: () => null,
  hubAccessToken: () => hubBearer,
  refreshHubToken: async () => null,
  vaultMatchesActiveHost: async () => false,
  ...overrides,
});

// A config exactly as a relay-arm dial would have left it (S-mdata-009): the
// request-scoped proxy stamp the 401 branch reads, the stale hub bearer as
// the direct header the failed dial carried, and the same set/delete/_store
// header shape the request interceptor and the delete leg act on.
const makeProxyConfig = (): Record<string, any> => {
  const store: Record<string, string> = {};
  return {
    url: '/playback/sessions/s1/progress',
    method: 'post',
    baseURL: `${PROXY_ROOT}/api/v1`,
    __phlixDial: { dial: 'proxy', root: PROXY_ROOT, token: 'hub-bearer-1' },
    headers: {
      Authorization: 'Bearer hub-bearer-1',
      set: (obj: Record<string, string>) => Object.assign(store, obj),
      delete(this: Record<string, any>, key: string) {
        delete this[key];
        if (this._store) {
          delete this._store[key];
        }
      },
      _store: store,
    },
  };
};

// The ApiClient's own instance (constructor's axios.create at import time)
// is what this.client(originalRequest) calls; the file-level mock exposes
// every such call on the __replay spy.
const replaySpy = () =>
  (mockedAxios.create() as unknown as { __replay: jest.Mock }).__replay;

describe('S-mdata-011 — proxy 401 success replay (hub arm of S-data-30)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    secureStorage.__resetMigrationLatchForTests();
    await AsyncStorage.clear();
    setActiveSessionId(undefined);
    hubBearer = 'hub-bearer-1';
    await useSettingsStore.getState().setServerUrl('https://login.example');
    await secureStorage.storeTokens('vault-tok', 'vault-ref', 'https://login.example');
  });

  afterEach(() => {
    setRestBaseAuthority(null);
  });

  it('rotation resolves → the ORIGINAL request re-dials EXACTLY ONCE and the second dial carries the FRESH hub bearer', async () => {
    const refreshHubToken = jest.fn(async () => {
      hubBearer = 'hub-bearer-2';
      return 'hub-bearer-2';
    });
    setRestBaseAuthority(relayAuthority({ refreshHubToken }));
    const config = makeProxyConfig();

    const replayed = await responseErrorInterceptor({
      response: { status: 401 },
      config,
    });

    // Rotation ran exactly once through the authority…
    expect(refreshHubToken).toHaveBeenCalledTimes(1);
    // …and the VAULT `/auth/refresh` POST (module-level axios.post) never
    // fired: the hub lane is not the refresh pair's business.
    expect(mockedAxios.post).not.toHaveBeenCalled();
    // The stale bearer was deleted off the shared config before re-dispatch,
    // and the loop latch went on.
    expect(config.headers.Authorization).toBeUndefined();
    expect(config._retry).toBe(true);
    // THE re-dial: exactly one instance call, made with the SAME config
    // object. This count is the mutation fence — a replay that rotates the
    // header but never re-dials dies right here.
    const replay = replaySpy();
    expect(replay).toHaveBeenCalledTimes(1);
    expect(replay).toHaveBeenCalledWith(config);
    // The second dial rode the FRESH hub bearer, re-armed by the request
    // interceptor through the authority — not the deleted/stale header.
    expect(config.headers._store.Authorization).toBe('Bearer hub-bearer-2');
    expect(replayed).toEqual({
      status: 200,
      data: { dialedWith: 'Bearer hub-bearer-2' },
    });
    // The replayed success reached the ORIGINAL caller; the vault pair is
    // untouched — a hub rotation never spends the server refresh.
    expect(await secureStorage.getAccessToken()).toBe('vault-tok');
    expect(await secureStorage.getRefreshToken()).toBe('vault-ref');
  });

  it('a replay that answers 401 AGAIN rejects — the _retry latch stops the loop, rotation ran once', async () => {
    const refreshHubToken = jest.fn(async () => {
      hubBearer = 'hub-bearer-2';
      return 'hub-bearer-2';
    });
    setRestBaseAuthority(relayAuthority({ refreshHubToken }));
    const config = makeProxyConfig();
    const replay = replaySpy();
    // The FRESH bearer also answers 401: the replay's failure re-enters the
    // same interceptor carrying the already-latched config.
    replay.mockImplementationOnce(() =>
      Promise.resolve().then(() =>
        responseErrorInterceptor({
          config,
          response: { status: 401, data: { error: 'still bad' } },
        }),
      ),
    );

    await expect(
      responseErrorInterceptor({ response: { status: 401 }, config }),
    ).rejects.toMatchObject({
      response: { status: 401, data: { error: 'still bad' } },
    });

    // The counters prove the loop died where it must: ONE rotation, ONE
    // re-dial, and the second 401 sailed past the guard because _retry was
    // already latched on the shared config.
    expect(refreshHubToken).toHaveBeenCalledTimes(1);
    expect(replay).toHaveBeenCalledTimes(1);
    expect(config._retry).toBe(true);
    // Still no vault leg, and the pair survives the hub's double refusal.
    expect(mockedAxios.post).not.toHaveBeenCalled();
    expect(await secureStorage.getAccessToken()).toBe('vault-tok');
  });

  it('three concurrent proxy 401s coalesce into ONE rotation (hubRefreshPromise, symmetric to the vault single-flight) and all three originals re-dial', async () => {
    const refreshHubToken = jest.fn(async () => {
      // Yield so all three interceptor legs reach refreshHubToken() while the
      // flight is still up — the latch must coalesce, not serialize.
      await Promise.resolve();
      hubBearer = 'hub-bearer-2';
      return 'hub-bearer-2';
    });
    setRestBaseAuthority(relayAuthority({ refreshHubToken }));
    const configs = [makeProxyConfig(), makeProxyConfig(), makeProxyConfig()];

    const results = await Promise.all(
      configs.map((config) =>
        responseErrorInterceptor({ response: { status: 401 }, config }),
      ),
    );

    // The defining pin of the hub side of S-data-23's single-flight: three
    // victims of the SAME lapsed hub session share ONE rotation…
    expect(refreshHubToken).toHaveBeenCalledTimes(1);
    expect(mockedAxios.post).not.toHaveBeenCalled();
    // …and all three originals still re-dial, each armed with the winner's
    // fresh bearer. A per-401 rotation would hammer the hub session endpoint
    // with two doomed concurrent rotates.
    const replay = replaySpy();
    expect(replay).toHaveBeenCalledTimes(3);
    for (let i = 0; i < configs.length; i++) {
      expect(configs[i]._retry).toBe(true);
      expect(configs[i].headers._store.Authorization).toBe('Bearer hub-bearer-2');
      expect(results[i]).toEqual({
        status: 200,
        data: { dialedWith: 'Bearer hub-bearer-2' },
      });
    }
  });
});
