/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/versionSync.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Config/manifest/version equivalence pin against a data file
// that IS the source of truth; no runtime render expresses the equality.
// Not a behavior proxy.
//
// Version-stamping sync gate (reviews M-MOBILE-15 / M-MOBILE-25), extended by
// the monotonic version-identity law for sideload upgrades
// (phlix-mobile-once-022 / phlix-mobile-once-049, step S-mobile-once-27).
// The three version stores (package.json, android/app/build.gradle,
// ios/…/project.pbxproj) historically drifted (`1.0.0` / `1.0.0` / `1.0`, plus
// a frozen `versionCode 1` that made every rolling-`latest` re-publish
// indistinguishable for upgraders). The cure is a single source plus fail-loud
// enforcement:
//
//   * package.json "version" is THE source of truth — `npm version` bumps it.
//   * build.gradle DERIVES versionCode/versionName from that file at configure
//     time, so it cannot drift by construction.
//   * The pbxproj is literal (Xcode cannot read package.json), so THIS test is
//     what keeps it honest: it re-derives both expected values from
//     package.json and pins the four pbxproj settings lines.
//
// THE IDENTITY LAW (S-mobile-once-27): versionCode = major*1_000_000 +
// minor*1_000 + patch packs the SemVer numbers into fixed 3-digit decimal
// bands. A minor or patch of 1000 or more carries into the neighbouring band,
// so the unguarded derivation maps `1.0.1000` and `1.1.0` onto the SAME int
// (1_001_000) — the sideload artifact would ship an aliased (or, past the
// 32-bit ceiling, regressed/overflowed) stamp and Android's install-over
// upgrade check silently breaks. This gate therefore FAILS LOUD on any
// version outside the 0..999 bands and on any derived code beyond Android's
// signed-32-bit versionCode ceiling.
//
// S-monce-032 (review mobile-once-033) adds the DISTINGUISHABLE-STAMP law
// below in its own describe: the CI run number folds into the sideload
// versionName as `+ci<run>` build metadata, so consecutive `latest`
// publishes are tellable apart even between version bumps.
//
// PRERELEASE POLICY (documented band): a `-prerelease` suffix never moves the
// versionCode — `2.0.0-beta.1` derives to 2_000_000, exactly like `2.0.0`. A
// prerelease and its core release therefore share one stamp on device;
// Android replaces an EQUAL versionCode cleanly (it only refuses a lower one
// without `-r`), and ordering inside one core is carried by versionName, not
// by the code. Advancing the stamp requires bumping a core component.
//
// fs reads in a jest gate test follow the `src/api/test/routeManifest.gate.test.ts`
// precedent.

import fs from 'fs';
import path from 'path';

const REPO_ROOT = path.resolve(__dirname, '..', '..');

const read = (rel: string): string =>
  fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

/** package.json "version" — the single source of truth. */
const pkgVersion: string = JSON.parse(read('package.json')).version;

/** Inclusive upper bound of every digit band in the versionCode packing. */
const MAX_BAND_COMPONENT = 999;

/** Android versionCode is a signed 32-bit int (Int32.MAX_VALUE). */
const MAX_VERSION_CODE = 2_147_483_647;

/**
 * SemVer → monotonic int: major*1_000_000 + minor*1_000 + patch, with the
 * identity guard. Prerelease suffixes are ignored for the build code (the
 * marketing version keeps them). Mirrors the Groovy derivation in
 * android/app/build.gradle — which since S-monce-040 carries the SAME
 * band/ceiling guard at configuration time, so an out-of-range component
 * fails loud here at the release gate AND in a hand-run `./gradlew`.
 */
