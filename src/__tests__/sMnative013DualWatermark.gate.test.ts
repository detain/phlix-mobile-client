/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative013DualWatermark.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-013 (finding phlix-mobile-native-013): the download progress
// throttle is a DUAL watermark on both platforms — a PROGRESS frame crosses
// the bridge only when >=512KiB AND >=250ms have passed since the last
// emit, with the forced final frame at settle staying unconditional. The
// native lanes have no CI-executable harness in this venue (Swift/Kotlin
// cannot run here — same UNTESTED-in-CI disclosure both target files carry
// in their headers), so, following the S-native-09 r1 recorded cure, the
// law rides as a source-shape pin battery in the fail-loud slice-helper
// idiom of iosDownloaderLaws.gate.test.ts. codeLines() strips comments
// first, so prose can never satisfy a pin.
//
// Acceptance note: the plan's "simulated 20 MB/s stream test caps the rate
// near 4 events/s per task" cannot be EXECUTED in this venue. The pins
// below are the shape that makes that rate true: the byte leg alone admits
// ~38 frames/s at 20MB/s (20,971,520 B/s ÷ 524,288 B), and the AND-ed
// 250ms leg caps it at 1000/250 = 4/s. The open-leg seeds (Android `0L`,
// iOS `?? 0`) keep the FIRST frame of every segment byte-gated only, so a
// throttle window can never strand the leading progress.
//
// Legs:
//   (1) Android — PROGRESS_THROTTLE_MS = 250L exists, the loop emit arm is
//       gated by the CONJUNCTION of the byte AND time tests, both
//       watermark writes sit inside the arm ahead of the emit, and the
//       clock is SystemClock.elapsedRealtime (monotonic), never wall-clock.
//   (2) Android — the settle EVENT_PROGRESS is unconditional: exactly two
//       EVENT_PROGRESS sites in the worker, the second after the atomic
//       publish, with no throttle constant between rename and emit.
//   (3) iOS — progressThrottleMs = 250 exists and didWriteData is ordered
//       byte-seed → byte-gate → clock → time-gate → byte-write →
//       stamp-write → emit, measured on systemUptime, never Date().
//   (4) iOS — the time watermark shares the byte watermark's whole life:
//       identical nil-reset census (6 sites) and the same sessionQueue
//       confinement (deleteFile touches neither).
//   (5) iOS — the settle kProgress stays unconditional: neither throttle
//       constant appears inside didFinishDownloadingTo.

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

const SWIFT = path.join(
  __dirname,
  '..',
  '..',
  'ios',
  'LocalPods',
  'PhlixPlayer',
  'PhlixDownloader.swift',
);

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-mnative-013 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

/** Full delegate-method slice: from the `func urlSession` header owning
 *  `marker` up to the anchor `endAnchor` that follows it. */
function delegateMethod(src: string, marker: string, endAnchor: string): string {
  const at = src.indexOf(marker);
  expect(at).toBeGreaterThan(-1);
  const from = src.lastIndexOf('func urlSession', at);
  expect(from).toBeGreaterThan(-1);
  const ea = src.indexOf(endAnchor, from + marker.length);
  expect(ea).toBeGreaterThan(from);
  return src.slice(from, ea);
}

describe('PhlixDownloadWorker.kt — dual-watermark progress throttle (S-mnative-013)', () => {
  const src = () => codeLines(read('PhlixDownloadWorker.kt', WORKER));

  it('(1) the loop emit arm is gated on bytes AND elapsed time, on the monotonic clock', () => {
    const s = src();
    expect(s).toContain('private const val PROGRESS_THROTTLE_MS = 250L');
    expect(s).toContain('import android.os.SystemClock');
    const stampSeed = s.indexOf('var lastEmitAtMs = 0L');
    const clock = s.indexOf('val nowMs = SystemClock.elapsedRealtime()');
    const byteGate = s.indexOf('written - lastEmitted >= PROGRESS_THROTTLE_BYTES &&');
    const timeGate = s.indexOf('nowMs - lastEmitAtMs >= PROGRESS_THROTTLE_MS');
    const bytesWrite = s.indexOf('lastEmitted = written', clock);
    const stampWrite = s.indexOf('lastEmitAtMs = nowMs', clock);
    const emitIdx = s.indexOf('PhlixDownloadRegistry.emit(', clock);
    // Fresh-segment open leg: seed 0, so the first frame rides the byte
    // leg alone (matches iOS's `?? 0` seed law).
    expect(stampSeed).toBeGreaterThan(-1);
    expect(clock).toBeGreaterThan(stampSeed);
    // CONJUNCTION, not either/or: the byte test's `&&` and the time test
    // must both gate the one arm that writes the watermarks and emits.
    expect(byteGate).toBeGreaterThan(-1);
    expect(timeGate).toBeGreaterThan(byteGate);
    expect(bytesWrite).toBeGreaterThan(timeGate);
    expect(stampWrite).toBeGreaterThan(bytesWrite);
    expect(emitIdx).toBeGreaterThan(stampWrite);
    // Wall-clock is forbidden for the throttle: a device-time change
    // could freeze the lane (jump forward) or flood it (jump back).
    expect(s).not.toContain('System.currentTimeMillis');
  });

  it('(2) the settle EVENT_PROGRESS stays unconditional after the atomic publish', () => {
    const s = src();
    const sites: number[] = [];
    const re = /PhlixDownloadRegistry\.EVENT_PROGRESS/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s)) !== null) sites.push(m.index);
    // Exactly two: the throttled frame in the loop + the forced final
    // frame at settle. A third gated site, or the settle frame slipping
    // behind either watermark, is the regression class.
    expect(sites.length).toBe(2);
    const rename = s.indexOf('part.renameTo(dest)');
    expect(rename).toBeGreaterThan(-1);
    expect(sites[1]).toBeGreaterThan(rename);
    const between = s.slice(rename, sites[1]);
    expect(between).not.toContain('PROGRESS_THROTTLE');
  });
});

