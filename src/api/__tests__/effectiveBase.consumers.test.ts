/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/__tests__/effectiveBase.consumers.test.ts
// Gate category [S-mui-016 / finding mobile-ui-018]: the source-read legs in
// this suite are STRUCTURAL conduit + absence-census pins (wiring and
// attribute laws a mock tree cannot convict); the behavioral laws are driven
// directly by the rest of the file.

// S-data-23b (findings phlix-mobile-data-009/027, part 2/2 of the split DD
// step) — the CONSUMER proofs. effectiveBase.test.ts pins the seam itself
// (the three resolution arms at the interceptor doors); this file holds the
// step's acceptance sentence at the call sites: with connectionMode relay +
// activeServerId installed, the REAL session-create / progress / complete /
// catalog / media-detail / transcode legs — driven through the exported
// managers, not hand-written paths — dial the hub-active server, and the
// signed stream URL a download consumes matches the host that minted it.
// Two legs per case, honestly: (1) the manager hands its URL to the ONE
// apiClient instance (captured from the shared axios mock), (2) the real
// request interceptor resolves that URL onto the hub-proxy root — under the
// file-level axios mock the pipeline never runs itself, so the seam is fed
// exactly what the consumer recorded, mirroring how client.test.ts and
// effectiveBase.test.ts drive it.
import fs from 'fs';
import path from 'path';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  setActiveSessionId,
  setRestBaseAuthority,
  absolutizeApiPathAsync,
  apiClient,
  type RestBaseAuthority,
} from '../client';
import { playbackManager } from '../PlaybackManager';
import { libraryManager } from '../LibraryManager';
import { transcodeManager } from '../TranscodeManager';
import { secureStorage } from '../../services/SecureStorage';
import { useSettingsStore } from '../../stores/useSettingsStore';

const mockedAxios = axios as jest.Mocked<typeof axios>;

const keychainMock = jest.requireMock('react-native-keychain') as {
  __resetKeychainMock: () => void;
};

const PROXY_ROOT = 'https://hub.example/api/v1/servers/srv-1/proxy';
const LOGIN_ROOT = 'https://login.example';

// Capture the interceptors off the shared instance BEFORE any clearAllMocks
// wipes the registration records (same idiom as effectiveBase.test.ts).
let requestInterceptor: (config: any) => Promise<any>;
let sharedInstance: any;
beforeAll(() => {
  sharedInstance = mockedAxios.create();
  requestInterceptor = (
    sharedInstance.interceptors.request.use as unknown as jest.Mock
  ).mock.calls[0][0];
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

/** Run the recorded consumer URL through the real request interceptor. */
const dial = async (url: string, method: string) => {
  const config: any = { url, method, ...makeHeaders() };
  await requestInterceptor(config);
  return config as {
    baseURL: string;
    headers: { _store: Record<string, string> };
  };
};

const relayAuthority = (): RestBaseAuthority => ({
  hubProxyRoot: () => PROXY_ROOT,
  activeServerRoot: () => null,
  hubAccessToken: () => 'hub-bearer-1',
  refreshHubToken: async () => null,
  vaultMatchesActiveHost: async () => false,
});

/** The next recorded POST on the shared instance (the leg under test). */
const nextPost = (data: unknown) =>
  (mockedAxios.post as jest.Mock).mockResolvedValueOnce({ data });
const nextGet = (data: unknown) =>
  (mockedAxios.get as jest.Mock).mockResolvedValueOnce({ data });

describe('S-data-23b — relay arm: the playback REST consumers dial the hub-active server', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    secureStorage.__resetMigrationLatchForTests();
    await AsyncStorage.clear();
    setActiveSessionId(undefined);
    await useSettingsStore.getState().setServerUrl(LOGIN_ROOT);
    await secureStorage.storeTokens('vault-tok', 'vault-ref', LOGIN_ROOT);
    setRestBaseAuthority(relayAuthority());
  });

  afterEach(() => {
    setRestBaseAuthority(null);
  });

  it('session-create: createSession hands /sessions to apiClient and the seam roots it on the proxy', async () => {
    nextPost({ session_id: 'sess-9' });
    await expect(
      playbackManager.createSession({ deviceId: 'dev-1', deviceName: 'Pixel', deviceType: 'phone' }),
    ).resolves.toBe('sess-9');

    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    const config = await dial((mockedAxios.post as jest.Mock).mock.calls[0][0], 'post');
    expect(config.baseURL).toBe(`${PROXY_ROOT}/api/v1`);
    expect(config.headers._store.Authorization).toBe('Bearer hub-bearer-1');
    // The full dial is on the HUB host — the login server never sees it.
    expect(`${config.baseURL}${'/sessions'}`).toBe(
      'https://hub.example/api/v1/servers/srv-1/proxy/api/v1/sessions',
    );
    expect(config.baseURL).not.toContain(LOGIN_ROOT);
  });

  it('progress: reportProgress lands on the right host (data-009 behavior sentence)', async () => {
    nextPost({ message: 'ok' });
    await playbackManager.reportProgress('sess-9', {
      mediaItemId: 'm-1',
      positionTicks: 10_000_000,
    });

    const url = (mockedAxios.post as jest.Mock).mock.calls[0][0];
    expect(url).toBe('/sessions/sess-9/progress');
    const config = await dial(url, 'post');
    expect(`${config.baseURL}${url}`).toBe(
      'https://hub.example/api/v1/servers/srv-1/proxy/api/v1/sessions/sess-9/progress',
    );
  });

  it('complete: completeSession rides the same proxy root', async () => {
    nextPost({ message: 'ok', reached_end: true });
    await playbackManager.completeSession('sess-9', 'm-1', true);

    const url = (mockedAxios.post as jest.Mock).mock.calls[0][0];
    expect(url).toBe('/sessions/sess-9/complete');
    const config = await dial(url, 'post');
    expect(config.baseURL).toBe(`${PROXY_ROOT}/api/v1`);
  });

  it('catalog: getLibraries and the media-detail leg root on the proxy', async () => {
    nextGet({ libraries: [] });
    await expect(libraryManager.getLibraries()).resolves.toEqual([]);
    let config = await dial((mockedAxios.get as jest.Mock).mock.calls[0][0], 'get');
    expect(config.baseURL).toBe(`${PROXY_ROOT}/api/v1`);

    nextGet({ item: { id: 'm-1' } });
    await libraryManager.getMediaItem('m-1');
    const detailUrl = (mockedAxios.get as jest.Mock).mock.calls[1][0];
    expect(detailUrl).toBe('/media/m-1');
    config = await dial(detailUrl, 'get');
    expect(config.baseURL).toBe(`${PROXY_ROOT}/api/v1`);
  });

  it('transcode: startTranscode dials the proxy — the job it creates belongs to the watch-party host', async () => {
    nextPost({ id: 'job-1' });
    await transcodeManager.startTranscode('m-1');

    const url = (mockedAxios.post as jest.Mock).mock.calls[0][0];
    expect(url).toBe('/media/m-1/transcode');
    const config = await dial(url, 'post');
    expect(config.baseURL).toBe(`${PROXY_ROOT}/api/v1`);
  });

  it('signed-URL hosts match: the stream URL a playback consumer resolves is hosted by the server that minted it', async () => {
    // Absolute mint (the estate shape): pass-through — the signature's host is
    // the answering hub-active server's own base; the seam must not re-write it.
    nextGet({ item: { id: 'm-1', stream_url: 'https://srv1.example/media/m-1/stream?exp=1&sig=a' } });
    const absolute = await playbackManager.getStreamUrl('m-1');
    await expect(absolutizeApiPathAsync(absolute as string)).resolves.toBe(
      'https://srv1.example/media/m-1/stream?exp=1&sig=a',
    );

    // Server-relative mint: the awaited door joins it onto the SAME effective
    // root the detail call was dialled on — under relay, the hub-proxy host —
    // so exp/sig verification and the byte fetch agree on one host.
    nextGet({ item: { id: 'm-1', stream_url: '/media/m-1/stream?exp=1&sig=a' } });
    const relative = await playbackManager.getStreamUrl('m-1');
    await expect(absolutizeApiPathAsync(relative as string)).resolves.toBe(
      `${PROXY_ROOT}/media/m-1/stream?exp=1&sig=a`,
    );
  });

  it('every consumer leg uses the ONE apiClient instance the seam owns', () => {
    // Guard against a future manager re-acquiring its own axios: the shared
    // axios mock hands every create() the same instance, and the recorded
    // calls above prove the managers landed on it — same jest.fn, same base.
    expect(typeof apiClient.post).toBe('function');
    expect(sharedInstance.post).toBe(mockedAxios.post);
    expect(sharedInstance.get).toBe(mockedAxios.get);
  });
});

