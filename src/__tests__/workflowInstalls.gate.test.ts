/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/workflowInstalls.gate.test.ts
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Config/manifest/version equivalence pin against a data file
// that IS the source of truth; no runtime render expresses the equality.
// Not a behavior proxy.

/**
 * fs-gate precedent: androidPermissions / iosInfoPlist / androidReleaseNotes.
 * Review mobile__devops MAJ-2 (MAJORS): package-lock.json is tracked
 * (lockfileVersion 3), yet every CI install leg ran `npm install` — which
 * re-resolves any unsatisfiable range and SILENTLY REWRITES the committed
 * lock mid-CI (this repo's CHANGELOG records 152 devOptional->dev marker
 * churn from exactly that, 2026-10-01). The cure is the tizen-proven form:
 * `npm ci --allow-git=all` on every leg. npm ci fails loud on lock drift —
 * it IS the drift gate; a separate `git diff --exit-code package-lock.json`
 * assertion would be redundant belt-on-brakes.
 *
 * S-mobile-once-40 (review phlix-mobile-once-040): the files this gate
 * certifies (workflow slices, package.json, package-lock.json) are now read
 * from COMMITTED BYTES at HEAD, not the working tree — an uncommitted plant
 * cannot poison a pin, and a committed plant cannot escape one. The same
 * lens adds the placement pins for the two @react-native-community/cli
 * build-time packages this step moved out of runtime dependencies.
 *
 * S-mobile-once-59 (review phlix-mobile-once-061): adds the full SHA-pin
 * sweep law for the trio's `uses:` lines — format guard plus an exact
 * pin-set census (see the describe block near the end of this file).
 *
 * S-monce-039 (review mobile-once-047): adds the annotation arm — every
 * `uses:` line must carry its ` # vX.Y.Z` version annotation, cross-checked
 * against the version recorded in the census comment for that pin (see the
 * final describe block).
 */
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const ROOT = path.resolve(__dirname, '../..');

/** The committed bytes of one repo-relative path at HEAD (not the working tree). */
const committed = (rel: string): string =>
  execFileSync('git', ['show', `HEAD:${rel}`], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });

interface PkgJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
}

interface LockJson {
  lockfileVersion?: number;
  packages?: Record<
    string,
    {
      dev?: boolean;
      devOptional?: boolean;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    }
  >;
}

/** The packages this step moved dependencies -> devDependencies. */
const MOVED = [
  '@react-native-community/cli-platform-android',
  '@react-native-community/cli-server-api',
] as const;

const WORKFLOWS = ['test.yml', 'build-android.yml', 'build-ios.yml'] as const;

const read = (file: string): string => committed(`.github/workflows/${file}`);

describe('CI installs honor the tracked lockfile (review mobile__devops MAJ-2)', () => {
  it('no leg runs the lock-mutating `npm install`', () => {
    for (const file of WORKFLOWS) {
      expect(read(file)).not.toContain('run: npm install');
    }
  });

  it('exactly seven legs run the lock-verbatim `npm ci --allow-git=all`', () => {
    // 1 (test) + 4 (android compile-probe/debug/release/R8-probe) + 2 (ios
    // debug/release).
    // The probe job (S-mobile-once-30) needs node_modules for the React
    // Native gradle config hook, so it runs the same lock-verbatim install —
    // and so does the compile-only leg S-monce-002 born for the same reason.
    // A NEW
    // workflow file must add its leg lawfully — update the expected count
    // deliberately when jobs are born, never silently.
    const legs = WORKFLOWS.reduce(
      (sum, file) => sum + (read(file).match(/run: npm ci --allow-git=all/g) ?? []).length,
      0
    );
    expect(legs).toBe(7);
  });

  it('the lock the legs honor is real and present', () => {
    const lock = JSON.parse(committed('package-lock.json')) as LockJson;
    expect(lock.lockfileVersion).toBe(3);
  });
});

/**
 * MW-100 (review w07L4 DD #3): the audit leg + gate + its allowlist, pinned.
 *
 * Two families:
 *  (a) WORKFLOW/SCRIPT SOURCE PINS — the leg must exist, must be named, must
 *      run the gate script, and must carry NO neutering (`|| true`,
 *      `continue-on-error`). A leg that exists but cannot fail is how audit
 *      gates die quietly. The GHSA-id census pins the exact reviewed set:
 *      adding OR removing an allowlist entry must rotate this test.
 *  (b) GATE BEHAVIOR — the gate runs against committed npm-audit report
 *      FIXTURES via the `PHLIX_AUDIT_GATE_INPUT` seam (testability hatch:
 *      jest cannot import .mjs through the babel/CJS chain, so the pins
 *      SPAWN `node scripts/audit-gate.mjs` and assert the process exit code;
 *      the seam substitutes the npm spawn and derives its exit from the
 *      report). clean -> 0; all-allowed -> 0; any unknown id -> 1;
 *      structurally broken report -> 2 — including the high-severity case,
 *      which is the whole point (the severity floor this replaced greened
 *      on exactly such reports).
 */
