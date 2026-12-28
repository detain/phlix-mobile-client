/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMonce049SubtitleDelay.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Kotlin is un-runnable in this venue (E3-native law), so the
// Android twin of the subtitle-delay law rides as source-shape pins in the
// sMnative-008/-009/-010/-012 / s-monce-001 idiom: the parity between the JS
// specification (src/native/subtitleDelay.ts) and its Kotlin executor
// (SubtitleDelayDataSource.kt) is exactly the invariant a mock tree cannot
// convict — a rewritten behavior on one side and a drifted grammar on the
// other renders differently on the device while every JS test stays green.
// The pure JS behavior itself is driven in src/native/__tests__/
// subtitleDelay.test.ts; the store door in useSettingsStore.subtitleDelay.
// test.ts; the bridge census in NativeAudioSelectionBoundary.test.ts.
//
// S-monce-049 (finding phlix-mobile-once-066): caption delay/offset control
// on par with web. Web windows its cue list at render time
// (captionRenderTime(mediaTime, delay) = mediaTime − delay, S-ui-once-16);
// mobile paints cues from the times the VTT parser read, and Media3 1.4.1
// (the build.gradle pin) has no public per-cue timing hook on the render
// side (androidx.media3.textrenderer is 1.5+), so the delay executes at LOAD:
// SubtitleDelayDataSource re-stamps every cue by +delay as the sidecar bytes
// are read — the identical render window, computed at open instead of at
// tick. iOS cannot: AVPlayer's WebVTT layer exposes no public cue-timing
// API, so the name rides the labeled ANDROID_ONLY roster and the Platform
// guard (the once-14 divergence shape), disclosed in the Swift view.
//
// Legs:
//   (1) Grammar parity — the Kotlin CUE_TIMING_LINE carries the SAME stamp
//       shape as the JS regex (mm:ss optional-hours, 1..3-digit fraction,
//       settings column kept), and NEITHER twin end-anchors after (.*) —
//       an anchored `$` refuses CRLF lines in JS (`.` never crosses \r) and
//       the twins must share the CRLF law.
//   (2) Window parity — both twins normalize through the same numbers:
//       ±10 s clamp, 0.1 s quantize, non-finite refuses to 0.
//   (3) Execution law — the Kotlin loader gates on the WEBVTT signature and
//       streams EVERYTHING ELSE straight through the delegate (the video
//       container, HLS playlists/segments, audio must never be rewritten).
//   (4) Wiring — the factory is installed as the player's media-source
//       DataSource factory (so it sees every load), reads the delay lazily
//       from the stored view field, and setSubtitleDelay re-clamps
//       view-side (bridge input is untrusted) before re-arming the load.
//   (5) The manager arm dispatches the stored double.
//   (6) iOS honesty — NO setSubtitleDelay RCT_EXTERN_METHOD exists (a fake
//       iOS arm is the M-MOBILE-33 theater class), and the Swift sidecar
//       seam carries the disclosure note.
//   (7) Single-source law — the window/grid constants and the normalizer are
//       declared ONCE (src/native/subtitleDelay.ts); the store, the screen
//       door and the settings row import them, none re-declares ±10/0.1.
//   (8) Wire honesty — the /users/me/settings envelope gains NO invented
//       delay key (the contracts door; the once-14 doctrine): the account-
//       sync half of the acceptance waits on a server row, and nothing in
//       this step pretends otherwise.

import { readFileSync } from 'fs';
import * as path from 'path';

const ROOT = path.join(__dirname, '..', '..');

