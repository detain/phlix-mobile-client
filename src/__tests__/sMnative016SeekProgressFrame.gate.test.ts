/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative016SeekProgressFrame.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-016 (finding mobile-native-016): programmatic seeks posted NO
// position frame. Android's user-seek law (S-native-05: seekTo() emits one
// progress event per seek so a scrub while paused — when the 1 Hz tick is
// disarmed — surfaces the new position immediately) existed only at the one
// command site. iOS seekTo() and BOTH startPosition arms (the live didSet
// settle and the loadVideo resume leg) were fire-and-forget seeks: AVPlayer's
// periodic time observer only fires on time advance, so a paused seek posted
// nothing at all and a playing seek waited up to a full second for the next
// tick. Android's own startPosition arms had the same gap — they seeked
// without the emitProgress the user-seek law mandates.
//
// The cure: iOS gains a single-source postProgressFrame() (the mirror of
// Android's emitProgress) and every programmatic seek calls it from its seek
// COMPLETION handler — the frame rides the commit, not the clock. Android's
// setStartPosition and the setSrc resume leg adopt the user-seek law directly
// (ExoPlayer.seekTo is synchronous for currentPosition, so the emission
// already reads the committed spot).
//
// Swift/Kotlin are un-runnable in this venue (E3-native law: no Xcode target,
// no gradle compile in CI), so — following the sMnative001 / sNative02Grammar
// precedent — the law rides as a source-shape pin battery in the fail-loud
// slice-helper idiom. codeLines() strips comments first, so prose can never
// satisfy a pin.
//
// Legs:
//   (1) iOS postProgressFrame() exists, reads the live player's committed
//       currentTime, and mirrors the periodic emitter's payload keys exactly
//       (currentTime/duration — the src/native/types.ts onProgress contract).
//   (2) iOS seekTo() completes with exactly one postProgressFrame() — the
//       fire-and-forget seek(to:) shape is gone.
//   (3) iOS startPosition didSet settle seeks with a completion handler that
//       posts one frame; the positive-settle guard stays (Android parity).
//   (4) iOS loadVideo resume leg seeks with a completion handler that posts
//       one frame.
//   (5) The whole-file iOS count: exactly 3 completion-handler seeks, exactly
//       3 postProgressFrame() call sites, and exactly 2 onProgress emitters
//       (the periodic observer + postProgressFrame) — no seek may mint its own
//       inline payload, and the play()/pause() command arms stay silent.
//   (6) Android user-seek law stays intact at seekTo() (regression: the
//       S-native-05 emission this step extends).
//   (7) Android setStartPosition now matches it: seekTo then emitProgress(p),
//       in order, inside the same positive-settle guard.
//   (8) Android setSrc resume leg matches it: seekTo then emitProgress(p),
//       in order.
//   (9) Android emitProgress(p) call-site count is exactly 4 (tick + the
//       three seek arms) — the battery pins the whole roster, so a future
//       fire-and-forget seek cannot hide.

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

const KOTLIN = path.join(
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
  'player',
  'PhlixPlayerView.kt',
);

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-mnative-016 seek-frame pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

