/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/androidPlayerEventDispatch.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-native-05 round-1 MAJOR (verdict reviews/exec/issues/S-native-05-r1.md):
// source-shape pin over the Android player tick/dispatch laws, repo-style
// (source-shape gate, like androidPlayerLifecycle.gate.test.ts). It pins:
//   (a)-(e)  the tick-scheduling/detach-tidiness legs of the step,
//   (f)-(g)  the CRITICAL cure: the three event callbacks must be ASSIGNED
//            and dispatched under names the INSTALLED react-native 0.88.1
//            actually resolves — 'topX' keys whose values carry
//            registrationName 'onX' (the canonical direct-event shape used
//            by RN's own managers, e.g. SwipeRefreshLayoutManager
//            "topRefresh"->{"registrationName":"onRefresh"}; the pre-fix
//            {onX -> phasedRegistrationNames:{bubbled:onX}} shape inside the
//            DIRECT map has no registrationName, and every RN 0.88.1
//            resolution path — bridgeless dispatchNativeEvent.js :111 and the
//            legacy ReactFabric accumulateDirectDispatchesSingle — reads
//            ONLY registrationName, so nothing could ever reach the JS
//            handlers). reactTag = view id, the idiom ReactImageView /
//            SwipeRefreshLayoutManager use for interop events.
//
// Measured figures (regex battery of this file run against `git show`
// extractions, scratch one-shots): at the parent of the S-native-05
// implementation commit (b6adf19) legs (a)-(e) measured RED 5/5 and (f)-(g)
// RED 2/2; at the tip before THIS fix (f65dcf0) legs (a)-(e) were GREEN 5/5
// (the impl commit's tick cure) but (f)-(g) still RED 2/2 — the callbacks
// were declared and invoked but NEVER assigned (git log --all -S
// receiveEvent: zero hits; the dispatch leg never existed). At THIS fix
// commit the whole battery is GREEN 7/7. Device behavior remains
// disclosed-unmet (no emulator in this venue — static shape pins only).

import { readFileSync } from 'fs';
import * as path from 'path';

const VIEW = path.join(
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
const MANAGER = path.join(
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
  'PhlixPlayerViewManager.kt',
);
const TYPES = path.join(__dirname, '..', 'native', 'types.ts');
const SCREEN = path.join(__dirname, '..', 'screens', 'PlayerScreen.tsx');

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `android-player-event-dispatch pin cannot be measured: ${label} is missing — FAIL LOUD.`,
    );
  }
}

