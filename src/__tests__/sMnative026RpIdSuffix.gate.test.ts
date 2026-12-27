/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative026RpIdSuffix.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-026 (finding phlix-mobile-native-028), native half: the rpId
// matcher on BOTH bridges was documented as "the registrable-domain test"
// while actually being an unbounded suffix check — so a bare TLD rpId
// (`app` while dialed `phlix.app`) passed on every lane, and a two-label
// suffix rode too. The cure: honest naming (rpIdIsHostOrOneLabelSuffix) and
// an enforced bound — a single-label rpId never takes the suffix arm, and
// the host part above the rpId must be exactly one label.
//
// Swift and Kotlin have no CI-executable harness in this venue (same
// UNTESTED-in-CI disclosure the bridge headers carry), so, following the
// S-mnative-013 / S-mnative-024 precedent, the native law rides as a
// source-shape pin battery. codeLines() strips whole-line comments first,
// so prose can never satisfy a pin — and the JS matcher is pinned here too,
// so all three gates keep the same shape.
//
// Legs:
//   (1) Every lane names the helper for what it does:
//       rpIdIsHostOrOneLabelSuffix. The old overclaimed/loose shapes are
//       gone (Swift's unbounded `rp == host || hasSuffix`, Kotlin's inline
//       `expected.endsWith` one-liner).
//   (2) The bare-TLD guard exists on every lane: a single-label rpId never
//       takes the suffix arm (equality still passes).
//   (3) The depth bound exists on every lane: the part of the host above
//       the rpId must be exactly one label (no dot in the prefix).
//   (4) Both bridges still route the refusal through the matcher — the
//       ceremonies call it before anything reaches the sheet.

import { readFileSync } from 'fs';
import * as path from 'path';

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-mnative-026 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
    );
  }
}

/** Strip whole-line comments so prose never satisfies a code-shape pin. */
function codeLines(body: string): string {
  return body
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//') && !l.trimStart().startsWith('*'))
    .join('\n');
}

const SWIFT = path.join(
  __dirname, '..', '..', 'ios', 'LocalPods', 'PhlixPlayer', 'PhlixWebAuthn.swift',
);
const KOTLIN = path.join(
  __dirname, '..', '..', 'android', 'app', 'src', 'main', 'java', 'com',
  'phlixmobile', 'webauthn', 'PhlixWebAuthnModule.kt',
);
const JS_SERVICE = path.join(
  __dirname, '..', 'services', 'WebAuthnService.ts',
);

describe('rpId bounded-suffix matcher — honest naming + depth<=1 on all three gates (S-mnative-026)', () => {
  const swift = () => codeLines(read('PhlixWebAuthn.swift', SWIFT));
  const kotlin = () => codeLines(read('PhlixWebAuthnModule.kt', KOTLIN));
  const js = () => codeLines(read('WebAuthnService.ts', JS_SERVICE));

  it('(1) every lane names the helper for what it actually does', () => {
    expect(swift()).toContain(
      'private static func rpIdIsHostOrOneLabelSuffix(rpId: String, expectedHost: String) -> Bool {',
    );
    expect(kotlin()).toContain(
      'private fun rpIdIsHostOrOneLabelSuffix(rpId: String, expectedHost: String): Boolean {',
    );
    expect(js()).toContain(
      'function rpIdIsHostOrOneLabelSuffix(rpId: string, host: string): boolean {',
    );
    // The old loose Swift body is gone: no unbounded hasSuffix pass.
    expect(swift()).not.toContain('return rp == host || host.hasSuffix("." + rp)');
    // The old inline Kotlin one-liner is gone: the bound now lives in the
    // named matcher, not in a bare endsWith comparison.
    expect(kotlin()).not.toContain('!expected.endsWith(".${rpId.trim().lowercase()}")');
    // The old loose JS one-liner is gone.
    expect(js()).not.toContain('return rp === h || h.endsWith(');
  });

  it('(2) a bare-TLD-shaped rpId never takes the suffix arm — on every lane', () => {
    // Swift / Kotlin: single-label rpId returns false before the suffix test.
    expect(swift()).toContain('if !rp.contains(".") {');
    expect(kotlin()).toContain("if (!rp.contains('.')) {");
    expect(js()).toContain("if (!rp.includes('.')) {");
  });

  it('(3) the suffix depth is bounded to one label — on every lane', () => {
    // Each lane computes the host part above the rpId and refuses it unless
    // it is a single label (non-empty, no dot inside).
    expect(swift()).toContain('let prefix = String(host.dropLast(rp.count + 1))');
    expect(swift()).toContain('return !prefix.isEmpty && !prefix.contains(".")');
    expect(kotlin()).toContain('val prefix = host.dropLast(rp.length + 1)');
    expect(kotlin()).toContain("return prefix.isNotEmpty() && !prefix.contains('.')");
    expect(js()).toContain("const prefix = h.slice(0, h.length - rp.length - 1);");
    expect(js()).toContain("return prefix !== '' && !prefix.includes('.');");
  });

  it('(4) the bridges refuse through the matcher before any sheet', () => {
    // Swift: both ceremonies gate on the matcher (register + authenticate).
    const swiftSrc = swift();
    expect((swiftSrc.match(/rpIdIsHostOrOneLabelSuffix\(rpId:/g) ?? []).length).toBe(3);
    // Kotlin: assertRpIdBound delegates to the matcher (one definition, one
    // call site — both ceremonies share assertRpIdBound).
    const kotlinSrc = kotlin();
    expect((kotlinSrc.match(/rpIdIsHostOrOneLabelSuffix/g) ?? []).length).toBe(2);
    expect(kotlinSrc).toContain('if (!rpIdIsHostOrOneLabelSuffix(rpId, expected)) {');
    // JS: the service's bind check delegates to the matcher.
    const jsSrc = js();
    expect((jsSrc.match(/rpIdIsHostOrOneLabelSuffix/g) ?? []).length).toBe(2);
    expect(jsSrc).toContain('if (!rpIdIsHostOrOneLabelSuffix(rpId, expectedRpId)) {');
  });
});