const JS_LAW = path.join(ROOT, 'src', 'native', 'subtitleDelay.ts');
const KOTLIN_LOADER = path.join(
  ROOT,
  'android',
  'app',
  'src',
  'main',
  'java',
  'com',
  'phlixmobile',
  'player',
  'SubtitleDelayDataSource.kt',
);
const KOTLIN_VIEW = path.join(
  ROOT,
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
const KOTLIN_MANAGER = path.join(
  ROOT,
  'android',
  'app',
  'src',
  'main',
  'java',
  'com',
  'phlixmobile',
  'player',
  'PhlixPlayerViewManager.kt',
);
const IOS_MANAGER = path.join(
  ROOT,
  'ios',
  'LocalPods',
  'PhlixPlayer',
  'PhlixPlayerViewManager.m',
);
const IOS_VIEW = path.join(
  ROOT,
  'ios',
  'LocalPods',
  'PhlixPlayer',
  'PhlixPlayerView.swift',
);
const PLAYER_SCREEN = path.join(ROOT, 'src', 'screens', 'PlayerScreen.tsx');
const SETTINGS_SCREEN = path.join(ROOT, 'src', 'screens', 'SettingsScreen.tsx');
const STORE = path.join(ROOT, 'src', 'stores', 'useSettingsStore.ts');
const USER_MANAGER = path.join(ROOT, 'src', 'api', 'UserManager.ts');

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-monce-049 delay pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

describe('S-monce-049 — the JS delay law is the specification', () => {
  const law = () => codeLines(read('subtitleDelay.ts', JS_LAW));

  it('(2a) the window and the grid are declared here, once', () => {
    const s = law();
    expect(s).toMatch(/SUBTITLE_DELAY_MAX_SECONDS = 10/);
    expect(s).toMatch(/SUBTITLE_DELAY_STEP_SECONDS = 0\.1/);
  });

  it('the captionRenderTime mirror matches web verbatim in shape', () => {
    const s = law();
    // Same refusal + same subtraction as captions.ts:307-309.
    expect(s).toMatch(
      /const delay = Number\.isFinite\(delaySeconds\) \? delaySeconds : 0;[\s\S]{0,80}return mediaTime - delay;/,
    );
  });
});

describe('S-monce-049 — the Kotlin twin mirrors the JS law (source-shape; Kotlin un-runnable here)', () => {
  const loader = () => read('SubtitleDelayDataSource.kt', KOTLIN_LOADER);
  const loaderCode = () => codeLines(loader());

  it('(1) cue-line grammar parity, including the shared CRLF tail law', () => {
    const js = read('subtitleDelay.ts', JS_LAW);
    const kt = loader();
    // Both twins: optional hours, 1..3-digit fraction, settings column kept.
    const stamp = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?`;
    expect(js).toContain(`(\\s*-->\\s*)(${stamp})`);
    expect(kt).toContain(`(\\s*-->\\s*)(${stamp})`);
    // Both twins carry the `[\s\S]*` tail rather than `(.*)`: `.` crosses no
    // \r in JS OR java.util.regex, so a bare-dot tail would capture the
    // settings column and silently drop the CRLF byte. Neither end-anchors
    // after it (an anchored `$` refuses a trailing \r outright).
    expect(js).toContain('([\\s\\S]*)');
    expect(kt).toContain('([\\s\\S]*)');
    expect(js).not.toMatch(/VTT_CUE_TIMING_LINE[\s\S]{0,300}\(\.\*\)\$\//);
    expect(kt).not.toMatch(/CUE_TIMING_LINE[\s\S]{0,400}\(\.\*\)/);
  });

  it('(2b) window parity: the same ±10 clamp, 0.1 quantize and non-finite refusal', () => {
    const s = loaderCode();
    expect(s).toMatch(/const val MAX_SECONDS = 10\.0/);
    expect(s).toMatch(/const val STEP_SECONDS = 0\.1/);
    expect(s).toMatch(/if \(!raw\.isFinite\(\)\) return 0\.0/);
    expect(s).toMatch(/raw\.coerceIn\(-MAX_SECONDS, MAX_SECONDS\)/);
    expect(s).toMatch(/\(clamped \* 10\)\.roundToInt\(\) \/ 10\.0/);
    // Zero-shift short-circuit mirrors the JS untouched-document law.
    expect(s).toMatch(/if \(shiftMs == 0\) return text/);
  });

  it('(3) only WEBVTT-signature loads are rewritten; everything else streams through', () => {
    const s = loaderCode();
    // The signature gate: optional BOM + the WEBVTT token.
    expect(s).toMatch(/"WEBVTT"\.toByteArray\(Charsets\.UTF_8\)/);
    expect(s).toMatch(/0xEF &&/);
    // Pass-through: the probe bytes go back first, then the delegate streams.
    expect(s).toMatch(/pending = signature/);
    expect(s).toMatch(/return delegate\.read\(buffer, offset, length\)/);
    // The rewritten arm serves from the re-stamped buffer only.
    expect(s).toMatch(/VttCueShift\.shift\(document, delaySecondsProvider\(\)\)/);
  });

  it('(4) the loader is installed as the media-source DataSource factory and reads the delay lazily', () => {
    const s = codeLines(read('PhlixPlayerView.kt', KOTLIN_VIEW));
    expect(s).toMatch(
      /\.setMediaSourceFactory\(\s*DefaultMediaSourceFactory\(context, SubtitleDelayDataSourceFactory\(context\) \{/,
    );
    expect(s).toMatch(/currentSubtitleDelaySeconds\s*\n?\s*\}\),/);
    // The stored field is the provider's only read — a mid-stream change
    // arms the NEXT load, which is what the command below deliberately
    // triggers when a subtitle is live.
    expect(s).toMatch(/private var currentSubtitleDelaySeconds: Double = 0\.0/);
  });

  it('(4b) setSubtitleDelay re-clamps view-side and re-arms the live sidecar load', () => {
    const s = codeLines(read('PhlixPlayerView.kt', KOTLIN_VIEW));
    expect(s).toMatch(/fun setSubtitleDelay\(delaySeconds: Double\)/);
    // Untrusted bridge input: non-finite refuses to 0, the window clamps —
    // the same numbers as the JS door (10.0 literals here, named constants
    // there, equal by the (2b) pins).
    expect(s).toMatch(/if \(!delaySeconds\.isFinite\(\)\) \{\s*0\.0\s*\} else \{\s*delaySeconds\.coerceIn\(-10\.0, 10\.0\)/);
    // Off / no live item: nothing to re-stamp, the next load arms it.
    expect(s).toMatch(/if \(src\.isEmpty\(\) \|\| currentSubtitleUrl\.isEmpty\(\)\) return/);
    // Live subtitle: rebuild the item so the parser re-reads the shifted
    // cue table (the disclosed divergence from S-mnative-012's selection-
    // only no-re-prepare law — a delay change is a CONTENT change).
    expect(s).toMatch(/p\.setMediaItem\(buildMediaItem\(src, currentSubtitleUrl\)\)/);
    expect(s).toMatch(/preparedSubtitleUrl = currentSubtitleUrl/);
  });

  it('(5) the manager arm dispatches the stored double', () => {
    const s = codeLines(read('PhlixPlayerViewManager.kt', KOTLIN_MANAGER));
    expect(s).toMatch(/"setSubtitleDelay" -> \{/);
    expect(s).toMatch(/view\.setSubtitleDelay\(args\.getDouble\(0\)\)/);
  });
});

describe('S-monce-049 — the iOS divergence stays labeled, never faked', () => {
  it('(6) NO setSubtitleDelay arm exists on the iOS bridge', () => {
    const manager = read('PhlixPlayerViewManager.m', IOS_MANAGER);
    // A fake iOS arm would be the silently-dropped/theater class the roster
    // law exists to delete — the name must be Android-only IN CODE, not
    // merely in prose.
    expect(manager).not.toMatch(/RCT_EXTERN_METHOD\(setSubtitleDelay/);
    const view = read('PhlixPlayerView.swift', IOS_VIEW);
    // And the sidecar seam says why, beside the once-14 styling disclosure.
    expect(view).toMatch(/no public cue-timing API/);
  });
});

describe('S-monce-049 — single source and wire honesty in the JS lanes', () => {
  it('(7) no lane re-declares the window: store, screen door and settings row import the law', () => {
    const store = read('useSettingsStore.ts', STORE);
    expect(store).toMatch(
      /import \{ normalizeSubtitleDelaySeconds \} from '\.\.\/native\/subtitleDelay';/,
    );
    expect(store).toMatch(/safe\[key\] = normalizeSubtitleDelaySeconds\(value\)/);
    expect(store).toMatch(/subtitleDelaySeconds: normalizeSubtitleDelaySeconds\(seconds\)/);

    const screen = read('PlayerScreen.tsx', PLAYER_SCREEN);
    expect(screen).toMatch(
      /import \{ normalizeSubtitleDelaySeconds \} from '\.\.\/native\/subtitleDelay';/,
    );
    expect(screen).toMatch(/normalizeSubtitleDelaySeconds\(subtitleDelaySeconds\)/);

    const settings = read('SettingsScreen.tsx', SETTINGS_SCREEN);
    expect(settings).toMatch(/SUBTITLE_DELAY_STEP_SECONDS,/,);
    expect(settings).toMatch(/formatSubtitleDelay\(subtitleDelaySeconds\)/);
    // The stepper moves by the shared grid on both arms, and the writes go
    // through the store door (never a bare set).
    expect(settings).toMatch(
      /setSubtitleDelaySeconds\(subtitleDelaySeconds - SUBTITLE_DELAY_STEP_SECONDS\)/,
    );
    expect(settings).toMatch(
      /setSubtitleDelaySeconds\(subtitleDelaySeconds \+ SUBTITLE_DELAY_STEP_SECONDS\)/,
    );
  });

  it('(8) the /users/me/settings envelope carries NO invented delay key', () => {
    const um = read('UserManager.ts', USER_MANAGER);
    const iface = um.slice(um.indexOf('export interface UserSettings'));
    const body = iface.slice(0, iface.indexOf('}'));
    // The contracts door (once-14 doctrine quoted in the store docblock):
    // the server whitelist has no delay field, so this step persists the
    // delay device-local and files NOTHING that would 200-and-drop.
    expect(body).not.toMatch(/delay|offset/i);
  });
});
