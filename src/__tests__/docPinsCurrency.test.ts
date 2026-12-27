/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/docPinsCurrency.test.ts
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Config/manifest/version equivalence pin against a data file
// that IS the source of truth; no runtime render expresses the equality.
// Not a behavior proxy.

/**
 * Doc-pin currency gate (S-mobile-once-18, finding phlix-mobile-once-013).
 *
 * THE LAW: every pin CLAIM written in the managed docs — the full
 * `github:detain/…#<ref>` literal OR the package shorthand
 * `@phlix/<pkg>#<ref>` — must match the actual package.json dependency pin
 * for that @phlix package. Doc prose that narrates a stale pin is a defect
 * the moment a pin wave lands without a doc rotation — this fired twice in
 * this repo's history (the #v0.5.3/#v0.1.5 sweep of S-data-31, then the
 * #v0.5.8 drift after the CI-sweep-1208-L re-pin), so the law is now
 * executable, not prose.
 *
 * SCOPE: the doc surfaces the step names plus their same-claim twins
 * (AGENTS.md, DEVELOPER.md — same claims, same drift class). Historical
 * narrations WITHOUT a `#<version>` claim (syncplayErrors.ts pin-currency
 * comments, the verbatim-history CHANGELOG) are deliberately out of reach:
 * they record eras, they do not claim the pin.
 *
 * r1-review MINOR (2026-12-11): the original scan covered ONLY the github:
 * form; a probe planted a stale `@phlix/syncplay#v0.1.7` shorthand into
 * CLAUDE.md and the gate stayed GREEN. The shorthand form is now scanned
 * too, and the anti-vacuity probe below plants (then unplants) exactly that
 * defect class so the widened arm can never rot into a no-op.
 */

import * as fs from 'fs';
import * as path from 'path';

const DOC_SURFACES = [
  'CLAUDE.md',
  'AGENTS.md',
  'DEVELOPER.md',
  '.claude/rules/syncplay-hub-relay.md',
];

// Matches e.g. `github:detain/phlix-contracts#v0.5.9` (the package.json form).
const GITHUB_PIN_RE = /github:detain\/phlix-([a-z0-9-]+)#([^\s`,)]+)/g;

// Matches the npm-name shorthand a doc uses inline, e.g.
// `@phlix/syncplay#v0.1.8` (r1-review MINOR: the verdict's pattern, kept
// verbatim — the `v` is optional so a `#0.1.7`-style claim is caught too;
// refs must start with a digit, which keeps non-version fragment claims like
// `#main` out of this arm's reach, matching the github-form arm's scope).
const SHORTHAND_PIN_RE = /@phlix\/([a-z0-9-]+)#v?([0-9][^\s`,)]*)/g;

// package.json dependency name → installed github ref
function installedPins(): Record<string, string> {
  const pkg = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8'),
  );
  const pins: Record<string, string> = {};
  // The map is keyed by the phlix-<slug> captured from the SPEC, not the npm
  // dependency name (which is '@phlix/<same-ish>' and can diverge); the slug
  // is the join key both claim forms use.
  for (const spec of Object.values({
    ...(pkg.dependencies ?? {}),
    ...(pkg.devDependencies ?? {}),
  })) {
    const match = /^github:detain\/phlix-([a-z0-9-]+)#(.+)$/.exec(
      String(spec),
    );
    if (match) {
      pins[match[1]] = match[2];
    }
  }
  return pins;
}

// One doc surface's text → every stale/unknown pin claim, BOTH forms. Pure
// over its input so the anti-vacuity probe can plant claims in-memory.
function scanDocPinClaims(
  text: string,
  pins: Record<string, string>,
): string[] {
  const offenders: string[] = [];
  const check = (pkgName: string, rawRef: string) => {
    if (pins[pkgName] === undefined) {
      offenders.push(`${pkgName}: doc cites a package that is not pinned`);
      return;
    }
    // Messages show the CANONICAL (v-prefixed) ref so both claim forms
    // report identically: '#0.5.8' and '#v0.5.8' are the same claim.
    const ref = rawRef.startsWith('v') ? rawRef : `v${rawRef}`;
    if (ref !== pins[pkgName]) {
      offenders.push(
        `${pkgName}: doc says #${ref}, package.json pins #${pins[pkgName]}`,
      );
    }
  };
  for (const match of text.matchAll(GITHUB_PIN_RE)) {
    check(match[1], match[2]);
  }
  for (const match of text.matchAll(SHORTHAND_PIN_RE)) {
    check(match[1], match[2]);
  }
  return offenders;
}

describe('doc-pin currency gate (S-mobile-once-18)', () => {
  const pins = installedPins();

  it('package.json carries the @phlix github: pins the docs narrate', () => {
    // Fail loudly if this ever runs against a tree with no github: pins —
    // an empty roster would make the scan vacuously green.
    expect(Object.keys(pins).length).toBeGreaterThanOrEqual(3);
  });

  for (const doc of DOC_SURFACES) {
    it(`${doc} never narrates a stale pin (github: or @phlix/ shorthand)`, () => {
      const text = fs.readFileSync(
        path.resolve(__dirname, '../../', doc),
        'utf8',
      );
      expect(scanDocPinClaims(text, pins)).toEqual([]);
    });
  }

  // Anti-vacuity probe (r1-review MINOR): the exact defect the widened arm
  // exists to catch — a stale SHORTHAND claim. Planted into an in-memory
  // copy of a real doc surface (the verdict's temp-copy ritual, data-scoped:
  // nothing on disk is ever written or unplanted), convicted, and the real
  // bytes run clean as the control. If the shorthand regex ever stops
  // matching, THIS test reddens — the arm cannot rot into a no-op.
  it('anti-vacuity: a planted stale shorthand pin convicts, the real doc is clean', () => {
    const real = fs.readFileSync(
      path.resolve(__dirname, '../../CLAUDE.md'),
      'utf8',
    );
    expect(scanDocPinClaims(real, pins)).toEqual([]); // control

    const plantedV = `${real}\n- pinned \`@phlix/syncplay#v0.1.7\` (stale).\n`;
    expect(plantedV).not.toBe(real); // the plant took
    expect(scanDocPinClaims(plantedV, pins)).toEqual([
      `syncplay: doc says #v0.1.7, package.json pins #${pins.syncplay}`,
    ]);

    const plantedNoV = `${real}\n- pinned \`@phlix/contracts#0.5.8\` (stale, v-less).\n`;
    expect(scanDocPinClaims(plantedNoV, pins)).toEqual([
      `contracts: doc says #v0.5.8, package.json pins #${pins.contracts}`,
    ]);

    const plantedUnknown = `${real}\n- see \`@phlix/notapackage#v9.9.9\`.\n`;
    expect(scanDocPinClaims(plantedUnknown, pins)).toEqual([
      'notapackage: doc cites a package that is not pinned',
    ]);
  });
});
