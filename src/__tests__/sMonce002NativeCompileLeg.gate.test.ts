/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMonce002NativeCompileLeg.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Branch-protection posture and workflow-job shape cannot be
// exercised by any JS render; the workflow file IS the observable and the law
// is the shape of the leg. Not a behavior proxy.
//
// S-monce-002 (finding mobile-once-001, the systemic half). The 49a6234 class
// — PhlixPlayerView.kt calling SubtitleView members that do not exist in the
// pinned media3 1.4.1 — parked on master for two weeks with every Android job
// red (CI run 49890404268, all three jobs failing at ':app:compileReleaseKotlin'
// / ':app:compileDebugKotlin' unresolved references) because NOTHING gated
// merges on a native compile: the JS suite lives in a different workflow and
// cannot see Kotlin, and build-android.yml's only legs were the slow,
// APK-producing assemble* shape. S-monce-001 rebuilt the style on the real
// 1.4.1 surface (the CaptionStyleCompat pins in
// sMonce001CaptionStyleCompat.gate.test.ts); THIS step adds the merge-time
// gate the finding's fix names: a fast compile-only leg
// (android-compile-probe, `:app:compileDebugKotlin`, no package, no upload,
// no release touch) that the owner marks REQUIRED in branch protection.
//
// The owner-console half (the check actually marked required) is invisible to
// repo files — it is exercised GitHub-side and cannot be pinned from here.
// What this gate CAN pin is the repo-side precondition for that marking: the
// leg exists, reports on pull_request (no job-level `if:` — a required check
// gated to master would strand every PR with no verdict), compiles only
// (never an assemble*), and publishes nothing (a verdict, not an artifact).
// The acceptance criterion's "one observed run" half is a CI observation like
// publishRequiresTestsGreen's: the first branch whose Kotlin breaks after
// this lands is the observed run; a throwaway-branch demonstration needs a
// push to origin, which is owner-console territory, not a lane action.
//
// The job-slice anchors below mirror the two sibling gates that already read
// this file (androidReleaseNotes, publishRequiresTestsGreen): working-tree
// reads, top-level job keys at two-space indent.

import fs from 'fs';
import path from 'path';

const workflow = fs.readFileSync(
  path.resolve(__dirname, '../../.github/workflows/build-android.yml'),
  'utf8'
);

/** The `jobs:` block: everything after it, so `on:` keys can't masquerade. */
function jobsBlock(): string {
  const start = workflow.indexOf('\njobs:\n');
  expect(start).toBeGreaterThan(-1);
  return workflow.slice(start);
}

/** Top-level job keys of this workflow, in file order. */
function jobKeys(): string[] {
  return Array.from(jobsBlock().matchAll(/^ {2}([a-z][a-z0-9-]+):$/gm), (m) => m[1]);
}

/**
 * One job's body: its key line through the next top-level job key (or EOF),
 * with whole-line comments stripped — the prose that documents the NEXT job
 * (e.g. the S-mobile-once-30 header above android-r8-probe) names
 * upload-artifact and assembleRelease, and prose must never satisfy (or
 * convict) a pin. Same discipline as codeLines() in
 * sMonce001CaptionStyleCompat.gate.test.ts.
 */
function jobSlice(key: string): string {
  const block = jobsBlock();
  const start = block.indexOf(`  ${key}:`);
  expect(start).toBeGreaterThan(-1);
  const rest = block.slice(start);
  const next = rest.slice(`  ${key}:`.length).search(/^ {2}[a-z][a-z0-9-]+:$/m);
  const body = next === -1 ? rest : rest.slice(0, `  ${key}:`.length + next);
  return body
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('#'))
    .join('\n');
}

describe('S-monce-002: build-android.yml carries a required-capable native compile leg (review mobile-once-001)', () => {
  const probe = () => jobSlice('android-compile-probe');

  it('the leg exists under its reviewed name', () => {
    expect(jobKeys()).toContain('android-compile-probe');
    expect(probe()).toContain('name: Android Compile Probe (Debug)');
  });

  it('it runs the exact task the 49a6234 class reddened on — compile, never assemble', () => {
    const s = probe();
    // :app:compileDebugKotlin is the task CI run 49890404268 failed; pinning
    // the full invocation string means a quiet widening back to a packaging
    // build (which is what made the old legs too slow to mark required) is
    // visible here.
    expect(s).toContain('run: cd android && ./gradlew :app:compileDebugKotlin');
    expect(s).not.toContain('assembleDebug');
    expect(s).not.toContain('assembleRelease');
  });

  it('the job carries NO job-level if: — a required check must report on pull_request', () => {
    // build-android-release and release-latest are master-gated with `if:`;
    // copying that shape onto this leg would strand every PR with no native
    // verdict at all, which is the merge-gate half of the finding.
    const s = probe();
    const beforeSteps = s.slice(0, s.indexOf('\n    steps:'));
    expect(beforeSteps).not.toMatch(/^ {4}if:/m);
  });

  it('it is a verdict, not a publisher: no artifact upload, no release touch', () => {
    const s = probe();
    expect(s).not.toContain('upload-artifact');
    expect(s).not.toContain('download-artifact');
    expect(s).not.toContain('gh release');
    expect(s).not.toContain('attest-build-provenance');
  });

  it('it installs lock-verbatim like every other leg (RN gradle config shells out to the cli)', () => {
    expect(probe()).toContain('run: npm ci --allow-git=all');
  });

  it('the job census is the reviewed quintet and android-r8-probe stays LAST (EOF-slice law)', () => {
    // androidReleaseNotes.gate.test.ts slices the R8 probe to EOF to pin its
    // no-upload posture — a job born after it would silently escape that
    // slice. This pin makes any such birth loud here instead.
    expect(jobKeys()).toEqual([
      'build-android',
      'build-android-release',
      'release-latest',
      'android-compile-probe',
      'android-r8-probe',
    ]);
    expect(jobKeys().length).toBe(5); // non-vacuity
  });
});
