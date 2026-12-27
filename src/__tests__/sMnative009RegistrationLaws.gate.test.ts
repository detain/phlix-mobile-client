/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative009RegistrationLaws.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-009 (finding phlix-mobile-native-009): the iOS registration
// ceremony parsed only rp.id / challenge / user.* and silently DROPPED the
// server's authenticatorSelection and excludeCredentials — Android hands the
// options JSON verbatim to Credential Manager, which consumes both, so server
// policy on resident keys, user verification and credential exclusion was
// honored on one platform and ignored on the other: duplicate authenticators
// could be minted and UV levels downgraded without the server knowing.
//
// Swift cannot be executed in this venue (device-only ceremony, same
// UNTESTED-in-CI disclosure the bridge header carries), so following the
// S-native-14 / S-mnative-026 / S-mnative-028 recorded cure the law rides
// here as a fail-loud source-shape pin battery. codeLines() strips whole-line
// comments first, so prose can never satisfy a code pin. Legs:
//   (1) residentKey -> requireResidentKey/crk semantics — the three spec
//       values each set BOTH halves of the Apple request (required ->
//       residentKey .required + requireResidentKey true; preferred /
//       discouraged -> their representation + requireResidentKey false), and
//       the legacy-only boolean (no residentKey) still carries: true sets the
//       crk flag AND .required, per the spec equivalence;
//   (2) userVerification -> the ASAuthorizationPublicKeyCredential
//       user-verification constants — three arms on
//       request.userVerificationRequirement; an unrecognized UV or residentKey
//       value rejects with authenticator_selection_invalid and RETURNS before
//       the ceremony starts (refusing to guess is the whole point — a silent
//       default here is the downgrade the finding names);
//   (3) excludeCredentials -> descriptor list with the SAME fail-closed law
//       the assertion-side allowCredentials arm learned in S-native-14: a
//       present, non-empty list whose ids ALL fail base64url decode rejects
//       with exclude_credentials_invalid and returns BEFORE any assignment
//       (the silent fall-through would mint a credential the server explicitly
//       excluded); the old `if !descriptors.isEmpty` shape must not return;
//       only a missing/empty array stays unconstrained;
//   (4) ordering + wire parity — all of it happens inside register(), before
//       the ceremony runs, so the configured request is what reaches
//       ASAuthorizationController; and the JS half still ships the server
//       options verbatim (JSON.stringify of the whole object), so the fields
//       actually ARRIVE at the bridge on both platforms.
//
// Mutation self-proofs (each run in the shared tree, file restored
// md5-verified after): reverting register() to the pre-fix parse (drop the
// selection + exclude blocks) reddens (1), (2), (3) and (4); deleting the
// legacy requireResidentKey arm reddens exactly (1); swapping the UV arm's
// constant for another reddens exactly (2) (the discouraged arm — the
// required arm is additionally pinned by (4)'s ordering check, so swapping
// IT reddens (2) and (4)); deleting the descriptors.isEmpty refusal arm
// reddens exactly (3).

import { readFileSync } from 'fs';
import * as path from 'path';

const SWIFT = path.join(
  __dirname,
  '..',
  '..',
  'ios',
  'LocalPods',
  'PhlixPlayer',
  'PhlixWebAuthn.swift',
);
const JS_SERVICE = path.join(
  __dirname,
  '..',
  'services',
  'WebAuthnService.ts',
);

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-mnative-009 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

describe('PhlixWebAuthn.swift — registration honors authenticatorSelection (S-mnative-009 legs 1-2)', () => {
  const src = () => read('PhlixWebAuthn.swift', SWIFT);

  /** The register() body only: parse must not have leaked into authenticate(). */
  function registerBody(): string {
    return codeLines(
      slice(
        src(),
        'func register(',
        '@objc(authenticate:expectedRpId:resolver:rejecter:)',
        'register',
      ),
    );
  }

  it('(1) residentKey maps to BOTH halves of the Apple request (RK/crk semantics), legacy boolean still carries', () => {
    const body = registerBody();
    const selection = slice(
      body,
      'if let selection = options["authenticatorSelection"] as? [String: Any] {',
      'if let exclude = options["excludeCredentials"]',
      'authenticatorSelection',
    );
    expect(selection).toContain('if let residentKey = selection["residentKey"] as? String {');
    // required: the crk flag AND the representation both flip to required.
    const requiredArm = slice(selection, 'case "required":', 'case "preferred":', 'required arm');
    expect(requiredArm).toContain('request.residentKey = .required');
    expect(requiredArm).toContain('request.requireResidentKey = true');
    // preferred / discouraged: representation honored, crk stays false.
    const preferredArm = slice(selection, 'case "preferred":', 'case "discouraged":', 'preferred arm');
    expect(preferredArm).toContain('request.residentKey = .preferred');
    expect(preferredArm).toContain('request.requireResidentKey = false');
    const discouragedArm = slice(selection, 'case "discouraged":', 'default:', 'discouraged arm');
    expect(discouragedArm).toContain('request.residentKey = .discouraged');
    expect(discouragedArm).toContain('request.requireResidentKey = false');
    // Legacy-only request (no residentKey): requireResidentKey=true is the
    // spec's own equivalent of residentKey "required", so BOTH halves carry.
    const legacy = slice(selection, '} else if let legacy = selection["requireResidentKey"] as? Bool {', 'if let uv = selection["userVerification"]', 'legacy arm');
    expect(legacy).toContain('request.requireResidentKey = legacy');
    expect(legacy).toContain('request.residentKey = .required');
    // residentKey outranks the legacy boolean: the legacy arm is an ELSE of
    // the residentKey parse, never a parallel assignment.
    expect(selection.indexOf('} else if let legacy')).toBeGreaterThan(
      selection.indexOf('if let residentKey'),
    );
  });

  it('(2) userVerification maps to the UV constants; an unrecognized value refuses fail-closed before the ceremony', () => {
    const body = registerBody();
    const selection = slice(
      body,
      'if let selection = options["authenticatorSelection"] as? [String: Any] {',
      'if let exclude = options["excludeCredentials"]',
      'authenticatorSelection',
    );
    expect(selection).toContain('if let uv = selection["userVerification"] as? String {');
    // Three arms on the Apple request property — the spec vocabulary mapped,
    // not passed through as a string the SDK would have to guess at.
    expect((selection.match(/request\.userVerificationRequirement = \.required/g) ?? []).length).toBe(1);
    expect((selection.match(/request\.userVerificationRequirement = \.preferred/g) ?? []).length).toBe(1);
    expect((selection.match(/request\.userVerificationRequirement = \.discouraged/g) ?? []).length).toBe(1);
    // Unknown residentKey AND unknown userVerification each reject with the
    // OWN code and RETURN — a silent default here is exactly the UV downgrade
    // the finding names.
    const refusals = selection.match(/"authenticator_selection_invalid"/g) ?? [];
    expect(refusals.length).toBe(2);
    let at = -1;
    for (let i = 0; i < 2; i += 1) {
      at = selection.indexOf('"authenticator_selection_invalid"', at + 1);
      expect(at).toBeGreaterThan(-1);
      // The reject arm returns within the arm (before the next statement
      // group) — nothing proceeds to the sheet after a refusal.
      expect(selection.slice(at, at + 400)).toContain('return');
    }
    // Exactly one UV property family file-wide: the mapping lives in register
    // only (this step is the registration ceremony; the assertion side keeps
    // its own S-native-14 laws untouched).
    const code = codeLines(src());
    expect((code.match(/request\.userVerificationRequirement/g) ?? []).length).toBe(3);
    expect(body).toContain('runCeremony(request: request, isRegistration: true');
  });
});

