/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative029AttestationRequired.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-029 (finding phlix-mobile-native-031): the iOS registration
// delegate treated Apple's OPTIONAL rawAttestationObject as "omit the key and
// resolve anyway" — `if let attestation = reg.rawAttestationObject { response[
// "attestationObject"] = ... }` shipped a structurally-valid, keyless
// credential JSON to the server's verify endpoint whenever the provider
// completed the ceremony without an attestation object. The failure, if it
// landed at all, was a remote parse error with no local trace. A ceremony that
// produced no attestation produced no credential: the delegate must refuse
// with its own native error BEFORE any resolve.
//
// Swift cannot be executed in this venue (device-only ceremony, same
// UNTESTED-in-CI disclosure the bridge header carries), so following the
// S-native-14 / S-mnative-026 / S-mnative-028 / S-mnative-009 recorded cure
// the law rides here as a fail-loud source-shape pin battery. codeLines()
// strips whole-line comments first, so prose can never satisfy a code pin.
// Legs:
//   (1) the nil-attestation door — the registration branch opens with
//       `guard let attestation = reg.rawAttestationObject else {`, the arm
//       rejects with the OWN code `attestation_missing` and RETURNS, and the
//       whole guard sits BEFORE the response dictionary and BEFORE resolve,
//       so no payload — keyless or otherwise — can reach JS on the nil path;
//       it also sits AFTER the `settled = true` latch, so the refusal keeps
//       the S-native-14 once-settle law and the defer/onFinish teardown;
//   (2) the old optional-include shape is gone — no `if let attestation =
//       reg.rawAttestationObject {`, no `response["attestationObject"] =`
//       conditional write-back; the registration response is a `let`
//       dictionary literal carrying attestationObject unconditionally, and
//       that key appears exactly once file-wide (the assertion side keeps
//       authenticatorData, pinned too — the two ceremony payloads stay
//       distinct);
//   (3) one law, one door — `attestation_missing` occurs exactly once in the
//       code, and the code never blurs into the neighbouring families
//       (encode_failed / ceremony_failed / provider_unavailable each stay
//       where S-mnative-028 left them);
//   (4) the error visible to JS — the code AND message literals are EXTRACTED
//       from the Swift source (fail loud if either is gone) and driven
//       through the real bridge shape and the real pure helper
//       `webauthnErrorMessage`: the code the JS caller can read is exactly
//       'attestation_missing'; the message is self-describing app copy that
//       must land on the fixed generic sentence — NOT the cancel arm (this
//       was no user choice) and NOT the passkeys-unavailable arm (the
//       provider ran; it just produced nothing, and claiming a capability
//       absence here would be the same lie in the other direction).
//
// Mutation self-proofs (each run in the shared tree, file restored
// md5-verified after): reverting the branch to the old optional-include shape
// (delete the guard, restore `var response` + the conditional subscript write)
// reddens (1), (2), (3) and (4) — the literal extraction fails loud with the
// door gone; deleting the guard arm's `return` reddens exactly
// (1); renaming the code literal reddens (1), (3) and (4); moving the guard
// above the `settled = true` latch reddens exactly (1).

import { readFileSync } from 'fs';
import * as path from 'path';
import { webauthnErrorMessage } from '../screens/webauthn/webauthnHelpers';

const SWIFT = path.join(
  __dirname,
  '..',
  '..',
  'ios',
  'LocalPods',
  'PhlixPlayer',
  'PhlixWebAuthn.swift',
);

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-mnative-029 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
    );
  }
}

/** Body slice between two anchors; fails loud if either anchor is absent. */
function slice(src: string, from: string, to: string, _label: string): string {
  const start = src.indexOf(from);
  expect(start).toBeGreaterThan(-1); // anchor (the construct must exist)
  const end = to === '' ? src.length : src.indexOf(to, start + from.length);
  expect(end).toBeGreaterThan(start); // terminator anchor
  return src.slice(start, end);
}

/** Strip whole-line comments so prose never satisfies a code-shape pin. */
function codeLines(body: string): string {
  return body
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//') && !l.trimStart().startsWith('*'))
    .join('\n');
}