const deriveVersionCode = (version: string): number => {
  const core = version.split('-')[0].split('.').map(Number);
  if (core.length !== 3 || core.some((n) => !Number.isInteger(n))) {
    throw new Error(
      `version "${version}" does not carry three numeric X.Y.Z components — ` +
        `the versionCode derivation cannot index it`,
    );
  }
  const [major, minor, patch] = core;
  if (major < 0 || minor < 0 || patch < 0) {
    throw new Error(`version "${version}" carries a negative component`);
  }
  if (minor > MAX_BAND_COMPONENT || patch > MAX_BAND_COMPONENT) {
    throw new Error(
      `version "${version}" has minor/patch outside the 0..${MAX_BAND_COMPONENT} band: ` +
        `the versionCode packing (major*1000000 + minor*1000 + patch) carries into the ` +
        `neighbouring band and would alias another version's stamp (1.0.1000 and 1.1.0 ` +
        `both pack to 1001000), breaking sideload upgrade identity`,
    );
  }
  const code = major * 1_000_000 + minor * 1_000 + patch;
  if (code > MAX_VERSION_CODE) {
    throw new Error(
      `version "${version}" derives versionCode ${code}, beyond Android's 32-bit ` +
        `versionCode ceiling ${MAX_VERSION_CODE} — the stamp would overflow`,
    );
  }
  return code;
};

describe('version stamping is single-sourced and in sync (M-MOBILE-15/25)', () => {
  it('package.json carries a plain X.Y.Z (optionally -prerelease) version', () => {
    expect(pkgVersion).toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
  });

  // M-MOBILE-86 (review mobile__writer Minor 31): the About screen showed a
  // literal "Version 1.0.0" the sync law never covered — the first
  // `npm version` bump would have left the UI lying. No PackageInfo module
  // exists to derive from without a new dependency, so the string is PINNED
  // here: bumping package.json reddens this test until the UI line follows.
  it('the Settings About screen displays exactly the package.json version', () => {
    const settings = read('src/screens/SettingsScreen.tsx');
    expect(settings).toContain(`Version ${pkgVersion}`);
  });

  it('build.gradle derives versionCode/versionName from package.json instead of hardcoding', () => {
    const gradle = read('android/app/build.gradle');
    // The derivation exists…
    expect(gradle).toContain('new JsonSlurper().parse(new File(rootProject.projectDir.parentFile,');
    expect(gradle).toContain("'package.json')");
    // Regression pin: the wrong-depth spelling dies at Gradle evaluation
    // (android/package.json does not exist) — never let it back in.
    expect(gradle).not.toContain("new File(projectDir, '../package.json')");
    expect(gradle).toMatch(/versionCode\s+phlixVersionCode/);
    // S-monce-032 rotated the wiring: versionName is now the stamped value
    // derived from the package.json string (see the stamp describe below) —
    // still single-sourced, never hardcoded.
    expect(gradle).toMatch(/versionName\s+phlixVersionName/);
    expect(gradle).toMatch(/def phlixVersionString = phlixPackageJson\.version\.toString\(\)/);
    // …and the old frozen literals are gone from defaultConfig.
    expect(gradle).not.toMatch(/versionCode\s+1\s*$/m);
    expect(gradle).not.toMatch(/versionName\s+"1\.0\.0"/);
  });

  it('the gradle derivation and this test agree on one number (formula pinned)', () => {
    // The Groovy side is `tokens * 1000000/1000/1` — pin the JS mirror against
    // a literal so a one-sided formula edit reddens here, not in Play Store.
    const gradle = read('android/app/build.gradle');
    expect(gradle).toContain('* 1000000');
    expect(gradle).toContain('* 1000');
    expect(deriveVersionCode('1.0.0')).toBe(1_000_000);
    expect(deriveVersionCode('1.2.3')).toBe(1_002_003);
    expect(deriveVersionCode('2.0.0-beta.1')).toBe(2_000_000);
  });

  it('pbxproj MARKETING_VERSION equals package.json version in every configuration', () => {
    const pbx = read('ios/PhlixMobile.xcodeproj/project.pbxproj');
    const marketing = [...pbx.matchAll(/MARKETING_VERSION = ([^;]+);/g)].map((m) => m[1]);
    expect(marketing.length).toBeGreaterThanOrEqual(2); // app + test targets
    for (const value of marketing) {
      expect(value).toBe(pkgVersion);
    }
  });

  it('pbxproj CURRENT_PROJECT_VERSION equals the derived versionCode in every configuration', () => {
    const pbx = read('ios/PhlixMobile.xcodeproj/project.pbxproj');
    const build = [...pbx.matchAll(/CURRENT_PROJECT_VERSION = ([^;]+);/g)].map((m) => m[1]);
    expect(build.length).toBeGreaterThanOrEqual(2);
    for (const value of build) {
      expect(value).toBe(String(deriveVersionCode(pkgVersion)));
    }
  });
});

