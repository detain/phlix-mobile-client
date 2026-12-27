/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sNative02Grammar.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-native-02 round-1 MAJOR (verdict reviews/exec/issues/S-native-02-r1.md):
// the S-native-02 landing delivered the four player laws but minted no CI
// teeth — the suites its commit message cited pass 124/124 byte-identically
// at the parent, so all four laws could silently regress with a fully-green
// CI. This is the repo's established cure for exactly that situation
// (Kotlin/Swift are un-runnable in this venue — swiftc/kotlinc/gradle absent,
// the laws runtime-observable only): a source-shape pin battery in the
// fail-loud slice-helper idiom recorded in androidPlayerEventDispatch.gate
// .test.ts (the S-native-05 round-1 MAJOR cure) and
// androidPlayerLifecycle.gate.test.ts. It pins:
//   (1) Android onIsPlayingChanged — the 'pause' emission lives INSIDE the
//       `else if (player?.playWhenReady != true)` guarded arm (a
//       STATE_BUFFERING stall edge keeps playWhenReady true, falls through
//       to the buffering/ready events and never masquerades as a user
//       pause; the blanket-else shape is convicted here);
//   (2) Android setAutoPlay — BOTH halves apply to the live player:
//       `currentAutoPlay = autoPlay` is stored BEFORE the player-nil
//       early-return (late settles survive) and the false settle calls
//       `p.pause()`; the old one-sided `if (autoPlay && player != null)`
//       shape is pinned ABSENT;
//   (3) iOS autoPlay/startPosition — real didSets re-applying to the LIVE
//       player: autoPlay routes through applyAutoPlayState() (itself
//       timeControlStatus-guarded, so settles are idempotent), startPosition
//       seeks a live player on positive settles; the pre-fix plain stored
//       props (`@objc var autoPlay: Bool = true` with no brace) cannot
//       satisfy the anchors and convict RED;
//   (4) iOS loadVideo — S-mnative-001 RE-ANCHORED this leg (see the note
//       below): the autoplay src arm starts the player WITHOUT minting an
//       optimistic 'play'; the deliberate-edge emissions ride the
//       timeControlStatus KVO handler armed in loadVideo (full battery:
//       sMnative001PlayEdgeGrammar.gate.test.ts). codeLines() strips
//       comments first so prose can never satisfy a pin.
//
// Device-QA note (disclosed INFO-2 of the same verdict): an Android
// autoPlay=false settling DURING a buffering stall emits no 'pause' edge
// where iOS's applyAutoPlayState does — Media3 already reports
// isPlaying=false in STATE_BUFFERING, so p.pause() flips no playing state
// and onIsPlayingChanged never fires. Rare path (Autoplay toggled off
// exactly during a stall), strictly closer to truth than the parent (which
// did nothing at all on false settles); named here for the device-build
// checklist rather than code churn.
//
// Measured figures: with only THIS file added at the parent of the
// S-native-02 landing (7b2e208, workflow-pinning commit), legs (1)-(4)
// measured RED 4/4. At the landing (d2cbcc9) the battery is GREEN 4/4.
// Mutation self-proof: checking out the parent PhlixPlayerView.kt at the
// tip (reverting legs 1+2 source shapes only) reddens exactly tests (1)
// and (2) with (3)+(4) green; restoring goes green.
//
// S-mnative-001 (finding mobile-native-001) later re-anchored leg (4): the
// timeControlStatus KVO handler, not the src arm, now owns the 'play' edge
// — the AVPlayer "has no KVO edge" premise the original leg pinned was
// false. The measured figures above describe the original S-native-02
// landing.

import { readFileSync } from 'fs';
import * as path from 'path';