const GATE = path.resolve(__dirname, '../../scripts/audit-gate.mjs');
const FIXTURES = path.resolve(__dirname, 'fixtures/audit-gate');

/** Run the gate over one fixture; returns the process exit code. */
function gateExit(fixtureName: string): number {
  try {
    execFileSync('node', [GATE], {
      cwd: path.resolve(__dirname, '../..'),
      env: { ...process.env, PHLIX_AUDIT_GATE_INPUT: path.join(FIXTURES, fixtureName) },
      stdio: 'pipe',
    });
    return 0;
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (typeof status !== 'number') {
      throw e; // a node crash is itself a structural failure the pin must surface
    }
    return status;
  }
}

/** Every distinct GHSA-* advisory id appearing in a text, sorted (census/bond law). */
function idSet(text: string): string[] {
  return Array.from(new Set(text.match(/GHSA-[0-9a-z]+(-[0-9a-z]+){2,3}/g) ?? [])).sort();
}

describe('CI audit gate honors the reviewed-allowlist design (MW-100)', () => {
  it('test.yml runs the gate as its own named leg', () => {
    const yml = read('test.yml');
    expect(yml).toContain('- name: Security audit');
    expect(yml).toContain('run: npm run audit:gate');
  });

  it('the audit leg carries NO neutering (no || true, no continue-on-error)', () => {
    const yml = read('test.yml');
    const legStart = yml.indexOf('- name: Security audit');
    expect(legStart).toBeGreaterThan(-1);
    const legEnd = yml.indexOf('- name:', legStart + 5);
    const leg = yml.slice(legStart, legEnd === -1 ? yml.length : legEnd);
    expect(leg).not.toMatch(/\|\|\s*true/);
    expect(leg).not.toMatch(/continue-on-error/);
    expect(leg).toMatch(/run: npm run audit:gate/);
  });

  it('package.json wires audit:gate to the committed gate script', () => {
    const pkg = JSON.parse(committed('package.json')) as PkgJson;
    expect(pkg.scripts?.['audit:gate']).toBe('node scripts/audit-gate.mjs');
    expect(fs.existsSync(GATE)).toBe(true);
  });

  it('the allowlist carries EXACTLY the reviewed advisory set (rotate deliberately)', () => {
    // Measured residuals after the in-range clears landed (w12 L10, 2026-11-08):
    // the 6 highs + every other moderate cleared in-range; the minimatch rows
    // sit beyond their declaring parent's range (test-exclude caps at ^10.2.2
    // since the 2026-12-08 re-anchor — typescript-estree moved to ^11.0.1 and
    // resolved clean). The glob row dropped 2026-11-11 and the deepmerge row
    // dropped 2026-12-08, each by its own removal ritual (override bump with
    // the battery green / advisory gone from the report with the package
    // unmoved — entry + fixture + census row in the same commit). The SECOND
    // minimatch alert (GHSA-c859-jr93-m5j4, same flagged 10.2.6 node) was
    // OWNER-SANCTIONED onto the list 2026-12-11 (plate-wave P5; packet:
    // CHANGELOG + sync-wave register — no patched 10.x exists, parents cap
    // below 11.x, dev-chain-only exposure, re-verify 2027-03-10). The THIRD
    // row is NOT an npm advisory at all: GHSA-8474-xrp6-wh69 (activesupport,
    // ruby gem behind cocoapods 1.17.0 — estate alert-96) is an
    // OWNER-SANCTIONED DECISION RECORD carried so the adjudication is
    // census-visible and mirror-bound; the npm gate can never see it in a
    // live report (the entry is inert there by construction).
    // The ids' justifications/removal plans live in the
    // gate header records — a silent add or silent drop both redden this pin.
    expect(
      idSet(fs.readFileSync(GATE, 'utf8'))
    ).toEqual([
      'GHSA-8474-xrp6-wh69', // activesupport (HIGH, ruby pod-toolchain; npm-report-inert decision record — sanctioned 2026-12-16)
      'GHSA-c859-jr93-m5j4', // minimatch (moderate, dev-chain, escape() semantics — sanctioned 2026-12-11)
      'GHSA-g3hv-75wg-m249', // minimatch (moderate, dev-chain, test-exclude-capped)
    ]);
  });

  it('the mirror fixture carries EXACTLY the allowlist id set (bond law: mirror == list)', () => {
    // 'report carrying exactly the allowlist -> 0' above only proves the
    // fixture passes the gate; it cannot see the fixture going STALE — if an
    // entry is added and the mirror not rotated, the mirror quietly degrades
    // to a subset case and the exact-mirror pin loses its meaning. This
    // id-set equality binds gate file and fixture; silent drift reddens here.
    const listed = idSet(fs.readFileSync(GATE, 'utf8'));
    const mirrored = idSet(fs.readFileSync(path.join(FIXTURES, 'allowed-mirror.json'), 'utf8'));
    expect(listed.length).toBeGreaterThanOrEqual(1); // non-vacuity: a nameless list binds nothing
    expect(mirrored).toEqual(listed);
  });

  it('the gate itself refuses to run without the seam in CI (npm audit is real there)', () => {
    // Sanity on the seam's existence AND its non-hardness: the script must
    // read PHLIX_AUDIT_GATE_INPUT, defaulting to the live npm spawn.
    const gate = fs.readFileSync(GATE, 'utf8');
    expect(gate).toContain('PHLIX_AUDIT_GATE_INPUT');
    expect(gate).toContain("'audit', '--json'");
  });

  // ---- behavior: exit taxonomy against fixtures ------------------------
  it('clean report -> 0', () => {
    expect(gateExit('clean.json')).toBe(0);
  });

  it('report carrying exactly the allowlist -> 0', () => {
    expect(gateExit('allowed-mirror.json')).toBe(0);
  });

  it('subset of the allowlist -> 0 (subset law, not equality law)', () => {
    expect(gateExit('allowed-subset.json')).toBe(0);
  });

  it('one unknown id -> 1 (fail loud regardless of severity)', () => {
    expect(gateExit('unknown-id.json')).toBe(1);
  });

  it('a HIGH unknown id -> 1 — the severity floor this gate replaced would have passed it at 0', () => {
    expect(gateExit('high-unknown.json')).toBe(1);
  });

  it('structurally broken report -> 2, distinct from a policy violation', () => {
    expect(gateExit('broken-shape.json')).toBe(2);
    expect(gateExit('unparseable.json')).toBe(2);
  });

  it('missing fixture -> 2 (a seam that cannot read is a broken audit, not a clean one)', () => {
    expect(gateExit('does-not-exist.json')).toBe(2);
  });
});

