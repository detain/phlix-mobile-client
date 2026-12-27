/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/navigation/__tests__/rootNavigatorBootGate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: MIXED — the three its
// are annotated individually below. The positive render-shape leg is a
// behavior proxy (twin owed S-mui-015, whose boot test drives the
// skeleton→content transition for real); the two absence legs are
// legitimate structural anti-rot censuses — a retired string or dead style
// key cannot be asserted away from a renderer, only from the source.
//
// MW-033 (review mobile__gameux #9) — source-read pin on the w04L4StructuralPins
// precedent: this repo carries no React renderer in its test deps, and the
// law here is the SHAPE of the cold-boot gate's render, so it is pinned
// against the real source. The auth-hydrate gate used to print a bare
// 'Loading…' Text while every other loading surface in the app speaks
// through LoadingSpinner / ContentSkeleton. The pin locks the gate to the
// shared component and retires the hand-rolled text — with the dead
// style family that came with it.

import fs from 'fs';
import path from 'path';

const read = (...parts: string[]): string =>
  fs.readFileSync(path.resolve(__dirname, '..', '..', ...parts), 'utf8');

describe('MW-033 — cold-boot gate renders the shared LoadingSpinner', () => {
  const nav = read('navigation', 'RootNavigator.tsx');

  // [S-mui-016 category: BEHAVIOR PROXY] The gate's loading affordance is
  // observable behavior (cold boot shows the spinner); the regex is retained
  // only because the whitespace-tolerant \s* shape also convicts a silent
  // revert to inline text. Behavioral twin owed S-mui-015 (second-tier boot
  // tests: the isLoading leg renders <LoadingSpinner/> before content).
  it('the isLoading gate mounts <LoadingSpinner fullScreen />', () => {
    expect(nav).toMatch(
      /if \(isLoading\) \{\s*return <LoadingSpinner fullScreen \/>;\s*\}/
    );
  });

  // [S-mui-016 category: STRUCTURAL — absence census] A string that must
  // never return cannot be asserted from a render tree that simply lacks it;
  // only the source proves retirement.
  it('the bare Loading… string is retired from the boot gate', () => {
    expect(nav).not.toMatch(/Loading…/);
  });

  // [S-mui-016 category: STRUCTURAL — dead-code census] Same: an unused
  // style key is invisible at runtime by definition.
  it('the old boot-gate style family is gone with it (no dead styles)', () => {
    expect(nav).not.toMatch(/loadingContainer|loadingText/);
  });
});
