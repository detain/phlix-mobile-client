/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative002DownloadRetry.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-002 (finding mobile-native-002), Android half: every download
// fault used to be terminal — a dropped connection, a read timeout or a 502
// from a restarting server killed the row outright, and only a human re-tap
// brought it back. The cure: the transient family (IOException — OkHttp's
// shape for every connect break, read timeout and mid-stream cut — and HTTP
// 5xx) arms Result.retry() on an EXPONENTIAL backoff, bounded by a
// runAttemptCount ceiling that falls back to the old terminal behavior once
// the budget is spent. The verdict family stays terminal and un-retried:
// HTTP 4xx, containment and scheme refusals, the foreign-range fail-closed,
// byte-count validation, publish failure. Cancel/pause keep their silent
// exits — a user flag can never arm a retry.
//
// Kotlin has no CI-executable harness in this venue (same UNTESTED-in-CI
// disclosure the worker header carries), so, following the S-mnative-013 /
// S-mnative-024 / S-mnative-033 precedent, the law rides as a source-shape
// pin battery. codeLines() strips whole-line comments first, so prose can
// never satisfy a pin.
//
// Legs:
//   (1) The work spec carries an EXPONENTIAL backoff from the 10s seed
//       constant, set through the REAL WorkRequest.Builder overload
//       setBackoffCriteria(BackoffPolicy, Long, TimeUnit) — there is no
//       androidx.work.BackoffCriteria class in work-runtime 2.12.0, and the
//       phantom single-argument shape cannot compile. This is the pacing
//       for every Result.retry() below, on the ONE shared builder all
//       enqueue paths use.
//   (2) The 5xx classification: a 5xx with retry headroom returns
//       Result.retry() BEFORE the terminal finishError/failure pair, which
//       stays in place for 4xx and for 5xx past the ceiling.
//   (3) The IOException classification: the catch arm retries only for
//       IOException through the same gate; the terminal finishError guard
//       still follows for everything else.
//   (4) The ceiling transition: the single gate is
//       runAttemptCount < MAX_ATTEMPTS - 1 (5 drives total) AND the
//       identity law (ownsSlot) AND the user-intent law (no cancel/pause).
//       Past the ceiling both transient arms fall through to the terminal
//       behavior unchanged — the retry calls sit strictly before them.
//   (5) The verdict family stays terminal: containment refusal, scheme
//       refusal, foreign-range fail-closed and the rename failure keep
//       their finishError/emitError + Result.failure() shape, and the
//       whole file carries exactly the two retry call sites.
//   (6) The retry drive actually resumes: the write offset seeds from the
//       on-disk .part length on EVERY drive, not from the enqueue-time
//       resumeOffset — a Result.retry() re-drive reuses the SAME persisted
//       input data, so gating on that value alone would restart every
//       retry at byte 0 and truncate the partial bytes the catch-arm
//       comment promises to resume.

import { readFileSync } from 'fs';
import * as path from 'path';

const WORKER = path.join(
  __dirname,
  '..',
  '..',
  'android',
  'app',
  'src',
  'main',
  'java',
  'com',
  'phlixmobile',
  'download',
  'PhlixDownloadWorker.kt',
);

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-mnative-002 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
    );
  }
}

/** Strip whole-line comments so prose never satisfies a code-shape pin. */
function codeLines(body: string): string {
  return body
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//') && !l.trimStart().startsWith('*'))
    .join('\n');
}

