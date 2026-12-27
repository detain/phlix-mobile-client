/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/iosDownloaderLaws.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-native-09 round-1 MAJOR (verdict reviews/exec/issues/S-native-09-r1.md):
// the S-native-09 landing delivered the three downloader laws but minted no
// CI teeth — no jest suite reads PhlixDownloader.swift, there is no Swift
// test target, and the JS suites mock the native module, so deleting the
// final kProgress emit, stripping an addOperation hop, or zeroing the
// watermark constant would all pass a fully-green CI. This is the same class
// ruled MAJOR for S-native-05-r1 and S-native-02-r1, and it gets the same
// recorded cure: a source-shape pin battery in the fail-loud slice-helper
// idiom of sNative02Grammar.gate.test.ts (Swift is un-runnable in this
// venue). codeLines() strips comments first, so prose can never satisfy a
// pin. It pins:
//   (1) session-queue machinery — the serial OperationQueue exists (named,
//       maxConcurrentOperationCount = 1) and the URLSession is built with
//       `delegateQueue: sessionQueue`, which is what makes every delegate
//       callback and every cancel(byProducingResumeData:) completion handler
//       land on it by Foundation contract (phlix-mobile-native-005);
//   (2) export hops — all four exported dictionary-touching methods
//       (startDownload / pauseDownload / resumeDownload / cancelDownload)
//       run their bodies inside `sessionQueue.addOperation`, while
//       deleteFile provably touches none of the five dictionaries and is
//       pinned to stay on the module queue;
//   (3) watermark law (phlix-mobile-native-017) — the 512KiB constant exists
//       and the didWriteData emit lives INSIDE the delta-gated arm, with the
//       lastProgressBytes map write also inside it (gate order: lookup →
//       seed → guard → write → emit);
//   (4) final-emit law — inside didFinishDownloadingTo (comment-stripped)
//       the unconditional absolute-byte kProgress (countOfBytesReceived)
//       sits after the successful move, before cleanup(), before kComplete,
//       and nowhere under a progressThrottleBytes conditional;
//   (5) single-suppression-point law — the pause closure drops
//       identifierToTaskId[task.taskIdentifier] before emitting kPaused
//       (so the delegate lookup is the sole suppression point and the
//       per-pause reverse-map leak dies), didCompleteWithError contains NO
//       delegate-side drop, and the whole file carries exactly two
//       task.taskIdentifier-keyed drops, both sessionQueue-side;
//   (6) r1 INFO-1 law — the move-failure catch tears the bookkeeping down
//       via cleanup() before its kError return (pre-existing per-failure
//       dictionary leak: parent emitted kError and returned with all five
//       maps still holding the task).
//
// Measured figures: with only THIS file added at the parent of the
// S-native-09 landing (8bc85aad), legs (1)-(6) measured RED 6/6. At the
// r1-fixed tip the battery is GREEN 6/6. Mutation self-proofs (each run in
// the landing clone, file restored after): stripping the `sessionQueue.
// addOperation` hop from cancelDownload reddens exactly (2); zeroing
// `progressThrottleBytes` reddens exactly (3); deleting the final kProgress
// emit block reddens exactly (4); moving the identifier drop out of the
// pause closure into didCompleteWithError reddens exactly (5); removing the
// catch-arm cleanup() call reddens exactly (6).
//
// S-native-10b rotation addendum: legs (3) and (5) pinned the raw reverse-map
// lookup literals in didWriteData / didCompleteWithError. The step rotates
// both lookups to the ledger-anchored `resolveTaskId(for:)` so post-death
// failure callbacks resolve their taskId (phlix-mobile-native-006: no more
// stranded JS 'downloading' rows). The suppression law each pin evidences is
// unchanged — one unresolvable-return per arm, zero nil-drops inside either
// arm, the resolver only ever backfills the reverse map; the file-wide drop
// statistic (2) below is byte-untouched. All other legs pin unchanged shapes.
//
// S-mnative-005 rotation addendum: the terminal frames (kComplete/kError)
// moved from bare `emit(` to `emitTerminal(` — the durable lane that queues
// every settle frame until JS acks it (finding mobile-native-005: a terminal
// frame dropped in the no-listener window stranded the row 'downloading'
// forever). The ORDER laws these pins evidence are unchanged — settle →
// persist → terminal frame, cleanup before the frame, one suppression point
// per arm — only the call name rotated. kProgress/kPaused stay bare `emit(`
// (advisory frames, superseded by the next frame); those pins are untouched.