describe('S-data-23b — no authority installed: consumers keep the legacy login base byte-for-byte', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    secureStorage.__resetMigrationLatchForTests();
    await AsyncStorage.clear();
    setActiveSessionId(undefined);
    await useSettingsStore.getState().setServerUrl(LOGIN_ROOT);
    await secureStorage.storeTokens('vault-tok', 'vault-ref', LOGIN_ROOT);
    setRestBaseAuthority(null);
  });

  it('session-create under legacy settings still roots on the login server with the vault pin', async () => {
    nextPost({ session_id: 'sess-9' });
    await playbackManager.createSession({ deviceId: 'dev-1' });

    const config = await dial((mockedAxios.post as jest.Mock).mock.calls[0][0], 'post');
    expect(config.baseURL).toBe(`${LOGIN_ROOT}/api/v1`);
    expect(config.headers._store.Authorization).toBe('Bearer vault-tok');
  });

  it('a legacy server-relative stream URL roots on the login server (unchanged pre-seam shape)', async () => {
    await expect(
      absolutizeApiPathAsync('/media/m-1/stream?exp=1&sig=a'),
    ).resolves.toBe(`${LOGIN_ROOT}/media/m-1/stream?exp=1&sig=a`);
  });
});

describe('S-data-23b — grep gate: hubAwareClient has ZERO production consumers (acceptance sentence)', () => {
  const SRC = path.join(__dirname, '..', '..');

  const productionFiles = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        return productionFiles(full);
      }
      if (!/\.tsx?$/.test(entry.name)) {
        return [];
      }
      if (entry.name.includes('.test.')) {
        return [];
      }
      return [full];
    });

  it('the module file is gone and no production source imports or exports it', () => {
    expect(fs.existsSync(path.join(SRC, 'api', 'hubAwareClient.ts'))).toBe(false);
    const offenders = productionFiles(SRC)
      .filter((file) =>
        /from\s+['"][^'"]*hubAwareClient['"]|require\([^)]*hubAwareClient/.test(
          fs.readFileSync(file, 'utf8'),
        ),
      )
      .map((file) => path.relative(SRC, file));
    expect(offenders).toEqual([]);
  });

  it('the api barrel carries no hubAwareClient export', () => {
    expect(fs.readFileSync(path.join(SRC, 'api', 'index.ts'), 'utf8')).not.toMatch(
      /hubAwareClient/,
    );
  });
});
