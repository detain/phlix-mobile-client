/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative024WorkerNotification.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-024 (finding mobile-native-026), Android half: the download
// worker's foreground notification used to carry the fixed literal title
// "Downloading" with the bare filename as its text — a shade full of
// concurrent downloads could not be told apart and the frame never moved.
// The cure: the notification NAMES its file (the localPath tail) and shows
// an honest percent, seeded from the persisted resume offset + total hint
// for the initial ForegroundInfo and re-presented from the live byte count
// on every throttled progress frame.
//
// Kotlin has no CI-executable harness in this venue (same UNTESTED-in-CI
// disclosure the worker header carries), so, following the S-mnative-013 /
// S-mnative-033 precedent, the law rides as a source-shape pin battery.
// codeLines() strips whole-line comments first, so prose can never satisfy
// a pin.
//
// Legs:
//   (1) The title is the file name, not the literal — setContentTitle reads
//       the localPath tail; setContentText is the progress prose. No
//       setContentTitle("Downloading") survives (the old fixed literal).
//   (2) One shape, shared: the ForegroundInfo build delegates to the same
//       buildNotification the in-flight updates call, so the promotion, the
//       SystemForegroundService restore and every live update say the same
//       thing. The stable NOTIFICATION_ID is re-adopted (the FGS contract).
//   (3) The percent is honest: total <= 0 yields the numberless "Downloading"
//       (no fake 0%), and a known total is clamped to 0..100 so a stale
//       resume hint can never print 137%.
//   (4) The live update rides the DUAL-WATERMARK arm only — the same
//       byte-AND-time gate that paces the bridge (S-mnative-013 law), never
//       an ungated per-chunk notify.
//   (5) Fail-soft: the update sits in its own try/catch(Throwable) with a
//       Log.w, so a refused notification can never abort the durable
//       download.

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
      `s-mnative-024 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

describe('PhlixDownloadWorker.kt — download notification names its item (S-mnative-024)', () => {
  const src = () => codeLines(read('PhlixDownloadWorker.kt', WORKER));

  it('(1) the title is the file name, not the fixed literal', () => {
    const s = src();
    // The old shape: a literal title with the bare filename demoted to text.
    expect(s).not.toContain('.setContentTitle("Downloading")');
    // The cure: title = the localPath tail, text = the progress prose.
    expect(s).toContain(
      '.setContentTitle(localPath.substringAfterLast(File.separatorChar))',
    );
    expect(s).toContain('.setContentText(downloadProgressText(written, totalBytes))');
  });

  it('(2) one notification shape shared by promotion, restore and updates', () => {
    const s = src();
    // Both ForegroundInfo callers (the in-worker promotion and the platform
    // getForegroundInfo override) reach the notification through
    // buildForegroundInfo -> buildNotification, and the throttled live
    // update calls buildNotification directly. One builder, three arms.
    const buildFn = s.indexOf('private fun buildNotification(');
    expect(buildFn).toBeGreaterThan(-1);
    const fgInfo = s.indexOf('private fun buildForegroundInfo()');
    expect(fgInfo).toBeGreaterThan(-1);
    expect(s.slice(fgInfo, fgInfo + 400)).toContain('buildNotification(');
    // The override still shares the ONE ForegroundInfo builder (S-native-13
    // fix1 MAJOR-1 law, untouched by this step).
    const overrideAt = s.indexOf('override fun getForegroundInfo(): ForegroundInfo');
    expect(overrideAt).toBeGreaterThan(-1);
    expect(s.slice(overrideAt, overrideAt + 120)).toContain('buildForegroundInfo()');
    // The live update re-adopts the stable NOTIFICATION_ID the FGS owns.
    const update = s.indexOf('private fun updateProgressNotification(');
    expect(update).toBeGreaterThan(-1);
    expect(s.slice(update, update + 400)).toContain('notify(NOTIFICATION_ID, buildNotification(');
  });

  it('(3) the percent is honest — unknown total is numberless, known total is clamped', () => {
    const s = src();
    const fn = s.indexOf('private fun downloadProgressText(');
    expect(fn).toBeGreaterThan(-1);
    const body = s.slice(fn, fn + 400);
    // No fake number when the total was genuinely unknown.
    expect(body).toContain('if (totalBytes <= 0L)');
    expect(body).toContain('return "Downloading"');
    // A known total is a percent, clamped so a resume offset that exceeds a
    // stale hint can never print above 100%.
    expect(body).toContain('((written * 100L) / totalBytes).coerceIn(0L, 100L)');
    expect(body).toContain('"Downloading $percent%"');
  });

  it('(4) the live update rides the dual-watermark arm only (S-mnative-013 law)', () => {
    const s = src();
    const byteGate = s.indexOf('written - lastEmitted >= PROGRESS_THROTTLE_BYTES &&');
    const timeGate = s.indexOf('nowMs - lastEmitAtMs >= PROGRESS_THROTTLE_MS');
    const update = s.indexOf('updateProgressNotification(written, totalBytes)');
    expect(byteGate).toBeGreaterThan(-1);
    expect(timeGate).toBeGreaterThan(byteGate);
    // The notify call sits INSIDE the gated arm — after both watermark tests
    // and after the bridge emit it shares the throttle with.
    expect(update).toBeGreaterThan(timeGate);
    // The arm's body is bounded by the loop's closing brace; an ungated
    // second call site (per-chunk notify) is the regression class.
    const callSites = (s.match(/updateProgressNotification\(written, totalBytes\)/g) ?? []).length;
    expect(callSites).toBe(1);
  });

  it('(5) the update is fail-soft — a refused notification never aborts the stream', () => {
    const s = src();
    const update = s.indexOf('private fun updateProgressNotification(');
    expect(update).toBeGreaterThan(-1);
    const body = s.slice(update, s.indexOf('\n    }', update));
    expect(body).toContain('try {');
    expect(body).toMatch(/catch \(e: Throwable\)/);
    expect(body).toContain('Log.w(');
  });
});
