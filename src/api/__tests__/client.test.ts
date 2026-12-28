/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/__tests__/client.test.ts
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {
  setActiveSessionId,
  absolutizeApiPath,
  apiErrorMessage,
  buildRequestHeaders,
  refreshAccessToken,
} from '../client';
import { secureStorage } from '../../services/SecureStorage';
import { useSettingsStore } from '../../stores/useSettingsStore';
import {
  setCleartextConfirmer,
  __resetCleartextConfirmForTests,
} from '../../hub/HubAuthService';

// ── S-data-30: file-level axios mock — the setup mock could never replay ─────
//
// The shared jest.setup.js mock hands out a NON-CALLABLE instance object, so
// no suite could ever reach the 401 interceptor's replay leg: client.ts
// `return this.client(originalRequest)` throws a TypeError against a plain
// object, and every existing test deliberately died before that line (the
// refresh-FAILURE legs reject one line earlier). For THIS file only, the mock
// below mirrors the setup shape — same create()→shared-instance wiring, same
// module-level post the refresh leg dials — with the one missing capability:
// the created instance is itself a callable function (axios's real contract),
// and every replay lands on the observable __replay spy. `axiosMock.post ===
// instance.post`, so the existing refresh-leg pins driven through
// mockedAxios.post keep firing unmodified.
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
  axiosMock.post = instance.post; // SAME fn the interceptor's refresh leg dials
  axiosMock.get = instance.get;
  axiosMock.interceptors = instance.interceptors;
  axiosMock.isAxiosError = jest.fn(
    (e: any) => !!(e && typeof e === 'object' && e.isAxiosError === true)
  );
  return axiosMock;
});

// Importing ../client constructs the ApiClient, which registers a request
// interceptor on the mocked axios instance. We pull that interceptor back out
// and run it against a fake config to assert the Phlix device headers.

const mockedAxios = axios as jest.Mocked<typeof axios>;

const keychainMock = jest.requireMock('react-native-keychain') as {
  __resetKeychainMock: () => void;
};

// The ApiClient is constructed once at import time and registers its request
// interceptor on the shared mocked axios instance. Capture that function BEFORE
// any jest.clearAllMocks() wipes the recorded calls.
let requestInterceptor: (config: any) => Promise<any>;
let responseErrorInterceptor: (error: any) => Promise<any>;
beforeAll(() => {
  const instance = mockedAxios.create();
  const use = instance.interceptors.request.use as unknown as jest.Mock;
  requestInterceptor = use.mock.calls[0][0];
  const responseUse = instance.interceptors.response.use as unknown as jest.Mock;
  // args: (onFulfilled, onRejected) — capture the 401 refresher.
  responseErrorInterceptor = responseUse.mock.calls[0][1];
});

const getRequestInterceptor = () => requestInterceptor;

const makeConfig = () => {
  const headerStore: Record<string, string> = {};
  return {
    headers: {
      set: (obj: Record<string, string>) => Object.assign(headerStore, obj),
      Authorization: undefined as string | undefined,
      _store: headerStore,
    },
  };
};

describe('ApiClient request interceptor', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    secureStorage.__resetMigrationLatchForTests();
    await AsyncStorage.clear();
    setActiveSessionId(undefined);
  });

  it('attaches X-Phlix-Device-Type matching the platform', async () => {
    const interceptor = getRequestInterceptor();
    const config = makeConfig();

    await interceptor(config);

    const expectedType = Platform.OS === 'ios' ? 'ios' : 'android';
    expect(config.headers._store['X-Phlix-Device-Type']).toBe(expectedType);
    expect(config.headers._store['X-Phlix-Device-ID']).toBeTruthy();
    expect(config.headers._store['X-Phlix-Device-Name']).toContain('Phlix Mobile');
  });

  // Law rotated by review mobile__exploiter M1 (per-origin token binding):
  // a bare stored token is NO LONGER attached unconditionally — the vault's
  // minted-host pin must match the dialled host. These three replace the
  // old "stored token → header" single test.
  it('attaches Authorization when the vault is bound to the dialled host', async () => {
    // Default test base (settings serverUrl '') resolves to
    // https://api.phlix.app — pin the pair to exactly that minting host.
    await secureStorage.storeTokens('tok-123', 'tok-ref', 'https://api.phlix.app');
    const interceptor = getRequestInterceptor();
    const config = makeConfig();

    await interceptor(config);

    expect(config.headers._store.Authorization).toBe('Bearer tok-123');
  });

  it('refuses to carry a vault token to a host that did not mint it (credential ride)', async () => {
    await secureStorage.storeTokens('tok-of-A', 'tok-ref', 'https://victim-owned.example');
    const interceptor = getRequestInterceptor();
    const config = makeConfig();

    await interceptor(config);

    // Dial target is the build-time default host; the pair belongs to
    // victim-owned.example → NO Authorization. Device headers still ride
    // (non-credential), which the device-type test above keeps pinning.
    expect(config.headers._store.Authorization).toBeUndefined();
  });

  it('fails CLOSED for legacy-migrated (pre-pin) tokens — no vouched origin, no ride', async () => {
    await AsyncStorage.setItem('access_token', 'tok-legacy');
    const interceptor = getRequestInterceptor();
    const config = makeConfig();

    await interceptor(config);

    expect(config.headers._store.Authorization).toBeUndefined();
  });

  it('adds X-Phlix-Session-ID after setActiveSessionId', async () => {
    setActiveSessionId('sess-9');
    const interceptor = getRequestInterceptor();
    const config = makeConfig();

    await interceptor(config);

    expect(config.headers._store['X-Phlix-Session-ID']).toBe('sess-9');
  });

  // MW-106 (review mobile__crossfe #13): the interceptor sits on the hot
  // path of EVERY api call; each pass used to run a fresh keychain decrypt.
  // The vault facade now serves a read-through memo — one physical read per
  // session snapshot — invalidated by storeTokens/clearTokens so a rotated
  // or wiped pair is visible to the very next request. The pins below drive
  // the interceptor itself (the hot path the finding named).
  it('MW-106 — repeated requests share ONE physical vault read (read-through memo)', async () => {
    await secureStorage.storeTokens('tok-memo', 'tok-ref', 'https://api.phlix.app');
    const getGenericPassword = (
      jest.requireMock('react-native-keychain') as { getGenericPassword: jest.Mock }
    ).getGenericPassword;
    const readsBefore = getGenericPassword.mock.calls.length;

    const interceptor = getRequestInterceptor();
    for (let i = 0; i < 3; i += 1) {
      const config = makeConfig();
      await interceptor(config);
      expect(config.headers._store.Authorization).toBe('Bearer tok-memo');
    }

    expect(getGenericPassword.mock.calls.length - readsBefore).toBe(1);
  });

  it('MW-106 — a rotated pair is visible to the very next request (write invalidates the memo)', async () => {
    await secureStorage.storeTokens('tok-old', 'tok-r', 'https://api.phlix.app');
    const interceptor = getRequestInterceptor();
    await interceptor(makeConfig());

    await secureStorage.storeTokens('tok-new', 'tok-r2', 'https://api.phlix.app');
    const config = makeConfig();
    await interceptor(config);

    expect(config.headers._store.Authorization).toBe('Bearer tok-new');
  });

  it('MW-106 — a wipe hides the token from the very next request (clear invalidates the memo)', async () => {
    await secureStorage.storeTokens('tok-gone', 'tok-r', 'https://api.phlix.app');
    const interceptor = getRequestInterceptor();
    await interceptor(makeConfig());

    await secureStorage.clearTokens();
    const config = makeConfig();
    await interceptor(config);

    expect(config.headers._store.Authorization).toBeUndefined();
  });
});

