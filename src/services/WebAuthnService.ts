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
// S-native-14 (findings phlix-mobile-native-009, phlix-mobile-native-033):
// the native ceremony is a promise JS does not control. Device-only fault
// modes — an ASAuthorizationController deallocated mid-ceremony under ARC,
// or a passkey sheet attaching to an invisible anchor with no user cancel
// route — leave the bridge SILENT forever, hanging the passkey UI on a
// pending spinner. Every native ceremony here is therefore raced against a
// generous deadline (CEREMONY_TIMEOUT_MS): if the bridge goes dark, the
// caller receives a typed WebAuthnTimeoutError instead of an eternal wait.
// The iOS bridge pairs this with strong ceremony retention, honest
// allowCredentials handling and an anchor refusal (see
// ios/LocalPods/PhlixPlayer/PhlixWebAuthn.swift).
//
// S-native-15 (finding phlix-mobile-native-021): the server's rpId is
// CONSUMED, not believed. Before a ceremony reaches the authenticator — on
// the JS side AND again on each native bridge — the options' relying party
// must equal the connected server's host or be that host with exactly one
// leading label removed (apex `phlix.is.cc` while dialed
// `honeypot.phlix.is.cc`). S-mnative-026 (finding phlix-mobile-native-028)
// named that rule honestly: a BOUNDED SUFFIX (depth <= 1), NOT a
// registrable-domain test — no public-suffix table ships in this client, so
// a bare TLD rpId (`app` while dialed `phlix.app`) and anything deeper than
// a one-label suffix are refused outright. This
// mirrors the token `issuedHost` pin in api/client.ts: a mismatch is refused
// fail-closed, so a compromised or misconfigured server cannot coax the
// device into signing a credential for (or an assertion under) someone
// else's origin. The connected host travels to the bridges as `expectedRpId`.
//
// S-monce-003 (finding mobile-once-002, owner law (b)): platform passkeys are
// ENTITLEMENT-gated on iOS. This build carries a single
// `webcredentials:phlix.app` Associated Domains entitlement
// (ios/PhlixMobile/PhlixMobile.entitlements, wired via CODE_SIGN_ENTITLEMENTS
// in both configurations), and Apple's rule covers that domain plus every
// subdomain of it. `isSupported()` therefore answers the entitlement question
// too — false for a connected server outside the coverage — so the platform
// option is hidden for self-hosted rpIds and those users route to
// security-key / browser (hybrid) passkeys. That arm is iOS-only (r1 fix
// round): an Associated Domains entitlement is an Apple codesigning fact with
// no Android counterpart, so on Android the native Credential-Manager answer
// passes through for every host. The iOS bridge enforces the same list
// fail-closed (`rp_id_not_entitled`). One list, three mirrors: this
// module, the entitlements file, and the Swift constant — pinned against each
// other by the S-monce-003 gate test.
import { Platform } from 'react-native';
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
 * S-native-14: how long the JS side waits for a native passkey ceremony to
 * settle before calling it dead. Deliberately generous — a real ceremony can
 * legitimately idle on biometrics, a passcode prompt, or an iCloud Keychain
 * sync sheet. The point is a BOUNDED wait, not a snappy error: without it, a
 * silent bridge (ARC dealloc mid-ceremony, sheet on an invisible anchor)
 * hangs the passkey screens forever with no cancel route.
 */
export const CEREMONY_TIMEOUT_MS = 180_000;
export const WEBAUTHN_TIMEOUT_CODE = 'WEBAUTHN_CEREMONY_TIMEOUT';
export const WEBAUTHN_TIMEOUT_MESSAGE =
  'The passkey ceremony did not complete in time.';

/**
 * A dead native ceremony. Same typed-refusal shape as WebAuthnRpIdError so
 * UI + logs name the law that fired instead of guessing from prose.
 */
export class WebAuthnTimeoutError extends Error {
  readonly refusalCode: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'WebAuthnTimeoutError';
    this.refusalCode = code;
  }
}

/**
 * S-native-14: race a native ceremony against the CEREMONY_TIMEOUT_MS
 * deadline. Whichever leg settles first wins, and the cleanup pass cancels
 * the live timer either way — a ceremony that settles normally leaves no
 * dangling rejection behind and no open handle keeping the loop alive.
 *
 * A late native settle after the timeout is simply ignored: the JS promise
 * has already rejected, and the verify endpoints never see a half-dead
 * ceremony's credential.
 */
function withCeremonyTimeout<T>(ceremony: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new WebAuthnTimeoutError(
            WEBAUTHN_TIMEOUT_CODE,
            WEBAUTHN_TIMEOUT_MESSAGE
          )
        ),
      CEREMONY_TIMEOUT_MS
    );
  });
  return Promise.race([ceremony, deadline]).finally(() => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  });
}

/**
 * The honest rpId binding test — S-mnative-026 (finding
 * phlix-mobile-native-028) renamed and documented what this always was: a
 * BOUNDED SUFFIX check (equal, or the connected host is the rpId plus
 * exactly one leading label), NOT a public-suffix-aware domain test. No
 * suffix table ships in this client, so nothing here can know which
 * two-label strings are real registrable domains and which are suffixes
 * (`co.uk` vs `is.cc`); what it CAN enforce, and does:
 *   * equality passes — the passkey is bound to exactly this host;
 *   * the suffix ride is depth <= 1 only — `honeypot.phlix.is.cc` under
 *     rpId `phlix.is.cc` yes, `a.b.phlix.is.cc` under it no;
 *   * a bare-TLD-shaped rpId (a single label, e.g. `app` or `cc`) never
 *     takes the suffix arm — otherwise rpId `cc` would ride every `*.cc`
 *     host. It can still pass by equality with a single-label host.
 * The dot is mandatory, so `phlix.is.cc.evil.example` cannot ride the
 * suffix. Lower-case + trim on both sides, matching hostOf. Mirrored on
 * both native bridges — three gates, one law.
 */