describe('monotonic version identity for sideload upgrades (S-mobile-once-27)', () => {
  it('the shipped package.json version stays inside the versionCode digit bands', () => {
    expect(() => deriveVersionCode(pkgVersion)).not.toThrow();
    const [minor, patch] = pkgVersion.split('-')[0].split('.').slice(1).map(Number);
    expect(minor).toBeLessThanOrEqual(MAX_BAND_COMPONENT);
    expect(patch).toBeLessThanOrEqual(MAX_BAND_COMPONENT);
  });

  it('fail-loud: patch >= 1000 is refused, not silently aliased', () => {
    // Unguarded, '1.0.1000' packs to 1_001_000 — the same stamp as '1.1.0'.
    expect(() => deriveVersionCode('1.0.1000')).toThrow(/band/i);
  });

  it('fail-loud: minor >= 1000 is refused, not silently aliased', () => {
    // Unguarded, '1.1000.0' packs to 2_000_000 — the same stamp as '2.0.0'.
    expect(() => deriveVersionCode('1.1000.0')).toThrow(/band/i);
  });

  it('fail-loud: a non-numeric or short core is refused, not NaN-stamped', () => {
    // Groovy `toInteger()` would die (or silently truncate a 2-part core by
    // mis-indexing) — the gate names the shape problem instead.
    expect(() => deriveVersionCode('1.0')).toThrow(/three numeric/i);
    expect(() => deriveVersionCode('1.0.x')).toThrow(/three numeric/i);
  });

  it('fail-loud: a code beyond the 32-bit versionCode ceiling is refused', () => {
    // '2148.0.0' packs past Int32.MAX_VALUE — Groovy's Int would overflow the
    // store stamp; the sideload identity law is only monotonic below the cap.
    expect(() => deriveVersionCode('2148.0.0')).toThrow(/ceiling/i);
    expect(deriveVersionCode('2147.0.0')).toBe(2_147_000_000);
  });

  it('in-band neighbours stay strictly ordered (identity is monotonic)', () => {
    expect(deriveVersionCode('1.0.999')).toBeLessThan(deriveVersionCode('1.1.0'));
    expect(deriveVersionCode('1.999.999')).toBeLessThan(deriveVersionCode('2.0.0'));
    expect(deriveVersionCode('1.0.0')).toBeLessThan(deriveVersionCode('1.0.1'));
  });

  it('prerelease policy band: the suffix never moves the versionCode', () => {
    // Documented band (header): a prerelease shares its core release's stamp;
    // Android replaces equal codes cleanly, only a LOWER code is refused.
    expect(deriveVersionCode('2.0.0-beta.1')).toBe(deriveVersionCode('2.0.0'));
    expect(deriveVersionCode('1.1.0-rc.2')).toBe(1_001_000);
    expect(deriveVersionCode('1.0.0-alpha.9+build.7'.split('+')[0])).toBe(1_000_000);
  });

  it('docs/signing.md carries the version-bump identity row (law is published)', () => {
    const signing = read('docs/signing.md');
    expect(signing).toMatch(/Release Checklist[\s\S]*version[- ]bump|Bump `package\.json`/i);
  });
});

