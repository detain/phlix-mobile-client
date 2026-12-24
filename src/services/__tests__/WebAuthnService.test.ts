/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/__tests__/WebAuthnService.test.ts
import {
  webAuthnService,
  CEREMONY_TIMEOUT_MS,
  WEBAUTHN_TIMEOUT_CODE,
} from '../WebAuthnService';
import { webAuthnManager } from '../../api/WebAuthnManager';
import { authManager } from '../../api/AuthManager';
import { getApiBaseUrl } from '../../api/client';
import { useAuthStore } from '../../stores/useAuthStore';
import * as PhlixWebAuthn from '../../native/PhlixWebAuthn';

// Override ONLY getApiBaseUrl (the S-native-15 rpId host pin's dial point);
// the rest of the client module loads as the original suite always did.
jest.mock('../../api/client', () => ({
  ...jest.requireActual('../../api/client'),
  getApiBaseUrl: jest.fn(() => 'https://phlix.app/api/v1'),
}));

jest.mock('../../api/WebAuthnManager', () => ({
  __esModule: true,
  webAuthnManager: {
    registerOptions: jest.fn(),
    registerVerify: jest.fn(),
    loginOptions: jest.fn(),
    loginVerify: jest.fn(),
    getCredentials: jest.fn(),
    deleteCredential: jest.fn(),
  },
}));

jest.mock('../../api/AuthManager', () => ({
  __esModule: true,
  authManager: {
    savePasskeyLogin: jest.fn(),
  },
}));

jest.mock('../../native/PhlixWebAuthn', () => ({
  __esModule: true,
  isSupported: jest.fn(),
  register: jest.fn(),
  authenticate: jest.fn(),
}));

const mockedManager = webAuthnManager as jest.Mocked<typeof webAuthnManager>;
const mockedAuth = authManager as jest.Mocked<typeof authManager>;
const mockedNative = PhlixWebAuthn as jest.Mocked<typeof PhlixWebAuthn>;
// S-native-15: the rpId host pin reads the connected server through
// getApiBaseUrl — the pin is dialed per test like the rest of the world.
const mockedApiBaseUrl = getApiBaseUrl as jest.MockedFunction<typeof getApiBaseUrl>;