describe('PhlixDownloadWorker.kt — bounded retry with backoff for transient faults (S-mnative-002)', () => {
  const src = () => codeLines(read('PhlixDownloadWorker.kt', WORKER));

  it('(1) the shared work spec carries an EXPONENTIAL backoff from the 10s seed', () => {
    const s = src();
    const builder = s.indexOf('fun buildRequest(');
    expect(builder).toBeGreaterThan(-1);
    const spec = s.slice(builder, s.indexOf('\n    }', builder));
    // One builder — the facade's every enqueue path rides this pacing.
    const criteriaCalls = (s.match(/\.setBackoffCriteria\(/g) ?? []).length;
    expect(criteriaCalls).toBe(1);
    // The REAL overload, three arguments: setBackoffCriteria(BackoffPolicy,
    // long, TimeUnit). A bare toContain('BackoffCriteria(') is satisfied by
    // this very call's own name, which is how the r1 review caught the pin
    // passing on a phantom androidx.work.BackoffCriteria class that does not
    // exist in work-runtime 2.12.0. Pin the full argument shape instead, and
    // forbid the phantom import outright.
    expect(spec).toMatch(
      /\.setBackoffCriteria\(\s*BackoffPolicy\.EXPONENTIAL,\s*BACKOFF_MIN_MILLIS,\s*TimeUnit\.MILLISECONDS,\s*\)/,
    );
    expect(s).not.toContain('import androidx.work.BackoffCriteria');
    expect(s).toContain('private const val BACKOFF_MIN_MILLIS = 10_000L');
    // The floor the seed sits on is WorkManager's real one:
    // WorkRequest.MIN_BACKOFF_MILLIS = 10_000, so the comment must not
    // cite a 5s floor.
    expect(s).not.toMatch(/enforces a 5s floor/i);
  });

  it('(2) HTTP 5xx arms retry before the terminal pair; 4xx stays terminal', () => {
    const s = src();
    const notOk = s.indexOf('if (!response.isSuccessful)');
    expect(notOk).toBeGreaterThan(-1);
    const arm = s.slice(notOk, notOk + 700);
    // The transient classification is the 5xx band, gated by the ONE
    // retry-eligibility helper, and it returns retry()...
    expect(arm).toContain('if (response.code in 500..599 && canRetryTransient(taskId, control))');
    expect(arm).toContain('return Result.retry()');
    const retryAt = arm.indexOf('return Result.retry()');
    // ...BEFORE the terminal finishError/failure pair, which is still
    // there — 4xx (and 5xx past the ceiling) lands on it unchanged.
    const terminalAt = arm.indexOf('PhlixDownloadRegistry.finishError(taskId, control, "HTTP');
    expect(terminalAt).toBeGreaterThan(retryAt);
    expect(arm.slice(terminalAt)).toContain('return Result.failure()');
    // No EVENT_ERROR may fire on the retry path: finishError sits only in
    // the terminal tail of this arm.
    expect(arm.slice(0, terminalAt)).not.toContain('finishError');
  });

  it('(3) IOException arms retry through the same gate; the terminal guard follows', () => {
    const s = src();
    // The runDownload body catch — lastIndexOf because doWork's
    // foreground-promotion catch shares the same shape and is not the
    // download escape the phlix-mobile-native-004 law speaks of.
    const catchAt = s.lastIndexOf('} catch (e: Throwable) {');
    expect(catchAt).toBeGreaterThan(-1);
    const arm = s.slice(catchAt, catchAt + 900);
    // The transient family is exactly IOException (OkHttp's connect/
    // timeout/mid-stream-cut shape), gated by the same helper.
    expect(arm).toContain('if (e is IOException && canRetryTransient(taskId, control))');
    expect(arm).toContain('return Result.retry()');
    const retryAt = arm.indexOf('return Result.retry()');
    // The phlix-mobile-native-004 terminal guard still follows for every
    // non-transient escape (and for IOException past the ceiling).
    const terminalAt = arm.indexOf('if (PhlixDownloadRegistry.ownsSlot(taskId, control) && !control.cancelled && !control.paused)');
    expect(terminalAt).toBeGreaterThan(retryAt);
    expect(arm.slice(terminalAt)).toContain('return Result.failure()');
  });

  it('(4) the ceiling gate: attempt budget AND identity AND user intent', () => {
    const s = src();
    const gate = s.indexOf('private fun canRetryTransient(');
    expect(gate).toBeGreaterThan(-1);
    const body = s.slice(gate, s.indexOf('\n    private fun', gate));
    // runAttemptCount is 0 on the first drive: ceiling of MAX_ATTEMPTS
    // total drives, so retry is armed while runAttemptCount < 4.
    expect(s).toContain('private const val MAX_ATTEMPTS = 5');
    expect(body).toContain('runAttemptCount < MAX_ATTEMPTS - 1');
    // Identity law: a superseded generation never re-drives the row.
    expect(body).toContain('PhlixDownloadRegistry.ownsSlot(taskId, control)');
    // User-intent law: a cancel or a pause is a stop, not a hiccup.
    expect(body).toContain('!control.cancelled');
    expect(body).toContain('!control.paused');
    // The ceiling transition is fall-through, not a third behavior: both
    // transient arms route exclusively through this helper, and the
    // terminal code lives AFTER each retry check (legs 2 and 3 pin the
    // order; this pins that nothing else gates the arms).
    const gateCalls = (s.match(/canRetryTransient\(taskId, control\)/g) ?? []).length;
    expect(gateCalls).toBe(2);
  });

  it('(5) the verdict family stays terminal — refusal, fail-closed, publish', () => {
    const s = src();
    // Containment refusal: emitError + failure, no control ever built,
    // so no retry is even representable on this path.
    const containment = s.indexOf('if (dest == null)');
    expect(containment).toBeGreaterThan(-1);
    const containmentArm = s.slice(containment, containment + 400);
    expect(containmentArm).toContain('PhlixDownloadRegistry.emitError(');
    expect(containmentArm).toContain('return Result.failure()');
    expect(containmentArm).not.toContain('Result.retry()');
    // Scheme refusal: same shape.
    const scheme = s.indexOf('if (httpUrl == null)');
    expect(scheme).toBeGreaterThan(-1);
    const schemeArm = s.slice(scheme, scheme + 300);
    expect(schemeArm).toContain('return Result.failure()');
    expect(schemeArm).not.toContain('Result.retry()');
    // Foreign-range fail-closed stays terminal.
    const foreign = s.indexOf('"Server returned a content range we did not ask for"');
    expect(foreign).toBeGreaterThan(-1);
    expect(s.slice(foreign, foreign + 250)).toContain('return Result.failure()');
    // Publish failure stays terminal.
    const publish = s.indexOf('if (!part.renameTo(dest))');
    expect(publish).toBeGreaterThan(-1);
    expect(s.slice(publish, publish + 300)).toContain('return Result.failure()');
    // Exactly the two transient arms in the whole file — no verdict path
    // may grow a retry.
    const retrySites = (s.match(/return Result\.retry\(\)/g) ?? []).length;
    expect(retrySites).toBe(2);
  });

  it('(6) the re-drive resumes from the .part length, not the enqueue-time offset', () => {
    const s = src();
    // The write offset is seeded from the on-disk .part alone. The r1
    // review caught the prior form — `if (resumeOffset > 0 &&
    // part.exists()) part.length() else 0L` — which made every retry of a
    // fresh download restart at 0 and truncate the partial bytes, because
    // a re-drive reuses the SAME persisted inputData.
    expect(s).toContain('var offset = if (part.exists()) part.length() else 0L');
    expect(s).not.toMatch(/var offset = if \(resumeOffset/);
    // resumeOffset keeps its honest job (the Control's byte seed) but is
    // no longer a resume authority inside the download body.
    expect(s).toContain('downloadedBytes = resumeOffset');
    // The 206/Content-Range check stays the authority that validates the
    // seeded length before any byte is trusted.
    expect(s).toContain('contentRangeStartsAt(contentRange, offset)');
  });
});
