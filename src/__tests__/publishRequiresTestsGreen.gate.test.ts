/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/publishRequiresTestsGreen.gate.test.ts
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Config/manifest/version equivalence pin against a data file
// that IS the source of truth; no runtime render expresses the equality.
// Not a behavior proxy.

/**
 * fs-gate precedent: androidReleaseNotes.gate.test.ts (same release chain,
 * same working-tree read). S-monce-033 (review mobile-once-034).
 *
 * THE DEFECT: `release-latest` — the job that force-moves the rolling
 * `latest` tag and swaps the downloadable APK — had exactly ONE
 * precondition: `needs: build-android-release`. The Jest suite, the type
 * check, the lint, the copyright/i18n/Podfile.lock legs and the audit gate
 * all live in a DIFFERENT workflow file (test.yml), and no `needs:`
 * relationship can cross a file boundary. So a master push that was
 * gradle-green but Tests-RED republished `latest` anyway: the artifact a
 * user installs had never passed the repo's own test gate, and nothing in
 * the run said so.
 *
 * THE CURE, pinned here: an explicit API check inside release-latest that
 * waits for the Tests run at the IDENTICAL head SHA and aborts unless its
 * terminal conclusion is `success` — the cross-workflow equivalent of
 * `needs: test`. The pins below are structural, and each one answers a
 * mutation that would quietly restore the defect:
 *  - delete the gate            -> the step-name pin reddens
 *  - gate after the publish     -> the order pins redden (a gate that runs
 *                                  after the tag move gates nothing)
 *  - accept any conclusion      -> the success-only + abort pins redden
 *  - `|| true` / continue-on-error -> the no-neutering pin reddens
 *  - drop `actions: read`       -> the permission pin reddens (the gate's
 *                                  API call would 403 and the fail-closed
 *                                  arm would strand every publish)
 *
 * The acceptance criterion's "one observed run" half is a CI observation,
 * not a local one: this gate certifies the structure; the first master push
 * after this lands is the observed run.
 */
import fs from 'fs';
import path from 'path';

const workflow = fs.readFileSync(
  path.resolve(__dirname, '../../.github/workflows/build-android.yml'),
  'utf8'
);

/** The release-latest job body: its own header through the next top-level job key. */
function releaseJob(): string {
  const start = workflow.indexOf('  release-latest:');
  expect(start).toBeGreaterThan(-1);
  const rest = workflow.slice(start + '  release-latest:'.length);
  const nextJob = rest.search(/^ {2}[a-z][a-z0-9-]*:$/m);
  expect(nextJob).toBeGreaterThan(-1);
  return rest.slice(0, nextJob);
}

/** Step names of one job slice, in file order. */
function stepNames(job: string): string[] {
  return Array.from(job.matchAll(/^\s{6}- name:\s*(.+)$/gm), (m) => m[1].trim());
}

/** One step's text, from its `- name:` line to the next step (or EOF of the slice). */
function step(job: string, name: string): string {
  const start = job.indexOf(`- name: ${name}`);
  expect(start).toBeGreaterThan(-1);
  const rest = job.slice(start + `- name: ${name}`.length);
  const next = rest.search(/^\s{6}- name:/m);
  return next === -1 ? rest : rest.slice(0, next);
}

const GATE_STEP = 'Gate on Tests success at this head SHA';