/**
 * S-mobile-once-40 (review phlix-mobile-once-040): @react-native-community/
 * cli-platform-android and cli-server-api are BUILD-TIME tooling (the
 * `npx @react-native-community/cli config` pass the android gradle / ios
 * xcode scripts shell out to, and their dev-server). Nothing under src/
 * imports either, so Metro never bundles them — yet they sat in runtime
 * `dependencies`, which drags the whole cli-server-api tree (body-parser,
 * ws, execa, launch-editor, open, ...) into a production
 * `npm ci --omit=dev` install a device would never use. This step moves
 * them to devDependencies; the pins below lock the placement, the
 * package.json/lock mirror, and the move's premise. The lockfile grew the
 * surgically minimal way (npm 11 --package-lock-only): the two root-section
 * lines plus the moved subtrees' entries gaining devOptional — zero other
 * churn. CI's `npm ci` leg is the installability oracle.
 */
describe('S-mobile-once-40: RN CLI build-time packages are dev-only (review phlix-mobile-once-040)', () => {
  it('the moved packages sit in devDependencies, not dependencies (committed)', () => {
    const pkg = JSON.parse(committed('package.json')) as PkgJson;
    for (const name of MOVED) {
      expect(pkg.dependencies ?? {}).not.toHaveProperty(name);
      expect(pkg.devDependencies ?? {}).toHaveProperty(name);
    }
  });

  it('the lock root entry mirrors package.json dependency sections exactly', () => {
    // Generic placement-consistency law for the v3 lock: packages[""] carries
    // the same dependency/devDependencies maps as package.json. A placement
    // move must rotate BOTH files together or this pin reddens — which is
    // what keeps `npm ci --omit=dev` from ever installing an undeclared tree.
    const pkg = JSON.parse(committed('package.json')) as PkgJson;
    const root = (JSON.parse(committed('package-lock.json')) as LockJson).packages?.[''];
    expect(root).toBeDefined();
    const mirror = (declared?: Record<string, string>) =>
      Object.fromEntries(
        Object.keys(declared ?? {})
          .sort()
          .map((k) => [k, (declared as Record<string, string>)[k]])
      );
    expect(mirror(root?.dependencies)).toEqual(mirror(pkg.dependencies));
    expect(mirror(root?.devDependencies)).toEqual(mirror(pkg.devDependencies));
  });

  it('both moved packages are dev-flagged in their lock node trees', () => {
    const lock = JSON.parse(committed('package-lock.json')) as LockJson;
    for (const name of MOVED) {
      const node = lock.packages?.[`node_modules/${name}`];
      expect(node).toBeDefined();
      // npm 11 marks the moved subtrees devOptional; a later regeneration
      // may write dev instead — either truthy flag satisfies the law.
      expect(Boolean(node?.dev || node?.devOptional)).toBe(true);
    }
  });

  it('nothing under src/ imports either moved package (the premise, pinned)', () => {
    // Regression guard for the very reason the move is safe: no import-shaped
    // reference (static `from` / dynamic `require`, either quote style) of the
    // moved names may exist anywhere under src/ in the committed tree. The
    // bare-name grep would convict this gate file itself — it names the
    // packages to pin them — so the patterns target import syntax, which is
    // exactly what would drag the packages into the Metro bundle.
    // git grep exit status 1 = zero matches (the law); anything else
    // rethrows; any match names the importer file in the failure.
    for (const name of MOVED) {
      let out: string;
      try {
        out = execFileSync(
          'git',
          [
            'grep',
            '-I',
            '-l',
            '-e',
            `from '${name}'`,
            '-e',
            `from "${name}"`,
            '-e',
            `require('${name}'`,
            '-e',
            `require("${name}"`,
            'HEAD',
            '--',
            'src',
          ],
          { cwd: ROOT, encoding: 'utf8' }
        );
      } catch (e) {
        const status = (e as { status?: number }).status;
        if (status === 1) continue;
        throw e;
      }
      expect(out.trim()).toBe('');
    }
  });
});

