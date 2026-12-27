/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/iosDsymPaths.gate.test.ts
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Config/manifest/version equivalence pin against a data file
// that IS the source of truth; no runtime render expresses the equality.
// Not a behavior proxy.

/**
 * fs-gate precedent: iosInfoPlist.gate.test.ts / androidPermissions.gate.test.ts.
 * S-mobile-once-49 r1 review M-1 (verdict /tmp/opencode/phlix-requeue-1211/
 * reviews/once49-r1.md): the dSYM capture shipped across 1b1b167 (simulator
 * slice + `if-no-files-found: error` flip, M-MOBILE-22) and 7e2c52c (device
 * slice, preserved through merge b9b32d6, the review phlix-mobile-once-050
 * cure) had NO test teeth — an executed mutation corrupting the glob segment
 * `PhlixMobile.app.dSYM` left the whole suite green, so a future edit could
 * silently re-lose the crash-symbolication payload exactly the way once-050
 * documented it being lost.
 *
 * This gate pins the shipping shape three ways:
 *  (a) the Release upload's literal path list as an ORDERED EXACT SET —
 *      renaming or dropping ANY entry (or losing the device slice) reddens
 *      the toEqual diff by name, and adding an entry forces a deliberate
 *      rotation here;
 *  (b) the zero-match refusal law — both upload legs carry
 *      `if-no-files-found: error`, the count is census-pinned, and the two
 *      quiet flavors (warn / ignore) are convicted anywhere in the file;
 *  (c) glob-to-emitter binding — every dSYM glob's `Build/Products` prefix
 *      must mirror a live `-derivedDataPath` the build steps declare, so the
 *      upload cannot outlive a toolchain-path rename (the "archive-only
 *      fiction" class the yml's own :206-210 comment records).
 */
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const yml = fs.readFileSync(
  path.resolve(ROOT, '.github/workflows/build-ios.yml'),
  'utf8',
);

/** Slice one step's block by its exact `- name:` header, up to the next step. */
const step = (name: string): string => {
  const start = yml.indexOf(`- name: ${name}`);
  expect(start).toBeGreaterThan(-1); // a vanished upload leg is itself the finding
  const end = yml.indexOf('- name:', start + 5);
  return yml.slice(start, end === -1 ? yml.length : end);
};

/** The entries of a step's `path: |` literal block (the multi-line upload list). */
const literalList = (text: string): string[] => {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.trim() === 'path: |');
  expect(at).toBeGreaterThan(-1);
  const entries: string[] = [];
  for (let i = at + 1; i < lines.length; i++) {
    const l = lines[i];
    if (!l.startsWith(' '.repeat(12))) break; // dedent ends the literal block
    const trimmed = l.trim();
    if (trimmed !== '') entries.push(trimmed);
  }
  expect(entries.length).toBeGreaterThan(0); // an empty literal block is zero-match theater
  return entries;
};