import { readFileSync } from 'fs';
import * as path from 'path';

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
      `s-native-09 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
    );
  }
}

/** Body slice between two anchors; throws (fail-loud) if anchors absent. */
function slice(src: string, from: string, to: string, _label: string): string {
  const start = src.indexOf(from);
  expect(start).toBeGreaterThan(-1); // anchor (the construct must exist)
  const end = src.indexOf(to, start + from.length);
  expect(end).toBeGreaterThan(start); // terminator anchor
  return src.slice(start, end);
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

describe('PhlixDownloader.swift — serialized task-state confinement (S-native-09 legs 1-2)', () => {
  const src = () => read('PhlixDownloader.swift', SWIFT);

  it('(1) the downloader owns a serial named session queue and hands it to URLSession as the delegate queue', () => {
    const q = codeLines(
      slice(src(), 'private let sessionQueue: OperationQueue', 'private lazy var session', 'sessionQueue'),
    );
    expect(q).toContain('let queue = OperationQueue()');
    expect(q).toContain('queue.name = "com.phlix.mobile.downloader.session"');
    expect(q).toContain('queue.maxConcurrentOperationCount = 1');
    const s = codeLines(
      slice(src(), 'private lazy var session: URLSession', 'override static func requiresMainQueueSetup', 'session'),
    );
    // The delegate-queue injection is the load-bearing half of the law: it
    // is what puts didWriteData / didFinishDownloadingTo /
    // didCompleteWithError and every cancel(byProducingResumeData:) handler
    // on the same serial queue the exported methods hop onto.
    expect(s).toContain('delegateQueue: sessionQueue');
    expect(s).not.toContain('delegateQueue: nil');
  });

  it('(2) every exported dictionary-touching method hops its body onto sessionQueue; deleteFile stays off them', () => {
    for (const [name, from, to] of [
      ['startDownload', 'func startDownload(', 'private func startDownloadOnQueue'],
      ['pauseDownload', 'func pauseDownload(', '@objc(resumeDownload'],
      ['resumeDownload', 'func resumeDownload(', '@objc(cancelDownload'],
      ['cancelDownload', 'func cancelDownload(', '@objc(deleteFile'],
    ]) {
      const body = codeLines(slice(src(), from, to, name));
      expect(body).toContain('sessionQueue.addOperation');
    }
    // deleteFile touches none of the five dictionaries, so its module-queue
    // stay is deliberate — and stays true (the file-wide confinement proof
    // the header claims); any future dictionary use there must hop first.
    const del = codeLines(
      slice(src(), 'func deleteFile(', '// MARK: - URLSessionDownloadDelegate', 'deleteFile'),
    );
    expect(del).not.toContain('sessionQueue.addOperation');
    expect(del).not.toMatch(/\b(tasks|destinations|resumeData|identifierToTaskId|lastProgressBytes)\[/);
  });
});

describe('PhlixDownloader.swift — progress throttle + final emit + pause teardown (S-native-09 legs 3-6)', () => {
  const src = () => read('PhlixDownloader.swift', SWIFT);

  it('(3) didWriteData emits only through the 512KiB watermark gate, with the map write inside the gated arm', () => {
    expect(src()).toContain('progressThrottleBytes: Int64 = 512 * 1024');
    const body = codeLines(
      delegateMethod(src(), 'didWriteData bytesWritten: Int64', 'didFinishDownloadingTo location: URL'),
    );
    // S-native-10b rotation (dated): the lookup moved from the raw reverse-map
    // guard to the ledger-anchored resolveTaskId(for:) so a download that
    // FAILS after a process death resolves its taskId and emits kError instead
    // of stranding the JS 'downloading' row (phlix-mobile-native-006). The law
    // is unchanged: this single lookup is still the arm's only suppression
    // point — unresolvable returns with zero drops — and resolveTaskId only
    // ever WRITES the reverse map (backfill), never nil-drops it.
    const lookup = body.indexOf('guard let taskId = resolveTaskId(for: downloadTask) else { return }');
    const seed = body.indexOf('let watermark = lastProgressBytes[taskId] ?? 0');
    const gate = body.search(/totalBytesWritten - watermark >= PhlixDownloader\.progressThrottleBytes else \{ return \}/);
    const write = body.indexOf('lastProgressBytes[taskId] = totalBytesWritten');
    const emitIdx = body.indexOf('emit(PhlixDownloader.kProgress');
    expect(lookup).toBeGreaterThan(-1);
    // lookup -> seed -> gate -> (inside the arm) write -> emit. A write or
    // emit above the gate would re-open the byte-scale bridge flood this law
    // closes (phlix-mobile-native-017).
    expect(seed).toBeGreaterThan(lookup);
    expect(gate).toBeGreaterThan(seed);
    expect(write).toBeGreaterThan(gate);
    expect(emitIdx).toBeGreaterThan(gate);
  });

  it('(4) didFinishDownloadingTo emits the unconditional absolute-byte final kProgress before cleanup/kComplete', () => {
    const body = codeLines(
      delegateMethod(src(), 'didFinishDownloadingTo location: URL', 'func urlSession'),
    );
    const pIdx = body.indexOf('emit(PhlixDownloader.kProgress');
    const cIdx = body.indexOf('emitTerminal(PhlixDownloader.kComplete');
    expect(pIdx).toBeGreaterThan(-1); // parent had NO completion kProgress
    expect(cIdx).toBeGreaterThan(pIdx);
    // Unconditional: nothing on this path may hide behind the throttle.
    expect(body).not.toContain('progressThrottleBytes');
    // Carries absolute received bytes, read before cleanup tears the maps
    // down, and only after the file actually moved into place.
    expect(body.slice(0, pIdx)).toContain('countOfBytesReceived');
    expect(body.slice(0, pIdx).indexOf('moveItem')).toBeGreaterThan(-1);
    // API law learned from CI (Build iOS 47094324841): URLSessionDownloadTask
    // exposes countOfBytesExpectedToReceive — 'countOfBytesExpectedToWrite' is
    // NOT a task property on Apple platforms (only a didWriteData delegate
    // argument). Pin the real API and forbid the phantom property by name so
    // the r0 compile break can never silently return.
    expect(body.slice(0, pIdx)).toContain('countOfBytesExpectedToReceive');
    expect(body).not.toMatch(/\.countOfBytesExpectedToWrite\b/);
    // S-mnative-005 rotation (dated): the success-arm cleanup now carries
    // `keepDestination: true` — the destinations anchor survives kComplete
    // until acknowledgeTerminal prunes it (finding mobile-native-005: the
    // completion used to prune the ledger BEFORE the frame, so a dropped
    // frame meant a relaunch re-downloaded from zero). The ORDER law this
    // pin evidences is unchanged — cleanup after the final kProgress,
    // before kComplete — so the anchor now matches the call prefix.
    const cleanupIdx = body.indexOf(
      'cleanup(taskId: taskId, identifier: downloadTask.taskIdentifier',
      pIdx,
    );
    expect(cleanupIdx).toBeGreaterThan(pIdx);
    expect(cleanupIdx).toBeLessThan(cIdx);
  });

  it('(5) the pause closure drops the reverse-map entry (single suppression point); the delegate arm never does', () => {
    const pause = codeLines(
      slice(src(), 'task.cancel(byProducingResumeData', '@objc(resumeDownload', 'pause closure'),
    );
    // Foundation delivers this handler on the delegate queue before the
    // matching didCompleteWithError, so the drop here is race-free and makes
    // the delegate lookup the ONLY live suppression point for pauses (the
    // pre-fix shape leaked the reverse-map entry on every pause).
    const dropIdx = pause.search(/self\.identifierToTaskId\[task\.taskIdentifier\] = nil/);
    expect(dropIdx).toBeGreaterThan(-1);
    expect(pause).toMatch(/self\.lastProgressBytes\[taskId\] = nil/);
    expect(dropIdx).toBeLessThan(pause.indexOf('emit(PhlixDownloader.kPaused'));
    const done = codeLines(
      delegateMethod(src(), 'didCompleteWithError error: Error?', 'private func cleanup'),
    );
    // The lookup IS the suppression point; no drop may live in this arm
    // (a second suppression point is the double-drop regression class).
    // S-native-10b rotation (dated): didCompleteWithError now resolves through
    // the same ledger-anchored resolveTaskId(for:) and early-exits the
    // nil-error SUCCESS before resolving (didFinish owns success teardown, so a
    // late success callback can no longer re-pollute the maps post-cleanup).
    // Law intact: one unresolvable-return suppression point, zero drops in the
    // arm (the cleanup() call below is the sole teardown, as ever).
    expect(done).toContain('guard let error = error else { return }');
    expect(done).toContain('guard let taskId = resolveTaskId(for: task) else { return }');
    expect(done).not.toMatch(/identifierToTaskId\[[^\]]+\] = nil/);
    expect(done).toContain('cleanup(taskId: taskId, identifier: task.taskIdentifier)');
    // File-wide statistic: exactly two task.taskIdentifier-keyed drops —
    // the pause closure and the cancel method — both sessionQueue-side.
    const drops = codeLines(src()).match(/identifierToTaskId\[task\.taskIdentifier\] = nil/g) ?? [];
    expect(drops.length).toBe(2);
  });

  it('(6) the move-failure catch tears bookkeeping down before its kError return (r1 INFO-1)', () => {
    const body = codeLines(
      delegateMethod(src(), 'didFinishDownloadingTo location: URL', 'func urlSession'),
    );
    const cs = body.indexOf('} catch {');
    expect(cs).toBeGreaterThan(-1);
    const arm = body.slice(cs, body.indexOf('return', cs));
    expect(arm).toContain('emitTerminal(PhlixDownloader.kError');
    const cl = arm.indexOf('cleanup(taskId: taskId, identifier: downloadTask.taskIdentifier)');
    expect(cl).toBeGreaterThan(-1);
    expect(cl).toBeLessThan(arm.indexOf('emitTerminal(PhlixDownloader.kError'));
  });
});
