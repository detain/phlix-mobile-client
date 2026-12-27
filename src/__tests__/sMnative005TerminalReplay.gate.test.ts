/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative005TerminalReplay.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-005 (finding mobile-native-005): terminal download frames
// (complete/error) are queued natively until JS ACKS them, and replayed on
// listener attach — the hasListeners/listenerCount drop window used to
// strand a settled row 'downloading' forever. iOS additionally retains the
// destinations ledger across kComplete (only the ack prunes it), persists
// the un-acked frames beside the ledger, and re-adopts + replays them after
// a background relaunch. The Android worker's failed foreground promotion
// now rides an explicit EVENT_CONSTRAINT frame (RN-003 facet) instead of a
// silent swallow. Kotlin/Swift have no CI-executable harness in this venue
// (the disclosure every native header carries), so — following the
// S-mnative-013/033 precedent — the law rides as a source-shape pin
// battery. codeLines() strips comments first, so prose can never satisfy a
// pin.
//
// Legs:
//   (1) iOS terminal lane — every kComplete/kError site routes through
//       emitTerminal (zero bare emit( survivors), emitTerminal queues
//       before it delivers, the queue persists, and startObserving replays
//       the un-acked ledger on attach.
//   (2) iOS ack boundary — acknowledgeTerminal prunes pendingTerminals AND
//       the destinations anchor (the acceptance's "prune only after the
//       kComplete emit is acknowledged"), and the success arm's cleanup
//       carries keepDestination: true while every error/rejection cleanup
//       does not.
//   (3) iOS relaunch leg — adoption merges the persisted terminal ledger
//       and replays when a listener already exists; the terminal ledger is
//       its own file beside the destinations ledger.
//   (4) Android registry lane — emitTerminal queues by taskId before the
//       gated delivery, addListener replays, acknowledgeTerminal retires,
//       finishError/emitError (the two worker/facade error settle paths)
//       ride emitTerminal, and the advisory progress/paused emits stay
//       bare (the gate symmetry law is preserved for them).
//   (5) Android constraint facet — EVENT_CONSTRAINT exists, the promotion
//       catch arm emits it after the Log.w, and the frame is advisory
//       (emits through the plain gate, never the terminal queue).
//   (6) Bridge parity — acknowledgeTerminal + fileExists are exported on
//       BOTH bridges and declared in src/native/types.ts; the constraint
//       event name is declared in iOS supportedEvents (JS subscribes one
//       roster on both platforms).

import { readFileSync } from 'fs';
import * as path from 'path';

const SWIFT = path.join(__dirname, '..', '..', 'ios', 'LocalPods', 'PhlixPlayer', 'PhlixDownloader.swift');
const OBJC = path.join(__dirname, '..', '..', 'ios', 'LocalPods', 'PhlixPlayer', 'PhlixDownloader.m');
const REGISTRY = path.join(
  __dirname, '..', '..', 'android', 'app', 'src', 'main', 'java', 'com', 'phlixmobile', 'download', 'PhlixDownloadRegistry.kt',
);
const WORKER = path.join(
  __dirname, '..', '..', 'android', 'app', 'src', 'main', 'java', 'com', 'phlixmobile', 'download', 'PhlixDownloadWorker.kt',
);
const TYPES = path.join(__dirname, '..', 'native', 'types.ts');

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-mnative-005 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

/** Body slice between two anchors; fails loud if anchors absent. */
function slice(src: string, from: string, to: string, _label: string): string {
  const start = src.indexOf(from);
  expect(start).toBeGreaterThan(-1);
  const end = src.indexOf(to, start + from.length);
  expect(end).toBeGreaterThan(start);
  return src.slice(start, end);
}