describe('PhlixDownloader.swift — dual-watermark didWriteData (S-mnative-013)', () => {
  const src = () => codeLines(read('PhlixDownloader.swift', SWIFT));

  it('(3) didWriteData gates the emit on the byte leg AND the time leg, on the monotonic clock', () => {
    const s = src();
    expect(s).toContain('progressThrottleMs: Int64 = 250');
    const body = delegateMethod(
      s,
      'didWriteData bytesWritten: Int64',
      'didFinishDownloadingTo location: URL',
    );
    const byteSeed = body.indexOf('let watermark = lastProgressBytes[taskId] ?? 0');
    const byteGate = body.indexOf(
      'guard totalBytesWritten - watermark >= PhlixDownloader.progressThrottleBytes else { return }',
    );
    const clock = body.indexOf(
      'let nowMs = Int64(ProcessInfo.processInfo.systemUptime * 1000)',
    );
    const timeGate = body.indexOf(
      'guard nowMs - (lastProgressAtMs[taskId] ?? 0) >= PhlixDownloader.progressThrottleMs else { return }',
    );
    const bytesWrite = body.indexOf('lastProgressBytes[taskId] = totalBytesWritten');
    const stampWrite = body.indexOf('lastProgressAtMs[taskId] = nowMs');
    const emitIdx = body.indexOf('emit(PhlixDownloader.kProgress');
    // Order: byte seed → byte gate → clock → time gate → (inside the
    // surviving arm) byte write → stamp write → emit. A time leg above
    // the byte gate, or a watermark write above its own gate, re-opens
    // the byte-scale bridge flood this law closes.
    expect(byteSeed).toBeGreaterThan(-1);
    expect(byteGate).toBeGreaterThan(byteSeed);
    expect(clock).toBeGreaterThan(byteGate);
    expect(timeGate).toBeGreaterThan(clock);
    expect(bytesWrite).toBeGreaterThan(timeGate);
    expect(stampWrite).toBeGreaterThan(bytesWrite);
    expect(emitIdx).toBeGreaterThan(stampWrite);
    // The time seed is the open-leg `?? 0` (first frame of a segment is
    // byte-gated only), and the clock is monotonic — never wall-clock.
    expect(body).toContain('lastProgressAtMs[taskId] ?? 0');
    expect(body).not.toContain('Date()');
    expect(body).not.toContain('timeIntervalSince');
  });

  it('(4) the time watermark shares the byte watermark lifecycle exactly (6 reset sites; sessionQueue-owned)', () => {
    const s = src();
    const byteResets = (s.match(/lastProgressBytes\[taskId\] = nil/g) ?? []).length;
    const timeResets = (s.match(/lastProgressAtMs\[taskId\] = nil/g) ?? []).length;
    // rebuildTaskMaps, startDownloadOnQueue, pause teardown,
    // resumeDownload, cancelDownload, cleanup — the full byte-watermark
    // census. A time stamp surviving its segment would open the NEXT
    // segment's first frame behind a stale 250ms window.
    expect(byteResets).toBe(6);
    expect(timeResets).toBe(byteResets);
    // deleteFile is the one module-queue method; it must stay off BOTH
    // watermark dictionaries (the S-native-09 confinement law, extended
    // to the new map).
    const raw = read('PhlixDownloader.swift', SWIFT);
    const del = codeLines(
      raw.slice(raw.indexOf('func deleteFile('), raw.indexOf('func urlSession')),
    );
    expect(del).not.toMatch(/lastProgress(AtMs|Bytes)\[/);
  });

  it('(5) the settle kProgress stays unconditional — neither throttle leg appears in didFinishDownloadingTo', () => {
    const body = delegateMethod(
      src(),
      'didFinishDownloadingTo location: URL',
      'func urlSession',
    );
    expect(body).not.toContain('progressThrottleBytes');
    expect(body).not.toContain('progressThrottleMs');
    expect(body).toContain('emit(PhlixDownloader.kProgress');
  });
});
