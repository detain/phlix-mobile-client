/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative003SchemeGate.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-003 (finding mobile-native-003): the iOS downloader must gate the
// URL SCHEME, not just its parsability. Android refuses a non-http(s) URL on
// the caller thread BEFORE anything is scheduled (OkHttp's toHttpUrlOrNull
// double-gate, PhlixDownloaderModule.kt); iOS URL(string:) parses file://
// happily and URLSession streams it, so an exploited JS layer could read
// anywhere in the sandbox and have the body moved onto a contained documents
// path. This step adds the mirror law at all three legs named by the
// acceptance: start (scheme-gate the fresh URL before task creation), adopt
// (rebuildTaskMaps re-audits scheme + destination containment on relaunch-
// adopted tasks), and resume (the token carries the scheme that minted it and
// both consumers refuse a non-http token). Swift is un-runnable in this venue
// (no device/simulator build in CI), so, following the S-native-09/-10 and
// S-mnative-013/-033 precedent, the laws ride as a source-shape pin battery
// in the fail-loud slice-helper idiom. codeLines() strips comments first, so
// prose can never satisfy a pin.
//
// Legs:
//   (1) the single scheme source — isHTTPURL accepts EXACTLY http and https
//       (case-folded) and fail-closes on nil/unparsable/absent scheme.
//   (2) start refusal — the parse guard carries the scheme gate; a refused
//       URL rolls back the just-made destination registration (map + ledger
//       settle BEFORE the kError) and NO downloadTask is created before the
//       guard; the old bare "Invalid URL" message is dead. This is the
//       acceptance's "file:// start refused".
//   (3) start token audit — token.isHTTP is the third leg of the
//       consistency audit, so a non-http token can never re-embed its
//       stale request; the consumed-token drop still precedes the audit.
//   (4) pause provenance — the minting scheme is captured from
//       task.originalRequest?.url BEFORE cancelling and stored in the token.
//   (5) resume refusal — the direct-resume arm audits token.isHTTP BEFORE
//       honoring, and the refusal settles destination + ledger before its
//       honest kError (same law as the pause no-token arm, S-native-10b).
//   (6) adoption re-audit — rebuildTaskMaps re-checks the ORIGINAL request's
//       scheme and the stored destination's containment BEFORE republishing
//       a task into the live maps, so a persisted file:// ledger row is never
//       adopted (the acceptance's second regression case).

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
      `s-mnative-003 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

describe('PhlixDownloader.swift — http(s) scheme gate (S-mnative-003)', () => {
  const code = () => codeLines(read('PhlixDownloader.swift', SWIFT));

  it('(1) isHTTPURL is the single scheme source and accepts exactly http/https', () => {
    const h = slice(code(), 'private func isHTTPURL(', 'private func emit(', 'isHTTPURL');
    expect(h).toContain('guard let scheme = url?.scheme?.lowercased() else { return false }');
    const accepted = [...h.matchAll(/scheme == "([^"]*)"/g)].map((m) => m[1]).sort();
    expect(accepted).toEqual(['http', 'https']);
    // Fail-closed: nil URL, absent scheme and everything else share the
    // single false arm — no OR-ed third scheme may join.
    expect((h.match(/return /g) ?? []).length).toBe(2);
  });

  it('(2) startDownload refuses a non-http(s) URL before any task creation, rolling back the registration', () => {
    const start = slice(
      code(),
      'private func startDownloadOnQueue(',
      '@objc(pauseDownload:)',
      'startDownloadOnQueue',
    );
    const gate = start.indexOf('guard let parsed = URL(string: url), isHTTPURL(parsed) else {');
    expect(gate).toBeGreaterThan(-1);
    // Rollback order: map drop -> ledger persist -> kError (the orphan-
    // destination law of the pre-existing parse arm, now scheme-carrying).
    const rollback = start.indexOf('destinations[taskId] = nil', gate);
    const persist = start.indexOf('persistDestinations()', gate);
    const err = start.indexOf('Download rejected: not a valid http(s) URL', gate);
    expect(rollback).toBeGreaterThan(gate);
    expect(persist).toBeGreaterThan(rollback);
    expect(err).toBeGreaterThan(persist);
    // No task is minted above the gate — both creation spellings count.
    const firstTask = Math.min(
      start.indexOf('downloadTask(with:'),
      start.indexOf('downloadTask(withResumeData:'),
    );
    expect(firstTask).toBeGreaterThan(gate);
    // The old parse-only message is dead.
    expect(start).not.toMatch(/"error": "Invalid URL"/);
  });

  it('(3) the start token audit refuses a token that was not minted by http(s)', () => {
    const start = slice(
      code(),
      'private func startDownloadOnQueue(',
      '@objc(pauseDownload:)',
      'startDownloadOnQueue',
    );
    const audit = start.indexOf(
      'if token.urlPath == parsed.path, resumeOffset.int64Value <= token.capturedBytes, token.isHTTP {',
    );
    expect(audit).toBeGreaterThan(-1);
    // The consumed token never survives its audit (unchanged S-native-10 law).
    expect(start.indexOf('resumeTokens[taskId] = nil')).toBeLessThan(audit);
  });

  it('(4) pause captures the minting scheme into the token provenance before cancelling', () => {
    const pause = slice(code(), '@objc(pauseDownload:)', '@objc(resumeDownload:)', 'pauseDownload');
    const capture = pause.indexOf('let tokenIsHTTP = isHTTPURL(task.originalRequest?.url)');
    expect(capture).toBeGreaterThan(-1);
    expect(capture).toBeLessThan(pause.indexOf('cancel(byProducingResumeData:'));
    const mint = pause.indexOf('resumeTokens[taskId] = ResumeToken(');
    expect(mint).toBeGreaterThan(-1);
    expect(pause.indexOf('isHTTP: tokenIsHTTP', mint)).toBeGreaterThan(mint);
  });

  it('(5) resumeDownload audits token.isHTTP before honoring, and settles map + ledger before its kError', () => {
    const resume = slice(code(), '@objc(resumeDownload:)', '@objc(cancelDownload:)', 'resumeDownload');
    const refuse = resume.indexOf('guard token.isHTTP else {');
    expect(refuse).toBeGreaterThan(-1);
    // Honoring (creating the resume task) is strictly below the audit.
    expect(resume.indexOf('downloadTask(withResumeData: token.data)')).toBeGreaterThan(refuse);
    // Honest-failure shape (S-native-10b law): settle destination + ledger
    // BEFORE the kError so no anchor survives for adoption or echo.
    const settle = resume.indexOf('self.destinations[taskId] = nil', refuse);
    const persist = resume.indexOf('self.persistDestinations()', refuse);
    const err = resume.indexOf('Resume rejected: the stored request is not an http(s) download', refuse);
    expect(settle).toBeGreaterThan(refuse);
    expect(persist).toBeGreaterThan(settle);
    expect(err).toBeGreaterThan(persist);
  });

  it('(6) rebuildTaskMaps re-audits scheme + destination containment before republishing an adopted task (persisted file:// row never adopted)', () => {
    const rebuild = codeLines(
      slice(code(), 'private func rebuildTaskMaps()', 'private func resolveTaskId(for task', 'rebuildTaskMaps'),
    );
    const scheme = rebuild.indexOf('self.isHTTPURL(downloadTask.originalRequest?.url) else { continue }');
    expect(scheme).toBeGreaterThan(-1);
    const contain = rebuild.indexOf('self.containedDestination(dest) != nil else { continue }');
    expect(contain).toBeGreaterThan(scheme);
    // Both audits sit strictly below the ledger-anchor guard and strictly
    // above the republish into the live maps.
    const anchor = rebuild.indexOf('guard self.destinations[taskId] != nil else { continue }');
    const publish = rebuild.indexOf('self.tasks[taskId] = downloadTask');
    expect(anchor).toBeGreaterThan(-1);
    expect(scheme).toBeGreaterThan(anchor);
    expect(publish).toBeGreaterThan(contain);
  });
});
