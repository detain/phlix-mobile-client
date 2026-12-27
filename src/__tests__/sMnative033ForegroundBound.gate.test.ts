/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative033ForegroundBound.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-033 (finding mobile-native-035): the download worker's
// foreground-conversion wait in doWork() is bound at 2 SECONDS (was 10) and
// its failure arm LOGS rather than swallowing silently. The fail-soft law
// is unchanged: whether the promotion lands, times out or throws, the
// stream proceeds — the bound only caps how long first-byte time waits.
// Kotlin has no CI-executable harness in this venue (same UNTESTED-in-CI
// disclosure the worker header carries), so, following the S-mnative-013
// precedent, the law rides as a source-shape pin battery. codeLines()
// strips comments first, so prose can never satisfy a pin.
//
// Acceptance note: the plan's "a slow system no longer delays first-byte
// ~10 s" cannot be EXECUTED here. The pins below are the shape that makes
// it true: the wait's bound is the 2L constant (no 10-second literal
// survives at a .get call site), the promotion arm is followed
// unconditionally by the runDownload return (no return inside the arm —
// a timeout falls through to the stream), and the catch arm carries a
// Log.w so the downgrade becomes visible in logcat instead of vanishing.
//
// Legs:
//   (1) The bound: FOREGROUND_PROMOTION_TIMEOUT_SECONDS = 2L exists and the
//       setForegroundAsync(...).get(...) call site uses it; no legacy
//       10-second literal remains at any .get.
//   (2) Proceed on timeout: between the promotion call and the
//       `return runDownload(` there is NO return — the arm can only fall
//       through to the stream.
//   (3) Log the failure: android.util.Log is imported and the promotion
//       catch arm contains the Log.w call (a comment-only swallow is the
//       regression class).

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
      `s-mnative-033 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

describe('PhlixDownloadWorker.kt — foreground promotion: 2 s bound, proceed, log (S-mnative-033)', () => {
  const src = () => codeLines(read('PhlixDownloadWorker.kt', WORKER));

  it('(1) the promotion wait is bound by the 2 s constant; no 10 s literal survives', () => {
    const s = src();
    expect(s).toContain('private const val FOREGROUND_PROMOTION_TIMEOUT_SECONDS = 2L');
    const promotion = s.indexOf('setForegroundAsync(buildForegroundInfo())');
    expect(promotion).toBeGreaterThan(-1);
    expect(
      s.indexOf('.get(FOREGROUND_PROMOTION_TIMEOUT_SECONDS, TimeUnit.SECONDS)', promotion),
    ).toBeGreaterThan(promotion);
    // The regression class is the old literal coming back at a .get call.
    expect(s).not.toMatch(/\.get\(\s*10\b/);
  });

  it('(2) a slow system proceeds: no return can fire between promotion and runDownload', () => {
    const s = src();
    const promotion = s.indexOf('setForegroundAsync(buildForegroundInfo())');
    const stream = s.indexOf('return runDownload(', promotion);
    expect(promotion).toBeGreaterThan(-1);
    expect(stream).toBeGreaterThan(promotion);
    // The whole promotion arm (try body, catch body, closing braces) sits
    // in this slice; a `return` anywhere in it would strand the stream —
    // exactly the ~10 s first-byte delay this step closes, or worse.
    const arm = s.slice(promotion, stream);
    expect(arm).not.toMatch(/\breturn\b/);
  });

  it('(3) the conversion failure is logged, not swallowed', () => {
    const s = src();
    expect(s).toContain('import android.util.Log');
    const promotion = s.indexOf('setForegroundAsync(buildForegroundInfo())');
    const arm = s.slice(promotion, s.indexOf('return runDownload(', promotion));
    const catchAt = arm.indexOf('} catch (e: Throwable) {');
    expect(catchAt).toBeGreaterThan(-1);
    // The catch body (comments already stripped) must carry the log call —
    // a comment-only arm was the old swallow.
    expect(arm.slice(catchAt)).toContain('Log.w(TAG,');
  });
});