describe('PhlixDownloader.swift — terminal frames queue until acked (S-mnative-005 legs 1-3)', () => {
  const src = () => codeLines(read('PhlixDownloader.swift', SWIFT));

  it('(1a) every terminal frame rides emitTerminal — no bare emit(kComplete/kError) survives', () => {
    const s = src();
    expect(s).not.toMatch(/\bemit\(PhlixDownloader\.kComplete/);
    expect(s).not.toMatch(/\bemit\(PhlixDownloader\.kError/);
    // The success frame and the delegate failure frame are the two settle
    // producers; the refusal arms ride the same lane (count >= 4 total
    // kError sites, all emitTerminal — the bare pattern above proves it).
    expect(s).toContain('emitTerminal(PhlixDownloader.kComplete, ["taskId": taskId, "localPath": dest])');
    expect(s).toContain('emitTerminal(PhlixDownloader.kError, ["taskId": taskId, "error": error.localizedDescription])');
  });

  it('(1b) emitTerminal queues (and persists) BEFORE the gated live delivery', () => {
    const s = src();
    const fn = slice(s, 'private func emitTerminal(', 'private func terminalLedgerURL()', 'emitTerminal');
    const queue = fn.indexOf('queueTerminal(name, body)');
    const deliver = fn.indexOf('emit(name, body)');
    expect(queue).toBeGreaterThan(-1);
    expect(deliver).toBeGreaterThan(queue);
    const helper = slice(s, 'private func queueTerminal(', 'private func replayPendingTerminals()', 'queueTerminal');
    expect(helper).toContain('pendingTerminals[taskId] = frame');
    expect(helper).toContain('persistPendingTerminals()');
  });

  it('(1c) the first listener attach replays the un-acked ledger', () => {
    const s = src();
    const start = slice(s, 'override func startObserving()', 'override func stopObserving()', 'startObserving');
    expect(start).toContain('hasListeners = true');
    expect(start).toContain('sessionQueue.addOperation');
    expect(start).toContain('self.replayPendingTerminals()');
    // Replay re-emits through the gated helper (a listener exists now) and
    // NEVER prunes — only the ack does.
    const replay = slice(s, 'private func replayPendingTerminals()', 'private func persistPendingTerminals()', 'replay');
    expect(replay).toContain('for (taskId, frame) in pendingTerminals');
    expect(replay).toContain('emit(event, body)');
    expect(replay).not.toContain('pendingTerminals[taskId] = nil');
    expect(replay).not.toContain('remove');
  });

  it('(2a) acknowledgeTerminal retires the frame AND prunes the destinations anchor — nothing else prunes the anchor on the success path', () => {
    const s = src();
    const ack = slice(s, 'func acknowledgeTerminal(', '@objc(fileExists', 'acknowledgeTerminal');
    expect(ack).toContain('sessionQueue.addOperation');
    const frameDrop = ack.indexOf('pendingTerminals[taskId] = nil');
    const anchorDrop = ack.indexOf('destinations[taskId] = nil');
    expect(frameDrop).toBeGreaterThan(-1);
    expect(anchorDrop).toBeGreaterThan(frameDrop);
    expect(ack).toContain('persistDestinations()');
    // The success-arm settle: final kProgress → cleanup(keepDestination: true)
    // → emitTerminal(kComplete). Slice spans from the final-progress anchor
    // to the didCompleteWithError signature (code anchors — comments are
    // stripped before slicing).
    const success = slice(s, 'let finalBytes = downloadTask.countOfBytesReceived', 'didCompleteWithError error: Error?', 'success arm');
    expect(success).toContain('cleanup(taskId: taskId, identifier: downloadTask.taskIdentifier, keepDestination: true)');
  });

  it('(2b) cleanup honors keepDestination; error/rejection arms prune as before', () => {
    const s = src();
    const cleanup = slice(s, 'private func cleanup(taskId:', 'func acknowledgeTerminal', 'cleanup');
    expect(cleanup).toContain('keepDestination: Bool = false');
    expect(cleanup).toContain('if !keepDestination {\n            destinations[taskId] = nil');
    // Every didCompleteWithError settle still prunes (no keepDestination
    // argument on the failure arm).
    const done = slice(s, 'didCompleteWithError error: Error?', 'private func ledgerURL()', 'didCompleteWithError');
    expect(done).toContain('cleanup(taskId: taskId, identifier: task.taskIdentifier)');
    expect(done).not.toContain('keepDestination: true');
    // The pending-terminal suppression belt: a follow-up error callback for
    // a task whose kComplete already queued must not overwrite it.
    const belt = done.indexOf('if pendingTerminals[taskId] != nil {');
    expect(belt).toBeGreaterThan(-1);
    expect(belt).toBeLessThan(done.indexOf('cleanup(taskId: taskId, identifier: task.taskIdentifier)'));
  });

  it('(2c) the boot-reconcile probe fileExists is contained and never rejects on absence', () => {
    const s = src();
    // fileExists is the class's last method — slice to the tail.
    const probeAt = s.indexOf('func fileExists(');
    expect(probeAt).toBeGreaterThan(-1);
    const probe = s.slice(probeAt);
    expect(probe).toContain('containedDestination(localPath)');
    expect(probe).toContain('resolve(false)');
    expect(probe).toContain('FileManager.default.fileExists(atPath: contained)');
    expect(probe).not.toContain('reject(');
  });

  it('(3) relaunch adoption merges the persisted terminal ledger and replays when observed; it is its own file', () => {
    const s = src();
    const adopt = slice(s, 'func ensureBackgroundSessionAdopted()', 'private func rebuildTaskMaps()', 'adoption');
    expect(adopt).toContain('self.mergePersistedTerminals()');
    expect(adopt).toContain('if self.hasListeners {');
    expect(adopt).toContain('self.replayPendingTerminals()');
    const ledger = slice(s, 'private func terminalLedgerURL()', 'private func queueTerminal(', 'terminalLedgerURL');
    expect(ledger).toContain('downloader-terminals.json');
    // Distinct from the destinations ledger file.
    expect(s).toContain('downloader-destinations.json');
    const merge = slice(s, 'private func mergePersistedTerminals()', 'private func cleanup(taskId:', 'merge');
    expect(merge).toContain('where pendingTerminals[taskId] == nil');
  });
});

describe('PhlixDownloadRegistry.kt — the Android replay queue (S-mnative-005 leg 4)', () => {
  const src = () => codeLines(read('PhlixDownloadRegistry.kt', REGISTRY));

  it('(4a) emitTerminal queues by taskId BEFORE the gated delivery; a keyless frame is never queued', () => {
    const s = src();
    const fn = slice(s, 'fun emitTerminal(name: String, body: WritableMap) {', 'fun acknowledgeTerminal', 'emitTerminal');
    const taskIdRead = fn.indexOf('val taskId = body.getString("taskId")');
    const queue = fn.indexOf('pendingTerminals[taskId] = PendingTerminal(name, body)');
    const deliver = fn.indexOf('emit(name, body)', queue);
    expect(taskIdRead).toBeGreaterThan(-1);
    expect(queue).toBeGreaterThan(taskIdRead);
    expect(deliver).toBeGreaterThan(queue);
    // The unqueueable guard returns through the plain emit path first.
    expect(fn.indexOf('emit(name, body)')).toBeLessThan(queue);
  });

  it('(4b) addListener replays the un-acked ledger; acknowledgeTerminal retires one', () => {
    const s = src();
    const add = slice(s, 'fun addListener() {', 'private fun replayPendingTerminals()', 'addListener');
    expect(add).toContain('listenerCount.incrementAndGet()');
    expect(add).toContain('replayPendingTerminals()');
    const replay = slice(s, 'private fun replayPendingTerminals()', 'fun emit(name: String, body: WritableMap) {', 'replay');
    expect(replay).toContain('for ((_, frame) in pendingTerminals)');
    expect(replay).toContain('emit(frame.name, frame.body)');
    const ack = slice(s, 'fun acknowledgeTerminal(taskId: String)', 'fun emitConstraint', 'ack');
    expect(ack).toContain('pendingTerminals.remove(taskId)');
  });

  it('(4c) the two settle error paths ride the durable lane; the advisory emits stay gated-bare', () => {
    const s = src();
    expect(s).toContain('emitTerminal(EVENT_ERROR, Arguments.createMap().apply {');
    // finishError + emitError: exactly the two EVENT_ERROR settle producers.
    const errorSites = s.match(/emitTerminal\(EVENT_ERROR/g) ?? [];
    expect(errorSites.length).toBe(2);
    // The plain gate still guards every live delivery (iOS hasListeners
    // symmetry, phlix-mobile-native-031 — the permanent-law pin in
    // DownloadService.test.ts reads this file too).
    expect(s).toContain('if (listenerCount.get() <= 0)');
    expect(s).toContain('fun emit(name: String, body: WritableMap)');
  });

  it('(4d) the queue is in-memory by the pendingPauses law (process death is the JS reconcile\'s domain)', () => {
    const s = src();
    expect(s).toContain('private val pendingTerminals = ConcurrentHashMap<String, PendingTerminal>()');
    // No file persistence on the Android side — the boot destination
    // reconcile (downloadStore) owns row truth after a restart.
    expect(s).not.toMatch(/FileOutputStream|openFileOutput|SharedPreferences/);
  });
});

describe('PhlixDownloadWorker.kt — the constraint facet (S-mnative-005 leg 5)', () => {
  const src = () => codeLines(read('PhlixDownloadWorker.kt', WORKER));

  it('(5a) the promotion catch emits EVENT_CONSTRAINT after the Log.w — logged AND observable', () => {
    const s = src();
    const promo = s.indexOf('setForegroundAsync(buildForegroundInfo())');
    const stream = s.indexOf('return runDownload(', promo);
    const arm = s.slice(promo, stream);
    const log = arm.indexOf('Log.w(TAG, "Foreground promotion failed; download proceeds without FGS", e)');
    const constraint = arm.indexOf('PhlixDownloadRegistry.emitConstraint(');
    expect(log).toBeGreaterThan(-1);
    expect(constraint).toBeGreaterThan(log);
    expect(arm.slice(constraint)).toContain('"foreground_promotion_failed"');
    // Fail-soft law unchanged: still no return inside the arm.
    expect(arm).not.toMatch(/\breturn\b/);
  });

  it('(5b) the success frame rides the durable lane, echoing localPath verbatim', () => {
    const s = src();
    expect(s).toContain('PhlixDownloadRegistry.emitTerminal(');
    const complete = s.indexOf('PhlixDownloadRegistry.EVENT_COMPLETE');
    expect(complete).toBeGreaterThan(-1);
    expect(s.slice(complete - 'PhlixDownloadRegistry.emitTerminal('.length, complete)).toContain('emitTerminal');
    expect(s).toContain('putString("localPath", localPath)');
    // Ordering law (DownloadService.test.ts pins): rename → CAS exit →
    // settle PROGRESS → terminal COMPLETE.
    const rename = s.indexOf('part.renameTo(dest)');
    expect(s.indexOf('PhlixDownloadRegistry.EVENT_COMPLETE')).toBeGreaterThan(rename);
  });
});

describe('bridge parity — ack + fileExists + constraint roster (S-mnative-005 leg 6)', () => {
  it('(6a) both bridges export acknowledgeTerminal and fileExists', () => {
    const objc = codeLines(read('PhlixDownloader.m', OBJC));
    expect(objc).toContain('RCT_EXTERN_METHOD(acknowledgeTerminal:(NSString *)taskId)');
    expect(objc).toContain('RCT_EXTERN_METHOD(fileExists:(NSString *)localPath');
    const swift = read('PhlixDownloader.swift', SWIFT);
    expect(swift).toContain('@objc(acknowledgeTerminal:)');
    expect(swift).toContain('@objc(fileExists:resolver:rejecter:)');
    const module = codeLines(
      read('PhlixDownloaderModule.kt', path.join(path.dirname(REGISTRY), 'PhlixDownloaderModule.kt')),
    );
    expect(module).toContain('fun acknowledgeTerminal(taskId: String)');
    expect(module).toContain('fun fileExists(localPath: String, promise: Promise)');
  });

  it('(6b) the TS interface + event roster declare the new surface', () => {
    const t = codeLines(read('types.ts', TYPES));
    expect(t).toContain('acknowledgeTerminal(taskId: string): void;');
    expect(t).toContain('fileExists(localPath: string): Promise<boolean>;');
    expect(t).toContain("constraint: 'PhlixDownloadConstraint',");
    expect(t).toContain('export interface DownloadConstraintPayload');
  });

  it('(6c) iOS declares the constraint event in supportedEvents (JS roster is one list on both platforms)', () => {
    const s = codeLines(read('PhlixDownloader.swift', SWIFT));
    const events = slice(s, 'override func supportedEvents()', 'override func startObserving()', 'supportedEvents');
    expect(events).toContain('PhlixDownloader.kConstraint');
    expect(s).toContain('private static let kConstraint = "PhlixDownloadConstraint"');
    const registry = codeLines(read('PhlixDownloadRegistry.kt', REGISTRY));
    expect(registry).toContain('internal const val EVENT_CONSTRAINT = "PhlixDownloadConstraint"');
  });
});