describe('build-ios.yml Release upload captures BOTH slices\' dSYMs (S-mobile-once-49 M-1, once-050 law)', () => {
  it('the path list is the reviewed verbatim set (rename or drop ANY entry reddens this diff)', () => {
    // The two `.map` entries landed with S-monce-042 (review
    // phlix-mobile-once-059): composed release JS source maps.
    expect(literalList(step('Upload Release build artifacts'))).toEqual([
      'ios/main.jsbundle.js',
      'ios/main.jsbundle-simulator.map',
      'ios/main.jsbundle-device.map',
      'ios/build/Build/Products/**/PhlixMobile.app.dSYM/**',
      'ios/build-device/Build/Products/**/PhlixMobile.app.dSYM/**',
    ]);
  });

  it('both Release legs set SOURCEMAP_FILE and the upload carries exactly those maps (S-monce-042)', () => {
    // The knob react-native-xcode.sh actually reads is SOURCEMAP_FILE (the
    // finding's SOURCE_MAP_FILE is the retired pre-0.64 name — the yml header
    // records the rename). An absolute path pins the payload to the repo
    // regardless of the script-phase cwd.
    expect(step('Build iOS (Release)')).toContain(
      'SOURCEMAP_FILE=${{ github.workspace }}/ios/main.jsbundle-simulator.map',
    );
    expect(step('Build iOS (Release, device slice, unsigned)')).toContain(
      'SOURCEMAP_FILE=${{ github.workspace }}/ios/main.jsbundle-device.map',
    );
    // Binding: every uploaded .map must be a path some leg emits, and the
    // census keeps a third floating map entry from slipping in unpaired.
    const maps = literalList(step('Upload Release build artifacts')).filter((p) =>
      p.endsWith('.map'),
    );
    expect(maps.length).toBe(2);
    for (const p of maps) {
      expect(yml).toContain(`SOURCEMAP_FILE=\${{ github.workspace }}/${p}`);
    }
    // The Debug leg stays map-free: it ships no minified/bytecode payload.
    expect(step('Build iOS (Debug)')).not.toContain('SOURCEMAP_FILE');
    expect((yml.match(/SOURCEMAP_FILE=/g) ?? []).length).toBe(2);
  });

  it('the simulator AND device dSYM slices each survive verbatim (anti-once-050)', () => {
    // The device dSYM is the payload that crash-symbolicates shipped arm64
    // binaries; it was globbed out and silently lost once (review
    // phlix-mobile-once-050). Both presence arms carry that specific law.
    const rel = step('Upload Release build artifacts');
    expect(rel).toContain('  ios/build/Build/Products/**/PhlixMobile.app.dSYM/**\n');
    expect(rel).toContain('  ios/build-device/Build/Products/**/PhlixMobile.app.dSYM/**\n');
    expect(rel).toContain('name: ios-build-release');
  });

  it('the Debug leg stays DWARF-honest: jsbundle only, no dSYM path (M-MOBILE-22)', () => {
    const dbg = step('Upload build artifacts');
    expect(dbg).toMatch(/^ {10}path: ios\/main\.jsbundle\.js$/m);
    // The step's own comment NAMES the retired dSYM.zip fiction it replaced;
    // only real (non-comment) path lines could resurrect that bug class.
    const offenders = dbg
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => !l.startsWith('#') && l.includes('dSYM'));
    expect(offenders).toEqual([]);
    expect(dbg).toContain('name: ios-build-debug');
  });

  it('zero matches FAIL loud on both upload legs (silent-zero upload class)', () => {
    // M-MOBILE-22 flipped warn-and-skip to error; the census count makes a
    // future third upload leg register here deliberately, and the negative
    // arms convict a quiet regression to the old behavior anywhere in the file.
    expect(step('Upload build artifacts')).toContain('if-no-files-found: error');
    expect(step('Upload Release build artifacts')).toContain('if-no-files-found: error');
    const legs = (yml.match(/uses: actions\/upload-artifact@/g) ?? []).length;
    expect(legs).toBe(2); // non-vacuity: the arms above bind real steps
    expect((yml.match(/if-no-files-found: error/g) ?? []).length).toBe(legs);
    expect(yml).not.toMatch(/if-no-files-found:\s*(warn|ignore)/);
  });

  it('every dSYM glob mirrors a live -derivedDataPath (no orphan-glob fiction)', () => {
    for (const p of literalList(step('Upload Release build artifacts'))) {
      if (!p.includes('PhlixMobile.app.dSYM')) continue;
      const dd = p.match(/^(ios[\w/-]*)\/Build\/Products/);
      expect(dd).not.toBeNull();
      expect(yml).toContain(`-derivedDataPath ${dd?.[1]} `);
    }
  });

  it('the toolchain build legs keep the emitted-layout premise (derivedDataPath pins)', () => {
    expect(step('Build iOS (Debug)')).toContain('-derivedDataPath ios/build');
    expect(step('Build iOS (Release)')).toContain('-derivedDataPath ios/build');
    expect(step('Build iOS (Release, device slice, unsigned)')).toContain(
      '-derivedDataPath ios/build-device',
    );
  });
});