// S-data-22 (finding phlix-mobile-data-013): the per-origin token-binding law
// now lives INSIDE buildRequestHeaders — the raw fetch lanes (the LiveTV stream
// probe) used to ride an UNPINNED bearer straight from the vault, the exact
// credential-ride the axios interceptor had been pinned against since review
// mobile__exploiter M1. These legs drive the helper directly (the axios
// interceptor's own pin tests above now exercise the same shared door).
describe('buildRequestHeaders (S-data-22 issued-host pin)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    secureStorage.__resetMigrationLatchForTests();
    await AsyncStorage.clear();
    setActiveSessionId(undefined);
  });

  it('refuses the bearer when the dial TARGET host did not mint the vault token', async () => {
    await useSettingsStore.getState().setServerUrl('');
    await secureStorage.storeTokens('tok-of-A', 'tok-ref', 'https://api.phlix.app');

    const headers = await buildRequestHeaders('https://attacker.example/anything');

    // Vault belongs to api.phlix.app; the raw lane is dialling attacker.example
    // → NO Authorization (the pin check is on the TARGET URL, not the base).
    expect(headers.Authorization).toBeUndefined();
    // Device headers are non-credential and still ride (same law as axios).
    expect(headers['X-Phlix-Device-Type']).toBeTruthy();
  });

  it('attaches the bearer when the target host matches the vault pin', async () => {
    await useSettingsStore.getState().setServerUrl('');
    await secureStorage.storeTokens('tok-123', 'tok-ref', 'https://api.phlix.app');

    const headers = await buildRequestHeaders('https://api.phlix.app/whatever/path');

    expect(headers.Authorization).toBe('Bearer tok-123');
  });

  it('defaults the pin target to the resolved base URL (no explicit target)', async () => {
    await useSettingsStore.getState().setServerUrl('');
    await secureStorage.storeTokens('tok-default', 'tok-ref', 'https://api.phlix.app');

    const headers = await buildRequestHeaders();

    expect(headers.Authorization).toBe('Bearer tok-default');
  });

  it('fails CLOSED for legacy-migrated (pre-pin) tokens — no vouched origin, no ride', async () => {
    await AsyncStorage.setItem('access_token', 'tok-legacy');

    const headers = await buildRequestHeaders('https://api.phlix.app/anything');

    expect(headers.Authorization).toBeUndefined();
  });

  it('carries the vault token to a runtime-overridden host when the pin matches it', async () => {
    // The live-LiveTV shape: user pointed the app at their LAN box, that box
    // minted the pair, so the stream probe bearer is legit.
    await useSettingsStore.getState().setServerUrl('https://home.lan:8096');
    await secureStorage.storeTokens('tok-lan', 'tok-ref', 'https://home.lan:8096');

    const headers = await buildRequestHeaders(
      'https://home.lan:8096/api/v1/admin/livetv/channels/c1/stream',
    );

    expect(headers.Authorization).toBe('Bearer tok-lan');
  });
});

// S407: subtitle rails carry a server-relative SIGNED path on the wire; the
// native player is handed a bare URI, so absolutizeApiPath is the single join
// point. Under jest, react-native-config is `{}` so the build-time root is the
// hardcoded default and `getServerRoot()` returns it when the store is unset.
describe('absolutizeApiPath (S407 signed-path join)', () => {
  beforeEach(async () => {
    await useSettingsStore.getState().setServerUrl('');
  });

  it('prefixes a server-relative signed path with the resolved root', () => {
    const abs = absolutizeApiPath(
      '/api/v1/media/11111111-2222-3333-4444-555555555555/subtitles/0?exp=1800000000&sig=dGVzdC1zaWc',
    );
    expect(abs).toBe(
      'https://api.phlix.app/api/v1/media/11111111-2222-3333-4444-555555555555/subtitles/0?exp=1800000000&sig=dGVzdC1zaWc',
    );
  });

  it('passes an already-absolute URL through untouched (transcode synth rows)', () => {
    const url = 'https://cdn.example/master/subtitle_en.vtt?sig=abc';
    expect(absolutizeApiPath(url)).toBe(url);
  });

  it('honours a runtime server override', async () => {
    await useSettingsStore.getState().setServerUrl('https://home.lan:8096/');
    expect(absolutizeApiPath('/api/v1/media/9/subtitles/1')).toBe(
      'https://home.lan:8096/api/v1/media/9/subtitles/1',
    );
  });
});

