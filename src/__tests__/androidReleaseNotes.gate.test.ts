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
 *
 * phlix-mobile-client__native::S-mnative-022 moves ONE of those claims and
 * pins the release-signing gate that replaces it. The claim that moved: "no
 * keystore secret is read anywhere" was true while the recipe lived only in
 * prose; `android/app/build.gradle` now READS the `KEYSTORE_*` contract, so
 * the honest sentence is "no workflow supplies a keystore secret" — the gate
 * is in the repo, the secret is an owner action. The pins below hold the gate
 * to its three acceptance properties (fail-loud when absent, idempotent
 * `signingReport`, `checkReleaseBuilds` re-armed under the SAME availability
 * check) and keep the debug-signing disclosure true for the arm CI actually
 * runs.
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
const signingDoc = fs.readFileSync(
  path.resolve(__dirname, '../../docs/signing.md'),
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
    // S-mnative-022 moved the old pin 'keystore secret is read anywhere': the
    // Gradle file now DOES read the contract, so what stays false — and what
    // the comment still says — is that no WORKFLOW supplies it.
    expect(gradle).toContain('no workflow supplies a');
    expect(gradle).toContain('keystore secret');
    expect(gradle).not.toContain('keystore secret is read anywhere');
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
    // The debug variant never shrinks regardless of the flag. Anchored INSIDE
    // buildTypes: signingConfigs (S-mnative-022) carries its own debug/release
    // pair earlier in the file, so a bare indexOf would slice the wrong block.
    const buildTypes = gradle.slice(gradle.indexOf('    buildTypes {'));
    const debugBlock = buildTypes.slice(
      buildTypes.indexOf('        debug {'),
      buildTypes.indexOf('        release {')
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

/**
 * phlix-mobile-client__native::S-mnative-022 (finding mobile-native-024).
 *
 * The release-signing gate is CONFIGURE-TIME Groovy — nothing in the JS runtime
 * can express "this build carries a real release identity", and a store build
 * is an owner afternoon, not a CI leg — so the acceptance criteria are pinned
 * structurally, the way the versionCode guard and the shrink gate above are.
 * Three properties, each with a failure mode this pin exists to catch:
 *
 *   1. ONE availability evaluation feeding three consumers. If the signing
 *      config, the buildType swap and the lint flag each re-read the env, they
 *      can disagree and a build can publish a release identity it did not sign
 *      with — or vice versa.
 *   2. FAIL-LOUD on a partial set, debug arm on an absent set. Silent fallback
 *      is how a "release" artifact ships under the wrong key.
 *   3. `signingReport` idempotence. If the release config were populated
 *      unconditionally, a machine with no secrets would resolve a nonexistent
 *      keystore and the very command used to INSPECT identities would break.
 *
 * Plus the disclosure pair: the published doc must name the cutover cost the
 * first real-signed build carries for existing debug-key installs.
 */
describe('Android release-signing gate (review mobile-native-024 / S-mnative-022)', () => {
  const ENV_KEYS = [
    'KEYSTORE_FILE',
    'KEYSTORE_PASSWORD',
    'KEYSTORE_ALIAS',
    'KEYSTORE_KEY_PASSWORD',
  ];

  it('reads the four documented KEYSTORE_* contract names, one evaluation', () => {
    for (const key of ENV_KEYS) {
      expect(gradle).toContain(`System.getenv('${key}')`);
    }
    // The single derived flag every consumer reads (see the swap/lint pins).
    expect(gradle).toMatch(
      /def phlixReleaseSigningReady = phlixKeystorePresent\.size\(\) == 4/
    );
    // Belt-and-braces: the passwords must never be inlined into the file.
    expect(gradle).not.toMatch(/storePassword\s+["']/);
    expect(gradle).not.toMatch(/keyPassword\s+["']/);
  });

  it('fail-loud on a PARTIAL set instead of falling back to debug signing', () => {
    expect(gradle).toMatch(
      /if \(phlixKeystorePresent\.size\(\) > 0 && phlixKeystorePresent\.size\(\) < 4\)/
    );
    expect(gradle).toContain('KEYSTORE_* signing env is partially set');
    // And it is a hard configuration failure, not a warning.
    expect(gradle).toMatch(/throw new GradleException\('KEYSTORE_\* signing env is partially set/);
  });

  it('an absent set keeps the committed debug sign (the sideload artifact)', () => {
    // One flag, one swap: the release type cannot pick an identity the gate
    // did not evaluate.
    expect(gradle).toContain(
      'signingConfig phlixReleaseSigningReady ? signingConfigs.release : signingConfigs.debug'
    );
  });

  it('signingReport stays idempotent: the release config is populated ONLY under the gate', () => {
    // The `release {` block inside signingConfigs must be guarded, so an
    // unprovisioned machine declares nothing rather than resolving a keystore
    // that does not exist.
    const signingBlock = gradle.slice(
      gradle.indexOf('    signingConfigs {'),
      gradle.indexOf('    buildTypes {')
    );
    expect(signingBlock).toContain('release {');
    expect(signingBlock).toMatch(/release \{\s*\n\s*if \(phlixReleaseSigningReady\) \{/);
    // Four populated properties, each sourced from the env map (never a
    // literal path or password).
    expect(signingBlock).toContain('storeFile file(phlixKeystoreEnv.KEYSTORE_FILE');
    expect(signingBlock).toContain('storePassword phlixKeystoreEnv.KEYSTORE_PASSWORD');
    expect(signingBlock).toContain('keyAlias phlixKeystoreEnv.KEYSTORE_ALIAS');
    expect(signingBlock).toContain('keyPassword phlixKeystoreEnv.KEYSTORE_KEY_PASSWORD');
  });

  it('checkReleaseBuilds is re-armed under the SAME availability gate', () => {
    // The lint gate used to be a hardcoded `false` — a permanent gag that would
    // have silenced release lint even once a real keystore was wired. It now
    // reads the one flag, so the sideload arm is unchanged and the store arm
    // runs lintVitalRelease.
    expect(gradle).toContain('checkReleaseBuilds phlixReleaseSigningReady');
    expect(gradle).not.toContain('checkReleaseBuilds false');
    // The targeted suppression is still disabled BY ID, not a blanket gag
    // (review M-MOBILE-22).
    expect(gradle).toContain("disable 'ReleaseLifecycle'");
  });

  it('docs/signing.md publishes the gate as landed and names the cutover cost', () => {
    // The recipe is no longer prose-only, and the doc must stop saying so.
    expect(signingDoc).toContain('Already wired');
    expect(signingDoc).not.toContain('not yet present in `build.gradle`');
    expect(signingDoc).toContain('checkReleaseBuilds phlixReleaseSigningReady');
    // Sideload cutover: debug-key builds conflict on the first real-signed
    // upgrade, and that has to be in the runbook before it happens.
    expect(signingDoc).toMatch(/Sideload cutover/i);
    expect(signingDoc).toContain('INSTALL_FAILED_UPDATE_INCOMPATIBLE');
  });

  it('CI still ships the debug-signed sideload artifact it discloses', () => {
    // The gate landing must NOT silently change what the published workflow
    // builds: no workflow may hand Gradle a keystore it never disclosed.
    for (const key of ENV_KEYS) {
      expect(workflow).not.toContain(key);
    }
    expect(workflow).toContain('debug-signed');
    expect(workflow).toContain('CI has no release keystore');
  });
});