function rpIdIsHostOrOneLabelSuffix(rpId: string, host: string): boolean {
  const rp = rpId.trim().toLowerCase();
  const h = host.trim().toLowerCase();
  if (rp === '' || h === '') {
    return false;
  }
  if (rp === h) {
    return true;
  }
  // A bare TLD (single label) never takes the suffix arm.
  if (!rp.includes('.')) {
    return false;
  }
  if (!h.endsWith(`.${rp}`)) {
    return false;
  }
  // Depth <= 1: the host part above the rpId is exactly one label.
  const prefix = h.slice(0, h.length - rp.length - 1);
  return prefix !== '' && !prefix.includes('.');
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
  if (!rpIdIsHostOrOneLabelSuffix(rpId, expectedRpId)) {
    throw new WebAuthnRpIdError(
      WEBAUTHN_RP_ID_MISMATCH_CODE,
      WEBAUTHN_RP_ID_MISMATCH_MESSAGE
    );
  }
  return expectedRpId;
}

/**
 * S-monce-003 (finding mobile-once-002, owner law (b)): the domains this iOS
 * build is entitled for PLATFORM (iCloud Keychain) passkeys. Apple requires the
 * app binary to carry a `webcredentials:<rpId>` Associated Domains entitlement
 * for every platform ceremony — the server's AASA file is only half the pair —
 * and this build ships exactly one entitlement (`webcredentials:phlix.app`,
 * ios/PhlixMobile/PhlixMobile.entitlements). Per Apple's matching rule that
 * entry covers the domain AND every subdomain of it, so the list here is the
 * bare apex domains; the ride is computed by the helper, not spelled out.
 *
 * A connected server whose host is outside this list is NOT entitled, so
 * `isSupported()` answers false ON iOS and the UI hides the platform option —
 * those users route to security-key / browser (hybrid) passkeys. The iOS
 * bridge pairs the hide with a fail-closed `rp_id_not_entitled` refusal for
 * any ceremony that reaches it anyway. This is an Apple codesigning fact and
 * governs iOS alone: Android has no `webcredentials:` concept to be entitled
 * against (Credential Manager decides what to offer from its own capability
 * probe), so the entitlement arm never runs there.
 *
 * MUST mirror the single `webcredentials:` entry in
 * ios/PhlixMobile/PhlixMobile.entitlements AND `entitledPlatformPasskeyDomain`
 * in ios/LocalPods/PhlixPlayer/PhlixWebAuthn.swift — the gate test parses the
 * entitlements file and pins all three against each other, so a domain added on
 * one side alone fails loud.
 */
export const ENTITLED_PLATFORM_PASSKEY_DOMAINS: readonly string[] = ['phlix.app'];

/**
 * Whether a connected-server HOST falls inside the platform-passkey
 * entitlement coverage. This is Apple's Associated Domains rule, NOT the
 * bounded one-label suffix of the rpId host-binding matcher above: a
 * `webcredentials:phlix.app` entitlement covers `phlix.app` and every
 * subdomain of it, at any depth. Entitlement coverage and rpId binding are two
 * different laws and stay separate helpers on every lane.
 */
export function platformPasskeyEntitledForHost(host: string): boolean {
  const h = host.trim().toLowerCase();
  if (h === '') {
    return false;
  }
  return ENTITLED_PLATFORM_PASSKEY_DOMAINS.some(
    (domain) => h === domain || h.endsWith(`.${domain}`),
  );
}

class WebAuthnService {
  /**
   * Whether platform passkeys are available on this device AND for this server.
   * Never throws — resolves false when the native module is absent, the
   * platform reports no authenticator, OR (S-monce-003, owner law (b)) the app
   * runs on iOS and the connected server's host is outside the build's
   * `webcredentials:` entitlement, in which case a platform ceremony could not
   * run for it no matter what the device supports. The entitlement arm is
   * iOS-only by law: Associated Domains entitlements are an Apple codesigning
   * fact, so on Android the native Credential-Manager answer passes through
   * for every host, self-hosted included.
   */
  async isSupported(): Promise<boolean> {
    if (
      Platform.OS === 'ios' &&
      !platformPasskeyEntitledForHost(hostOf(getApiBaseUrl()))
    ) {
      return false;
    }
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
    //    S-native-14: raced against the ceremony deadline — a bridge that
    //    goes silent mid-ceremony must reject, not hang the caller forever.
    const credentialJson = await withCeremonyTimeout(
      PhlixWebAuthn.register(JSON.stringify(options), expectedRpId)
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

    // 3. Run the on-device assertion ceremony. S-native-14: same deadline
    //    race as registration — no eternal wait on a silent bridge.
    const assertionJson = await withCeremonyTimeout(
      PhlixWebAuthn.authenticate(JSON.stringify(options), expectedRpId)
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
