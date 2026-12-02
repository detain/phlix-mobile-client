/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/WebAuthnService.ts
//
// WebAuthn / passkey ceremony orchestration (slice E10e).
//
// Ties together the three pieces:
//   1. WebAuthnManager — the HTTP options/verify endpoints.
//   2. PhlixWebAuthn (native wrapper) — the on-device attestation/assertion
//      ceremony (iOS ASAuthorization / Android Credential Manager).
//   3. AuthManager + useAuthStore — the SAME credential store + auth state
//      password login uses, so a passwordless login lands the app in the
//      identical authenticated state.
//
// The base64url plumbing stays on the native side. JS just shuttles JSON
// strings: the server's options object → JSON string → native → response JSON
// string → parsed object → verify endpoint.
//
// S-native-15 (finding phlix-mobile-native-021): the server's rpId is
// CONSUMED, not believed. Before a ceremony reaches the authenticator — on
// the JS side AND again on each native bridge — the options' relying party
// must equal the connected server's host (or be a registrable-domain suffix
// of it, e.g. apex `phlix.is.cc` while dialed `honeypot.phlix.is.cc`). This
// mirrors the token `issuedHost` pin in api/client.ts: a mismatch is refused
// fail-closed, so a compromised or misconfigured server cannot coax the
// device into signing a credential for (or an assertion under) someone
// else's origin. The connected host travels to the bridges as `expectedRpId`.
import { webAuthnManager } from '../api/WebAuthnManager';
import { authManager } from '../api/AuthManager';
import { getApiBaseUrl } from '../api/client';
import { hostOf } from '../utils/serverHost';
import { useAuthStore } from '../stores/useAuthStore';
import * as PhlixWebAuthn from '../native/PhlixWebAuthn';
import type {
  PasskeyCredential,
  RegistrationResult,
} from '../types/webauthn';

/**
 * Refusal codes for the S-native-15 rpId host-binding law (same
 * SCREAMING-code style syncplayErrors.ts uses for the host-pin refusals, so
 * logs from every pin lane grep alike).
 */
export const WEBAUTHN_RP_ID_MISMATCH_CODE = 'WEBAUTHN_RP_ID_MISMATCH';
export const WEBAUTHN_RP_ID_MISSING_CODE = 'WEBAUTHN_RP_ID_MISSING';
export const WEBAUTHN_RP_ID_MISMATCH_MESSAGE =
  'The passkey ceremony names a relying party that is not the connected server.';
export const WEBAUTHN_RP_ID_MISSING_MESSAGE =
  'The passkey ceremony options carry no relying-party id to bind against.';

/**
 * A refused rpId binding. Mirrors SyncPlayHostPinError: a typed Error with a
 * stable `refusalCode`, so UI + logs name the law that fired instead of
 * guessing from prose.
 */
export class WebAuthnRpIdError extends Error {
  readonly refusalCode: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'WebAuthnRpIdError';
    this.refusalCode = code;
  }
}

/**
 * The registrable-domain test: equal, or the connected host is a strict
 * subdomain of the rpId (rpId `phlix.is.cc` ↔ host `honeypot.phlix.is.cc`).
 * Anything looser (`phlix.is.cc.evil.example`) fails — the suffix is pinned
 * with a mandatory dot. Lower-case + trim on both sides, matching hostOf.
 */
function rpIdMatchesHost(rpId: string, host: string): boolean {
  const rp = rpId.trim().toLowerCase();
  const h = host.trim().toLowerCase();
  if (rp === '' || h === '') {
    return false;
  }
  return rp === h || h.endsWith(`.${rp}`);
}

/**
 * Parse the JSON string the native ceremony returns. A malformed payload (a
 * native bug or an interrupted ceremony) surfaces as a clear, actionable error
 * instead of a raw SyntaxError leaking out of the service.
 */
function parseCredentialJson(json: string): Record<string, unknown> {
  try {
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    throw new Error('Passkey ceremony returned an invalid response.');
  }
}

