/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sNative14WebAuthnLaws.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-native-14 round-1 MAJOR (verdict reviews/exec/issues/S-native-14-r1.md):
// the landing delivered the three iOS ceremony-lifetime laws but minted no CI
// teeth — nothing in the jest suite reads PhlixWebAuthn.swift (the JS suites
// mock the native module, and Swift is un-runnable in this venue), so
// reintroducing the single-slot reference, the silent unconstrain fall-through,
// or the fabricated-anchor fallback would all pass a fully-green CI. Same class
// ruled MAJOR for S-native-02/-05/-09; same recorded cure: a source-shape pin
// battery in the fail-loud slice-helper idiom of
// sNative02Grammar.gate.test.ts / iosDownloaderLaws.gate.test.ts. codeLines()
// strips comments first, so prose can never satisfy a pin. It pins:
//   (1) strong ceremony map (phlix-mobile-native-009) — the module stores
//       in-flight ceremonies as `ceremonies: [ObjectIdentifier: Ceremony]`
//       with the pair holding BOTH controller and delegate strongly, and the
//       old single-slot `activeDelegate` reference is absent file-wide (one
//       optional slot is exactly the clobber vector this law closes);
//   (2) keyed teardown — the strong pair is inserted BEFORE performRequests()
//       (no window where the weak-delegate controller is unowned) and BOTH
//       didComplete callbacks begin with `defer { onFinish(controller) }`,
//       handing the FINISHED controller to the removal closure (keyed drop of
//       exactly its own entry; a concurrent ceremony is untouched), each
//       settling the promise at most once behind the `settled` guard;
//   (3) honest allowCredentials (finding phlix-mobile-native-009, assertion
//       side) — a present, non-empty allowCredentials list whose entries ALL
//       fail to decode rejects with `allow_credentials_invalid` and returns
//       BEFORE any `request.allowedCredentials` assignment (the old
//       `if !descriptors.isEmpty` shape silently downgraded a corrupt request
//       to an UNCONSTRAINED assertion); only a missing/empty array may stay
//       unconstrained;
//   (4) real-anchor law (finding phlix-mobile-native-033) — zero occurrences
//       of a bare `ASPresentationAnchor()` file-wide (the old delegate
//       fabricated a detached window when no foreground scene existed; the
//       sheet hung with no user-cancel route), runCeremony refuses with
//       `presentation_unavailable` and returns before any delegate/controller
//       is built when no anchor resolves, and the presentation provider
//       serves ONLY the anchor captured at start.
//
// Measured figures: at the r0 landing (8e34538) the battery is GREEN 4/4 and
// the existing WebAuthn pair stays green (jest --runInBand over all three
// files: 29/29). Mutation self-proofs (each run in the shared tree, file
// restored md5-verified after): reverting the map declaration to a single
// optional slot reddens exactly (1); renaming the refusal code token reddens
// exactly (3); injecting a fabricated bare anchor object reddens (4).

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

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-native-14 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
    );
  }
}

