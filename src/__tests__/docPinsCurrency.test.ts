/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/docPinsCurrency.test.ts
/**
 * Doc-pin currency gate (S-mobile-once-18, finding phlix-mobile-once-013).
 *
 * THE LAW: every `github:detain/…#<ref>` literal written in the managed docs
 * must match the actual package.json dependency pin for that @phlix package,
 * byte-for-byte. Doc prose that narrates a stale pin is a defect the moment a
 * pin wave lands without a doc rotation — this fired twice in this repo's
 * history (the #v0.5.3/#v0.1.5 sweep of S-data-31, then the #v0.5.8 drift
 * after the CI-sweep-1208-L re-pin), so the law is now executable, not prose.
 *
 * SCOPE: the doc surfaces the step names plus their same-claim twins
 * (AGENTS.md, DEVELOPER.md — same claims, same drift class). Historical
 * narrations WITHOUT the `github:` form (syncplayErrors.ts pin-currency
 * comments, the verbatim-history CHANGELOG) are deliberately out of reach:
 * they record eras, they do not claim the pin.
 */

import * as fs from 'fs';
import * as path from 'path';

const DOC_SURFACES = [
  'CLAUDE.md',
  'AGENTS.md',
  'DEVELOPER.md',
  '.claude/rules/syncplay-hub-relay.md',
];

// Matches e.g. `github:detain/phlix-contracts#v0.5.9` (the package.json form)
// and the doc-shorthand `@phlix/contracts … #v0.5.9` immediately after it.
const GITHUB_PIN_RE = /github:detain\/phlix-([a-z0-9-]+)#([^\s`,)]+)/g;

// package.json dependency name → installed github ref
function installedPins(): Record<string, string> {
  const pkg = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8'),
  );
  const pins: Record<string, string> = {};
  for (const [name, spec] of Object.entries({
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

describe('doc-pin currency gate (S-mobile-once-18)', () => {
  const pins = installedPins();

  it('package.json carries the @phlix github: pins the docs narrate', () => {
    // Fail loudly if this ever runs against a tree with no github: pins —
    // an empty roster would make the scan vacuously green.
    expect(Object.keys(pins).length).toBeGreaterThanOrEqual(3);
  });

  for (const doc of DOC_SURFACES) {
    it(`${doc} never narrates a stale github:detain pin`, () => {
      const text = fs.readFileSync(path.resolve(__dirname, '../../', doc), 'utf8');
      const offenders: string[] = [];
      for (const match of text.matchAll(GITHUB_PIN_RE)) {
        const [, pkgName, ref] = match;
        if (pins[pkgName] === undefined) {
          offenders.push(`${pkgName}: doc cites a package that is not pinned`);
          continue;
        }
        if (ref !== pins[pkgName]) {
          offenders.push(
            `${pkgName}: doc says #${ref}, package.json pins #${pins[pkgName]}`,
          );
        }
      }
      expect(offenders).toEqual([]);
    });
  }
});
