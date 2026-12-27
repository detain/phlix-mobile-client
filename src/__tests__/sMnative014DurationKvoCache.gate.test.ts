/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative014DurationKvoCache.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-014 (findings mobile-native-014/020): the iOS progress frames
// read `playerItem?.duration.seconds` SYNCHRONOUSLY on the main queue — both
// the 1 Hz periodic tick and the seek-commit postProgressFrame(). Until the
// presentation loads, AVPlayerItem.duration answers kCMTimeIndefinite and
// open-ended streams answer kCMTimePositiveInfinity; `.seconds` of either is
// NaN (the NSNotFound shape), so a non-finite duration crossed the bridge
// straight into the JS progress mirror and poisoned every clamp built on it.
//
// The cure: the duration arrives through its own KVO channel. loadVideo()
// arms a "duration" observer on the item (the same per-load family as
// status/isPlaybackBufferEmpty/isPlaybackLikelyToKeepUp, stripped by
// cleanup() on every src switch and on teardown); the handler refreshes
// `cachedDurationSeconds` through sanitizedDurationSeconds(), whose
// acceptance expression collapses every non-finite or non-positive answer to
// the honest 0 the JS lane already reads as "duration unknown"
// (wireUnits.ts stepSeekSeconds law). Both frame emitters serve the cache —
// no synchronous .duration.seconds survives on the main queue.
//
// Swift is un-runnable in this venue (E3-native law: no Xcode target), so —
// following the sMnative001 / sMnative016 precedent — the law rides as a
// source-shape pin battery in the fail-loud slice-helper idiom. codeLines()
// strips comments first, so prose can never satisfy a pin.
//
// Legs:
//   (1) the cache exists and is zero-initialised (declared once).
//   (2) loadVideo() arms the "duration" KVO observer on the item exactly
//       once.
//   (3) cleanup() strips it exactly once and re-zeroes the cache BEFORE the
//       outgoing item is released — the removal must run while playerItem
//       still points at the observed object, and a src switch must never
//       ride the previous title's runtime.
//   (4) the observeValue branch refreshes the cache from the OBSERVED
//       AVPlayerItem (S-mnative-001 r1-info racing-cleanup law) through the
//       sanitizer — never from the live property.
//   (5) the sanitizer pins the acceptance shape: CMTimeGetSeconds + the
//       d.isFinite && d > 0 ? d : 0 collapse.
//   (6) the 1 Hz tick serves the cache — no duration.seconds read inside the
//       periodic emitter.
//   (7) postProgressFrame() serves the cache too.
//   (8) whole-file: zero synchronous playerItem?.duration.seconds reads
//       survive, and the cache has exactly two writers (the KVO sanitizer
//       and the cleanup re-zero) — NaN/NSNotFound cannot enter a frame.
//   (9) JS mirror of the pinned expression: the indeterminate shapes all
//       answer 0, a real duration passes through untouched.

import { readFileSync } from 'fs';
import * as path from 'path';