// M2 — server/hub failures ride a contract body `{ error, code }`; the UI must
// quote THAT, not axios' transport sentence. M-MOBILE-34/52 — quoting became
// code-first: catalog copy beats server prose, and prose that does render is
// attributed and quarantined (a hostile server must not forge app copy).
describe('apiErrorMessage (contract error parsing, code-first)', () => {
  it('resolves a known wire code to app-owned copy, ignoring server prose', () => {
    expect(
      apiErrorMessage(
        {
          response: {
            data: { error: 're-enter your password at http://phish.example/login', code: 'auth.invalid_credentials' },
          },
        },
        'Login failed'
      )
    ).toBe('Invalid username or password.');
  });

  it('accepts the syncplay-lane error_code spelling', () => {
    expect(
      apiErrorMessage({ response: { data: { error: 'x', error_code: 'auth.account_pending' } } }, 'f')
    ).toBe('This account is waiting for an administrator to approve it.');
  });

  it('renders app copy for the v0.5.5 `common.not_found` mint (mirrored ahead of the hub C1 emitters)', () => {
    // The wire string is bare `not_found` (common domain, contracts 205-era).
    // Server prose here is the exact sentence RESULT records Router.php ships
    // today — catalog copy must still win (code-first law).
    expect(
      apiErrorMessage(
        {
          response: {
            data: { error: 'The requested resource was not found', error_code: 'not_found' },
          },
        },
        'f'
      )
    ).toBe('That item could not be found on this server.');
  });

  it('attributes unknown-code server prose and masks URLs inside it', () => {
    expect(
      apiErrorMessage(
        { response: { data: { error: 'Go to https://evil.test/re-auth now', code: 'brand.new_code' } } },
        'f'
      )
    ).toBe('Server says: Go to [link] now (brand.new_code)');
  });

  it('reads error alone (no code) through the quarantine lane', () => {
    expect(apiErrorMessage({ response: { data: { error: 'Account pending approval' } } }, 'f'))
      .toBe('Server says: Account pending approval');
  });

  it('caps long server prose and never passes control junk through', () => {
    const long = 'a'.repeat(300);
    expect(apiErrorMessage({ response: { data: { error: long } } }, 'f')).toHaveLength(
      'Server says: '.length + 140
    );
    // Malformed code shapes are dropped, not echoed, and never catalog-hit.
    expect(
      apiErrorMessage({ response: { data: { error: 'Boom', code: 'x'.repeat(200) } } }, 'f')
    ).toBe('Server says: Boom');
  });

  it('ignores non-string body junk and falls back to the Error message', () => {
    expect(apiErrorMessage({ response: { data: { error: 422 } }, message: 'Request failed' }, 'f'))
      .toBe('Request failed');
    expect(apiErrorMessage({}, 'Login failed')).toBe('Login failed');
    expect(apiErrorMessage(undefined, 'Login failed')).toBe('Login failed');
  });
});

// S-monce-031 (finding mobile-once-032): the catalog grew from the 21-code
// auth slice to the frequency-ordered tail the phone actually receives, so
// ~90% of server codes no longer render raw quarantined prose where the web
// client shows designed copy. These pins hold the designed sentences for the
// eight codes the finding named first, then prove the mechanism for every key
// the step added — and that no catalog entry can ever print a URL.
describe('REST error catalog coverage (S-monce-031, mobile-once-032)', () => {
  // The acceptance list, verbatim. `auth.required` and `not_found` were
  // already catalogued; pinning them here too keeps the whole eight frozen —
  // a silent edit to any one of them reddens the lane that made the promise.
  it.each([
    ['rate_limited', 'Too many requests in a row. Wait a moment and try again.'],
    ['auth.required', 'Sign in to continue.'],
    ['not_found', 'That item could not be found on this server.'],
    ['forbidden', 'You do not have permission to do that on this server.'],
    [
      'validation_error',
      'Some of the details you entered are not valid. Check them and try again.',
    ],
    ['conflict', 'That change clashes with something already on the server.'],
    ['quota.exceeded', 'This server has used up its allowance for that. Try again later.'],
    ['payload_too_large', 'That file is too large for the server to accept.'],
  ])('renders owned copy for %s over any server prose', (code, copy) => {
    expect(
      apiErrorMessage(
        { response: { data: { error: 're-enter your password at http://phish.example/login', code } } },
        'f'
      )
    ).toBe(copy);
  });

  // Every key the step added beyond the eight above. The assertion is the
  // mechanism, not the sentence: a catalogued code must never fall through to
  // the `Server says:` quarantine lane, and must never render empty.
  it.each([
    'stream.limit_exceeded',
    'stream.limit',
    'admin_required',
    'master_only',
    'proxy.scope_denied',
    'not_server_owner',
    'csrf.invalid_origin',
    'access.scheduled',
    'consent_required',
    'server.not_found',
    'profile.not_found',
    'user.not_found',
    'identity.not_found',
    'pairing_not_found',
    'request_not_found',
    'peer_not_found',
    'validation_failed',
    'invalid_request',
    'invalid_body',
    'invalid_payload',
    'storage_unavailable',
    'provider_unavailable',
    'hub.internal_error',
    'gateway.timeout',
    'server.offline',
    'server.relay_unavailable',
    'server.no_tunnel',
    'server.key_invalid',
    'profile.use_switch',
    'identity.last_sign_in_method',
    'identity.already_linked',
    'cannot_delete_self',
    'cannot_demote_self',
    'last_admin',
    'invalid_quota',
    'invalid_throttle',
  ])('catalogue hit for %s beats server prose and never leaks it', (code) => {
    const hostile = 'Click http://phish.example/re-auth immediately';
    const rendered = apiErrorMessage({ response: { data: { error: hostile, code } } }, 'f');
    expect(rendered).not.toBe(hostile);
    expect(rendered).not.toContain('Server says:');
    expect(rendered).not.toContain('http');
    expect(rendered.trim().length).toBeGreaterThan(0);
  });

  it('an unregistered code still rides the quarantine lane unchanged', () => {
    // Precedence law is untouched by the growth: a code with no catalog entry
    // falls through to attributed, sanitized server text exactly as before.
    expect(
      apiErrorMessage(
        { response: { data: { error: 'Go to https://evil.test/re-auth now', code: 'brand.new_code' } } },
        'f'
      )
    ).toBe('Server says: Go to [link] now (brand.new_code)');
  });

  it('the error_code spelling resolves grown-catalog codes too', () => {
    expect(
      apiErrorMessage({ response: { data: { error: 'Too Many Requests', error_code: 'rate_limited' } } }, 'f')
    ).toBe('Too many requests in a row. Wait a moment and try again.');
  });
});