/**
 * S-mobile-once-59 (review phlix-mobile-once-061): full SHA-pin sweep of the
 * workflow trio. A floating `uses:` ref is a supply-chain pivot — the runner
 * fetches whatever the ref points at WHEN THE JOB RUNS, not what was
 * reviewed when the line was written. Two mutation shapes existed here:
 *  - a mutable MAJOR tag (actions/checkout@v7 re-points on every v7.x.y
 *    release), and
 *  - a moving version BRANCH: ruby/setup-ruby@v1 is not a tag at all —
 *    ruby/setup-ruby publishes v1.x.y tags and floats `v1` as a branch, so
 *    GitHub's tag-then-branch resolution silently executed each new release
 *    from day one.
 * The cure generalizes the discipline the release job already used for
 * attest-build-provenance (S-mobile-once-28): pin every action to its full
 * 40-hex commit SHA, annotate the resolved version so the bump story stays
 * readable. Two laws below:
 *  (a) FORMAT — every collected ref matches `<action>@<40-hex>`. (A trailing
 *      ` # vX.Y.Z` annotation is allowed and stripped before the shape
 *      check; `uses: ./local-action` — the one Actions form with no ref —
 *      cannot pass the shape and has no member in the trio, so the law
 *      stays exact rather than opening an exemption.)
 *  (b) CENSUS — the exact distinct (action, SHA) set. Reverting any line to
 *      a tag, swapping an SHA, or adding a new unpinned action all redden
 *      it; a legitimate version bump rotates the workflow line AND this
 *      list in the same commit, never silently.
 */