const SWIFT = path.join(
  __dirname,
  '..',
  '..',
  'ios',
  'LocalPods',
  'PhlixPlayer',
  'PhlixPlayerView.swift',
);

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-mnative-014 duration-cache pin cannot be measured: ${label} is missing — FAIL LOUD.`,
    );
  }
}

/** Body slice between two anchors; fails loud if either anchor is absent. */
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

describe('PhlixPlayerView.swift — duration rides a KVO cache, never a synchronous read (S-mnative-014)', () => {
  const code = () => codeLines(read('PhlixPlayerView.swift', SWIFT));

  it('(1) the cache is declared and zero-initialised, exactly once', () => {
    const s = code();
    expect((s.match(/private var cachedDurationSeconds: Double = 0/g) ?? []).length).toBe(1);
  });

  it('(2) loadVideo arms the duration KVO observer on the item, exactly once', () => {
    const s = code();
    expect((s.match(/playerItem\?\.addObserver\(self, forKeyPath: "duration"/g) ?? []).length).toBe(1);
    const load = slice(s, 'private func loadVideo()', 'override func observeValue', 'loadVideo');
    expect(load).toContain('playerItem?.addObserver(self, forKeyPath: "duration", options: [.new], context: nil)');
  });

  it('(3) cleanup strips the observer once and re-zeroes the cache before the item is released', () => {
    const s = code();
    expect((s.match(/removeObserver\(self, forKeyPath: "duration"\)/g) ?? []).length).toBe(1);
    const cleanup = slice(s, 'private func cleanup()', 'deinit {', 'cleanup');
    const stripIdx = cleanup.indexOf('playerItem?.removeObserver(self, forKeyPath: "duration")');
    const zeroIdx = cleanup.indexOf('cachedDurationSeconds = 0');
    const releaseIdx = cleanup.indexOf('playerItem = nil');
    expect(stripIdx).toBeGreaterThan(-1);
    expect(zeroIdx).toBeGreaterThan(-1);
    // Strip while playerItem still points at the observed object — a removal
    // after the release would crash KVO ("not observed"); a stale cache past
    // it would leak the outgoing title's runtime into the incoming frames.
    expect(stripIdx).toBeLessThan(releaseIdx);
    expect(zeroIdx).toBeLessThan(releaseIdx);
  });

  it('(4) the handler refreshes the cache from the OBSERVED item through the sanitizer', () => {
    const s = code();
    const branch = slice(s, 'keyPath == "duration"', 'private static func sanitizedDurationSeconds', 'duration branch');
    expect(branch).toContain('guard let observed = object as? AVPlayerItem else { return }');
    expect(branch).toContain('cachedDurationSeconds = Self.sanitizedDurationSeconds(observed.duration)');
    // Never the live property: a callback racing cleanup()'s strip must not
    // be answered with the NEW item's value (S-mnative-001 r1-info law).
    expect(branch).not.toContain('playerItem?.duration');
  });

  it('(5) the sanitizer pins the acceptance shape: finite-positive, else 0', () => {
    const s = code();
    const helper = slice(s, 'private static func sanitizedDurationSeconds', 'private static func itemEndSettled', 'sanitizer');
    expect(helper).toContain('CMTimeGetSeconds(d)');
    expect(helper).toContain('seconds.isFinite && seconds > 0 ? seconds : 0');
  });

  it('(6) the 1 Hz tick serves the cache — no synchronous duration read', () => {
    const s = code();
    const tick = slice(s, 'timeObserver = player?.addPeriodicTimeObserver', 'if startPosition > 0 {', 'periodic tick');
    expect(tick).toContain('"duration": self?.cachedDurationSeconds ?? 0');
    expect(tick).not.toContain('duration.seconds');
  });

  it('(7) the seek-commit frame serves the cache too', () => {
    const s = code();
    const emitter = slice(s, 'private func postProgressFrame()', '@objc func seekTo', 'postProgressFrame');
    expect(emitter).toContain('"duration": cachedDurationSeconds');
    expect(emitter).not.toContain('duration.seconds');
  });

  it('(8) whole-file: no synchronous duration read survives; the cache has exactly two writers', () => {
    const s = code();
    // The NaN/NSNotFound-never-enters-a-frame pin: the only duration source
    // left for any progress frame is the sanitized cache.
    expect((s.match(/playerItem\?\.duration\.seconds/g) ?? []).length).toBe(0);
    // Writers: the KVO sanitizer and the cleanup re-zero — nothing else may
    // put an unsanitized value into the cache.
    expect((s.match(/cachedDurationSeconds = /g) ?? []).length).toBe(2);
  });
});

describe('the pinned sanitizer expression answers the indeterminate CMTime shapes with 0 (S-mnative-014)', () => {
  // JS mirror of the acceptance shape pinned in leg (5):
  // CMTimeGetSeconds(kCMTimeIndefinite) and CMTimeGetSeconds(kCMTimePositiveInfinity)
  // are both NaN doubles (the NSNotFound shape); the ternary collapses them,
  // along with zero and any negative, to the honest 0 the JS lane treats as
  // "duration unknown" (wireUnits.ts stepSeekSeconds law). A real duration
  // passes through untouched.
  const total = (d: number): number => (Number.isFinite(d) && d > 0 ? d : 0);

  it('(9) NaN / ±Infinity / 0 / negative collapse to 0; a real duration survives', () => {
    expect(total(NaN)).toBe(0);
    expect(total(Infinity)).toBe(0);
    expect(total(-Infinity)).toBe(0);
    expect(total(0)).toBe(0);
    expect(total(-1)).toBe(0);
    expect(total(5400)).toBe(5400);
  });
});
