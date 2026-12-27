/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative006ResumeLedger.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-006 (finding mobile-native-006): iOS resumeData is no longer
// process-memory only. The pause mint mirrors the token map to a JSON file
// beside the destinations ledger (JSONEncoder serializes Data as base64),
// session adoption merges it back through a COLD-URL audit — scheme gate,
// intact provenance, and a still-contained destinations anchor, the same
// gates a fresh URL faces before a task is ever created — and every consume
// (start audit, direct resume, cancel) prunes the disk mirror so a spent
// token can never be replayed. A row whose token is missing or refused is
// forced to a plain from-zero restart (JS's paused→queued→startDownload
// path streams the FRESH URL at offset 0): the merge never kErrors and
// never prunes an anchor. Kotlin/Swift have no CI-executable harness in this
// venue (the disclosure every native header carries), so — following the
// S-mnative-005/007 precedent — the law rides as a source-shape pin battery.
// codeLines() strips comments first, so prose can never satisfy a pin.
//
// Legs:
//   (1) the token is Codable and the ledger is its own base64-encodable
//       JSON file beside (never inside) the destinations ledger, written
//       atomically and excluded from backup.
//   (2) pause persists the token BEFORE the kPaused echo — JS is only told
//       the row is resumable once the token can actually survive.
//   (3) adoption merges the resume ledger AFTER the destinations ledger (the
//       anchor leg needs it) and BEFORE the session materializes (the boot
//       pump's startDownload must already see the audited token).
//   (4) the adopt-time audit is a cold-URL audit: gap-only merge, isHTTP
//       leg, provenance leg, anchor+containment leg — and the merge body
//       never emits a terminal frame nor prunes a destination.
//   (5) every consume site mirrors the map drop to disk: start audit, direct
//       resume arm, cancel.

import { readFileSync } from 'fs';
import * as path from 'path';

const SWIFT = path.join(__dirname, '..', '..', 'ios', 'LocalPods', 'PhlixPlayer', 'PhlixDownloader.swift');

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-mnative-006 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

