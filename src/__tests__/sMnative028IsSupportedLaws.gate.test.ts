/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative028IsSupportedLaws.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-028 (finding phlix-mobile-native-030): iOS `isSupported()` is an
// OS-version gate, not a capability probe, and the cure is documentation plus
// an honest provider-error code — NOT a fake probe. Swift cannot be executed in
// this venue (a passkey ceremony needs a real device; the file's own header
// carries the UNTESTED-in-CI disclosure), so, following the S-native-09 recorded
// cure used by sNative14WebAuthnLaws.gate.test.ts and
// sMnative013DualWatermark.gate.test.ts, the law rides here as a fail-loud
// source-shape pin battery. `codeLines()` strips comments first, so prose can
// never satisfy a CODE pin — and a probe that only exists in a comment is
// exactly the shape leg (1) refuses.
//
// Legs:
//   (1) the gate stays a gate — the isSupported body is the `#available(iOS
//       15.0, *)` test resolving true/false and nothing else (no reject: the JS
//       wrapper's fail-soft "resolves false, never throws" law depends on it),
//       AND every fake-probe symbol the docblock rejects is absent from CODE
//       file-wide (LocalAuthentication/LAContext/canEvaluatePolicy,
//       ASAuthorizationAppleIDProvider.getCredentialState, the iOS 17.4+
//       web-browser credential manager, ASCredentialIdentityStore,
//       isDeviceSecure). Naming them in the docblock is the point of the
//       docblock; calling them is what this pin refuses.
//   (2) the docblock law (the acceptance's first clause) — the comment riding
//       isSupported states the OS-version gate, that no capability probe is
//       public, that fake probes were rejected rather than implemented, and the
//       Android asymmetry. Prose is pinned only HERE, where prose is the
//       deliverable.
//   (3) the distinct provider code (the acceptance's second clause) — inside
//       didCompleteWithError, an absent/refused provider (ASAuthorizationError
//       .notHandled, or any ASExtensionError-domain failure) rejects with its
//       OWN `provider_unavailable` code, the user-cancel arms (both domains)
//       still precede it, and the generic `ceremony_failed` survives as exactly
//       one final fallthrough with nothing rejecting after it.
//   (4) the code is surfaced to JS so the UI can explain it — the Swift message
//       literal that rides `provider_unavailable` is fed through the REAL
//       pure helper `webauthnErrorMessage` and must land on the
//       passkeys-unavailable sentence, not the generic one. This leg executes
//       TypeScript, so it is the CI-executable half of the cure.
//
// Mutation self-proofs (each run in the shared tree, file restored
// md5-verified after): deleting the refusal arm reddens (3) and (4); renaming
// the refusal code token reddens (3) and (4); swapping the message for one the
// helper cannot classify reddens exactly (4); injecting a `canEvaluatePolicy`
// probe into the gate reddens exactly (1); stripping the docblock law reddens
// exactly (2).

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
      `s-mnative-028 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
    );
  }
}

/** Body slice between two anchors; throws (fail-loud) if anchors absent. */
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

/** Collapse whitespace (and comment markers) so text wrapped across lines reads. */
function prose(src: string): string {
  return src
    .replace(/^\s*\/\/\/?/gm, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

describe('PhlixWebAuthn.swift — isSupported is an OS-version gate, never a fake probe (S-mnative-028 legs 1-2)', () => {
  const src = () => read('PhlixWebAuthn.swift', SWIFT);

  it('(1) the gate resolves true/false from #available alone, and no rejected fake-probe symbol appears in code', () => {
    const body = codeLines(
      slice(src(), 'func isSupported(', '@objc(register:expectedRpId:resolver:rejecter:)', 'isSupported'),
    );
    // The single honest test the bridge is allowed to make.
    expect(body).toContain('if #available(iOS 15.0, *)');
    expect(body).toContain('resolve(true)');
    expect(body).toContain('resolve(false)');
    // Fail-soft law of src/native/PhlixWebAuthn.ts: isSupported() RESOLVES,
    // so the gate must never reject (a rejection would surface as an error
    // where the UI expects a boolean).
    expect(body).not.toContain('reject(');

    // File-wide, in CODE only: each probe the docblock rejects must stay
    // rejected. A comment naming them is the documentation; a call is the
    // dishonest answer this step explicitly refuses to ship.
    const code = codeLines(src());
    for (const forbidden of [
      'canEvaluatePolicy',
      'LAContext',
      'LocalAuthentication',
      'getCredentialState',
      'ASAuthorizationWebBrowserPublicKeyCredentialManager',
      'ASCredentialIdentityStore',
      'isDeviceSecure',
    ]) {
      expect(code).not.toContain(forbidden);
    }
  });

  it('(2) the docblock states the gate law: OS-version only, no public capability probe, fake probes rejected, Android asymmetry named', () => {
    const at = src().indexOf('@objc(isSupported:rejecter:)');
    expect(at).toBeGreaterThan(-1);
    // The contiguous /// block riding the method: walk back to its first line.
    const before = src().slice(0, at);
    const start = before.lastIndexOf('\n\n');
    const block = prose(before.slice(start + 1));
    expect(block).toContain('s-mnative-028');
    expect(block).toContain('finding phlix-mobile-native-030');
    // (a) what the gate actually tests.
    expect(block).toContain('os-version gate');
    expect(block).toContain('not a capability probe');
    // (b) why no probe exists — the acceptance's "and why none is public".
    expect(block).toContain('is not public');
    expect(block).toContain('exposes no');
    // (c) the fake-probe rejection, with the reasons on record.
    expect(block).toContain('rejected instead of implemented');
    expect(block).toContain('canevaluatepolicy');
    // (d) the documented platform asymmetry.
    expect(block).toContain('asymmetry with android');
    expect(block).toContain('passkeyprovideravailable()');
  });
});

describe('PhlixWebAuthn.swift — absent/restricted provider gets its own code (S-mnative-028 legs 3-4)', () => {
  const src = () => read('PhlixWebAuthn.swift', SWIFT);

  /** The failure callback, sliced to the next method so the fallthrough is inside. */
  function errorArm(): string {
    return codeLines(
      slice(src(), 'didCompleteWithError error: Error', 'func presentationAnchor', 'didCompleteWithError'),
    );
  }

  it('(3) notHandled / any ASExtensionError failure rejects provider_unavailable, after the cancel arms and before the single generic fallthrough', () => {
    const arm = errorArm();

    const notHandled = arm.indexOf('ASAuthorizationError.Code.notHandled.rawValue');
    expect(notHandled).toBeGreaterThan(-1);
    const extDomain = arm.indexOf('ASExtensionErrorDomain');
    expect(extDomain).toBeGreaterThan(-1);

    const refusal = arm.indexOf('"provider_unavailable"');
    expect(refusal).toBeGreaterThan(-1);
    // The refusal is keyed on BOTH absent-provider surfaces.
    expect(refusal).toBeGreaterThan(notHandled);
    expect(refusal).toBeGreaterThan(extDomain);

    // A user cancel — in either domain — still answers as a cancel, and it is
    // decided BEFORE the capability answer, so a device with no provider can
    // never be reported because someone tapped Cancel.
    const authCancel = arm.indexOf('ASAuthorizationError.Code.canceled.rawValue');
    const extCancel = arm.indexOf('ASExtensionError.Code.userCanceled.rawValue');
    expect(authCancel).toBeGreaterThan(-1);
    expect(extCancel).toBeGreaterThan(-1);
    expect(authCancel).toBeLessThan(refusal);
    expect(extCancel).toBeLessThan(refusal);

    // The generic code stays the LAST resort: exactly one ceremony_failed in
    // the file, and nothing rejects after it.
    const generic = arm.indexOf('reject("ceremony_failed"');
    expect(generic).toBeGreaterThan(refusal);
    expect((arm.match(/"ceremony_failed"/g) ?? []).length).toBe(1);
    expect(arm.slice(generic + 'reject("ceremony_failed"'.length)).not.toContain('reject(');
    expect((codeLines(src()).match(/"ceremony_failed"/g) ?? []).length).toBe(1);
    // The refusal arm RETURNS — a refused provider can never fall through into
    // the generic code as well.
    expect(arm.slice(refusal, generic)).toContain('return');
    // Exactly one provider_unavailable site file-wide (one law, one door).
    expect((codeLines(src()).match(/"provider_unavailable"/g) ?? []).length).toBe(1);
  });

  it('(4) the Swift message that rides provider_unavailable reaches the JS UI as the passkeys-unavailable sentence', () => {
    const tokenAt = src().indexOf('"provider_unavailable"');
    expect(tokenAt).toBeGreaterThan(-1); // fail loud if the refusal is gone
    const after = src().slice(tokenAt + '"provider_unavailable"'.length);
    const lit = after.match(/"((?:[^"\\]|\\.)*)"/);
    expect(lit).not.toBeNull();
    const message = (lit as RegExpMatchArray)[1];
    // The message must be self-describing, not a bare system string.
    expect(message.length).toBeGreaterThan(40);

    // RCT rejects hand JS an Error whose message is this literal; the real
    // (pure, CI-executable) helper must classify it as unavailable rather than
    // fall through to "Something went wrong."
    expect(webauthnErrorMessage({ message })).toBe(
      'Passkeys are not available on this device.',
    );
    // Control: the generic code's user never sees a capability claim, and the
    // helper's cancel arm must not be the one that fires here.
    expect(webauthnErrorMessage({ message: 'Passkey prompt was cancelled.' })).toBe(
      'Passkey prompt was cancelled.',
    );
  });
});
