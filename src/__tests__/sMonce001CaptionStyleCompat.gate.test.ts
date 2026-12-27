/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMonce001CaptionStyleCompat.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-monce-001 (finding mobile-once-001): the M14 rename (com.google.android.
// exoplayer -> androidx.media3) moved the imports but left the subtitle
// styling arm on the archived v2 shape — SubtitleView.Style() and its
// setForegroundColor/setWindowColor/setEdgeType/setApplyEmbedded*/
// setFractionalTextSize setters, plus SubtitleView.EDGE_TYPE_* constants.
// NONE of those members exist on androidx.media3.ui.SubtitleView in the
// pinned 1.4.1 (verified with javap against the media3-ui-1.4.1 artifact in
// the gradle cache: the class carries no nested Style, no EDGE_TYPE_* — the
// edge constants live on androidx.media3.ui.CaptionStyleCompat, and the only
// style entry point is setStyle(CaptionStyleCompat)). The result was
// :app:compileDebugKotlin / :app:compileReleaseKotlin red on master since
// 49a6234 (CI run 49890404268) — the Android build pipeline has been dead
// for two weeks while the rolling sideload APK silently aged.
//
// The cure rebuilds the style on the real 1.4.1 surface: colors + edge type
// ride a CaptionStyleCompat handed to SubtitleView.setStyle; the three flags
// that ARE real 1.4.1 SubtitleView setters (setApplyEmbeddedStyles,
// setApplyEmbeddedFontSizes, setFractionalTextSize — javap-verified, contra
// the finding's "keep only setApplyEmbeddedFontSizes" note, which was
// written from the v2 javadoc) stay as direct calls, because dropping them
// would kill the fontSizeFraction picker and let embedded VTT CSS outrank
// the user's choice — the very feature S-mobile-once-14/14b built.
//
// Swift and Kotlin are un-runnable in the JS suite (E3-native law), so the
// law rides as a source-shape pin battery in the S-mnative-008/-009/-010/-012
// idiom. codeLines() strips comments first, so prose (like the names this
// file forbids below) can never satisfy a pin.
//
// Legs:
//   (1) Dead-shape absence — the v2 identifiers that do not compile against
//       1.4.1 appear nowhere in executable code.
//   (2) CaptionStyleCompat import + the edge-type constants sourced from it
//       (field default and all three backgroundMode arms).
//   (3) The style is built via CaptionStyleCompat + SubtitleView.setStyle,
//       with the six constructor slots in the 1.4.1 order (foregroundColor,
//       backgroundColor, windowColor, edgeType, edgeColor, typeface) and the
//       legacy-default fills TRANSPARENT/BLACK/Typeface.DEFAULT.
//   (4) The three real setters stay, called directly on the subtitle view
//       with the embedded-style override false and the stored fraction.
//   (5) Re-adopt law intact: setupPlayerView() still calls applySubtitleStyle
//       after addView, the subtitleStyleApplied gate still leads the function
//       (stock rendering untouched until the user chooses), and the offset
//       still rides translationY via post{}.
//   (6) The Media3 1.4.1 pin stays put (the cure rides 1.4.1's real surface;
//       no version bump smuggled in).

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

const GRADLE = path.join(__dirname, '..', '..', 'android', 'app', 'build.gradle');

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-monce-001 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

describe('PhlixPlayerView.kt — CaptionStyleCompat subtitle styling (S-monce-001)', () => {
  const code = () => codeLines(read('PhlixPlayerView.kt', KOTLIN));

  it('(1) the archived v2 style shape is gone from executable code', () => {
    const s = code();
    // The nested Style class does not exist in media3 1.4.1…
    expect(s).not.toMatch(/SubtitleView\.Style\s*\(/);
    // …nor do these members on SubtitleView (they were v2 Style methods /
    // v2 SubtitleView constants).
    expect(s).not.toMatch(/\.setForegroundColor\(/);
    expect(s).not.toMatch(/\.setWindowColor\(/);
    expect(s).not.toMatch(/\.setEdgeType\(/);
    expect(s).not.toMatch(/SubtitleView\.EDGE_TYPE_/);
    // setStyle must receive a CaptionStyleCompat, never a Style object.
    expect(s).not.toMatch(/setStyle\(style\)/);
  });

  it('(2) edge-type constants are sourced from CaptionStyleCompat', () => {
    const s = code();
    expect(s).toContain('import androidx.media3.ui.CaptionStyleCompat');
    expect(s).toContain('private var subtitleEdgeType = CaptionStyleCompat.EDGE_TYPE_NONE');
    // All three backgroundMode arms resolve through CaptionStyleCompat — no
    // arm left holding the old owner class.
    const arms = slice(s, 'when (backgroundMode) {', 'subtitleOffsetFraction =', 'backgroundMode');
    expect(arms.match(/CaptionStyleCompat\.EDGE_TYPE_NONE/g)).toHaveLength(2);
    expect(arms).toContain('CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW');
    expect((arms.match(/EDGE_TYPE_/g) ?? []).length).toBe(3);
  });

  it('(3) styling is built via CaptionStyleCompat + SubtitleView.setStyle in the 1.4.1 arg order', () => {
    const s = code();
    expect(s).toContain('import android.graphics.Typeface');
    const call = slice(s, 'subtitleView.setStyle(', 'subtitleView.post {', 'setStyle');
    expect(call).toContain('CaptionStyleCompat(');
    // The single 1.4.1 ctor is (foregroundColor, backgroundColor, windowColor,
    // edgeType, edgeColor, typeface) — positional order is the contract.
    const order = [
      'subtitleForegroundColor',
      'Color.TRANSPARENT',
      'subtitleWindowColor',
      'subtitleEdgeType',
      'Color.BLACK',
      'Typeface.DEFAULT',
    ];
    let cursor = -1;
    for (const arg of order) {
      const at = call.indexOf(arg, cursor + 1);
      expect(at).toBeGreaterThan(cursor);
      cursor = at;
    }
  });

  it('(4) the three REAL 1.4.1 setters stay, direct on the subtitle view', () => {
    const s = code();
    const arm = slice(
      s,
      'private fun applySubtitleStyle() {',
      'subtitleView.setStyle(',
      'applySubtitleStyle',
    );
    // The user's choice outranks embedded VTT CSS (S-mobile-once-14/14b law)
    // and the fraction picker keeps working — both die if these are dropped.
    expect(arm).toContain('subtitleView.setApplyEmbeddedStyles(false)');
    expect(arm).toContain('subtitleView.setApplyEmbeddedFontSizes(false)');
    expect(arm).toContain('subtitleView.setFractionalTextSize(subtitleTextSizeFraction)');
  });

  it('(5) re-adopt law intact: setupPlayerView re-applies; the gate still leads; offset rides translationY', () => {
    const s = code();
    const setup = slice(s, 'private fun setupPlayerView() {', 'private fun initializePlayer(', 'setupPlayerView');
    expect(setup).toContain('addView(playerView)');
    expect(setup.indexOf('applySubtitleStyle()')).toBeGreaterThan(setup.indexOf('addView(playerView)'));
    const arm = slice(s, 'private fun applySubtitleStyle() {', 'fun setAutoPlay(', 'applySubtitleStyle');
    // No style until the user chooses — stock rendering untouched (same law
    // as the stored-rate arm): the gate is the FIRST statement.
    expect(arm).toMatch(/^private fun applySubtitleStyle\(\) \{\s*\n\s*if \(!subtitleStyleApplied\) return/);
    // The vertical offset still rides plain View translationY inside post{}.
    const offset = slice(s, 'subtitleView.post {', '}\n\n    fun setAutoPlay(', 'translationY');
    expect(offset).toContain('subtitleView.translationY = -subtitleOffsetFraction * subtitleView.height');
  });

  it('(6) the Media3 1.4.1 pin stays put (the cure rides 1.4.1 real surface)', () => {
    const gradle = read('android/app/build.gradle', GRADLE);
    expect(gradle).toContain('androidx.media3:media3-exoplayer:1.4.1');
    expect(gradle).toContain('androidx.media3:media3-ui:1.4.1');
  });
});