describe('PhlixDownloader.swift — persisted resume-token ledger (S-mnative-006 legs 1-5)', () => {
  const src = () => codeLines(read('PhlixDownloader.swift', SWIFT));

  it('(1) the token is Codable and its ledger is a base64-encodable JSON file beside the destinations ledger, atomic + no-backup', () => {
    const s = src();
    // Codable conformance is what makes the map JSON-encodable; Data fields
    // ride JSONEncoder's base64 contract, so resumeData on disk IS base64.
    expect(s).toContain('struct ResumeToken: Codable');
    expect(s).toContain('JSONEncoder().encode(resumeTokens)');
    expect(s).toContain('JSONDecoder().decode([String: ResumeToken].self, from: data)');
    // Its own file, beside (never inside) the destinations ledger — the two
    // prune laws stay independent (S-mnative-005 terminals precedent), and
    // the destinations file keeps its pinned [String: String] shape.
    const ledger = slice(s, 'private func resumeLedgerURL()', 'private func persistResumeTokens()', 'resumeLedgerURL');
    expect(ledger).toContain('downloader-resume.json');
    expect(s).toContain('downloader-destinations.json');
    expect(ledger).toContain('.applicationSupportDirectory');
    expect(ledger).toContain('appendingPathComponent("PhlixPlayer", isDirectory: true)');
    const persist = slice(s, 'private func persistResumeTokens()', 'private func mergePersistedResumeTokens()', 'persistResumeTokens');
    expect(persist).toContain('options: .atomic');
    expect(persist).toContain('resourceValues.isExcludedFromBackupKey = true');
  });

  it('(2) pause persists the minted token BEFORE the kPaused echo — no resumeable row is announced without a durable token', () => {
    const pause = slice(src(), '@objc(pauseDownload:)', '@objc(resumeDownload:)', 'pauseDownload');
    const mint = pause.indexOf('resumeTokens[taskId] = ResumeToken(');
    const mirror = pause.indexOf('self.persistResumeTokens()', mint);
    const echo = pause.indexOf('emit(PhlixDownloader.kPaused', mint);
    expect(mint).toBeGreaterThan(-1);
    expect(mirror).toBeGreaterThan(mint);
    expect(echo).toBeGreaterThan(mirror);
  });

  it('(3) adoption merges the resume ledger after the destinations ledger and before the session materializes', () => {
    const adopt = slice(src(), 'func ensureBackgroundSessionAdopted()', 'private func rebuildTaskMaps()', 'adoption');
    const destMerge = adopt.indexOf('self.mergePersistedDestinations()');
    const resumeMerge = adopt.indexOf('self.mergePersistedResumeTokens()');
    const materialize = adopt.indexOf('_ = self.session');
    expect(destMerge).toBeGreaterThan(-1);
    expect(resumeMerge).toBeGreaterThan(destMerge);
    expect(materialize).toBeGreaterThan(resumeMerge);
  });

  it('(4) the adopt-time audit is a cold-URL audit: gap-only, scheme, provenance, anchor+containment — and it never errors or prunes a row', () => {
    const merge = slice(src(), 'private func mergePersistedResumeTokens()', 'private func cleanup(taskId:', 'mergePersistedResumeTokens');
    // Gap-only law: live map entries always win.
    expect(merge).toContain('where resumeTokens[taskId] == nil');
    // Leg 1: the S-mnative-003 scheme gate, applied to a token off disk.
    expect(merge).toContain('guard token.isHTTP else { continue }');
    // Leg 2: intact provenance — no path or nonsense capture can never pass
    // the start-time consistency audit anyway.
    expect(merge).toContain('guard !token.urlPath.isEmpty, token.capturedBytes >= 0 else { continue }');
    // Leg 3: the destinations anchor must still exist AND stay contained —
    // the same containment a fresh localPath faces at the bridge.
    expect(merge).toContain('guard let dest = destinations[taskId], containedDestination(dest) != nil else { continue }');
    expect(merge).toContain('resumeTokens[taskId] = token');
    // The refusal shape: a rejected token is DROPPED, silently — the row
    // itself is never kError-ed and its ledger anchor is never pruned here
    // (that is what forces it to a from-zero restart, not a dead row).
    expect(merge).not.toContain('emitTerminal');
    expect(merge).not.toContain('kError');
    expect(merge).not.toContain('destinations[taskId] = nil');
    expect(merge).not.toContain('persistDestinations');
  });

  it('(5) every consume site mirrors the map drop — a spent token never survives to a later relaunch', () => {
    const s = src();
    // Start audit: consume → mirror → audit, and the audit-mismatch/no-token
    // arms still stream the FRESH URL from zero (no kError, no prune).
    const start = slice(s, 'private func startDownloadOnQueue(', '@objc(pauseDownload:)', 'startDownloadOnQueue');
    const consume = start.indexOf('resumeTokens[taskId] = nil');
    const mirror = start.indexOf('persistResumeTokens()', consume);
    const audit = start.indexOf('token.urlPath == parsed.path');
    expect(consume).toBeGreaterThan(-1);
    expect(mirror).toBeGreaterThan(consume);
    expect(audit).toBeGreaterThan(mirror);
    expect(start).toContain('downloadTask(withResumeData: token.data)');
    expect((start.match(/downloadTask\(with: parsed\)/g) ?? []).length).toBeGreaterThanOrEqual(2);
    // Direct resume arm: consume → mirror → isHTTP refuse.
    const resume = slice(s, '@objc(resumeDownload:)', '@objc(cancelDownload:)', 'resumeDownload');
    const rConsume = resume.indexOf('self.resumeTokens[taskId] = nil');
    const rMirror = resume.indexOf('self.persistResumeTokens()', rConsume);
    const rRefuse = resume.indexOf('guard token.isHTTP else {');
    expect(rConsume).toBeGreaterThan(-1);
    expect(rMirror).toBeGreaterThan(rConsume);
    expect(rRefuse).toBeGreaterThan(rMirror);
    // Cancel prunes BOTH ledgers — a cancelled row leaves no token and no
    // anchor behind for any future relaunch to resurrect.
    const cancel = slice(s, '@objc(cancelDownload:)', '@objc(deleteFile:', 'cancelDownload');
    expect(cancel).toContain('self.persistDestinations()');
    expect(cancel).toContain('self.persistResumeTokens()');
  });
});