/** Body slice between two anchors; throws (fail-loud) if anchors absent. */
function slice(src: string, from: string, to: string, _label: string): string {
  // CI-sweep-1208 lint cure: `label` never entered the body (the anchor
  // expects carry the failure context). Underscored per the repo's
  // argsIgnorePattern '^_' law — call sites keep passing it as slice
  // documentation; behavior is byte-identical.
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

describe('PhlixPlayerView.kt — tick scheduling laws (S-native-05 legs a-e)', () => {
  const src = () => read('PhlixPlayerView.kt', VIEW);

  it('(a) the 1 Hz tick re-posts ONLY inside the isPlaying gate of progressRunnable', () => {
    const body = codeLines(slice(src(), 'private val progressRunnable', 'private fun emitProgress', 'progressRunnable'));
    const reposts = (body.match(/handler\.postDelayed\(this/g) ?? []).length;
    expect(reposts).toBe(1); // exactly one re-post, no unconditional tail-post
    const gateIdx = body.indexOf('if (p.isPlaying)');
    const postIdx = body.indexOf('handler.postDelayed(this');
    expect(gateIdx).toBeGreaterThan(-1); // the gate must exist...
    expect(postIdx).toBeGreaterThan(gateIdx); // ...and the re-post live INSIDE it
    // The re-post is not merely after the gate comment-wise — the gate opens
    // before it in source order (no postDelayed outside the guard block).
    expect(body.slice(0, gateIdx)).not.toMatch(/postDelayed\(this/);
    // File-wide: no other postDelayed(this anywhere (the tick is the only self-re-poster).
    const allFile = (src().match(/postDelayed\(this/g) ?? []).length;
    expect(allFile).toBe(1);
  });

  it('(b) onIsPlayingChanged is the sole arm/disarm point: removeCallbacks + conditional post', () => {
    const body = codeLines(slice(src(), 'override fun onIsPlayingChanged', 'override fun onPlayerError', 'onIsPlayingChanged'));
    expect(body).toMatch(/handler\.removeCallbacks\(progressRunnable\)/);
    const gateIdx = body.indexOf('if (isPlaying)');
    const postIdx = body.indexOf('handler.post(progressRunnable)');
    expect(gateIdx).toBeGreaterThan(-1);
    expect(postIdx).toBeGreaterThan(gateIdx); // armed only on the playing transition
    expect(body.slice(0, gateIdx)).not.toMatch(/handler\.post\(progressRunnable\)/);
  });

  it('(c) setSrc never kicks off the tick (onIsPlayingChanged owns arming)', () => {
    const body = slice(src(), 'fun setSrc(src: String)', 'private fun buildMediaItem', 'setSrc');
    expect(body).not.toMatch(/handler\.post\(progressRunnable\)/);
    expect(body).not.toMatch(/postDelayed\(progressRunnable/);
  });

  it('(d) releasePlayer cancels the tick AND clears the PlayerView binding', () => {
    const body = codeLines(slice(src(), 'private fun releasePlayer()', 'fun onDropViewInstance', 'releasePlayer'));
    expect(body).toMatch(/handler\.removeCallbacks\(progressRunnable\)/);
    expect(body).toMatch(/^\s*playerView\?\.player = null\s*$/m);
  });

  it('(e) onDropViewInstance does not duplicate the binding-clear leg', () => {
    const body = codeLines(slice(src(), 'fun onDropViewInstance()', 'override fun onDetachedFromWindow', 'onDropViewInstance'));
    expect(body).not.toMatch(/^\s*playerView\?\.player = null\s*$/m); // lives in releasePlayer alone
    expect(body).toMatch(/releasePlayer\(\)/); // and the drop path runs it
  });
});

describe('PhlixPlayerView.kt / PhlixPlayerViewManager.kt — live dispatch wiring (S-native-05 CRITICAL legs f-g)', () => {
  const view = () => read('PhlixPlayerView.kt', VIEW);
  const manager = () => read('PhlixPlayerViewManager.kt', MANAGER);

  it('(f) all three callbacks are ASSIGNED to dispatchDirectEvent with topX names', () => {
    const assignments = (view().match(/on(PlaybackEvent|Progress|Error) = \{ map -> dispatchDirectEvent\("(top\w+)", map\) \}/g) ?? []);
    expect(assignments.length).toBe(3);
    expect(view()).toMatch(/onPlaybackEvent = \{ map -> dispatchDirectEvent\("topPlaybackEvent", map\) \}/);
    expect(view()).toMatch(/onProgress = \{ map -> dispatchDirectEvent\("topProgress", map\) \}/);
    expect(view()).toMatch(/onError = \{ map -> dispatchDirectEvent\("topError", map\) \}/);
    // The dispatch helper itself: legacy module resolve + receiveEvent, with
    // reactTag sourced from the View id (RN 0.88.1 interop idiom) and a
    // main-thread arm (direct) / re-post arm (off-main).
    const helper = codeLines(slice(view(), 'private fun dispatchDirectEvent', '// M14: declared BEFORE init', 'dispatchDirectEvent'));
    expect(helper).toMatch(/context as\? ReactContext/);
    expect(helper).toMatch(/getJSModule\(RCTEventEmitter::class\.java\)/);
    expect(helper).toMatch(/val reactTag = id/);
    expect((helper.match(/receiveEvent\(reactTag, eventName, params\)/g) ?? []).length).toBe(2);
    expect(helper).toMatch(/myLooper\(\) === android\.os\.Looper\.getMainLooper\(\)/);
    expect(helper).toMatch(/handler\.post \{/);
    // RCTEventEmitter import is now load-bearing (r1: imported-but-unused).
    expect(view()).toMatch(/^import com\.facebook\.react\.uimanager\.events\.RCTEventEmitter$/m);
  });

  it('(g) every emitted name resolves under the manager registration RN 0.88.1 accepts', () => {
    // Manager: canonical {topX -> {registrationName: onX}} — no bubbling
    // shape may survive inside the direct map (it resolved nothing).
    const directFn = codeLines(slice(manager(), 'override fun getExportedCustomDirectEventTypeConstants', 'override fun receiveCommand', 'getExportedCustomDirectEventTypeConstants'));
    expect(directFn).not.toMatch(/phasedRegistrationNames/);
    const entries = [...directFn.matchAll(/\.put\("(top\w+)", MapBuilder\.of\("registrationName", "(on\w+)"\)\)/g)];
    const byName = new Map(entries.map((m) => [m[1], m[2]]));
    expect([...byName.keys()].sort()).toEqual(['topError', 'topPlaybackEvent', 'topProgress']);
    expect([...byName.values()].sort()).toEqual(['onError', 'onPlaybackEvent', 'onProgress']);
    // View dispatches exactly the manager's keys — no orphan names either way.
    const emitted = [...view().matchAll(/dispatchDirectEvent\("(top\w+)"/g)].map((m) => m[1]);
    expect([...new Set(emitted)].sort()).toEqual(['topError', 'topPlaybackEvent', 'topProgress']);
    // The registrationName values are the JS prop names actually declared and
    // passed: src/native/types.ts (PhlixPlayerViewProps) + PlayerScreen.tsx.
    const types = read('src/native/types.ts', TYPES);
    const screen = read('PlayerScreen.tsx', SCREEN);
    for (const prop of ['onPlaybackEvent', 'onProgress', 'onError']) {
      expect(byName.has('top' + prop.replace(/^on/, ''))).toBe(true);
      expect(types).toContain(`${prop}?:`);
      expect(screen).toContain(`${prop}={`);
    }
    // Payload contract (no renames): seconds-based currentTime/duration on
    // the progress SSOT; event/error keys on the state + error emissions.
    const emit = codeLines(slice(view(), 'private fun emitProgress', 'private val handler', 'emitProgress'));
    expect(emit).toMatch(/putDouble\("currentTime", p\.currentPosition \/ 1000\.0\)/);
    expect(emit).toMatch(/putDouble\("duration", p\.duration\.coerceAtLeast\(0\) \/ 1000\.0\)/);
    expect(emit).toMatch(/onProgress\?\.invoke\(map\)/);
    expect(view()).toMatch(/putString\("event", /);
    expect(view()).toMatch(/putString\("error", message\)/);
  });
});
