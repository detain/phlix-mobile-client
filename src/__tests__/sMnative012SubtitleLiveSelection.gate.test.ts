/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative012SubtitleLiveSelection.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-012 (finding mobile-native-012): the Android subtitle switch must
// select/override the text track on the LIVE player — no setMediaItem+prepare
// cycle, no drop-out/buffering flash, no extra pause/play frames — while the
// Media3 1.4.1 pin stays (replaceMediaItem is 1.5+; the bump is an owner
// decision). The r1 verdict's MAJOR sharpens the law: buildUpon() PRESERVES
// any existing TRACK_TYPE_TEXT override, so the equality arm (re-pick of the
// prepared sidecar) and the off arm must clearOverridesOfType(TEXT) before
// writing parameters back — otherwise a stale ordinal override keeps
// rendering the wrong rendition while the switch reports success. The r2
// verdict extends the same hygiene to the ordinal arm: setOverrideForType
// replaces only an override for the SAME group, so a straddling pick on a
// multi-text-group period must clear first or both renditions get forced.
//
// Swift and Kotlin are un-runnable in this venue (E3-native law: no device/
// emulator or Android-SDK build in CI), so, following the S-mnative-008/-009/
// -010 precedent, the law rides as a source-shape pin battery in the
// fail-loud slice-helper idiom. codeLines() strips comments first, so prose
// can never satisfy a pin.
//
// Legs:
//   (1) Live preference — setSubtitleUrl attempts applySubtitleSelection and
//       returns on true BEFORE the last-resort prepare leg; that leg is the
//       only setMediaItem/prepare in the function and re-mirrors
//       preparedSubtitleUrl, then seeks back.
//   (2) Equality arm (r1 major) — a pick equal to the prepared sidecar clears
//       the text overrides BEFORE writing parameters, so the sidecar — not a
//       stale ordinal — lands on screen.
//   (3) Off arm (r1 major, hygiene) — "" clears the text overrides before
//       disabling the type, so no override stays parked for the next arm to
//       inherit.
//   (4) preparedSubtitleUrl mirror — declared once; reset on empty-src;
//       mirrored at BOTH prepare sites (setSrc and the last-resort arm).
//   (5) Ordinal arm — the group search folds the ordinal bound into the scan
//       (a too-short leading text group is skipped, the divergence from the
//       audio arm disclosed in the comment), the arm clears the text
//       overrides before writing (r2 minor: setOverrideForType replaces only
//       a same-group override, so a straddling pick on a multi-text-group
//       period would otherwise force two renditions at once), and the
//       override is written before the parameters go back.
//   (6) subtitleOrdinal parser — markers, backwards search, digit run, query
//       stripped.
//   (7) Re-arm law — onTracksChanged re-applies both arms as bare statements
//       (applySubtitleSelection's false return is deliberately ignored there,
//       so it cannot loop through the callback); the listener carries no
//       prepare.
//   (8) iOS parity — the Swift parser joins the rail on the same markers and
//       the same query-strip law.
//   (9) Media3 1.4.1 pin intact in android/app/build.gradle (owner-decision
//       bump must not be smuggled through a fix round either).

import { readFileSync } from 'fs';
import * as path from 'path';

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

const SWIFT = path.join(
  __dirname,
  '..',
  '..',
  'ios',
  'LocalPods',
  'PhlixPlayer',
  'PhlixPlayerView.swift',
);

const GRADLE = path.join(__dirname, '..', '..', 'android', 'app', 'build.gradle');

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-mnative-012 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

