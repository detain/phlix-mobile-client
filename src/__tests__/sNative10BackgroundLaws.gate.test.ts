/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sNative10BackgroundLaws.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-native-10 (finding phlix-mobile-native-006/-007/-008/-034, iOS
// PhlixDownloader.swift + AppDelegate.swift): the files are UNTESTED-in-CI —
// no device/simulator build runs here and the JS suites mock the native
// module — so every law below is pinned by SOURCE SHAPE in the fail-loud
// slice-helper idiom of sNative14WebAuthnLaws.gate.test.ts. codeLines()
// strips comments first, so prose can never satisfy a pin. It pins:
//   (1) relaunch handoff exists — AppDelegate implements
//       application(_:handleEventsForBackgroundURLSession:completionHandler:)
//       and reaches the pod through the ObjC runtime (the default Podfile
//       builds PhlixPlayer as a STATIC library: no Swift module exists to
//       import), with the immediate-flush fallback when class or selector is
//       absent, so iOS is released rather than left hanging;
//   (2) cross-file contract — the exact selector STRING AppDelegate looks up
//       is byte-equal to the pod's @objc(...) export annotation, and the
//       runtime class name matches the pod's @objc(PhlixDownloader), and the
//       session identifier the pod compares the relaunch identifier against
//       is the SAME constant the background configuration is built with;
//   (3) handler lifecycle — the relaunch completionHandler is RETAINED under
//       the handoff lock (the finding's core: it was dropped), flushed
//       exactly once via removeValue + invocation from
//       urlSessionDidFinishEvents, adoption deferred until the bridge module
//       exists (init replays it), and adoption MERGES the destinations ledger
//       before materializing the session (serial-queue ordering puts every
//       re-adopted delegate callback behind the merge);
//   (4) relaunch resolution — didFinishDownloadingTo resolves an unknown
//       taskIdentifier through the stamped task.taskDescription (Foundation
//       persists it across relaunches) with map backfill and ledger merge, so
//       a finished file is never silently dropped again; the ledger is
//       persisted on registration, refusal cleanup and cancel, and merge only
//       ever fills GAPS (live map wins);
//   (5) complete honesty (phlix-mobile-native-008) — the move onto the final
//       path happens ONLY after the 2xx HTTPURLResponse status gate AND the
//       non-empty / announced-exact-size sanity gate, both pinned to occur
//       BEFORE moveItem; and the completed file gets
//       isExcludedFromBackupKey set AFTER the move (phlix-mobile-native-034:
//       resource values live on the file, and gigabytes of re-downloadable
//       media must not ride into iCloud);
//   (6) resume honesty (phlix-mobile-native-007) — the resume token is audited
//       against the FRESH supplied URL (same path — signed query legitimately
//       rotates — and offset claim not exceeding the bytes truly captured at
//       pause), mismatch discards the token and re-streams the supplied URL
//       (never the stale embedded request); the byProducingResumeData-nil arm
//       emits kError and NOT kPaused (the old lie chain into the store's
//       resumeOffset), kPaused only ever fires after a token was actually
//       stored, and the old "ignore resumeOffset" TODO shape is gone.
//   (7) S-native-10b relaunch map rebuild — adoption re-publishes IN-FLIGHT
//       tasks via session.getAllTasks (state running/suspended, stamped
//       taskDescription, ledger-anchored, hopped back onto the serial
//       sessionQueue) so pause/cancel/progress work in the relaunched
//       process; didWriteData and didCompleteWithError share ONE resolver
//       (resolveTaskId) whose taskDescription fallback only trusts tasks the
//       destinations ledger still anchors — settled/cancelled late callbacks
//       stay silent; didCompleteWithError early-exits the nil-error success
//       BEFORE resolving so post-success cleanup is never re-polluted (this
//       is the stranded-'downloading'-row half of phlix-mobile-native-006);
//       and the failed-pause (nil resume data) arm settles destination +
//       ledger before emitting its honest kError, so Foundation's follow-up
//       cancel echo cannot double-emit over it.
//   (8) S-native-10c Info.plist background-transfer declaration — the
//       UIBackgroundModes audio+fetch presence and documented-value law
//       live in iosInfoPlist.gate.test.ts (the plist-key file); relaunch
//       itself is daemon-driven, so the entry is the plan's declared-mode
//       mandate, not the mechanism, and no invented transfer value may
//       ever appear in the array.
//
// Measured figures: battery alone 17/17 GREEN (jest --runInBand); full suite
// at the S-native-10c lane: 185 suites / 2656 pass + 8 fail + 1 skip (four
// foreign red families only: textScalePolicy, mediaCardMemoSurvival,
// keyboardAndSkeleton, sequencedLoaders — known-red roster), npx tsc --noEmit
// exit 0. The (8) plist leg itself runs in iosInfoPlist.gate.test.ts (8/8
// GREEN with it); mutation trials on Info.plist: deleting the fetch string
// reddens ONLY the presence pin [1 failed]; replacing it with the invented
// background-downloads value reddens presence AND documented-value pins
// [2 failed] — both non-vacuous, file restored md5-verified.
// Mutation self-proofs (each run in the shared tree against this battery,
// file restored md5-verified after): deleting the AppDelegate handoff
// (signature + selector lookup) reddens (1)+(2) [2 failed]; re-inserting the
// pause-nil kPaused lie reddens both pause tests [2 failed]; moving
// isExcludedFromBackupKey above moveItem reddens (5) [1 failed]; stripping
// the didFinish '?? downloadTask.taskDescription' relaunch fallback reddens
// (4) [1 failed]. r1 addition: neutering the size-gate source at line 622
// (`let expected = -1`, which disables the gate entirely) reddens (5a)
// [1 failed] — conviction measured in the r1 replay clone; the reviewer's
// r1 verdict proved the shape-only pin survived that mutation, so the pin
// now names the source property verbatim. S-native-10b era: stripping the
// rebuildTaskMaps() call reddens (7a) [1 failed]; deleting the resolver's
// ledger-anchor guard reddens (7b) [1 failed]; reverting didWriteData to
// the map-only lookup reddens (7c) [1 failed] — each with zero collateral.

import { readFileSync } from 'fs';
import * as path from 'path';

const DOWNLOADER = path.join(
  __dirname,
  '..',
  '..',
  'ios',
  'LocalPods',
  'PhlixPlayer',
  'PhlixDownloader.swift',
);

const APPDELEGATE = path.join(
  __dirname,
  '..',
  '..',
  'ios',
  'PhlixMobile',
  'AppDelegate.swift',
);

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-native-10 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

/** Tail slice from one anchor to end-of-file; fail-loud on missing anchor. */
function tail(src: string, from: string): string {
  const start = src.indexOf(from);
  expect(start).toBeGreaterThan(-1);
  return src.slice(start);
}

/** Strip whole-line comments so prose never satisfies a code-shape pin. */
function codeLines(body: string): string {
  return body
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//') && !l.trimStart().startsWith('*'))
    .join('\n');
}

describe('AppDelegate.swift — background relaunch handoff (S-native-10 legs 1-2)', () => {
  const app = () => codeLines(read('AppDelegate.swift', APPDELEGATE));

  it('(1) implements handleEventsForBackgroundURLSession and reaches the pod through the ObjC runtime with an immediate-flush fallback', () => {
    const code = app();
    expect(code).toContain('handleEventsForBackgroundURLSession identifier: String');
    expect(code).toContain('completionHandler: @escaping () -> Void');
    // The static-lib Podfile blocks `import`, so the link is runtime lookup.
    expect(code).toContain('NSClassFromString("PhlixDownloader")');
    expect(code).toContain('class_getClassMethod(');
    expect(code).toContain('unsafeBitCast(method_getImplementation(');
    // Fail-loud fallback: no class / no selector → release iOS immediately.
    expect(code).toMatch(
      /NSClassFromString\("PhlixDownloader"\)[\s\S]*?else\s*\{\s*completionHandler\(\)\s*return\s*\}/,
    );
  });

  it('(2) the selector string is byte-equal to the pod export annotation, the class name matches its @objc exposure, and the identifier constant is single-sourced', () => {
    const code = app();
    const extracted = code.match(/NSSelectorFromString\("([^"]+)"\)/);
    expect(extracted).not.toBeNull();
    expect(extracted![1]).toBe('handleBackgroundSessionEventsForIdentifier:completionHandler:');

    const down = codeLines(read('PhlixDownloader.swift', DOWNLOADER));
    expect(down).toContain('@objc(' + extracted![1] + ')');
    expect(down).toContain('@objc(PhlixDownloader)');
    // One identifier constant for BOTH the background configuration and the
    // relaunch comparison — a drift here silently kills re-adoption.
    expect(down).toContain('static let sessionIdentifier = "com.phlix.mobile.downloader"');
    expect(down).toContain('withIdentifier: PhlixDownloader.sessionIdentifier');
    const handle = slice(down, 'static func handleBackgroundSessionEvents(', 'private static func adoptOrDefer()', 'handleBackgroundSessionEvents');
    expect(handle).toContain('guard identifier == sessionIdentifier');
  });
});

describe('PhlixDownloader.swift — retained handler, adoption, flush (S-native-10 leg 3)', () => {
  const down = () => codeLines(read('PhlixDownloader.swift', DOWNLOADER));

  it('(3a) the relaunch completionHandler is retained under the handoff lock, and an unknown identifier flushes before any retention', () => {
    const handle = slice(down(), 'static func handleBackgroundSessionEvents(', 'private static func adoptOrDefer()', 'handleBackgroundSessionEvents');
    // Unknown session: flush FIRST (a session we never built never delivers).
    const flushIdx = handle.indexOf('completionHandler()');
    const retainIdx = handle.indexOf('backgroundCompletionHandlers[identifier] = completionHandler');
    expect(flushIdx).toBeGreaterThan(-1);
    expect(retainIdx).toBeGreaterThan(flushIdx);
    // Retention is bracketed by the handoff lock, and adoption is requested
    // after the retain — never the other way around.
    expect(handle).toContain('handlerLock.lock()');
    expect(handle).toContain('handlerLock.unlock()');
    expect(handle.indexOf('backgroundCompletionHandlers[identifier] =')).toBeLessThan(
      handle.indexOf('adoptOrDefer'),
    );
  });

  it('(3b) urlSessionDidFinishEvents flushes the retained handler exactly once (removeValue + invocation)', () => {
    const flush = slice(
      down(),
      'func urlSessionDidFinishEvents(forBackgroundURLSession',
      'private func documentsRootRaw()',
      'urlSessionDidFinishEvents',
    );
    expect(flush).toContain('.removeValue(forKey: identifier)');
    expect(flush).toContain('DispatchQueue.main.async');
    expect(flush).toMatch(/handler\?\(\)/);
  });

  it('(3c) init publishes the instance and replays the deferred adoption; defer keeps the retained handler waiting for the module', () => {
    const code = down();
    const initBody = slice(code, 'override init() {', 'func ensureBackgroundSessionAdopted()', 'init');
    expect(initBody).toContain('PhlixDownloader.instance = self');
    expect(initBody).toContain('pendingAdoption');
    expect(initBody).toMatch(/adoption\?\(\)/);
    const defer = slice(code, 'private static func adoptOrDefer()', 'override init() {', 'adoptOrDefer');
    expect(defer).toContain('pendingAdoption = PhlixDownloader.adoptOrDefer');
  });

  it('(3d) adoption merges the destinations ledger BEFORE materializing the lazy session (re-adoption rebuild)', () => {
    const adoption = slice(
      down(),
      'func ensureBackgroundSessionAdopted()',
      'func urlSessionDidFinishEvents(forBackgroundURLSession',
      'ensureBackgroundSessionAdopted',
    );
    expect(adoption).toContain('sessionQueue.addOperation');
    const merge = adoption.indexOf('mergePersistedDestinations()');
    expect(merge).toBeGreaterThan(-1);
    expect(adoption.indexOf('_ = self.session')).toBeGreaterThan(merge);
  });
});

describe('PhlixDownloader.swift — relaunch resolution + ledger (S-native-10 leg 4)', () => {
  const down = () => codeLines(read('PhlixDownloader.swift', DOWNLOADER));

  it('(4a) didFinish resolves an unknown taskIdentifier via the stamped taskDescription (no silent file drop) with backfill + ledger merge', () => {
    const code = down();
    const finish = slice(code, 'didFinishDownloadingTo location: URL', 'didCompleteWithError error: Error?', 'didFinishDownloadingTo');
    expect(finish).toContain('identifierToTaskId[downloadTask.taskIdentifier] ?? downloadTask.taskDescription');
    expect(finish).toContain('identifierToTaskId[downloadTask.taskIdentifier] = taskId'); // backfill
    // The merge happens before the destination lookup that would otherwise
    // refuse an unknown taskId.
    const merge = finish.indexOf('mergePersistedDestinations()');
    expect(merge).toBeGreaterThan(-1);
    expect(finish.indexOf('guard let dest = destinations[taskId]')).toBeGreaterThan(merge);
    // taskDescription is stamped on EVERY created task (start + resume arms).
    const start = slice(code, 'private func startDownloadOnQueue(', '@objc(pauseDownload:)', 'startDownloadOnQueue');
    expect(start).toContain('task.taskDescription = taskId');
    const resume = slice(code, '@objc(resumeDownload:)', '@objc(cancelDownload:)', 'resumeDownload');
    expect(resume).toContain('task.taskDescription = taskId');
  });

  it('(4b) the ledger is a gap-only merge of [String: String] persisted on register, refusal cleanup and cancel; live map wins', () => {
    const code = down();
    expect(code).toContain('JSONEncoder().encode(destinations)');
    expect(code).toContain('JSONDecoder().decode([String: String].self, from: data)');
    expect(code).toContain('downloader-destinations.json');
    expect(code).toContain('where destinations[taskId] == nil'); // gap-only law
    // Registration persists, and the Invalid-URL rollback rolls it back.
    const start = slice(code, 'private func startDownloadOnQueue(', '@objc(pauseDownload:)', 'startDownloadOnQueue');
    expect(start.indexOf('destinations[taskId] = localPath')).toBeLessThan(start.indexOf('persistDestinations()'));
    expect(start).toContain('destinations[taskId] = nil');
    // The cancel arm must not leave a dead ledger entry to resurrect.
    const cancel = slice(code, '@objc(cancelDownload:)', '@objc(deleteFile:', 'cancelDownload');
    expect(cancel).toContain('self.persistDestinations()');
    // Settled tasks drop from BOTH map and ledger.
    expect(tail(code, 'private func cleanup(')).toContain('persistDestinations()');
  });
});

describe('PhlixDownloader.swift — honest completion + backup exclusion (S-native-10 legs 5)', () => {
  const down = () => codeLines(read('PhlixDownloader.swift', DOWNLOADER));

  it('(5a) the move onto the final path requires a 2xx HTTP status AND a size-sane body, both gated BEFORE moveItem', () => {
    const code = down();
    const finish = slice(code, 'didFinishDownloadingTo location: URL', 'didCompleteWithError error: Error?', 'didFinishDownloadingTo');
    expect(finish).toContain('(downloadTask.response as? HTTPURLResponse)?.statusCode');
    expect(finish).toContain('(200...299).contains(status)');
    expect(finish).toContain('attributesOfItem(atPath: location.path)');
    expect(finish).toContain('guard size > 0, expected == 0 || size == expected');
    // The SOURCE of `expected` is part of the law: a stale JS hint, a
    // hardcoded constant, or a wrong property silently kills the size gate
    // and revives the completion-lie class this leg exists to prevent.
    // countOfBytesExpectedToReceive is the real Foundation task property
    // (the S-native-09 crown correction swapped out the nonexistent
    // ...ExpectedToWrite name) and tracks the full lifetime size across
    // resume stitches, so the equality check above only means anything
    // while it stays sourced here.
    expect(finish).toContain('let expected = max(0, downloadTask.countOfBytesExpectedToReceive)');
    // Ordering is the whole law: gate first, move second.
    const statusGate = finish.indexOf('(200...299).contains(status)');
    const sizeGate = finish.indexOf('guard size > 0');
    const move = finish.indexOf('moveItem');
    expect(statusGate).toBeGreaterThan(-1);
    expect(sizeGate).toBeGreaterThan(-1);
    expect(move).toBeGreaterThan(sizeGate);
    expect(sizeGate).toBeGreaterThan(statusGate);
    // Rejections emit kError with the status carried.
    expect(finish).toContain('Download rejected: HTTP \\(status ?? -1)');
  });

  it('(5b) isExcludedFromBackupKey is set AFTER the move (on the final file), for both the download and the ledger', () => {
    const code = down();
    const finish = slice(code, 'didFinishDownloadingTo location: URL', 'didCompleteWithError error: Error?', 'didFinishDownloadingTo');
    const move = finish.indexOf('moveItem');
    const exclude = finish.indexOf('resourceValues.isExcludedFromBackupKey = true');
    expect(exclude).toBeGreaterThan(move);
    expect(finish).toContain('setResourceValues(resourceValues)');
    // The ledger file carries the same backup law (it lives in the backup-
    // eligible Application Support tree).
    const persist = slice(code, 'private func persistDestinations()', 'private func mergePersistedDestinations()', 'persistDestinations');
    expect(persist).toContain('resourceValues.isExcludedFromBackupKey = true');
  });
});

describe('PhlixDownloader.swift — resume token honesty (S-native-10 leg 6)', () => {
  const down = () => codeLines(read('PhlixDownloader.swift', DOWNLOADER));

  it('(6a) the token is honored ONLY for the same URL path with an offset the pause truly captured; any mismatch re-streams the FRESH supplied URL', () => {
    const code = down();
    const start = slice(code, 'private func startDownloadOnQueue(', '@objc(pauseDownload:)', 'startDownloadOnQueue');
    expect(start).toContain('token.urlPath == parsed.path');
    expect(start).toContain('resumeOffset.int64Value <= token.capturedBytes');
    expect(start).toContain('downloadTask(withResumeData: token.data)');
    // Mismatch AND no-token arms both stream the freshly supplied URL —
    // re-embedding the stale signed request is the condemned shape.
    expect((start.match(/downloadTask\(with: parsed\)/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(code).not.toContain('withResumeData: data'); // the old blind replay
    // The consumed token never survives its audit.
    expect(start.indexOf('resumeTokens[taskId] = nil')).toBeLessThan(start.indexOf('token.urlPath == parsed.path'));
  });

  it('(6b) pause captures the token provenance (path + captured bytes) BEFORE cancelling, and kPaused only fires after a token was actually stored', () => {
    const code = down();
    const pause = slice(code, '@objc(pauseDownload:)', '@objc(resumeDownload:)', 'pauseDownload');
    expect(pause).toContain('task.originalRequest?.url?.path');
    expect(pause).toContain('let capturedBytes = task.countOfBytesReceived');
    expect(pause.indexOf('let capturedBytes')).toBeLessThan(pause.indexOf('cancel(byProducingResumeData:'));
    const store = pause.indexOf('resumeTokens[taskId] = ResumeToken(');
    const paused = pause.indexOf('emit(PhlixDownloader.kPaused');
    expect(store).toBeGreaterThan(-1);
    expect(paused).toBeGreaterThan(store);
  });

  it('(6c) the nil-resume-data pause arm is NOT a pause: kPaused suppressed, kError emitted instead (the lie chain is dead)', () => {
    const code = down();
    const pause = slice(code, '@objc(pauseDownload:)', '@objc(resumeDownload:)', 'pauseDownload');
    const nilArm = slice(pause, 'guard let data = data else {', 'resumeTokens[taskId] = ResumeToken(', 'nil-data arm');
    expect(nilArm).toContain('emitTerminal(PhlixDownloader.kError');
    expect(nilArm).not.toContain('PhlixDownloader.kPaused');
    expect(nilArm).toContain('teardown()');
  });

  it('(7d) S-native-10b: the failed-pause arm SETTLES destination + ledger — the trailing cancel echo can no longer double-emit kError over the honest message', () => {
    const code = down();
    const pause = slice(code, '@objc(pauseDownload:)', '@objc(resumeDownload:)', 'pauseDownload');
    const nilArm = slice(pause, 'guard let data = data else {', 'resumeTokens[taskId] = ResumeToken(', 'nil-data arm');
    const armCode = codeLines(nilArm);
    expect(armCode).toContain('teardown()');
    expect(armCode).toContain('self.destinations[taskId] = nil');
    expect(armCode).toContain('persistDestinations()');
    // Settle BEFORE the honest kError: Foundation's follow-up
    // NSURLErrorCancelled callback must already find no ledger anchor.
    expect(armCode.indexOf('persistDestinations()')).toBeLessThan(armCode.indexOf('emitTerminal(PhlixDownloader.kError'));
  });
});

describe('PhlixDownloader.swift — relaunch map rebuild + ledger-anchored resolution (S-native-10b)', () => {
  const down = () => read('PhlixDownloader.swift', DOWNLOADER);

  it('(7a) adoption re-publishes IN-FLIGHT tasks after the session materializes: state-gated, taskDescription-stamped, ledger-anchored, serial-queue-hopped', () => {
    const code = down();
    const adoption = slice(code, 'func ensureBackgroundSessionAdopted()', 'private func rebuildTaskMaps()', 'adoption');
    const merge = adoption.indexOf('mergePersistedDestinations()');
    expect(merge).toBeGreaterThan(-1);
    const materialize = adoption.indexOf('_ = self.session');
    expect(materialize).toBeGreaterThan(merge);
    expect(adoption.indexOf('rebuildTaskMaps()')).toBeGreaterThan(materialize);
    const rebuild = codeLines(slice(code, 'private func rebuildTaskMaps()', 'private func resolveTaskId(for task', 'rebuildTaskMaps'));
    expect(rebuild).toContain('session.getAllTasks');
    // getAllTasks' completion runs OFF the delegate queue — every map touch
    // must hop back onto the serial sessionQueue (phlix-mobile-005 law).
    expect(rebuild).toContain('self.sessionQueue.addOperation');
    expect(rebuild).toContain('task.state == .running || task.state == .suspended');
    expect(rebuild).toContain('task.taskDescription');
    // ledger anchor: a task cancelled before the death is NOT resurrected
    expect(rebuild).toContain('self.destinations[taskId] != nil');
    expect(rebuild).toContain('self.tasks[taskId] = downloadTask');
    expect(rebuild).toContain('self.identifierToTaskId[task.taskIdentifier] = taskId');
    // fresh-adoption watermark re-anchor (017 law)
    expect(rebuild).toContain('self.lastProgressBytes[taskId] = nil');
  });

  it('(7b) the shared resolver is a taskDescription fallback anchored to the destinations ledger (settled/cancelled late callbacks stay silent)', () => {
    const code = down();
    const resolver = codeLines(
      slice(code, 'private func resolveTaskId(for task', 'func urlSessionDidFinishEvents(forBackgroundURLSession', 'resolveTaskId'),
    );
    expect(resolver).toContain('if let taskId = identifierToTaskId[task.taskIdentifier] {');
    expect(resolver).toContain('guard let described = task.taskDescription, !described.isEmpty else { return nil }');
    expect(resolver).toContain('mergePersistedDestinations()');
    // THE anti-resurrection guard: no ledger anchor → no resolution.
    expect(resolver).toContain('guard destinations[described] != nil else { return nil }');
    expect(resolver).toContain('identifierToTaskId[task.taskIdentifier] = described');
  });

  it('(7c) didWriteData + didCompleteWithError route through the resolver, and didComplete early-exits nil-success BEFORE resolving (no post-success map pollution); the stranded downloading-row relaunch half of native-006 is closed', () => {
    const code = down();
    const write = codeLines(slice(code, 'didWriteData bytesWritten: Int64', 'didFinishDownloadingTo location: URL', 'didWriteData'));
    expect(write).toContain('guard let taskId = resolveTaskId(for: downloadTask) else { return }');
    const complete = codeLines(slice(code, 'didCompleteWithError error: Error?', 'MARK: - Persisted destinations ledger', 'didCompleteWithError'));
    const earlyNil = complete.indexOf('guard let error = error else { return }');
    const resolved = complete.indexOf('resolveTaskId(for: task)');
    expect(earlyNil).toBeGreaterThan(-1);
    expect(resolved).toBeGreaterThan(earlyNil);
    // pause-echo belt + honest terminal path preserved
    expect(complete).toContain('NSURLErrorCancelled && resumeTokens[taskId] != nil');
    expect(complete).toContain('cleanup(taskId: taskId, identifier: task.taskIdentifier)');
    // S-mnative-005 rotation: the terminal frame rides emitTerminal (the
    // durable queue-until-acked lane); the arm's shape law is unchanged.
    expect(complete).toContain('emitTerminal(PhlixDownloader.kError');
    // the old map-only guards are DEAD in both converted callbacks
    expect(code).not.toContain('guard let taskId = identifierToTaskId[downloadTask.taskIdentifier] else { return }');
    expect(code).not.toContain('guard let taskId = identifierToTaskId[task.taskIdentifier] else { return }');
    // two resolver call sites: progress + terminal failure
    expect((code.match(/guard let taskId = resolveTaskId\(for:/g) || []).length).toBe(2);
  });
});