describe('PhlixWebAuthn.swift — nil attestation refuses the registration (S-mnative-029 legs 1-2)', () => {
  const src = () => read('PhlixWebAuthn.swift', SWIFT);

  /** The didCompleteWithAuthorization callback only (up to the error arm). */
  function successArm(): string {
    return codeLines(
      slice(
        src(),
        'didCompleteWithAuthorization authorization: ASAuthorization',
        'func authorizationController(',
        'didCompleteWithAuthorization',
      ),
    );
  }

  /** The registration branch only (up to the assertion branch). */
  function registrationBranch(): string {
    return slice(
      successArm(),
      'as? ASAuthorizationPlatformPublicKeyCredentialRegistration {',
      'if let assertion = authorization.credential',
      'registration branch',
    );
  }

  it('(1) guard-let on rawAttestationObject rejects attestation_missing and returns before any resolve, after the once-settle latch', () => {
    const branch = registrationBranch();
    const arm = successArm();

    const guard = branch.indexOf('guard let attestation = reg.rawAttestationObject else {');
    expect(guard).toBeGreaterThan(-1); // the door must exist

    const refusal = branch.indexOf('"attestation_missing"', guard);
    expect(refusal).toBeGreaterThan(guard); // the refusal lives IN the arm
    // The arm RETURNS — nothing after the guard can run on the nil path.
    expect(branch.slice(guard, guard + 600)).toContain('return');

    // Ordering law: the guard is the FIRST statement of the branch (before
    // rawId, before the response dictionary, before resolve) — a keyless
    // payload is structurally unreachable, not merely un-preferrred.
    expect(guard).toBeLessThan(branch.indexOf('let rawId'));
    expect(guard).toBeLessThan(branch.indexOf('let response'));
    expect(guard).toBeLessThan(branch.indexOf('resolve(json)'));

    // The once-settle law (S-native-14) still owns the callback: the latch
    // fires before the refusal, so the JS promise settles exactly once and
    // the defer/onFinish teardown still drops this ceremony's strong pair.
    const latch = arm.indexOf('settled = true');
    expect(latch).toBeGreaterThan(-1);
    const guardInArm = arm.indexOf('guard let attestation = reg.rawAttestationObject else {');
    expect(guardInArm).toBeGreaterThan(latch);
  });

  it('(2) the optional-include shape is gone: attestationObject rides the response unconditionally, one key, one ceremony each', () => {
    const branch = registrationBranch();
    const code = codeLines(src());

    // The old shape must not survive in either half.
    expect(branch).not.toContain('if let attestation = reg.rawAttestationObject {');
    expect(code).not.toContain('response["attestationObject"]');

    // The registration response is a LET dictionary literal carrying BOTH
    // standard fields — no conditional write-back anywhere.
    expect(branch).toContain('let response: [String: Any] = [');
    expect(branch).toContain('"clientDataJSON": CeremonyDelegate.base64url(reg.rawClientDataJSON),');
    expect(branch).toContain('"attestationObject": CeremonyDelegate.base64url(attestation),');

    // One attestationObject file-wide (registration only), and the assertion
    // side keeps its own distinct payload — the two ceremonies never blur.
    expect((code.match(/"attestationObject"/g) ?? []).length).toBe(1);
    expect((code.match(/"authenticatorData"/g) ?? []).length).toBe(1);
    expect((code.match(/"signature"/g) ?? []).length).toBe(1);
  });
});

describe('PhlixWebAuthn.swift — one door, and the code reaches JS honestly (S-mnative-029 legs 3-4)', () => {
  const src = () => read('PhlixWebAuthn.swift', SWIFT);

  it('(3) attestation_missing is a single refusal site, distinct from its neighbour codes', () => {
    const code = codeLines(src());
    expect((code.match(/"attestation_missing"/g) ?? []).length).toBe(1);
    // The families S-mnative-028 established stay where they were — this
    // step added a door, it did not move or merge any other one.
    expect((code.match(/"ceremony_failed"/g) ?? []).length).toBe(1);
    expect((code.match(/"provider_unavailable"/g) ?? []).length).toBe(1);
    expect((code.match(/"user_canceled"/g) ?? []).length).toBe(2); // both cancel arms
    expect((code.match(/"encode_failed"/g) ?? []).length).toBe(2); // both encode arms
  });

  it('(4) the code + message extracted from the Swift source reach JS as attestation_missing on the fixed generic sentence', () => {
    const code = codeLines(src());
    const tokenAt = code.indexOf('"attestation_missing"');
    expect(tokenAt).toBeGreaterThan(-1); // fail loud if the refusal is gone
    const after = code.slice(tokenAt + '"attestation_missing"'.length);
    const lit = after.match(/"((?:[^"\\]|\\.)*)"/);
    expect(lit).not.toBeNull();
    const message = (lit as RegExpMatchArray)[1];
    // Self-describing app copy, not a bare system string.
    expect(message.length).toBeGreaterThan(40);

    const codeName = 'attestation_missing';
    // The shape RCTPromiseRejectBlock hands JS: an Error carrying the code.
    const bridgeError = Object.assign(new Error(message), { code: codeName });
    expect(bridgeError.code).toBe('attestation_missing');

    // The real pure helper classifies the real message: a provider that ran
    // but produced nothing is an unclassified ceremony failure — the fixed
    // generic sentence, machine reason to the console log only.
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(webauthnErrorMessage(bridgeError)).toBe('Something went wrong. Please try again.');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();

    // Controls: it must NOT be misread as a user cancel (no choice happened)
    // and NOT as the passkeys-unavailable capability claim (the provider ran;
    // claiming absence here would be the same lie in the other direction).
    const lowered = message.toLowerCase();
    expect(lowered).not.toContain('cancel');
    expect(lowered).not.toContain('not available');
    expect(lowered).not.toContain('unavailable');
    expect(webauthnErrorMessage({ message: 'Passkey prompt was cancelled.' })).toBe(
      'Passkey prompt was cancelled.',
    );
    expect(webauthnErrorMessage({ message: 'Passkeys are not available on this device.' })).toBe(
      'Passkeys are not available on this device.',
    );
  });
});