describe('PhlixWebAuthn.swift — excludeCredentials fail-closed + ordering (S-mnative-009 legs 3-4)', () => {
  const src = () => read('PhlixWebAuthn.swift', SWIFT);

  it('(3) a non-empty excludeCredentials list that fully fails to decode rejects with exclude_credentials_invalid and returns before any assignment', () => {
    const body = codeLines(
      slice(
        src(),
        'func register(',
        '@objc(authenticate:expectedRpId:resolver:rejecter:)',
        'register',
      ),
    );
    const block = slice(
      body,
      'if let exclude = options["excludeCredentials"] as? [[String: Any]],',
      'runCeremony(request: request, isRegistration: true',
      'excludeCredentials',
    );
    expect(block).toContain('!exclude.isEmpty'); // absent/empty = genuinely no exclusion
    // Descriptors are built from the base64url ids exactly like the
    // assertion-side allowCredentials arm — one descriptor law, both lists.
    expect(block).toContain('ASAuthorizationPlatformPublicKeyCredentialDescriptor(');
    expect(block).toContain('credentialID: idData');
    expect(block).toContain('PhlixWebAuthn.dataFromBase64url(idStr)');
    // The old silent-unconstrain shape must not survive here either.
    expect(block).not.toMatch(/if !descriptors\.isEmpty/);
    const guard = block.indexOf('if descriptors.isEmpty {');
    expect(guard).toBeGreaterThan(-1);
    const rejectAt = block.indexOf('"exclude_credentials_invalid"');
    expect(rejectAt).toBeGreaterThan(guard); // the refusal lives IN the arm
    const assign = block.indexOf('request.excludeCredentials = descriptors');
    expect(assign).toBeGreaterThan(-1);
    expect(rejectAt).toBeLessThan(assign); // refusal precedes any assignment
    // The arm RETURNS — the ceremony can never proceed with the exclusion
    // silently dropped.
    expect(block.slice(guard, assign)).toContain('return');
    // One refusal site file-wide (the assertion side keeps its own
    // allow_credentials_invalid door; the codes never blur).
    const code = codeLines(src());
    expect((code.match(/"exclude_credentials_invalid"/g) ?? []).length).toBe(1);
    expect((code.match(/"allow_credentials_invalid"/g) ?? []).length).toBe(1);
  });

  it('(4) the configured request is what reaches the ceremony, and the JS half ships the fields verbatim to the bridge', () => {
    const body = codeLines(
      slice(
        src(),
        'func register(',
        '@objc(authenticate:expectedRpId:resolver:rejecter:)',
        'register',
      ),
    );
    // Everything lands on the request BEFORE runCeremony hands it to the
    // ASAuthorizationController — an afterthought assignment would be dead.
    const start = body.indexOf('runCeremony(request: request, isRegistration: true');
    expect(start).toBeGreaterThan(-1);
    for (const pin of [
      'request.residentKey = .required',
      'request.requireResidentKey = true',
      'request.userVerificationRequirement = .required',
      'request.excludeCredentials = descriptors',
    ]) {
      const at = body.indexOf(pin);
      expect(at).toBeGreaterThan(-1);
      expect(at).toBeLessThan(start);
    }
    // The request object is built once and configured in place — the ceremony
    // runs on the SAME instance the policy was applied to.
    expect(body).toContain('let request = provider.createCredentialRegistrationRequest(');
    expect((body.match(/runCeremony\(request: request/g) ?? []).length).toBe(1);
    // JS pass-through (Android-parity half): the whole server options object
    // is stringified to the bridge, so authenticatorSelection /
    // excludeCredentials actually ARRIVE for the Swift parse to consume.
    const js = codeLines(read('WebAuthnService.ts', JS_SERVICE));
    expect(js).toContain('PhlixWebAuthn.register(JSON.stringify(options), expectedRpId)');
  });
});