/**
 * S-native-15: bind a ceremony's relying party to the connected server BEFORE
 * any native bridge sees the options. Returns the host the bridge must
 * re-verify against. Missing rpId → refusal (a ceremony without a party to
 * bind is precisely the theater the pin exists to stop), not a silent pass.
 */
function assertRpIdBound(rpId: unknown): string {
  if (typeof rpId !== 'string' || rpId.trim() === '') {
    throw new WebAuthnRpIdError(
      WEBAUTHN_RP_ID_MISSING_CODE,
      WEBAUTHN_RP_ID_MISSING_MESSAGE
    );
  }
  const expectedRpId = hostOf(getApiBaseUrl());
  if (!rpIdMatchesHost(rpId, expectedRpId)) {
    throw new WebAuthnRpIdError(
      WEBAUTHN_RP_ID_MISMATCH_CODE,
      WEBAUTHN_RP_ID_MISMATCH_MESSAGE
    );
  }
  return expectedRpId;
}

class WebAuthnService {
  /**
   * Whether platform passkeys are available on this device. Never throws —
   * resolves false when the native module is absent or the platform reports no
   * authenticator.
   */
  async isSupported(): Promise<boolean> {
    return PhlixWebAuthn.isSupported();
  }

  /**
   * Register a new passkey for the CURRENT (logged-in) user.
   * Flow: registerOptions (BEARER) → native.register (attestation ceremony) →
   * registerVerify (BEARER, echoing the challenge through).
   * @param name Optional display name / username hint for the credential.
   * @returns The server's RegistrationResult ({ credential_id, message }).
   */
  async registerPasskey(name?: string): Promise<RegistrationResult> {
    // 1. Ask the server for creation options (raw WebAuthn JSON).
    const options = await webAuthnManager.registerOptions(name);

    // 2. S-native-15: refuse a foreign/absent relying party BEFORE the
    //    authenticator; carry the bound host down to the bridge.
    const expectedRpId = assertRpIdBound(options.rp?.id);

    // 3. Run the on-device attestation ceremony. The native module takes the
    //    options as a JSON string and returns the attestation credential JSON.
    const credentialJson = await PhlixWebAuthn.register(
      JSON.stringify(options),
      expectedRpId
    );
    const credential = parseCredentialJson(credentialJson);

    // 4. Verify with the server, echoing the original challenge back so the
    //    server can match it to the issued options.
    return webAuthnManager.registerVerify(credential, options.challenge);
  }

  /**
   * Passwordless login with a passkey.
   * Flow: loginOptions (PRE-AUTH) → native.authenticate (assertion ceremony) →
   * loginVerify (PRE-AUTH → token envelope) → persist tokens + set auth store.
   * On success the auth gate (RootNavigator reads useAuthStore) navigates as
   * usual — identical to password login.
   * @param username The account to sign in as.
   */
  async loginWithPasskey(username: string): Promise<void> {
    // 1. Ask the server for request options (raw WebAuthn JSON).
    const options = await webAuthnManager.loginOptions(username);

    // 2. S-native-15: same relying-party bind check before the authenticator.
    const expectedRpId = assertRpIdBound(options.rpId);

    // 3. Run the on-device assertion ceremony.
    const assertionJson = await PhlixWebAuthn.authenticate(
      JSON.stringify(options),
      expectedRpId
    );
    const credential = parseCredentialJson(assertionJson);

    // 4. Verify with the server → token envelope (same shape password login
    //    returns).
    const result = await webAuthnManager.loginVerify(
      username,
      credential,
      options.challenge
    );

    // 5. Persist via the SAME credential path password login uses, then flip the
    //    auth store so the navigator swaps Login → Main.
    const user = await authManager.savePasskeyLogin(result);
    useAuthStore.getState().setUser(user);
    useAuthStore.setState({ isAuthenticated: true, isLoading: false, error: null });
  }

  /** List the current user's registered passkeys. */
  async listPasskeys(): Promise<PasskeyCredential[]> {
    return webAuthnManager.getCredentials();
  }

  /** Delete a registered passkey by id. */
  async deletePasskey(id: string): Promise<void> {
    return webAuthnManager.deleteCredential(id);
  }
}

export const webAuthnService = new WebAuthnService();
export default webAuthnService;
