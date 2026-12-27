/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative010BrightnessRestore.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-010 (finding mobile-native-010): the brightness override had no
// undo. iOS setBrightness wrote UIScreen.main.brightness — a SYSTEM-WIDE
// value — and nothing ever put it back, so a viewer who swiped the left edge
// dim and then closed the player left the whole device dim until they found
// Settings. Android wrote a window-scoped screenBrightness and never cleared
// it, so a recycled Activity window kept the stale override. This step lands
// the restoration law on both platforms, per the acceptance: the FIRST
// override snapshots the current value (iOS restores that snapshot; Android's
// window arm clears to BRIGHTNESS_OVERRIDE_NONE = -1, the inherit sentinel —
// the same disclosed scope divergence as the write side), and teardown
// restores.
//
// Swift and Kotlin are un-runnable in this venue (no device/simulator or
// Android-SDK build in CI), so, following the S-native-09/-10 and
// S-mnative-003/-013/-033 precedent, the law rides as a source-shape pin
// battery in the fail-loud slice-helper idiom. codeLines() strips comments
// first, so prose can never satisfy a pin. The acceptance's "test unmounts
// mid-override and pins restoration" is what legs (3) and (6) measure: the
// restore call sits in EVERY terminal edge an unmount can reach — iOS
// removeFromSuperview() and deinit both run teardown(), Android's
// detach-then-drop pair runs restoreBrightness() on each leg — while the
// per-load release path (iOS cleanup via loadVideo, Android releasePlayer via
// setSrc) must NOT restore, so a mid-session src swap keeps the viewer's
// gesture.
//
// Legs:
//   (1) iOS snapshot — setBrightness captures UIScreen.main.brightness into
//       brightnessSnapshot only while it is nil (first override wins; a later
//       override must not snapshot its own dimmed value), and the snapshot
//       read strictly precedes the write.
//   (2) iOS restore — restoreBrightness is fail-soft on a nil snapshot, nils
//       the slot BEFORE writing the value back (the exactly-once law that
//       makes the drop-hook-then-deinit double call safe), and applies the
//       snapshot to UIScreen.main.brightness.
//   (3) iOS teardown — teardown() calls restoreBrightness(); removeFromSuperview
//       and deinit both route through teardown(), so both unmount edges
//       restore without either duplicating the write.
//   (4) Android mark — a setBrightness write that actually lands (the
//       fail-soft no-activity arm returns first) flips
//       brightnessOverrideActive; the flag exists exactly once as a field.
//   (5) Android restore — restoreBrightness no-ops when this view never
//       overrode (a window attribute it did not write is never cleared),
//       clears the flag before the write (idempotent double call), and sets
//       screenBrightness to WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
//       (S-monce-001: qualified with the constant's real owner class — the
//       unqualified v2-style reference did not compile); the import is present.
//   (6) Android terminal edges — onDropViewInstance AND onDetachedFromWindow
//       each call restoreBrightness(), while releasePlayer() (the per-load
//       path setSrc takes) does not.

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
      `s-mnative-010 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

describe('PhlixPlayerView.swift — brightness snapshot + restore (S-mnative-010)', () => {
  const code = () => codeLines(read('PhlixPlayerView.swift', SWIFT));

  it('(1) the first override snapshots the live system brightness before writing', () => {
    const s = code();
    // The snapshot slot is an Optional stored property on the wrapper.
    expect(s).toContain('private var brightnessSnapshot: CGFloat?');
    const arm = slice(s, 'func setBrightness(_ value: Double) {', 'private func restoreBrightness()', 'setBrightness');
    // First-override-only guard: a second swipe must not snapshot the dimmed
    // value it is about to write.
    const guardAt = arm.indexOf('if brightnessSnapshot == nil {');
    expect(guardAt).toBeGreaterThan(-1);
    expect(arm).toContain('brightnessSnapshot = UIScreen.main.brightness');
    // Snapshot strictly BEFORE the write — reading after would capture the
    // override and restore it onto itself.
    expect(arm.indexOf('brightnessSnapshot = UIScreen.main.brightness')).toBeLessThan(
      arm.indexOf('UIScreen.main.brightness = CGFloat(max(0, min(1, value)))'),
    );
    // The clamp law of S-mobile-once-55b is untouched.
    expect(arm).toContain('UIScreen.main.brightness = CGFloat(max(0, min(1, value)))');
  });

  it('(2) restoreBrightness is fail-soft, nils the slot before the write (exactly once), and re-applies the snapshot', () => {
    const arm = slice(
      code(),
      'private func restoreBrightness() {',
      'private func applyVolumeState()',
      'restoreBrightness',
    );
    // No snapshot → nothing was overridden here → the user's level is left
    // alone (a restore that fired on an untouched view would stomp it).
    expect(arm).toContain('guard let snapshot = brightnessSnapshot else { return }');
    const nilOut = arm.indexOf('brightnessSnapshot = nil');
    const write = arm.indexOf('UIScreen.main.brightness = snapshot');
    expect(nilOut).toBeGreaterThan(-1);
    expect(write).toBeGreaterThan(nilOut);
    // One write, one nil-out — no second leg may re-apply a stale snapshot.
    expect((arm.match(/UIScreen\.main\.brightness = snapshot/g) ?? []).length).toBe(1);
    expect((arm.match(/brightnessSnapshot = nil/g) ?? []).length).toBe(1);
  });

  it('(3) teardown() restores — and both unmount edges route through teardown', () => {
    const s = code();
    const teardown = slice(s, 'func teardown() {', 'override func removeFromSuperview()', 'teardown');
    expect(teardown).toContain('restoreBrightness()');
    // The drop hook and deinit are the two edges a real unmount fires; both
    // must reach teardown (the S-native-04 terminal-release contract), and
    // neither may call restoreBrightness() directly — that would bypass the
    // rest of the release legs.
    const drop = slice(s, 'override func removeFromSuperview() {', 'private func cleanup()', 'removeFromSuperview');
    expect(drop).toContain('teardown()');
    expect(drop).not.toContain('restoreBrightness()');
    const deinit = tail(s, 'deinit {');
    expect(deinit).toContain('teardown()');
    expect(deinit).not.toContain('restoreBrightness()');
  });
});

describe('PhlixPlayerView.kt — window override cleared to inherit on release (S-mnative-010)', () => {
  const code = () => codeLines(read('PhlixPlayerView.kt', KOTLIN));

  it('(4) a landed setBrightness write marks the override active', () => {
    const s = code();
    expect(s).toContain('private var brightnessOverrideActive = false');
    const arm = slice(s, 'fun setBrightness(value: Double) {', 'private fun restoreBrightness()', 'setBrightness');
    // The mark sits BELOW the fail-soft no-activity return: a write that
    // never landed must not claim an override to clear.
    const bail = arm.indexOf('?: return');
    const mark = arm.indexOf('brightnessOverrideActive = true');
    expect(bail).toBeGreaterThan(-1);
    expect(mark).toBeGreaterThan(bail);
    // The clamp law of S-mobile-once-55b is untouched.
    expect(arm).toContain('params.screenBrightness = value.toFloat().coerceIn(0f, 1f)');
  });

  it('(5) restoreBrightness clears to BRIGHTNESS_OVERRIDE_NONE, guarded and idempotent', () => {
    const s = code();
    expect(s).toContain('import android.view.WindowManager');
    const arm = slice(s, 'private fun restoreBrightness() {', 'fun setVideoGravity(mode: String)', 'restoreBrightness');
    // Never overridden here → never cleared (a window attribute the Activity
    // itself wrote survives this view's lifetime).
    expect(arm).toContain('if (!brightnessOverrideActive) return');
    const clear = arm.indexOf('brightnessOverrideActive = false');
    // S-monce-001: this literal used to read `WindowManager.BRIGHTNESS_OVERRIDE_NONE`
    // — the constant lives on WindowManager.LayoutParams, so the pinned shape
    // was itself an unresolved reference (the pin enshrined a Kotlin compile
    // break; npm test stayed green because it never compiles Kotlin).
    const write = arm.indexOf(
      'params.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE',
    );
    expect(clear).toBeGreaterThan(-1);
    expect(write).toBeGreaterThan(clear);
    // The inherit sentinel is -1: the acceptance's "clears SCREEN_BRIGHTNESS
    // to -1 inherit", spelled through the platform constant.
    expect(arm).toContain('window.attributes = params');
    expect((arm.match(/BRIGHTNESS_OVERRIDE_NONE/g) ?? []).length).toBe(1);
  });

  it('(6) both terminal edges restore; the per-load release path does not', () => {
    const s = code();
    const drop = slice(s, 'fun onDropViewInstance() {', 'override fun onDetachedFromWindow', 'onDropViewInstance');
    const detach = tail(s, 'override fun onDetachedFromWindow()');
    expect(drop).toContain('restoreBrightness()');
    expect(detach).toContain('restoreBrightness()');
    // releasePlayer() is the per-load path (setSrc calls it on a genuine src
    // swap): restoring there would erase the viewer's gesture mid-session,
    // the iOS law that cleanup() is partial while teardown() is terminal.
    const release = slice(s, 'private fun releasePlayer() {', 'fun onDropViewInstance()', 'releasePlayer');
    expect(release).not.toContain('restoreBrightness()');
    // Exactly two call SITES (the declaration line is not a call): a third
    // would mean a non-terminal path joined the restoration law.
    expect((s.match(/^\s+restoreBrightness\(\)$/gm) ?? []).length).toBe(2);
  });
});