describe('S-monce-033: the latest publish requires Tests green at the same head SHA (review mobile-once-034)', () => {
  it('release-latest carries a Tests gate step', () => {
    expect(stepNames(releaseJob())).toContain(GATE_STEP);
  });

  it('the gate runs BEFORE every publish touch, not after', () => {
    // The ordering IS the cure: a gate that sits downstream of the tag move
    // has already moved `latest` by the time it can object.
    const names = stepNames(releaseJob());
    const gate = names.indexOf(GATE_STEP);
    const download = names.indexOf('Download Release APK');
    const publish = names.indexOf('Publish "latest" prerelease (publish-first)');
    expect(gate).toBeGreaterThan(-1);
    expect(download).toBeGreaterThan(-1);
    expect(publish).toBeGreaterThan(-1);
    expect(gate).toBeLessThan(download);
    expect(gate).toBeLessThan(publish);
  });

  it('the publish step really is the tag mover (the ordering pin is non-vacuous)', () => {
    // Without this, the "gate before publish" pin above could be satisfied by
    // a job that publishes nothing. Pin the writer it is standing in front of.
    const publish = step(releaseJob(), 'Publish "latest" prerelease (publish-first)');
    expect(publish).toContain('git/refs/tags/latest');
    expect(publish).toContain('gh release upload');
  });

  it('the gate asks about the Tests workflow specifically', () => {
    // test.yml is the file whose job is named `Test`; naming it here is what
    // makes this the cross-workflow needs: rather than a self-reference.
    const gate = step(releaseJob(), GATE_STEP);
    expect(gate).toContain('--workflow test.yml');
  });

  it('the gate is scoped to this exact head SHA and this branch', () => {
    // "Same head SHA" is the acceptance criterion. A gate that only checks
    // "the latest Tests run on master" would pass on a green OLDER commit
    // while publishing the red one — a race dressed as a gate.
    const gate = step(releaseJob(), GATE_STEP);
    expect(gate).toContain('--commit "$GITHUB_SHA"');
    expect(gate).toContain('--branch "$GITHUB_REF_NAME"');
  });

  it('only a success conclusion lets the publish through', () => {
    const gate = step(releaseJob(), GATE_STEP);
    expect(gate).toMatch(/case "\$conclusion" in/);
    expect(gate).toMatch(/success\)/);
    expect(gate).toMatch(/break/);
    // The wildcard arm is the abort: failure, cancelled, timed_out — anything
    // non-success — exits 1 rather than falling through.
    expect(gate).toMatch(/\*\)/);
    expect(gate).toContain('exit 1');
  });

  it('the gate is fail-closed on a missing or unfinished Tests run', () => {
    // A deadline that PASSES would be the defect reborn under a different
    // name: a silent gap in the Tests workflow must strand the publish, not
    // authorize it. The `// "pending"` arm keeps "no completed run yet" in
    // the wait loop, and the loop's exit is a deadline, not an unbounded spin.
    const gate = step(releaseJob(), GATE_STEP);
    expect(gate).toContain('pending');
    expect(gate).toMatch(/deadline/);
    expect(gate).toMatch(/-ge "\$deadline"/);
    expect(gate).toMatch(/within the 1h window[^\n]*refusing to move latest/);
    // Both abort arms are `exit 1` inside the loop body, before the download.
    expect((gate.match(/exit 1/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it('the gate carries NO neutering (no || true, no continue-on-error)', () => {
    // Same law the audit leg is pinned by (MW-100): a check that cannot fail
    // the job is not a gate.
    const gate = step(releaseJob(), GATE_STEP);
    expect(gate).not.toMatch(/\|\|\s*true/);
    expect(gate).not.toMatch(/continue-on-error/);
    expect(gate).toContain('set -euo pipefail');
  });

  it('release-latest holds the actions: read scope the gate call needs', () => {
    // The gate reads ANOTHER workflow's run status, which is the `actions:
    // read` scope, not `contents:`. A job-level permissions block REPLACES
    // the workflow default rather than extending it, so dropping this line
    // 403s the poll and every publish strands on the fail-closed arm.
    const job = releaseJob();
    const permsStart = job.indexOf('    permissions:');
    expect(permsStart).toBeGreaterThan(-1);
    const perms = job.slice(permsStart, job.indexOf('    steps:'));
    expect(perms).toContain('contents: write');
    expect(perms).toContain('actions: read');
  });

  it('the gate polls the API rather than pretending needs: can cross files', () => {
    // Regression guard on the premise: release-latest must keep exactly one
    // `needs:` (the gradle build). Adding `needs: test` would be a workflow
    // that cannot exist — `test` is a job in test.yml, not in this file — and
    // Actions would fail the whole file to parse.
    const job = releaseJob();
    expect(job).toMatch(/^ {4}needs: build-android-release$/m);
    expect(job).not.toMatch(/^ {4}needs:.*test/m);
  });
});