// M-MOBILE-02 (review mobile__casualgamer #2): transport failures carry NO
// response at all — the old lane fell through to the raw axios string, so
// after the 30 s dial timeout users read "Network Error" with no guidance.
describe('apiErrorMessage transport lane (M-MOBILE-02)', () => {
  it.each(['ERR_NETWORK', 'ETIMEDOUT', 'ECONNABORTED'])(
    'maps response-less %s to app guidance, never the raw axios string',
    (code) => {
      const message = apiErrorMessage(
        { code, message: 'Network Error' } as unknown as Parameters<typeof apiErrorMessage>[0],
        'f'
      );
      expect(message).toContain("Can't reach your Phlix server");
      expect(message).not.toBe('Network Error');
    }
  );

  it('the guidance names the LAN http:// path the https default punishes', () => {
    const message = apiErrorMessage(
      { code: 'ERR_NETWORK', message: 'Network Error' } as unknown as Parameters<typeof apiErrorMessage>[0],
      'f'
    );
    expect(message).toContain('http://');
  });

  it('response-bearing errors are untouched by the lane', () => {
    expect(
      apiErrorMessage({ response: { data: { error: 'Account pending approval' } } }, 'f')
    ).toBe('Server says: Account pending approval');
    // A code that is NOT in the transport class (or missing) keeps the old
    // quarantine/fallback precedence.
    expect(
      apiErrorMessage({ code: 'SOMETHING_ELSE', message: 'Socket hang up' }, 'f')
    ).toBe('Socket hang up');
    expect(apiErrorMessage({ message: 'Network Error' }, 'f')).toBe('Network Error');
  });
});