describe('WebAuthnService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAuthStore.setState({
      user: null,
      isAuthenticated: false,
      isLoading: true,
      error: null,
    });
  });

  it('isSupported delegates to the native wrapper', async () => {
    mockedNative.isSupported.mockResolvedValue(true);
    await expect(webAuthnService.isSupported()).resolves.toBe(true);
  });

  it('registerPasskey runs options -> native.register -> verify in order', async () => {
    const options = { challenge: 'CHAL', rp: { id: 'phlix.app' } };
    const order: string[] = [];
    mockedManager.registerOptions.mockImplementation(async () => {
      order.push('options');
      return options as never;
    });
    mockedNative.register.mockImplementation(async () => {
      order.push('native');
      return JSON.stringify({ id: 'x', type: 'public-key' });
    });
    mockedManager.registerVerify.mockImplementation(async () => {
      order.push('verify');
      return { credential_id: 'x', message: 'ok' };
    });

    const result = await webAuthnService.registerPasskey('alice');

    expect(order).toEqual(['options', 'native', 'verify']);
    expect(mockedManager.registerOptions).toHaveBeenCalledWith('alice');
    // S-native-15: the ceremony carries the connected host so the bridge can
    // re-verify rpId binding fail-closed, JS side AND native side.
    expect(mockedNative.register).toHaveBeenCalledWith(
      JSON.stringify(options),
      'phlix.app'
    );
    // The original challenge is echoed through to verify with the parsed credential.
    expect(mockedManager.registerVerify).toHaveBeenCalledWith(
      { id: 'x', type: 'public-key' },
      'CHAL'
    );
    expect(result).toEqual({ credential_id: 'x', message: 'ok' });
  });

  it('loginWithPasskey runs the assertion ceremony and stores tokens + sets auth store', async () => {
    const options = {
      challenge: 'REQCHAL',
      rpId: 'phlix.app',
      allowCredentials: [],
    };
    const user = { id: 'u1', username: 'alice' };
    const order: string[] = [];

    mockedManager.loginOptions.mockImplementation(async () => {
      order.push('options');
      return options as never;
    });
    mockedNative.authenticate.mockImplementation(async () => {
      order.push('native');
      return JSON.stringify({ id: 'assert', type: 'public-key' });
    });
    mockedManager.loginVerify.mockImplementation(async () => {
      order.push('verify');
      return { access_token: 'A', refresh_token: 'R', user };
    });
    mockedAuth.savePasskeyLogin.mockImplementation(async () => {
      order.push('save');
      return user;
    });

    await webAuthnService.loginWithPasskey('alice');

    expect(order).toEqual(['options', 'native', 'verify', 'save']);
    expect(mockedManager.loginOptions).toHaveBeenCalledWith('alice');
    // S-native-15: same host binding on the assertion ceremony.
    expect(mockedNative.authenticate).toHaveBeenCalledWith(
      JSON.stringify(options),
      'phlix.app'
    );
    expect(mockedManager.loginVerify).toHaveBeenCalledWith(
      'alice',
      { id: 'assert', type: 'public-key' },
      'REQCHAL'
    );
    expect(mockedAuth.savePasskeyLogin).toHaveBeenCalledWith({
      access_token: 'A',
      refresh_token: 'R',
      user,
    });

    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(true);
    expect(state.user).toEqual(user);
    expect(state.isLoading).toBe(false);
  });

  it('loginWithPasskey rejects (and does not auth) when the ceremony fails', async () => {
    mockedManager.loginOptions.mockResolvedValue({
      challenge: 'X',
      rpId: 'phlix.app',
    } as never);
    mockedNative.authenticate.mockRejectedValue(new Error('cancelled'));

    await expect(webAuthnService.loginWithPasskey('alice')).rejects.toThrow(
      'cancelled'
    );
    expect(mockedManager.loginVerify).not.toHaveBeenCalled();
    expect(mockedAuth.savePasskeyLogin).not.toHaveBeenCalled();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  // S-native-15 (finding phlix-mobile-native-021): the server's rpId is
  // CONSUMED, not believed. A ceremony whose relying party is not the
  // connected server's host (nor that host with exactly one leading label
  // removed — the bounded suffix law S-mnative-026 named honestly) is
  // refused on the JS side BEFORE the native bridge ever sees the options —
  // the same fail-closed posture as the token issuedHost pin.
  describe('rpId host binding (S-native-15)', () => {
    it('registerPasskey refuses a ceremony whose rp.id is a foreign host', async () => {
      mockedManager.registerOptions.mockResolvedValue({
        challenge: 'CHAL',
        rp: { id: 'evil.example' },
      } as never);

      await expect(webAuthnService.registerPasskey('alice')).rejects.toMatchObject({
        name: 'WebAuthnRpIdError',
        refusalCode: 'WEBAUTHN_RP_ID_MISMATCH',
      });
      expect(mockedNative.register).not.toHaveBeenCalled();
      expect(mockedManager.registerVerify).not.toHaveBeenCalled();
    });

    it('registerPasskey refuses creation options that carry no rp.id', async () => {
      mockedManager.registerOptions.mockResolvedValue({
        challenge: 'CHAL',
      } as never);

      await expect(webAuthnService.registerPasskey('alice')).rejects.toMatchObject({
        name: 'WebAuthnRpIdError',
        refusalCode: 'WEBAUTHN_RP_ID_MISSING',
      });
      expect(mockedNative.register).not.toHaveBeenCalled();
      expect(mockedManager.registerVerify).not.toHaveBeenCalled();
    });

    it('loginWithPasskey refuses an assertion ceremony whose rpId is a foreign host', async () => {
      mockedManager.loginOptions.mockResolvedValue({
        challenge: 'REQCHAL',
        rpId: 'evil.example',
        allowCredentials: [],
      } as never);

      await expect(webAuthnService.loginWithPasskey('alice')).rejects.toMatchObject({
        name: 'WebAuthnRpIdError',
        refusalCode: 'WEBAUTHN_RP_ID_MISMATCH',
      });
      expect(mockedNative.authenticate).not.toHaveBeenCalled();
      expect(mockedManager.loginVerify).not.toHaveBeenCalled();
      expect(mockedAuth.savePasskeyLogin).not.toHaveBeenCalled();
    });

    it('loginWithPasskey refuses request options that carry no rpId', async () => {
      mockedManager.loginOptions.mockResolvedValue({
        challenge: 'REQCHAL',
      } as never);

      await expect(webAuthnService.loginWithPasskey('alice')).rejects.toMatchObject({
        name: 'WebAuthnRpIdError',
        refusalCode: 'WEBAUTHN_RP_ID_MISSING',
      });
      expect(mockedNative.authenticate).not.toHaveBeenCalled();
    });

    it('accepts a one-label suffix of the connected host', async () => {
      // Connected server on a subdomain; rpId one label below the host is
      // the legitimate WebAuthn relationship the bounded suffix allows, so
      // the ceremony proceeds and the bridge gets the FULL connected host
      // to re-verify against.
      mockedApiBaseUrl.mockImplementationOnce(
        () => 'https://honeypot.phlix.is.cc/api/v1'
      );
      const options = { challenge: 'CHAL', rp: { id: 'phlix.is.cc' } };
      mockedManager.registerOptions.mockResolvedValue(options as never);
      mockedNative.register.mockResolvedValue(
        JSON.stringify({ id: 'x', type: 'public-key' })
      );
      mockedManager.registerVerify.mockResolvedValue({
        credential_id: 'x',
        message: 'ok',
      } as never);

      await webAuthnService.registerPasskey('alice');

      expect(mockedNative.register).toHaveBeenCalledWith(
        JSON.stringify(options),
        'honeypot.phlix.is.cc'
      );
    });

    // S-mnative-026 (finding phlix-mobile-native-028): the matcher is a
    // bounded suffix (depth <= 1), NOT a registrable-domain test — no
    // suffix table ships here, so a bare-TLD-shaped rpId and a two-label
    // suffix are refused outright.
    it('refuses a bare-TLD-shaped rpId riding a one-label suffix (rpId `app` vs host `phlix.app`)', async () => {
      mockedApiBaseUrl.mockImplementationOnce(() => 'https://phlix.app/api/v1');
      mockedManager.registerOptions.mockResolvedValue({
        challenge: 'CHAL',
        rp: { id: 'app' },
      } as never);

      await expect(webAuthnService.registerPasskey('alice')).rejects.toMatchObject({
        name: 'WebAuthnRpIdError',
        refusalCode: 'WEBAUTHN_RP_ID_MISMATCH',
      });
      expect(mockedNative.register).not.toHaveBeenCalled();
    });

    it('refuses a suffix deeper than one label (rpId `phlix.is.cc` vs host `a.b.phlix.is.cc`)', async () => {
      mockedApiBaseUrl.mockImplementationOnce(
        () => 'https://a.b.phlix.is.cc/api/v1'
      );
      mockedManager.registerOptions.mockResolvedValue({
        challenge: 'CHAL',
        rp: { id: 'phlix.is.cc' },
      } as never);

      await expect(webAuthnService.registerPasskey('alice')).rejects.toMatchObject({
        name: 'WebAuthnRpIdError',
        refusalCode: 'WEBAUTHN_RP_ID_MISMATCH',
      });
      expect(mockedNative.register).not.toHaveBeenCalled();
    });

    it('still accepts a single-label rpId by EQUALITY (rpId `app` vs host `app`)', async () => {
      // The bare-TLD refusal kills the SUFFIX arm only; equality is the
      // strictest binding there is and stays a pass.
      mockedApiBaseUrl.mockImplementationOnce(() => 'https://app/api/v1');
      const options = { challenge: 'CHAL', rp: { id: 'app' } };
      mockedManager.registerOptions.mockResolvedValue(options as never);
      mockedNative.register.mockResolvedValue(
        JSON.stringify({ id: 'x', type: 'public-key' })
      );
      mockedManager.registerVerify.mockResolvedValue({
        credential_id: 'x',
        message: 'ok',
      } as never);

      await webAuthnService.registerPasskey('alice');

      expect(mockedNative.register).toHaveBeenCalledWith(
        JSON.stringify(options),
        'app'
      );
    });
  });

  // S-native-14 (findings phlix-mobile-native-009 + phlix-mobile-native-033):
  // the native ceremony is a promise JS does not control. Device-only fault
  // modes — the ASAuthorizationController deallocated mid-ceremony under ARC,
  // or the sheet attaching to an invisible anchor with no user cancel route —
  // leave the bridge silent FOREVER, so the JS side must not wait forever.
  // Every ceremony is raced against CEREMONY_TIMEOUT_MS and rejects with a
  // typed WebAuthnTimeoutError when the bridge goes dark.
  describe('ceremony timeout (S-native-14)', () => {
    it('registerPasskey rejects with a typed timeout when the native bridge never settles', async () => {
      jest.useFakeTimers();
      try {
        mockedManager.registerOptions.mockResolvedValue({
          challenge: 'CHAL',
          rp: { id: 'phlix.app' },
        } as never);
        mockedNative.register.mockReturnValue(new Promise<string>(() => {}));

        const attempt = webAuthnService.registerPasskey('alice');
        // Attach the capture handler SYNCHRONOUSLY: the rejection lands
        // during the timer advance, and an unattached rejection would
        // surface as an unhandled error rather than a test assertion.
        const outcome = attempt.catch((error: unknown) => error);

        await jest.advanceTimersByTimeAsync(CEREMONY_TIMEOUT_MS);

        await expect(outcome).resolves.toMatchObject({
          name: 'WebAuthnTimeoutError',
          refusalCode: WEBAUTHN_TIMEOUT_CODE,
        });
        // A timed-out ceremony must never reach the verify endpoint —
        // there is no credential to verify.
        expect(mockedManager.registerVerify).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('loginWithPasskey rejects with a typed timeout when the native bridge never settles', async () => {
      jest.useFakeTimers();
      try {
        mockedManager.loginOptions.mockResolvedValue({
          challenge: 'REQCHAL',
          rpId: 'phlix.app',
        } as never);
        mockedNative.authenticate.mockReturnValue(new Promise<string>(() => {}));

        const attempt = webAuthnService.loginWithPasskey('alice');
        const outcome = attempt.catch((error: unknown) => error);

        await jest.advanceTimersByTimeAsync(CEREMONY_TIMEOUT_MS);

        await expect(outcome).resolves.toMatchObject({
          name: 'WebAuthnTimeoutError',
          refusalCode: WEBAUTHN_TIMEOUT_CODE,
        });
        expect(mockedManager.loginVerify).not.toHaveBeenCalled();
        expect(mockedAuth.savePasskeyLogin).not.toHaveBeenCalled();
        expect(useAuthStore.getState().isAuthenticated).toBe(false);
      } finally {
        jest.useRealTimers();
      }
    });

    it('a ceremony that settles first clears its deadline timer (no dangling rejection / open handle)', async () => {
      jest.useFakeTimers();
      try {
        mockedManager.registerOptions.mockResolvedValue({
          challenge: 'CHAL',
          rp: { id: 'phlix.app' },
        } as never);
        mockedNative.register.mockResolvedValue(
          JSON.stringify({ id: 'x', type: 'public-key' })
        );
        mockedManager.registerVerify.mockResolvedValue({
          credential_id: 'x',
          message: 'ok',
        } as never);

        await webAuthnService.registerPasskey('alice');

        // The race's cleanup ran: no live timer survives the settled
        // ceremony, so a late sheet completion can neither race-reject nor
        // hold the event loop open.
        expect(jest.getTimerCount()).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  it('listPasskeys / deletePasskey proxy the manager', async () => {
    mockedManager.getCredentials.mockResolvedValue([]);
    await webAuthnService.listPasskeys();
    expect(mockedManager.getCredentials).toHaveBeenCalled();

    mockedManager.deleteCredential.mockResolvedValue(undefined);
    await webAuthnService.deletePasskey('cred-1');
    expect(mockedManager.deleteCredential).toHaveBeenCalledWith('cred-1');
  });
});
