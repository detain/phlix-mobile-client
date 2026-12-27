/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative017EmptySrcTeardown.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-017 (finding mobile-native-018): iOS empty src tore down media
// instead of early-returning. loadVideo() opened with
// `guard !src.isEmpty else { return }` — a bare early-return OVER the live
// pipeline. A logout/reset that clears the `src` prop therefore left the
// previous title's AVPlayer running (background audio on the .playback
// session), its periodic time observer, KVO observers and
// NotificationCenter observers armed, and the PiP controller live. Android's
// mirror never had the hole: setSrc() runs releasePlayer() BEFORE its
// src.isEmpty() return (PhlixPlayerView.kt), so the empty settle is a full
// release there.
//
// The cure: the empty-src arm now runs the same full release through
// teardown() — cleanup() pauses the player, strips every observer and drops
// player/item, and teardown()'s terminal legs stop PiP, detach the
// playerLayer retain edge, restore brightness and deactivate the audio
// session — before returning. Guarded on actually holding media
// (`player != nil || playerItem != nil`): a fresh view whose src simply
// settled "" never claimed the app-global audio session and must not touch
// it (S-mnative-031 discipline); teardown() is idempotent by construction,
// so repeat settles are safe.
//
// Swift/Kotlin are un-runnable in this venue (E3-native law: no Xcode target,
// no gradle compile in CI), so — following the sMnative001 / sMnative016
// precedent — the law rides as a source-shape pin battery in the fail-loud
// slice-helper idiom. codeLines() strips comments first, so prose can never
// satisfy a pin.
//
// Legs:
//   (1) iOS loadVideo: the empty-src arm runs teardown() BEFORE returning —
//       the bare `guard !src.isEmpty else { return }` shape is dead.
//   (2) iOS loadVideo: the release is guarded on holding media, so a fresh
//       view's "" settle never deactivates a session it never claimed.
//   (3) The teardown-equivalent content the acceptance names: teardown()
//       runs cleanup(), and cleanup() pauses the player, nils player/item
//       and strips the time/KVO/NotificationCenter observers — audio and
//       observers cannot outlive the empty settle.
//   (4) teardown()'s app-global legs ride the same path: PiP stop-then-nil,
//       the playerLayer retain-edge clear and the audio-session
//       deactivation.
//   (5) Whole-file roster: exactly 3 teardown() call sites — the empty-src
//       arm joins the drop hook and deinit, and no other caller exists.
//   (6) Android parity regression: setSrc() releases BEFORE its empty-src
//       return (the law this step adopts; S-mnative-017 must not drift it).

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
      `s-mnative-017 empty-src teardown pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

describe('PhlixPlayerView.swift — empty src is a full release, not a silent return (S-mnative-017)', () => {
  const code = () => codeLines(read('PhlixPlayerView.swift', SWIFT));

  it('(1) the loadVideo empty-src arm runs teardown() before returning; the bare guard is dead', () => {
    const s = code();
    const arm = slice(s, 'if src.isEmpty {', 'didFinishPlaying = false', 'loadVideo empty-src arm');
    const teardownAt = arm.indexOf('teardown()');
    const returnAt = arm.indexOf('return');
    expect(teardownAt).toBeGreaterThan(-1); // the release runs
    expect(returnAt).toBeGreaterThan(teardownAt); // ...before the return
    // The condemned shape: an early-return that leaves the pipeline live.
    expect(s).not.toMatch(/guard !src\.isEmpty else \{ return \}/);
  });

  it('(2) the release is guarded on holding media — a fresh view never touches the session', () => {
    const s = code();
    const arm = slice(s, 'if src.isEmpty {', 'didFinishPlaying = false', 'loadVideo empty-src arm');
    const guardAt = arm.indexOf('if player != nil || playerItem != nil {');
    expect(guardAt).toBeGreaterThan(-1);
    // The guard WRAPS the release: teardown rides inside it, and the arm
    // still returns on the empty settle either way.
    expect(arm.indexOf('teardown()')).toBeGreaterThan(guardAt);
    expect(arm.indexOf('return')).toBeGreaterThan(arm.indexOf('teardown()'));
  });

  it('(3) the release path pauses, drops player/item and strips every observer', () => {
    const s = code();
    const teardown = slice(s, 'func teardown() {', 'override func removeFromSuperview()', 'teardown');
    expect(teardown).toContain('cleanup()');
    const cleanup = slice(s, 'private func cleanup() {', 'deinit {', 'cleanup');
    // pause + item/player release (the replaceCurrentItem(nil) equivalent)
    expect(cleanup).toContain('player?.pause()');
    expect(cleanup).toContain('player = nil');
    expect(cleanup).toContain('playerItem = nil');
    // observer removal: time, KVO, NotificationCenter
    expect(cleanup).toContain('player?.removeTimeObserver(observer)');
    expect(cleanup).toContain('removeObserver(self, forKeyPath: "status")');
    expect(cleanup).toContain('removeObserver(self, forKeyPath: "timeControlStatus")');
    expect(cleanup).toContain('NotificationCenter.default.removeObserver(self)');
  });

  it('(4) teardown() unwinds the app-global legs the empty settle used to strand', () => {
    const s = code();
    const teardown = slice(s, 'func teardown() {', 'override func removeFromSuperview()', 'teardown');
    expect(teardown).toContain('stopPictureInPicture()');
    expect(teardown).toContain('pipController = nil');
    expect(teardown).toContain('playerLayer?.player = nil');
    expect(teardown).toContain('deactivateAudioSession()');
  });

  it('(5) whole-file roster: exactly 3 teardown() call sites — empty-src arm, drop hook, deinit', () => {
    const s = code();
    expect((s.match(/(?<!func )teardown\(\)/g) ?? []).length).toBe(3);
    // The drop hook and deinit keep their terminal-release routing (017 must
    // not steal the S-native-04 contract while adding the third door).
    const drop = slice(s, 'override func removeFromSuperview() {', 'private func cleanup()', 'removeFromSuperview');
    expect(drop).toContain('teardown()');
    const dein = slice(s, 'deinit {', '}', 'deinit');
    expect(dein).toContain('teardown()');
  });
});

describe('PhlixPlayerView.kt — setSrc releases before its empty-src return (S-mnative-017 parity anchor)', () => {
  const code = () => codeLines(read('PhlixPlayerView.kt', KOTLIN));

  it('(6) releasePlayer() runs BEFORE the src.isEmpty() early-return (regression pin)', () => {
    const s = code();
    const arm = slice(s, 'fun setSrc(src: String) {', 'private fun buildMediaItem', 'setSrc');
    const releaseAt = arm.indexOf('releasePlayer()');
    const emptyAt = arm.indexOf('if (src.isEmpty())');
    expect(releaseAt).toBeGreaterThan(-1);
    expect(emptyAt).toBeGreaterThan(releaseAt);
  });
});