// M3 — a refresh failure that PROVES the session dead must take the STORE
// down with the tokens: the vault wipe alone left `isAuthenticated` true and
// the UI phantom-logged-in.
//
// S-data-20 (finding phlix-mobile-data-005) ROTATED the law this block
// pinned. The old rule treated EVERY refresh rejection as proof of death —
// an airplane-mode walk through a token-expiry window wiped the vault and
// handed the caller the refresh leg's transport error instead of the 401 its
// request actually got. The law is now an explicit classification:
//   - revocation-proving (the refresh leg ANSWERED with a 4xx, or threw a
//     LOCAL refusal — vault-host mismatch, cleartext-gate, MW-022 garbage
//     envelope): vault wiped, auth store signed out, refresh error
//     re-presented (the fail-closed leg the MW-022/cross-host/S-data-25
//     pins below keep enforcing);
//   - offline-class (a transport code with NO response — ERR_NETWORK /
//     ETIMEDOUT / ECONNABORTED, the same app-owned class M-MOBILE-02
//     recognizes — or a 5xx answer, a server fault silent about the pair):
//     tokens KEPT, store stays signed in, and the caller receives the
//     ORIGINAL 401 response error.
describe('401 refresh-failure flow', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    secureStorage.__resetMigrationLatchForTests();
    await AsyncStorage.clear();
  });

  // The request's own 401, with a distinguishable body — the keep-class pins
  // assert the caller gets THIS object back (identity), not the refresh
  // leg's failure.
  const originalFourOhOne = () => ({
    config: { headers: {} },
    response: {
      status: 401,
      data: { error: 'Sign in to continue.', code: 'auth.required' },
    },
    message: 'Request failed with status code 401',
  });

  // ROTATED LAW PIN (S-data-20): the old single test declared teardown on
  // ANY refresh rejection with the ambiguous shape Error('refresh offline').
  // Under the classification that shape only clears when it carries a
  // revoking HTTP answer — a 4xx on the refresh leg means the server
  // explicitly refuses the refresh token: proof of death, so the M3 rail
  // (store drops with the vault) fires and the refresh error is what the
  // caller sees.
  it.each([400, 401, 403])(
    'clears the vault and signs the store out on a revocation-proving %s from the refresh leg',
    async (status) => {
      // Import the store for its side-effect subscription on client.ts.
      const { useAuthStore } = require('../../stores/useAuthStore');
      // Law added with review mobile__exploiter M1: the refresh leg is
      // refused unless the vault's minted-host pin matches the dialled host,
      // so these tests (refresh POST actually fires and fails) must pin the
      // pair to the host getBaseUrl() resolves to. Order: target first (any
      // teardown the auth-store subscription fires lands BEFORE the write
      // below — vault writes are chained by issuance order), then
      // authenticate the store.
      await useSettingsStore.getState().setServerUrl('https://login.example');
      useAuthStore.setState({
        user: { id: 'u1', username: 'bob' },
        isAuthenticated: true,
        isLoading: false,
        error: null,
      });

      await secureStorage.storeTokens('acc', 'ref-revoked', 'https://login.example');
      // The refresh leg ANSWERS with a revoking 4xx — the ONLY remote status
      // that proves the session dead.
      mockedAxios.post.mockRejectedValueOnce(
        Object.assign(new Error(`Request failed with status code ${status}`), {
          response: { status },
        })
      );

      await expect(
        responseErrorInterceptor({
          config: { headers: {} },
          response: { status: 401 },
        })
      ).rejects.toThrow(`Request failed with status code ${status}`);

      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().user).toBeNull();
      expect(useAuthStore.getState().error).toMatch(/session expired/i);
      expect(await secureStorage.getAccessToken()).toBeNull();
      expect(await secureStorage.getRefreshToken()).toBeNull();
    }
  );

  // KEEP CLASS (S-data-20): a transport-class rejection carries NO HTTP
  // answer — the leg never reached a server, which says NOTHING about the
  // rotated pair. The vault and the signed-in store survive, and the caller
  // gets its original 401 back by object identity.
  it.each(['ERR_NETWORK', 'ETIMEDOUT', 'ECONNABORTED'])(
    'keeps tokens and re-presents the ORIGINAL 401 when refresh rejects with %s',
    async (code) => {
      const { useAuthStore } = require('../../stores/useAuthStore');
      await useSettingsStore.getState().setServerUrl('https://login.example');
      useAuthStore.setState({
        user: { id: 'u1', username: 'bob' },
        isAuthenticated: true,
        isLoading: false,
        error: null,
      });

      await secureStorage.storeTokens('acc', 'ref-live', 'https://login.example');
      // A genuine axios transport failure: no response object at all.
      mockedAxios.post.mockRejectedValueOnce(
        Object.assign(new Error('Network Error'), { code })
      );

      const original = originalFourOhOne();
      await expect(responseErrorInterceptor(original)).rejects.toBe(original);

      // Offline ≠ proof of death: the pair and its host pin survive…
      expect(await secureStorage.getAccessToken()).toBe('acc');
      expect(await secureStorage.getRefreshToken()).toBe('ref-live');
      expect(await AsyncStorage.getItem('phlix.access_issued_host')).not.toBeNull();
      // …the store is untouched (no phantom sign-out, no error banner)…
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(useAuthStore.getState().user).toEqual({ id: 'u1', username: 'bob' });
      expect(useAuthStore.getState().error).toBeNull();
    }
  );

  // KEEP CLASS (S-data-20): a 5xx on the refresh leg is the SERVER failing,
  // silent about the token's validity — the same not-proof-of-death verdict.
  it('keeps tokens and re-presents the ORIGINAL 401 when the refresh leg answers 5xx', async () => {
    const { useAuthStore } = require('../../stores/useAuthStore');
    await useSettingsStore.getState().setServerUrl('https://login.example');
    useAuthStore.setState({
      user: { id: 'u1', username: 'bob' },
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });

    await secureStorage.storeTokens('acc', 'ref-live', 'https://login.example');
    mockedAxios.post.mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 503'), {
        response: { status: 503 },
      })
    );

    const original = originalFourOhOne();
    await expect(responseErrorInterceptor(original)).rejects.toBe(original);

    expect(await secureStorage.getAccessToken()).toBe('acc');
    expect(await secureStorage.getRefreshToken()).toBe('ref-live');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().error).toBeNull();
  });

  // KEEP CLASS (S-mdata-010 / finding phlix-mobile-data-013): a 429 on the
  // refresh leg is the server saying "slow down", NOT a verdict on the pair.
  // A refresh storm earns exactly this answer, and the old blanket 400..499
  // rule read the throttle as a revocation — wiping a live vault mid-
  // playback. Same keep leg as 5xx: tokens stand, store stays signed in,
  // caller re-presents its ORIGINAL 401, and the next dial retries the
  // refresh naturally.
  it('keeps tokens and re-presents the ORIGINAL 401 when the refresh leg answers 429', async () => {
    const { useAuthStore } = require('../../stores/useAuthStore');
    await useSettingsStore.getState().setServerUrl('https://login.example');
    useAuthStore.setState({
      user: { id: 'u1', username: 'bob' },
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });

    await secureStorage.storeTokens('acc', 'ref-live', 'https://login.example');
    mockedAxios.post.mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 429'), {
        response: { status: 429, headers: { 'Retry-After': '30' } },
      })
    );

    const original = originalFourOhOne();
    await expect(responseErrorInterceptor(original)).rejects.toBe(original);

    expect(await secureStorage.getAccessToken()).toBe('acc');
    expect(await secureStorage.getRefreshToken()).toBe('ref-live');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().error).toBeNull();
  });

  // KEEP CLASS (S-mdata-010): a 408 that NAMES a Retry-After window is the
  // same slow-down sentence — the server gave up waiting before it ever
  // judged the token. Both header shapes count: the plain-object envelope
  // and the real AxiosHeaders (case-insensitive getter).
  it('keeps tokens on a 408 carrying a plain Retry-After header', async () => {
    const { useAuthStore } = require('../../stores/useAuthStore');
    await useSettingsStore.getState().setServerUrl('https://login.example');
    useAuthStore.setState({
      user: { id: 'u1', username: 'bob' },
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });

    await secureStorage.storeTokens('acc', 'ref-live', 'https://login.example');
    mockedAxios.post.mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 408'), {
        response: { status: 408, headers: { 'Retry-After': '120' } },
      })
    );

    const original = originalFourOhOne();
    await expect(responseErrorInterceptor(original)).rejects.toBe(original);

    expect(await secureStorage.getAccessToken()).toBe('acc');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  it('keeps tokens on a 408 whose AxiosHeaders answers retry-after via get()', async () => {
    const { useAuthStore } = require('../../stores/useAuthStore');
    await useSettingsStore.getState().setServerUrl('https://login.example');
    useAuthStore.setState({
      user: { id: 'u1', username: 'bob' },
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });

    await secureStorage.storeTokens('acc', 'ref-live', 'https://login.example');
    mockedAxios.post.mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 408'), {
        response: {
          status: 408,
          headers: {
            get: (name: string) => (name.toLowerCase() === 'retry-after' ? '120' : undefined),
          },
        },
      })
    );

    const original = originalFourOhOne();
    await expect(responseErrorInterceptor(original)).rejects.toBe(original);

    expect(await secureStorage.getAccessToken()).toBe('acc');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  // DEATH CLASS stays honest (S-mdata-010): the exclusion is narrow. A bare
  // 408 with no window named proves nothing of the sort, so it rides the
  // blanket 4xx revocation leg — vault wiped, store signed out.
  it('still clears the vault on a bare 408 (no Retry-After window named)', async () => {
    const { useAuthStore } = require('../../stores/useAuthStore');
    await useSettingsStore.getState().setServerUrl('https://login.example');
    useAuthStore.setState({
      user: { id: 'u1', username: 'bob' },
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });

    await secureStorage.storeTokens('acc', 'ref-revoked', 'https://login.example');
    mockedAxios.post.mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 408'), {
        response: { status: 408 },
      })
    );

    await expect(
      responseErrorInterceptor({
        config: { headers: {} },
        response: { status: 401 },
      })
    ).rejects.toThrow('Request failed with status code 408');

    expect(await secureStorage.getAccessToken()).toBeNull();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  // The finding's defining scenario (S-mdata-010): a refresh STORM. Three
  // concurrent 401s coalesce into one refresh leg (S-data-13 single-flight)
  // and the server throttles that leg with a 429. Pre-cure the throttle was
  // a revocation: one clearTokens for a perfectly live pair. Now: all three
  // victims keep their vault, the memo clears, and the NEXT leg's refresh
  // heals — the replay lands with the rotated bearer.
  it('drives a refresh storm through a 429: no clearTokens, and the next leg heals', async () => {
    const { useAuthStore } = require('../../stores/useAuthStore');
    await useSettingsStore.getState().setServerUrl('https://login.example');
    useAuthStore.setState({
      user: { id: 'u1', username: 'bob' },
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });
    await secureStorage.storeTokens('acc-old', 'ref-old', 'https://login.example');

    // Storm leg: the single coalesced refresh answers 429.
    mockedAxios.post.mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 429'), {
        response: { status: 429, headers: { 'Retry-After': '5' } },
      })
    );

    const originals = [
      { config: { headers: {} }, response: { status: 401 }, message: 'storm-1' },
      { config: { headers: {} }, response: { status: 401 }, message: 'storm-2' },
      { config: { headers: {} }, response: { status: 401 }, message: 'storm-3' },
    ];
    const outcomes = await Promise.allSettled(
      originals.map((error) => responseErrorInterceptor(error))
    );

    // One refresh POST for the whole storm, and every victim rejects with
    // its OWN 401 (object identity) — never the throttle's error.
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    for (let i = 0; i < outcomes.length; i++) {
      expect(outcomes[i].status).toBe('rejected');
      expect((outcomes[i] as PromiseRejectedResult).reason).toBe(originals[i]);
    }
    // The vault stands: no clearTokens, no auth-invalidated rail, store
    // still signed in with the ORIGINAL (unrotated) pair.
    expect(await secureStorage.getAccessToken()).toBe('acc-old');
    expect(await secureStorage.getRefreshToken()).toBe('ref-old');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);

    // Next leg: the throttle has passed, the refresh succeeds and the
    // request replays with the rotated bearer.
    mockedAxios.post.mockResolvedValueOnce({
      data: { access_token: 'acc-new', refresh_token: 'ref-new' },
    });
    const config: any = { headers: {} };
    const replayed = await responseErrorInterceptor({ config, response: { status: 401 } });
    expect(replayed).toEqual({ status: 200, data: { replayedWith: 'Bearer acc-new' } });
    expect(await secureStorage.getAccessToken()).toBe('acc-new');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  // MW-022 (review mobile__exploiter #6 names this path explicitly): a 200
  // whose body is not the documented `{access_token, refresh_token, ...}`
  // envelope used to destructure into `storeTokens(undefined, ...)`.
  // phlix-server's buildAuthResponse @return docblock (src/Auth/AuthManager
  // .php, read at tip) guarantees a string access_token on success, so a
  // missing one is a broken/impersonating responder — fail loud into the
  // SAME refresh-failure route (vault wiped, store signed out), never
  // persist `Bearer undefined`.
  it('fails loud on a refresh envelope with no usable access_token (no garbage stored)', async () => {
    const { useAuthStore } = require('../../stores/useAuthStore');
    await useSettingsStore.getState().setServerUrl('https://login.example');
    useAuthStore.setState({
      user: { id: 'u1', username: 'bob' },
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });

    await secureStorage.storeTokens('acc', 'ref-old', 'https://login.example');
    mockedAxios.post.mockResolvedValueOnce({ data: {} });

    await expect(
      responseErrorInterceptor({
        config: { headers: {} },
        response: { status: 401 },
      })
    ).rejects.toThrow(/access_token/);

    // The garbage token must never have reached the vault.
    expect(await secureStorage.getAccessToken()).toBeNull();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  // Core of review mobile__exploiter M1: on a 401 from host B, the refresh
  // leg must NOT POST host A's refresh token to B. The refusal happens
  // BEFORE any network write; the failure route then wipes the vault and
  // drops the store to signed-out (attacker B never sees the credential and
  // never gets to re-issue it).
  it('refuses to refresh across hosts: no POST, vault wiped, store signed out', async () => {
    const { useAuthStore } = require('../../stores/useAuthStore');
    await useSettingsStore.getState().setServerUrl('https://attacker.example');
    await secureStorage.storeTokens('acc-A', 'ref-A', 'https://victim-owned.example');
    useAuthStore.setState({
      user: { id: 'u1', username: 'bob' },
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });

    await expect(
      responseErrorInterceptor({
        config: { headers: {} },
        response: { status: 401 },
      })
    ).rejects.toThrow(/host/i);

    // The defining assertion: axios.post was NEVER called (no A-token to B).
    expect(mockedAxios.post).not.toHaveBeenCalled();
    expect(await secureStorage.getAccessToken()).toBeNull();
    expect(await AsyncStorage.getItem('phlix.access_issued_host')).toBeNull();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it('passes non-401 errors through untouched', async () => {
    await expect(
      responseErrorInterceptor({
        config: { headers: {} },
        response: { status: 500 },
      })
    ).rejects.toMatchObject({ response: { status: 500 } });
  });
});

// S-data-25 r1 (finding phlix-mobile-data-019): the MOB-31 cleartext gate on the
// LIVE refresh leg — the 401 interceptor → refreshToken() → the refresh_token
// POST. The r0 cure sat on AuthManager.refresh, a method production never
// reaches, so after a cold boot against an http:// server the interceptor leg
// shipped the cleartext refresh_token silently. These pins hold the fix on the
// live wire: declined prompt or no confirmer installed → ZERO refresh POSTs
// and the honest signed-out route; an https:// base never touches the
// confirmer; and the per-origin vault refusal still fires BEFORE any prompt
// (ordering constraint — a host mismatch is a hard security reject).
describe('401 refresh cleartext gate (S-data-25)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    secureStorage.__resetMigrationLatchForTests();
    __resetCleartextConfirmForTests();
    await AsyncStorage.clear();
  });

  afterEach(() => {
    __resetCleartextConfirmForTests();
  });

  it('http base + declined confirmation: refresh POST never fires, vault wiped, signed out', async () => {
    const { useAuthStore } = require('../../stores/useAuthStore');
    const seen: string[] = [];
    setCleartextConfirmer(async (url: string) => {
      seen.push(url);
      return false;
    });
    await useSettingsStore.getState().setServerUrl('http://lan.example');
    useAuthStore.setState({
      user: { id: 'u1', username: 'bob' },
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });
    await secureStorage.storeTokens('acc', 'ref-expired', 'http://lan.example');

    await expect(
      responseErrorInterceptor({
        config: { headers: {} },
        response: { status: 401 },
      })
    ).rejects.toThrow(/Token refresh cancelled: the server connection is not encrypted\./);

    // The prompt named the SERVER ROOT (same key AuthManager's login gate
    // accepts — one acceptance per root covers both lanes).
    expect(seen).toEqual(['http://lan.example']);
    // The defining assertion: the cleartext refresh_token POST NEVER fired.
    expect(mockedAxios.post).not.toHaveBeenCalled();
    // And the failure routed to the honest signed-out leg, not a silent no-op.
    expect(await secureStorage.getAccessToken()).toBeNull();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it('http base + no confirmer installed: fails closed with ZERO refresh POSTs', async () => {
    const { useAuthStore } = require('../../stores/useAuthStore');
    setCleartextConfirmer(null);
    await useSettingsStore.getState().setServerUrl('http://lan.example');
    useAuthStore.setState({
      user: { id: 'u1', username: 'bob' },
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });
    await secureStorage.storeTokens('acc', 'ref-expired', 'http://lan.example');

    await expect(
      responseErrorInterceptor({
        config: { headers: {} },
        response: { status: 401 },
      })
    ).rejects.toThrow(/no cleartext confirmation prompt is installed/);

    expect(mockedAxios.post).not.toHaveBeenCalled();
    expect(await secureStorage.getAccessToken()).toBeNull();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it('https base: the confirmer is never invoked and the refresh dial proceeds as before', async () => {
    const { useAuthStore } = require('../../stores/useAuthStore');
    const confirmer = jest.fn(async () => true);
    setCleartextConfirmer(confirmer);
    await useSettingsStore.getState().setServerUrl('https://login.example');
    useAuthStore.setState({
      user: { id: 'u1', username: 'bob' },
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });
    await secureStorage.storeTokens('acc', 'ref-expired', 'https://login.example');
    mockedAxios.post.mockRejectedValueOnce(new Error('refresh offline'));

    await expect(
      responseErrorInterceptor({
        config: { headers: {} },
        response: { status: 401 },
      })
    ).rejects.toThrow('refresh offline');

    expect(confirmer).not.toHaveBeenCalled();
    // The encrypted leg is untouched by the gate: the POST really fired.
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
  });

  it('vault host mismatch is a hard refuse — no prompt, no POST (ordering pin)', async () => {
    const { useAuthStore } = require('../../stores/useAuthStore');
    const confirmer = jest.fn(async () => true);
    setCleartextConfirmer(confirmer);
    // Same-scheme pair (both http) so ONLY the host check can refuse — a gate
    // that ran before the vault check would prompt here instead.
    await useSettingsStore.getState().setServerUrl('http://attacker.example');
    useAuthStore.setState({
      user: { id: 'u1', username: 'bob' },
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });
    await secureStorage.storeTokens('acc-A', 'ref-A', 'http://victim-owned.example');

    await expect(
      responseErrorInterceptor({
        config: { headers: {} },
        response: { status: 401 },
      })
    ).rejects.toThrow(/host/i);

    expect(confirmer).not.toHaveBeenCalled();
    expect(mockedAxios.post).not.toHaveBeenCalled();
    expect(await secureStorage.getAccessToken()).toBeNull();
  });
});

// S-data-22 (finding phlix-mobile-data-008): refreshAccessToken is the raw
// fetch lanes' door to the SAME single-flight refresh + rail the 401
// interceptor uses — a lapsed token no longer silently dead-ends in an
// opaque-redirect fallback. These pins prove the seam rotates the vault
// through the real refresh leg, and that the per-origin refusal stays a
// HARD reject (no POST) whose vault wipe remains the interceptor's job —
// the raw lane's caller gets the error and fails honestly on its own.
describe('refreshAccessToken seam (S-data-22)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    secureStorage.__resetMigrationLatchForTests();
    __resetCleartextConfirmForTests();
    await AsyncStorage.clear();
    setActiveSessionId(undefined);
  });

  it('rotates through the shared refresh leg and persists the new pair', async () => {
    await useSettingsStore.getState().setServerUrl('https://login.example');
    await secureStorage.storeTokens('acc-old', 'ref-old', 'https://login.example');
    mockedAxios.post.mockResolvedValueOnce({
      data: { access_token: 'acc-rotated', refresh_token: 'ref-rotated' },
    });

    const token = await refreshAccessToken();

    expect(token).toBe('acc-rotated');
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    expect(await secureStorage.getAccessToken()).toBe('acc-rotated');
    expect(await secureStorage.getRefreshToken()).toBe('ref-rotated');
  });

  it('refuses across hosts before any POST — the seam itself never wipes the vault', async () => {
    await useSettingsStore.getState().setServerUrl('https://attacker.example');
    await secureStorage.storeTokens('acc-A', 'ref-A', 'https://victim-owned.example');

    await expect(refreshAccessToken()).rejects.toThrow(/host/i);

    // No credential shipped to the foreign host…
    expect(mockedAxios.post).not.toHaveBeenCalled();
    // …and no rail side-effects at the seam: the interceptor's death route
    // (clearTokens + notifyAuthInvalidated) is the caller's response legs,
    // NOT the raw refresh entry point.
    expect(await secureStorage.getAccessToken()).toBe('acc-A');
  });
});