/**
 * S-monce-032 (review mobile-once-033): every sideload `latest` publish is a
 * DISTINGUISHABLE version stamp. The band/ceiling guard above orders two
 * DIFFERENT package.json versions; it says nothing about two `latest`
 * publishes of the SAME version — the monotonic law in docs/signing.md was a
 * human checklist duty, and nothing automated refused a re-roll under a
 * byte-identical versionName/versionCode. The cure folds the GitHub Actions
 * run number into the sideload versionName as SemVer BUILD METADATA
 * (`1.0.0+ci501`): consecutive runs always carry different, strictly-
 * increasing stamps, a local hand build (no GITHUB_RUN_NUMBER) keeps the
 * plain versionName, and the store versionCode is untouched — the suffix is
 * build metadata, never precedence, and the packing reads the raw
 * package.json string. (Chosen over the stamp-file alternative: a CI job
 * rewriting a committed file is a second source of truth that drifts the
 * moment a run dies mid-publish.)
 */

/**
 * JS mirror of the Groovy stamping in android/app/build.gradle:
 * `phlixCiRunNumber ? "${phlixVersionString}+ci${phlixCiRunNumber}" : phlixVersionString`.
 * Groovy truthiness on a String treats null AND empty as false; JS `||` on
 * the same inputs agrees, so the mirror is exact for every value the CI env
 * can carry.
 */
const deriveVersionName = (version: string, runNumber: string | null | undefined): string =>
  runNumber ? `${version}+ci${runNumber}` : version;

describe('distinguishable stamp on every sideload publish (S-monce-032)', () => {
  it('build.gradle folds GITHUB_RUN_NUMBER into versionName as +ci<run>', () => {
    const gradle = read('android/app/build.gradle');
    expect(gradle).toContain("System.getenv('GITHUB_RUN_NUMBER')");
    expect(gradle).toMatch(
      /def phlixVersionName = phlixCiRunNumber \? "\$\{phlixVersionString\}\+ci\$\{phlixCiRunNumber\}" : phlixVersionString/,
    );
    // The stamp is derived AFTER the code packing and the code path never
    // sees it: `phlixVersionCode` is defined before `phlixVersionName`, and
    // the versionCode derivation indexes phlixVersionString (the raw
    // package.json value), not the stamped name.
    expect(gradle.indexOf('def phlixVersionCode =')).toBeLessThan(
      gradle.indexOf('def phlixVersionName ='),
    );
    expect(gradle).toMatch(/def phlixVersionCore = phlixVersionString\.tokenize/);
  });

  it('consecutive runs on an UNBUMPED version yield strictly different stamps', () => {
    // The exact failure mobile-once-033 named: two master pushes between
    // version bumps used to roll `latest` under one indistinguishable name.
    const a = deriveVersionName('1.0.0', '501');
    const b = deriveVersionName('1.0.0', '502');
    expect(a).not.toBe(b);
    // The folded run number is numeric and monotonically increasing with it,
    // so the stamps ORDER the same way the publishes did.
    const runOf = (name: string): number => Number(name.match(/\+ci(\d+)$/)![1]);
    expect(runOf(a)).toBeLessThan(runOf(b));
    expect(a).toBe('1.0.0+ci501');
  });

  it('a local build (no CI env) keeps the plain package.json versionName', () => {
    // Regression guard for the ternary's false arm: null and the empty
    // string an unset-var shell can hand over both fall back to the bare
    // version, byte-for-byte the pre-S-monce-032 shape.
    expect(deriveVersionName('1.0.0', null)).toBe('1.0.0');
    expect(deriveVersionName('1.0.0', '')).toBe('1.0.0');
    expect(deriveVersionName('1.0.0', undefined)).toBe('1.0.0');
  });

  it('the stamp is build metadata: core and versionCode are untouched by it', () => {
    // The `+ci` fragment is SemVer build metadata — never precedence — and
    // stripping it recovers exactly the single-source version, so the store
    // stamp (derived from the raw package.json string) cannot move.
    const stamped = deriveVersionName(pkgVersion, '999');
    expect(stamped.split('+')[0]).toBe(pkgVersion);
    expect(deriveVersionCode(pkgVersion)).toBe(deriveVersionCode(stamped.split('+')[0]));
  });

  it('docs/signing.md states the stamp is automated (law is published, updated)', () => {
    const signing = read('docs/signing.md');
    expect(signing).toMatch(/GITHUB_RUN_NUMBER/);
    expect(signing).toMatch(/\+ci/);
  });
});