/** Body slice between two anchors; throws (fail-loud) if anchors absent. */
function slice(src: string, from: string, to: string, _label: string): string {
  const start = src.indexOf(from);
  expect(start).toBeGreaterThan(-1); // anchor (the construct must exist)
  const end = src.indexOf(to, start + from.length);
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

describe('PhlixWebAuthn.swift — strong ceremony map + keyed teardown (S-native-14 legs 1-2)', () => {
  const src = () => read('PhlixWebAuthn.swift', SWIFT);

  it('(1) ceremonies are held as a strongly-owned (controller, delegate) map keyed by controller identity; the single-slot shape is gone', () => {
    const code = codeLines(src());
    // The map exists, keyed by the object BOTH completion callbacks hand back.
    expect(code).toContain('private var ceremonies: [ObjectIdentifier: Ceremony]');
    // The stored pair holds BOTH halves strongly — ASAuthorizationController
    // .delegate is weak per Apple contract, so a delegate-only owner leaves
    // the controller ARC-swept mid-ceremony (JS promise never settles).
    expect(code).toMatch(
      /struct Ceremony \{[\s\S]*?let controller: ASAuthorizationController[\s\S]*?let delegate: CeremonyDelegate[\s\S]*?\}/,
    );
    // The pre-fix single optional slot — the concurrent-ceremony clobber
    // vector — must never return, in any spelling.
    expect(code).not.toContain('activeDelegate');
  });

  it('(2) the strong pair is inserted before performRequests and BOTH completions hand the finished controller to the keyed removal, settling once', () => {
    const run = codeLines(
      slice(src(), 'private func runCeremony(', 'private static func currentPresentationAnchor()', 'runCeremony'),
    );
    // Insert-first ordering: the map must own the controller BEFORE the
    // system may start the ceremony, never after performRequests().
    const insert = run.indexOf('self.ceremonies[ObjectIdentifier(controller)] = Ceremony(');
    expect(insert).toBeGreaterThan(-1);
    expect(run.indexOf('controller.performRequests()')).toBeGreaterThan(insert);
    // The removal closure is keyed by the FINISHED controller — each drop
    // removes exactly its own entry; a concurrent ceremony stays held.
    expect(run).toMatch(/onFinish: \{ \[weak self\] finishedController in/);
    expect(run).toMatch(/let key = ObjectIdentifier\(finishedController\)/);
    expect(run).toMatch(/self\?\.ceremonies\[key\] = nil/);
    // The handoff type is the controller itself, not a slot/token.
    expect(codeLines(src())).toMatch(
      /private let onFinish: \(ASAuthorizationController\) -> Void/,
    );
    // Both completion callbacks: defer-based keyed teardown (runs even on the
    // unexpected-credential early exits) + the once-only settle guard.
    const success = codeLines(
      slice(src(), 'didCompleteWithAuthorization authorization: ASAuthorization', 'didCompleteWithError error: Error', 'didCompleteWithAuthorization'),
    );
    const failure = codeLines(
      slice(src(), 'didCompleteWithError error: Error', 'func presentationAnchor', 'didCompleteWithError'),
    );
    for (const body of [success, failure]) {
      expect(body).toMatch(/defer \{ onFinish\(controller\) \}/);
      expect(body).toMatch(/guard !settled else \{ return \}/);
      expect(body).toMatch(/settled = true/);
    }
    // File-wide counts: exactly two keyed teardowns and two settle writes —
    // one per completion callback, no third path settling silently.
    expect((codeLines(src()).match(/defer \{ onFinish\(controller\) \}/g) ?? []).length).toBe(2);
    expect((codeLines(src()).match(/\bsettled = true/g) ?? []).length).toBe(2);
  });
});

describe('PhlixWebAuthn.swift — honest allowCredentials + real-anchor law (S-native-14 legs 3-4)', () => {
  const src = () => read('PhlixWebAuthn.swift', SWIFT);

  it('(3) a non-empty allowCredentials list that fully fails to decode rejects with allow_credentials_invalid and returns before any constraint is dropped', () => {
    const block = codeLines(
      slice(src(), 'if let allow = options["allowCredentials"] as? [[String: Any]],', 'runCeremony(request: request, isRegistration: false', 'allowCredentials'),
    );
    expect(block).toContain('!allow.isEmpty'); // absent/empty = genuinely unconstrained
    // The old silent-unconstrain shape must not survive anywhere.
    expect(block).not.toMatch(/if !descriptors\.isEmpty/);
    const guard = block.indexOf('if descriptors.isEmpty {');
    expect(guard).toBeGreaterThan(-1);
    const rejectAt = block.indexOf('"allow_credentials_invalid"');
    expect(rejectAt).toBeGreaterThan(guard); // the refusal lives IN the arm
    const assign = block.indexOf('request.allowedCredentials =');
    expect(assign).toBeGreaterThan(-1);
    expect(rejectAt).toBeLessThan(assign); // refusal precedes any assignment
    // The arm RETURNS — the request can never proceed unconstrained after a
    // fully-undecodable list.
    expect(block.slice(guard, assign)).toContain('return');
  });

  it('(4) no fabricated anchor is ever constructed; the anchor guard refuses with presentation_unavailable and the provider serves only the held anchor', () => {
    const code = codeLines(src());
    // Law: a detached bare anchor object is what made hung sheets with no
    // cancel route. Zero occurrences in CODE (comments are stripped, so even
    // naming it in prose cannot satisfy OR break this pin).
    expect((code.match(/ASPresentationAnchor\(\)/g) ?? []).length).toBe(0);
    // The delegate holds the anchor resolved at start.
    expect(code).toMatch(/private let anchor: ASPresentationAnchor/);
    const run = codeLines(
      slice(src(), 'private func runCeremony(', 'private static func currentPresentationAnchor()', 'runCeremony'),
    );
    const guard = run.indexOf('guard let anchor = PhlixWebAuthn.currentPresentationAnchor() else {');
    expect(guard).toBeGreaterThan(-1);
    const delegate = run.indexOf('let delegate = CeremonyDelegate(');
    expect(delegate).toBeGreaterThan(guard);
    // Refuse LOUD and early: nothing is built when no anchor resolves.
    const arm = run.slice(guard, delegate);
    expect(arm).toContain('"presentation_unavailable"');
    expect(arm).toContain('return');
    // The provider serves ONLY the held anchor — it never re-resolves (or
    // fabricates) one per callback. (It is the last method; slice to EOF.)
    const pIdx = src().indexOf('func presentationAnchor(');
    expect(pIdx).toBeGreaterThan(-1);
    const provider = codeLines(src().slice(pIdx));
    expect(provider).toContain('return anchor');
    expect(provider).not.toContain('currentPresentationAnchor');
    expect(provider).not.toContain('ASPresentationAnchor()');
  });
});