describe('PhlixPlayerView.kt — live subtitle selection (S-mnative-012)', () => {
  const code = () => codeLines(read('PhlixPlayerView.kt', KOTLIN));

  it('(1) setSubtitleUrl prefers the live selection; the prepare cycle is only the last-resort arm', () => {
    const arm = slice(
      code(),
      'fun setSubtitleUrl(subtitleUrl: String) {',
      'private fun applySubtitleSelection(',
      'setSubtitleUrl',
    );
    // Same-string re-entry is a no-op (no write at all).
    expect(arm).toContain('if (subtitleUrl == currentSubtitleUrl) return');
    // The live attempt is tried FIRST and short-circuits on success.
    const attempt = arm.indexOf('if (applySubtitleSelection(p)) return');
    expect(attempt).toBeGreaterThan(-1);
    // The last-resort leg is the ONLY rebuild in the function and it sits
    // after the attempt (an unconditional rebuild is the defect this step
    // cures).
    const rebuild = arm.indexOf('p.setMediaItem(buildMediaItem(src, currentSubtitleUrl))');
    expect(rebuild).toBeGreaterThan(attempt);
    expect((arm.match(/setMediaItem/g) ?? []).length).toBe(1);
    expect((arm.match(/\.prepare\(\)/g) ?? []).length).toBe(1);
    // The rebuild re-mirrors the prepared sidecar and seeks back.
    const prepare = arm.indexOf('p.prepare()');
    const mirror = arm.indexOf('preparedSubtitleUrl = currentSubtitleUrl');
    expect(mirror).toBeGreaterThan(prepare);
    expect(arm).toContain('if (position > 0) {');
    expect(arm).toContain('p.seekTo(position)');
  });

  it('(2) equality arm clears the stale text override before writing parameters (r1 major)', () => {
    const arm = slice(
      code(),
      'if (currentSubtitleUrl == preparedSubtitleUrl) {',
      'val ordinal = subtitleOrdinal(currentSubtitleUrl) ?: return false',
      'equality arm',
    );
    const clear = arm.indexOf('builder.clearOverridesOfType(C.TRACK_TYPE_TEXT)');
    expect(clear).toBeGreaterThan(-1);
    const write = arm.indexOf('p.setTrackSelectionParameters(builder.build())');
    expect(write).toBeGreaterThan(clear);
    expect(arm).toContain('return true');
  });

  it('(3) off arm clears the text override before disabling the type (r1 major, hygiene)', () => {
    const arm = slice(
      code(),
      'if (currentSubtitleUrl.isEmpty()) {',
      'builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)',
      'off arm',
    );
    const clear = arm.indexOf('builder.clearOverridesOfType(C.TRACK_TYPE_TEXT)');
    expect(clear).toBeGreaterThan(-1);
    const disable = arm.indexOf('builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)');
    expect(disable).toBeGreaterThan(clear);
    expect(arm).toContain('p.setTrackSelectionParameters(builder.build())');
  });

  it('(4) preparedSubtitleUrl is declared once, reset on empty-src, mirrored at every prepare site', () => {
    const s = code();
    expect((s.match(/private var preparedSubtitleUrl/g) ?? []).length).toBe(1);
    expect((s.match(/preparedSubtitleUrl = ""/g) ?? []).length).toBe(1);
    // Two sites when this gate was written; S-monce-049 added a third —
    // setSubtitleDelay's deliberate re-arm (a delay change is a CONTENT
    // change: the re-stamped sidecar must be re-parsed, disclosed in the
    // method docblock as the exception to the selection-only law below).
    // The invariant the count protects is "every rebuild re-mirrors the
    // sidecar it just prepared", and the third site honors it.
    expect((s.match(/preparedSubtitleUrl = currentSubtitleUrl/g) ?? []).length).toBe(3);
  });

  it('(5) ordinal arm folds the bound into the text-group scan, clears the overrides, then writes', () => {
    const arm = slice(
      code(),
      'val ordinal = subtitleOrdinal(currentSubtitleUrl) ?: return false',
      'private fun subtitleOrdinal(url: String): Int? {',
      'ordinal arm',
    );
    expect(arm).toContain('it.type == C.TRACK_TYPE_TEXT && it.isSupported && ordinal < it.length');
    // r2 minor: setOverrideForType replaces only an override for the SAME
    // group, so a straddling pick (the scan lands on a different group than
    // the parked override) would force BOTH text tracks. The clear must sit
    // between the group scan and the override write.
    const clear = arm.indexOf('builder.clearOverridesOfType(C.TRACK_TYPE_TEXT)');
    expect(clear).toBeGreaterThan(-1);
    const scan = arm.indexOf('it.type == C.TRACK_TYPE_TEXT && it.isSupported && ordinal < it.length');
    expect(clear).toBeGreaterThan(scan);
    const override = arm.indexOf(
      'builder.setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, ordinal))',
    );
    expect(override).toBeGreaterThan(clear);
    const write = arm.indexOf('p.setTrackSelectionParameters(builder.build())');
    expect(write).toBeGreaterThan(override);
    expect(arm).toContain('return true');
  });

  it('(6) subtitleOrdinal strips the query, scans the two markers last-to-first, parses the digit run', () => {
    const arm = slice(
      code(),
      'private fun subtitleOrdinal(url: String): Int? {',
      'fun setSubtitleStyle(',
      'subtitleOrdinal',
    );
    expect(arm).toContain("url.substringBefore('?')");
    expect(arm).toContain('listOf("/subtitles/", "/sub-")');
    expect(arm).toContain('path.lastIndexOf(marker)');
    expect(arm).toContain('.takeWhile { it.isDigit() }');
    expect(arm).toContain('return null');
  });

  it('(7) onTracksChanged re-arms both selection laws as bare statements — no prepare, no loop', () => {
    const arm = slice(
      code(),
      'override fun onTracksChanged(tracks: Tracks) {',
      'override fun onPlayerError(',
      'onTracksChanged',
    );
    expect(arm).toContain('applyAudioTrackOverride()');
    // The subtitle re-arm is a STATEMENT: applySubtitleSelection's Boolean is
    // deliberately ignored here (acting on false would loop through this very
    // callback), so it may never appear in a condition or an assignment.
    expect(arm).toContain('player?.let { applySubtitleSelection(it) }');
    expect(arm).not.toMatch(/if \(player\?\.let \{ applySubtitleSelection/);
    expect(arm).not.toContain('= player?.let { applySubtitleSelection');
    // Re-arm is parameters-only: the track-rebuild law forbids a prepare here.
    expect(arm).not.toContain('setMediaItem');
    expect(arm).not.toContain('.prepare()');
  });

  it('(9) the Media3 1.4.1 pin stays put (replaceMediaItem bump is an owner decision)', () => {
    const gradle = read('android/app/build.gradle', GRADLE);
    expect(gradle).toContain('androidx.media3:media3-exoplayer:1.4.1');
    expect(gradle).toContain('androidx.media3:media3-ui:1.4.1');
  });
});

describe('PhlixPlayerView.swift — iOS subtitleOrdinal parity (S-mnative-012)', () => {
  const code = () => codeLines(read('PhlixPlayerView.swift', SWIFT));

  it('(8) the Swift parser joins the rail on the same markers and query-strip law', () => {
    const s = code();
    expect(s).toContain('private static func subtitleOrdinal(in url: String) -> Int?');
    expect(s).toContain('for marker in ["/subtitles/", "/sub-"]');
    // Backwards search + query stripped are the same law the Kotlin arm
    // expresses with lastIndexOf and substringBefore('?').
    expect(s).toContain('range(of: marker, options: .backwards)');
    expect(s).toContain('components(separatedBy: "?")');
  });
});