const KT = path.join(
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

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-native-02 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

describe('PhlixPlayerView.kt — deliberate-stop pause grammar + two-half setAutoPlay (S-native-02 legs 1-2)', () => {
  const src = () => read('PhlixPlayerView.kt', KT);

  it('(1) the onIsPlayingChanged \'pause\' emission is inside the playWhenReady-guarded else-if arm', () => {
    const body = codeLines(
      slice(src(), 'override fun onIsPlayingChanged', 'override fun onPlayerError', 'onIsPlayingChanged'),
    );
    // The guard construct must exist...
    const gateIdx = body.indexOf('} else if (player?.playWhenReady != true) {');
    expect(gateIdx).toBeGreaterThan(-1);
    // ...and the 'pause' emission must live AFTER the gate opens (inside
    // the guarded arm), never before it (blanket-else survival check: the
    // pre-guard region is the tick arm + the 'play' arm only).
    const emitIdx = body.indexOf('putString("event", "pause")');
    expect(emitIdx).toBeGreaterThan(gateIdx);
    expect(body.slice(0, gateIdx)).not.toContain('putString("event", "pause")');
    // Context of the pass-through: the stall and terminal edges are
    // announced by onPlaybackStateChanged, which 'pause' now defers to.
    const state = codeLines(
      slice(src(), 'override fun onPlaybackStateChanged', 'override fun onIsPlayingChanged', 'onPlaybackStateChanged'),
    );
    expect(state).toContain('putString("event", "buffering")');
    expect(state).toContain('putString("event", "ready")');
    expect(state).toContain('putString("event", "ended")');
  });

  it('(2) setAutoPlay stores the prop before the player-nil return and pauses on the false settle; the one-sided shape is absent', () => {
    const body = codeLines(
      slice(src(), 'fun setAutoPlay(autoPlay: Boolean)', 'fun setStartPosition', 'setAutoPlay'),
    );
    // The prop is stored BEFORE any early-return: a settle that arrives
    // while player is still null must not be dropped (late settles
    // survive via currentAutoPlay; loadVideo/buildPlayer re-reads it).
    const storeIdx = body.indexOf('currentAutoPlay = autoPlay');
    const nilIdx = body.indexOf('val p = player ?: return');
    expect(storeIdx).toBeGreaterThan(-1);
    expect(nilIdx).toBeGreaterThan(storeIdx);
    // Both halves apply to the live player.
    expect(body).toMatch(/if \(autoPlay\) \{\s*\n\s*p\.play\(\)\s*\n\s*\} else \{\s*\n\s*p\.pause\(\)/);
    // The old one-sided true-only arm is gone from the whole function.
    expect(body).not.toMatch(/if \(autoPlay && player != null\)/);
    expect(body).not.toMatch(/autoPlay && player/);
  });
});

describe('PhlixPlayerView.swift — live prop re-application + autoplay \'play\' edge (S-native-02 legs 3-4)', () => {
  const src = () => read('PhlixPlayerView.swift', SWIFT);

  it('(3) autoPlay/startPosition are didSet props that re-apply to the live player', () => {
    // Pre-fix shape (`@objc var autoPlay: Bool = true` / no brace) misses
    // the anchor and fails loud — the didSet form is the law.
    const auto = codeLines(
      slice(src(), '@objc var autoPlay: Bool = true {', '@objc var startPosition', 'autoPlay didSet'),
    );
    expect(auto).toContain('didSet');
    expect(auto).toMatch(/guard oldValue != autoPlay else \{ return \}/);
    expect(auto).toContain('applyAutoPlayState()');

    const pos = codeLines(
      slice(src(), '@objc var startPosition: Double = 0 {', '@objc var subtitleUrl', 'startPosition didSet'),
    );
    expect(pos).toContain('didSet');
    expect(pos).toMatch(/guard oldValue != startPosition, startPosition > 0 else \{ return \}/);
    expect(pos).toMatch(/player\?\.seek\(to:/);

    // applyAutoPlayState is the single re-application route and it is
    // timeControlStatus-guarded both ways: idempotent settles, no
    // duplicate edges (true-settle while playing no-ops; false-settle
    // while paused no-ops).
    const apply = codeLines(
      slice(src(), 'private func applyAutoPlayState()', 'private static let signedUrlQueryPattern', 'applyAutoPlayState'),
    );
    expect(apply).toMatch(/if autoPlay \{/);
    expect(apply).toMatch(/player\.timeControlStatus == \.paused/);
    expect(apply).toMatch(/player\.timeControlStatus != \.paused/);
    expect(apply).toMatch(/player\.pause\(\)/);
  });

  it('(4) the loadVideo src arm starts autoplay WITHOUT minting the edge; the KVO handler carries it (S-mnative-001 re-anchor)', () => {
    const body = codeLines(
      slice(src(), 'private func loadVideo()', 'override func observeValue', 'loadVideo'),
    );
    // The src-settles-last autoplay arm still STARTS the player (JS
    // isPlaying/store/notification/server-report all key off the edge —
    // they just no longer get it minted before playback exists).
    const gateIdx = body.indexOf('if autoPlay {');
    expect(gateIdx).toBeGreaterThan(-1); // the gate exists...
    const playIdx = body.indexOf('player?.play()', gateIdx);
    expect(playIdx).toBeGreaterThan(gateIdx); // ...and it starts the player...
    // ...but mints no optimistic 'play': the pre-S-mnative-001 shape this
    // leg used to pin (the emission inside the arm) is now the convicted
    // defect — a failed load latched JS isPlaying=true against a dead
    // player and the reporter posted paused:false forever. The whole
    // loadVideo body is 'play'-emission-free.
    expect(body).not.toContain('onPlaybackEvent?(["event": "play"])');
    // The edge source is armed per load instead.
    expect(body).toContain('addObserver(self, forKeyPath: "timeControlStatus"');
    // And the handler that owns the honest edges lives in observeValue
    // (fully pinned by sMnative001PlayEdgeGrammar.gate.test.ts).
    const handler = slice(
      codeLines(src()),
      'keyPath == "timeControlStatus"',
      'keyPath == "isPlaybackBufferEmpty"',
      'timeControlStatus handler',
    );
    expect(handler).toContain('onPlaybackEvent?(["event": "play"])');
    expect(handler).toContain('onPlaybackEvent?(["event": "pause"])');
  });
});