describe('PhlixPlayerView.swift — every programmatic seek posts one frame at commit (S-mnative-016)', () => {
  const code = () => codeLines(read('PhlixPlayerView.swift', SWIFT));

  it('(1) postProgressFrame exists and mirrors the periodic payload keys', () => {
    const s = code();
    const emitter = slice(s, 'private func postProgressFrame()', '@objc func seekTo', 'postProgressFrame');
    expect(emitter).toContain('guard let player else { return }');
    expect(emitter).toContain('player.currentTime().seconds');
    expect(emitter).toContain('"currentTime"');
    expect(emitter).toContain('"duration"');
    // S-mnative-014 re-anchor: the duration leg of the payload now rides the
    // KVO cache (sanitized at source) instead of the synchronous
    // playerItem?.duration.seconds read this pin used to carry.
    expect(emitter).toContain('"duration": cachedDurationSeconds');
  });

  it('(2) seekTo posts exactly one frame from its seek completion', () => {
    const s = code();
    const seek = slice(s, '@objc func seekTo(_ position: Double) {', '@objc func startPiP()', 'seekTo');
    expect(seek).toContain('player?.seek(to: time) { [weak self] _ in');
    expect(seek).toContain('self?.postProgressFrame()');
    // One frame per commit — no second emission, no inline payload.
    expect((seek.match(/postProgressFrame\(\)/g) ?? []).length).toBe(1);
    expect(seek).not.toContain('onProgress?([');
  });

  it('(3) the startPosition didSet settle posts one frame at commit, guard intact', () => {
    const s = code();
    const arm = slice(s, '@objc var startPosition: Double = 0 {', '@objc var subtitleUrl: String = "" {', 'startPosition didSet');
    expect(arm).toContain('guard oldValue != startPosition, startPosition > 0 else { return }');
    expect(arm).toContain('player?.seek(to: time) { [weak self] _ in');
    expect(arm).toContain('self?.postProgressFrame()');
    expect((arm.match(/postProgressFrame\(\)/g) ?? []).length).toBe(1);
  });

  it('(4) the loadVideo resume leg posts one frame at commit', () => {
    const s = code();
    const arm = slice(s, 'if startPosition > 0 {', 'if autoPlay {', 'loadVideo startPosition arm');
    expect(arm).toContain('player?.seek(to: seekTime) { [weak self] _ in');
    expect(arm).toContain('self?.postProgressFrame()');
    expect((arm.match(/postProgressFrame\(\)/g) ?? []).length).toBe(1);
  });

  it('(5) whole-file roster: 3 completion seeks, 3 call sites, 2 emitters; command arms silent', () => {
    const s = code();
    // Every programmatic seek is a completion seek — the fire-and-forget
    // shape (seek(to:) with no handler) cannot survive.
    expect((s.match(/player\?\.seek\(to:/g) ?? []).length).toBe(3);
    expect((s.match(/\{ \[weak self\] _ in/g) ?? []).length).toBe(3);
    expect((s.match(/self\?\.postProgressFrame\(\)/g) ?? []).length).toBe(3);
    // The only onProgress emitters in the file are the periodic observer and
    // the shared postProgressFrame helper.
    expect((s.match(/onProgress\?\(\[/g) ?? []).length).toBe(2);
    // play()/pause() stay silent: they flip player state, not position.
    const commands = slice(s, '@objc func play() {', 'private func postProgressFrame()', 'play/pause arms');
    expect(commands).not.toContain('postProgressFrame');
    expect(commands).not.toContain('onProgress');
  });
});

describe('PhlixPlayerView.kt — startPosition arms adopt the user-seek law (S-mnative-016)', () => {
  const code = () => codeLines(read('PhlixPlayerView.kt', KOTLIN));

  it('(6) the user-seek law at seekTo() stays intact (S-native-05 regression)', () => {
    const seek = slice(code(), 'fun seekTo(position: Double) {', 'fun setPlayerVolume', 'seekTo');
    expect(seek).toContain('p.seekTo((position * 1000).toLong())');
    expect(seek.indexOf('emitProgress(p)')).toBeGreaterThan(seek.indexOf('p.seekTo('));
  });

  it('(7) setStartPosition matches the user-seek law: seek then one frame', () => {
    const s = code();
    const arm = slice(s, 'fun setStartPosition(startPosition: Double) {', 'fun setVolume(volume: Float) {', 'setStartPosition');
    expect(arm).toContain('if (player != null && startPosition > 0) {');
    expect(arm).toContain('p.seekTo((startPosition * 1000).toLong())');
    const seekIdx = arm.indexOf('p.seekTo(');
    expect(seekIdx).toBeGreaterThan(-1);
    expect(arm.indexOf('emitProgress(p)')).toBeGreaterThan(seekIdx);
    expect((arm.match(/emitProgress\(p\)/g) ?? []).length).toBe(1);
  });

  it('(8) the setSrc resume leg matches the law: seek then one frame', () => {
    const s = code();
    const arm = slice(s, 'if (currentStartPosition > 0) {', 'private fun buildMediaItem', 'setSrc resume leg');
    expect(arm).toContain('p.seekTo((currentStartPosition * 1000).toLong())');
    const seekIdx = arm.indexOf('p.seekTo(');
    expect(seekIdx).toBeGreaterThan(-1);
    expect(arm.indexOf('emitProgress(p)')).toBeGreaterThan(seekIdx);
    expect((arm.match(/emitProgress\(p\)/g) ?? []).length).toBe(1);
  });

  it('(9) the whole-file emitProgress roster is exactly 4 (tick + 3 seek arms)', () => {
    const s = code();
    expect((s.match(/emitProgress\(p\)/g) ?? []).length).toBe(4);
  });
});