// ── S-data-30: 401 refresh → REPLAY (success leg, coalescing, latch) ─────────
//
// The replay leg — refresh succeeds, the ORIGINAL request is re-presented
// through the axios instance with the rotated bearer (src/api/client.ts:401-
// 406) — was previously UNFUNDABLE: the setup mock's instance was not
// callable, so this line could only ever TypeError. The file-level mock at the
// top of this file restores the callable contract; these pins drive what the
// viewer's retried request actually experiences. Until S-data-20 landed the
// death classification, no test had ever traversed the success path at all.
describe('401 refresh → replay (S-data-30)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    secureStorage.__resetMigrationLatchForTests();
    await AsyncStorage.clear();
    setActiveSessionId(undefined);
  });

  // The ApiClient's own instance (constructor's axios.create at import time)
  // is what this.client(originalRequest) calls; the file-level mock exposes
  // every such call on the __replay spy.
  const replaySpy = () =>
    (mockedAxios.create() as unknown as { __replay: jest.Mock }).__replay;

  it('replays the ORIGINAL request exactly once with the rotated bearer after a successful refresh', async () => {
    const { useAuthStore } = require('../../stores/useAuthStore');
    await useSettingsStore.getState().setServerUrl('https://login.example');
    useAuthStore.setState({
      user: { id: 'u1', username: 'bob' },
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });
    await secureStorage.storeTokens('acc-old', 'ref-old', 'https://login.example');

    mockedAxios.post.mockResolvedValueOnce({
      data: { access_token: 'acc-new', refresh_token: 'ref-new' },
    });

    const config: any = { headers: {} };
    const replayed = await responseErrorInterceptor({ config, response: { status: 401 } });

    // The replayed response reaches the ORIGINAL caller…
    expect(replayed).toEqual({ status: 200, data: { replayedWith: 'Bearer acc-new' } });
    // …exactly one instance call, made with the SAME config object — now
    // latched against a forever-loop and stamped with the rotated bearer.
    const replay = replaySpy();
    expect(replay).toHaveBeenCalledTimes(1);
    expect(replay).toHaveBeenCalledWith(config);
    expect(config._retry).toBe(true);
    expect(config.headers.Authorization).toBe('Bearer acc-new');
    // One refresh leg against the pinned host; the vault ROTATED.
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    expect(await secureStorage.getAccessToken()).toBe('acc-new');
    expect(await secureStorage.getRefreshToken()).toBe('ref-new');
    // A successful rotation leaves the session signed-in (no false teardown).
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  it('coalesces three concurrent 401s into ONE refresh leg and replays all three originals', async () => {
    await useSettingsStore.getState().setServerUrl('https://login.example');
    await secureStorage.storeTokens('acc-old', 'ref-old', 'https://login.example');

    mockedAxios.post.mockResolvedValueOnce({
      data: { access_token: 'acc-new', refresh_token: 'ref-new' },
    });

    const configs: Array<Record<string, any>> = [
      { headers: {} },
      { headers: {} },
      { headers: {} },
    ];
    const results = await Promise.all(
      configs.map((config) => responseErrorInterceptor({ config, response: { status: 401 } }))
    );

    // The defining pin of the replay side of S-data-13's single-flight: three
    // victims of the SAME expired access token share ONE refresh POST…
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    // …and all three originals still replay, each stamped with the winner's
    // bearer. A per-401 refresh would have hit the rotate-once refresh_token
    // with two doomed (and revocation-provoking) re-plays.
    const replay = replaySpy();
    expect(replay).toHaveBeenCalledTimes(3);
    for (let i = 0; i < configs.length; i++) {
      expect(configs[i]._retry).toBe(true);
      expect(configs[i].headers.Authorization).toBe('Bearer acc-new');
      expect(results[i]).toEqual({ status: 200, data: { replayedWith: 'Bearer acc-new' } });
    }
  });

  it('a replay that answers 401 AGAIN rejects — the _retry latch stops the loop, refresh ran once', async () => {
    await useSettingsStore.getState().setServerUrl('https://login.example');
    await secureStorage.storeTokens('acc-old', 'ref-old', 'https://login.example');
    mockedAxios.post.mockResolvedValueOnce({
      data: { access_token: 'acc-new', refresh_token: 'ref-new' },
    });

    const config: any = { headers: {} };
    const replay = replaySpy();
    // The rotated token ALSO answers 401: the replay's failure re-enters the
    // same interceptor carrying the already-latched config.
    replay.mockImplementationOnce(() =>
      Promise.resolve().then(() =>
        responseErrorInterceptor({ config, response: { status: 401, data: { error: 'still bad' } } })
      )
    );

    await expect(
      responseErrorInterceptor({ config, response: { status: 401 } })
    ).rejects.toMatchObject({ response: { status: 401, data: { error: 'still bad' } } });

    // The counters prove the loop died where it must: ONE refresh leg, ONE
    // replay attempt, and the second 401 sailed past the guard because
    // _retry was already latched on the shared config.
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    expect(replay).toHaveBeenCalledTimes(1);
    expect(config._retry).toBe(true);
  });
});