describe('S-mobile-once-59: workflow trio `uses:` lines are SHA-pinned (review phlix-mobile-once-061)', () => {
  /** Every `uses:` ref string across the trio (annotations stripped). */
  const usesRefs = (): string[] =>
    WORKFLOWS.flatMap((file) =>
      Array.from(read(file).matchAll(/^\s*uses:\s*(\S+)(?:\s+#.*)?$/gm), (m) => m[1])
    );

  it('each workflow carries uses: lines (the census below is non-vacuous)', () => {
    for (const file of WORKFLOWS) {
      expect((read(file).match(/^\s*uses:/gm) ?? []).length).toBeGreaterThan(0);
    }
  });

  it('no uses: line floats on a tag or branch — every ref is a 40-hex SHA', () => {
    const floats = usesRefs().filter((ref) => !/^[^@\s]+@[0-9a-f]{40}$/.test(ref));
    expect(floats).toEqual([]);
  });

  it('the pin census equals the reviewed set (rotate deliberately on bumps)', () => {
    const pins = Array.from(new Set(usesRefs())).sort();
    expect(pins).toEqual([
      'actions/attest-build-provenance@4d101475d8b20a2381f78447822ac1eab6504dd8', // v4.2.2 (pre-existing, S-mobile-once-28)
      'actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9', // v6.1.0
      'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1', // v7.0.1
      'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333', // v8.0.2
      'actions/setup-java@d1374f8ac74474200d16ef8ecee22c7ae7a51880', // v6.3.0
      'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce', // v7.2.0
      'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9', // v7.0.2
      'android-actions/setup-android@40fd30fb8d7440372e1316f5d1809ec01dcd3699', // v4.0.1 (pre-existing)
      'codacy/codacy-coverage-reporter-action@89d6c85cfafaec52c72b6c5e8b2878d33104c699', // v1.3.0 (pre-existing)
      'codecov/codecov-action@303a32d7a59b442fa8d48b6a1cc6825c09c847a5', // v7.1.1
      'ruby/setup-ruby@13841a643d859a0b8166ebb0211afbf488121be4', // v1.346.0 (was the moving `v1` BRANCH — no v1 tag exists)
    ]);
  });
});

/**
 * S-monce-039 (review mobile-once-047): the annotation arm. The once-59 sweep
 * pinned every ref to a full SHA but left four lines bare of the ` # vX.Y.Z`
 * comment that keeps a bump story readable (build-android.yml's three
 * setup-android legs and test.yml's codacy leg) — the format guard there
 * ALLOWS an annotation and strips it, so nothing enforced its presence.
 * Here it is REQUIRED, and its value is cross-checked against the version
 * this gate's own census records for the same pin: one source of truth, the
 * census comment. Stripping an annotation reddens the gate; so does an
 * annotation that disagrees with the census (a wrong version), and so does a
 * census entry that forgets to record one.
 */
describe('S-monce-039: every uses: line carries its version annotation (review mobile-once-047)', () => {
  /** Every `uses:` line across the trio as { ref, annotation } (annotation null when bare). */
  const usesLines = (): Array<{ ref: string; annotation: string | null }> =>
    WORKFLOWS.flatMap((file) =>
      Array.from(
        read(file).matchAll(/^\s*uses:\s*(\S+)(?:\s+#\s*(.+?))?\s*$/gm),
        (m) => ({ ref: m[1], annotation: m[2] ?? null })
      )
    );

  /** pin -> version, parsed from this gate's own committed census comments. */
  const censusVersions = (): Map<string, string> => {
    const src = committed('src/__tests__/workflowInstalls.gate.test.ts');
    const map = new Map<string, string>();
    for (const m of src.matchAll(/'([^'@\s]+@[0-9a-f]{40})',\s*\/\/\s*(v[0-9][^\s]*)/g)) {
      map.set(m[1], m[2]);
    }
    return map;
  };

  it('every uses: line is parsed by this arm (no line escapes the check)', () => {
    // Non-vacuity pairing: the raw count of `uses:` lines must equal what the
    // regex above collected, so a line shape the arm cannot parse reddens it
    // instead of silently dropping out of the census cross-check.
    const raw = WORKFLOWS.reduce((n, file) => n + (read(file).match(/^\s*uses:/gm) ?? []).length, 0);
    expect(raw).toBeGreaterThan(0);
    expect(usesLines().length).toBe(raw);
  });

  it('the census comments record a version for every distinct pin', () => {
    const versions = censusVersions();
    const refs = Array.from(new Set(usesLines().map((l) => l.ref))).sort();
    expect(refs.length).toBeGreaterThan(0);
    const missing = refs.filter((ref) => !versions.has(ref));
    expect(missing).toEqual([]);
  });

  it('no uses: line is missing its # vX.Y.Z annotation', () => {
    const bare = usesLines()
      .filter((l) => l.annotation === null)
      .map((l) => l.ref);
    expect(bare).toEqual([]);
  });

  it('each annotation matches the version the census records for that pin', () => {
    // Same-pin equality against the single source of truth: a bump that
    // rotates the workflow annotation without rotating the census (or the
    // other way round) is exactly the wrong-version plant this arms against.
    const versions = censusVersions();
    const mismatches = usesLines()
      .filter((l) => versions.has(l.ref) && l.annotation !== versions.get(l.ref))
      .map((l) => `${l.ref}: annotation '${l.annotation}' != census '${versions.get(l.ref)}'`);
    expect(mismatches).toEqual([]);
  });
});
