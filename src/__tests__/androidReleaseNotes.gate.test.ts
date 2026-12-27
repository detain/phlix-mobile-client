/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/androidReleaseNotes.gate.test.ts
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Config/manifest/version equivalence pin against a data file
// that IS the source of truth; no runtime render expresses the equality.
// Not a behavior proxy.

/**
 * fs-gate precedent: androidPermissions.gate.test.ts / iosInfoPlist.gate.test.ts.
 * Review mobile__devops MAJ-1 (MAJORS): the rolling `latest` prerelease is a
 * DEBUG-key-signed artifact (deliberate — an unsigned APK can't be
 * sideloaded), but the release notes promised it plain without saying so,
 * and the Gradle comment described release-signing machinery that does not
 * exist (no workflow triggers on tags; no keystore secret anywhere — both
 * greps zero). These pins keep the three docs that make the claim — the
 * publish body, the Gradle comment, the README Deployment section — TRUE in
 * the same breath: debug-signed, sideload-only, and runner keystores are
 * per-machine, so consecutive builds may need uninstall + reinstall.
 *
 * S-mobile-once-30 (review phlix-mobile-once-025) extends the lens to the
 * SHRINK story: R8 must be exercised by a CI probe leg (`assembleRelease
 * -PenableMinify`) rather than meeting this dependency graph for the first
 * time on a store bring-up day — and the Gradle property gate, the probe
 * job's gate-not-publisher posture, and the gradle.properties full-mode
 * prose are pinned to that truth.
 */
import fs from 'fs';
import path from 'path';

const workflow = fs.readFileSync(
  path.resolve(__dirname, '../../.github/workflows/build-android.yml'),
  'utf8'
);
const gradle = fs.readFileSync(
  path.resolve(__dirname, '../../android/app/build.gradle'),
  'utf8'
);
const readme = fs.readFileSync(
  path.resolve(__dirname, '../../README.md'),
  'utf8'
);
const gradleProps = fs.readFileSync(
  path.resolve(__dirname, '../../android/gradle.properties'),
  'utf8'
);

describe('Android release-chain truth pins (review mobile__devops MAJ-1)', () => {
  it('the published release notes disclose debug signing and the identity churn', () => {
    expect(workflow).toContain('debug-signed');
    expect(workflow).toContain('INSTALL_FAILED_UPDATE_INCOMPATIBLE');
    // The rolling-asset law itself: the body must still promise the RAW apk.
    expect(workflow).toContain('download + install');
  });

  it('the Gradle comment tells the truth about release signing', () => {
    // The fiction this lane removed: secret-fed tag builds do not exist.
    expect(gradle).not.toContain('via CI secrets on a version tag');
    expect(gradle).toContain('NO release-signing machinery');
    // NB: comment-wrapped phrases must be pinned within a single line — the
    // leading "no" of this clause sits on the previous comment line.
    expect(gradle).toContain('keystore secret is read anywhere');
  });

  it('README keeps its honest store story (regression guard)', () => {
    expect(readme).toContain('**debug-signed**');
    expect(readme).toContain('not for a store');
  });

  it('R8 is exercised by CI on push, not deferred to the first store build (phlix-mobile-once-025)', () => {
    // The shrink gate is property-driven and DEFAULT-OFF: the rolling
    // `latest` sideload artifact stays the unminified debug-signed APK,
    // byte-for-byte the posture the tests above pin. Passing -PenableMinify
    // switches R8 on — the shape the CI probe leg and the store lane run.
    expect(gradle).toContain("def phlixEnableMinify = project.hasProperty('enableMinify')");
    expect(gradle).toMatch(/minifyEnabled phlixEnableMinify/);
    expect(gradle).toMatch(/shrinkResources phlixEnableMinify/);
    // The debug variant never shrinks regardless of the flag.
    const debugBlock = gradle.slice(
      gradle.indexOf('        debug {'),
      gradle.indexOf('        release {')
    );
    expect(debugBlock).toContain('minifyEnabled false');
    // The probe leg exists and runs the gated build; it is the first real
    // R8 exercise against this graph and it happens on push, in CI.
    expect(workflow).toContain('name: Android R8 Minify Probe');
    expect(workflow).toContain('run: cd android && ./gradlew assembleRelease -PenableMinify');
    // Gate, not publisher: the probe job (the file's LAST job — slice runs
    // to EOF) uploads no artifact and touches no release.
    const probeStart = workflow.indexOf('  android-r8-probe:');
    expect(probeStart).toBeGreaterThan(-1);
    const probe = workflow.slice(probeStart);
    expect(probe).not.toContain('upload-artifact');
    expect(probe).not.toContain('gh release');
    // The full-mode flag's prose tells the post-probe truth: no longer a
    // purely dormant setting — the gated path runs R8 with these semantics.
    expect(gradleProps).toContain('android.enableR8.fullMode=true');
    expect(gradleProps).not.toContain('this flag is DORMANT');
    expect(gradleProps).toContain('-PenableMinify');
  });
});
