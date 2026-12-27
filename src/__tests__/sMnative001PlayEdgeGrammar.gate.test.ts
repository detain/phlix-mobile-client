/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative001PlayEdgeGrammar.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-001 (finding mobile-native-001): the iOS play/pause edge was
// OPTIMISTIC. The loadVideo autoplay arm and the @objc play()/pause()
// commands minted 'play'/'pause' frames themselves — and the docblock at the
// foot of the src arm justified it with a false premise ("AVPlayer has no KVO
// edge for play()"): AVPlayer.timeControlStatus IS KVO-observable. The lie
// cost real state: a failed load had already announced 'play', JS latched
// isPlaying=true, and the progress reporter kept posting paused:false against
// a dead player (the server's resume row said "watching" forever).
//
// The cure moves the emissions to the honest source — a timeControlStatus KVO
// handler armed in loadVideo and stripped in cleanup — mirrors Android's
// onIsPlayingChanged gate, and adds a corrective 'pause' edge on the
// failed-status arm (emitted alongside onError, unconditionally: whether
// timeControlStatus also transitions around a failure is not contractual,
// and JS handles a repeat 'pause' idempotently).
//
// Swift is un-runnable in this venue (E3-native law: no Xcode target in CI),
// so — following the sNative02Grammar / sMnative008 / sMnative012 precedent —
// the law rides as a source-shape pin battery in the fail-loud slice-helper
// idiom. codeLines() strips comments first, so prose can never satisfy a pin.
//
// Legs:
//   (1) The handler is the SOLE 'play' emitter in the file (count == 1, and
//       it lives inside the timeControlStatus branch).
//   (2) The branch maps .playing→'play' and .paused→'pause' in order, and
//       .waiting stays silent (default: break) — a stall is not a stop; stall
//       feedback keeps riding isPlaybackBufferEmpty ('buffering'), the same
//       pass-through Android's playWhenReady guard implements.
//   (3) The failed-status arm emits the corrective 'pause' AFTER the scrubbed
//       onError — the edge that resets the JS isPlaying mirror and stops the
//       paused:false flood.
//   (4) The command arms never mint edges: @objc play()/pause() and
//       applyAutoPlayState carry no onPlaybackEvent emission at all; they
//       only flip player state and let KVO announce it.
//   (5) loadVideo arms the observer exactly once per player and cleanup
//       strips it exactly once, BEFORE the release player?.pause() — so a src
//       switch or teardown can never fire a stray 'pause' for a discarded
//       player, and no outgoing AVPlayer is deallocated with a registered
//       observer.
//   (6) The false docblock is rewritten: the "no KVO edge" claim is gone from
//       the file and the superseding text states the truth.
//   (7) The whole-file 'pause' emission count is exactly 2 (handler +
//       corrective arm) — the optimistic-command shape cannot survive.
//   (8) Regression: the interruption/route-change stop guards still read
//       timeControlStatus != .paused (S-native-04 law intact; their 'pause'
//       now flows through the handler via pause()).
//
// Round-2 legs (r1 major + info cure):
//   (9) The terminal .paused of a finished item mints no 'pause' — the end
//       edge stays 'ended' (Android's playWhenReady exclusion mirrored): a
//       didFinishPlaying latch armed by playerDidFinishPlaying() BEFORE the
//       'ended' emission, cleared per load and on every honest re-start,
//       backed by an at-item-end test for the order where the KVO settle
//       beats the notification (ordering is not contractual).
//  (10) The handler reads the OBSERVED AVPlayer, not the live `player?`
//       property (r1 info hardening: a callback racing cleanup()'s strip
//       must not be answered with the new player's state).
//
// The JS-side consumption contract this grammar leans on (the 'pause' arm
// force-reporting paused:true and the progress mirror keying off isPlaying)
// is behavior-pinned in src/screens/__tests__/PlayerScreen.test.tsx
// ("S-mnative-001 failed-load corrective edge").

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
      `s-mnative-001 play-edge grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

describe('PhlixPlayerView.swift — timeControlStatus owns the play/pause edges (S-mnative-001)', () => {
  const raw = () => read('PhlixPlayerView.swift', SWIFT);
  const code = () => codeLines(raw());

  it('(1) the file contains exactly one \'play\' emission and it lives in the KVO handler', () => {
    const s = code();
    expect((s.match(/onPlaybackEvent\?\(\["event": "play"\]\)/g) ?? []).length).toBe(1);
    const handler = slice(
      s,
      'keyPath == "timeControlStatus"',
      'keyPath == "isPlaybackBufferEmpty"',
      'timeControlStatus handler',
    );
    expect(handler).toContain('onPlaybackEvent?(["event": "play"])');
  });

  it('(2) .playing maps to \'play\', .paused maps to \'pause\', .waiting stays silent', () => {
    const handler = slice(
      code(),
      'keyPath == "timeControlStatus"',
      'keyPath == "isPlaybackBufferEmpty"',
      'timeControlStatus handler',
    );
    const playingIdx = handler.indexOf('case .playing:');
    expect(playingIdx).toBeGreaterThan(-1);
    expect(handler.indexOf('onPlaybackEvent?(["event": "play"])')).toBeGreaterThan(playingIdx);
    const pausedIdx = handler.indexOf('case .paused:');
    expect(pausedIdx).toBeGreaterThan(playingIdx);
    expect(handler.indexOf('onPlaybackEvent?(["event": "pause"])')).toBeGreaterThan(pausedIdx);
    // The stall state must not announce a stop: the switch closes with a
    // silent default (covers .waiting and any future case).
    expect(handler).toMatch(/default:\s*\n\s*break/);
    expect(handler).not.toContain('"buffering"');
  });

  it('(3) the failed-status arm emits the corrective \'pause\' after the scrubbed onError', () => {
    const arm = slice(
      code(),
      'playerItem?.status == .failed',
      'keyPath == "timeControlStatus"',
      'failed-status arm',
    );
    // S-native-20 scrubbing stays intact...
    expect(arm).toContain('Self.scrubbedForLog(raw)');
    expect(arm).toContain('onError?(["error"');
    // ...and the corrective paused:true edge follows the error, inside the
    // same arm (this is the edge that resets JS isPlaying and force-reports
    // the resume point against a dead player).
    const errIdx = arm.indexOf('onError?(["error"');
    expect(arm.indexOf('onPlaybackEvent?(["event": "pause"])')).toBeGreaterThan(errIdx);
  });

  it('(4) the command arms mint no edges: play()/pause()/applyAutoPlayState carry no emission', () => {
    const play = slice(code(), '@objc func play() {', '@objc func seekTo', '@objc play()');
    expect(play).not.toContain('onPlaybackEvent');
    expect(play).toContain('player?.play()'); // still starts the player...
    const pause = slice(code(), '@objc func pause() {', '@objc func seekTo', '@objc pause()');
    expect(pause).not.toContain('onPlaybackEvent');
    expect(pause).toContain('player?.pause()'); // ...and stops it.
    const apply = slice(
      code(),
      'private func applyAutoPlayState()',
      'private static let signedUrlQueryPattern',
      'applyAutoPlayState',
    );
    expect(apply).not.toContain('onPlaybackEvent');
    // The autoPlay guards stay (idempotent settles — S-native-02 leg 3).
    expect(apply).toContain('player.timeControlStatus == .paused');
    expect(apply).toContain('player.timeControlStatus != .paused');
  });

  it('(5) loadVideo arms the observer once; cleanup strips it once, before the release pause', () => {
    const s = code();
    expect((s.match(/addObserver\(self, forKeyPath: "timeControlStatus"/g) ?? []).length).toBe(1);
    expect((s.match(/removeObserver\(self, forKeyPath: "timeControlStatus"/g) ?? []).length).toBe(1);
    const load = slice(s, 'private func loadVideo()', 'override func observeValue', 'loadVideo');
    expect(load).toContain('player?.addObserver(self, forKeyPath: "timeControlStatus"');
    const cleanup = slice(s, 'private func cleanup()', 'deinit {', 'cleanup');
    const stripIdx = cleanup.indexOf('player?.removeObserver(self, forKeyPath: "timeControlStatus")');
    expect(stripIdx).toBeGreaterThan(-1);
    const releaseIdx = cleanup.indexOf('player?.pause()');
    // Stripping BEFORE the release pause is what keeps a src switch/teardown
    // from firing a stray 'pause' edge for a player being discarded.
    expect(stripIdx).toBeLessThan(releaseIdx);
  });

  it('(6) the false docblock is rewritten: the "no KVO edge" claim is gone', () => {
    expect(raw()).not.toContain('has no KVO edge');
    // The superseding text states the truth the cure is built on.
    expect(raw()).toContain('timeControlStatus IS KVO-observable');
  });

  it('(7) the whole-file \'pause\' emission count is exactly 2 (handler + corrective arm)', () => {
    const s = code();
    expect((s.match(/onPlaybackEvent\?\(\["event": "pause"\]\)/g) ?? []).length).toBe(2);
  });

  it('(8) the interruption/route-change stop guards stay (S-native-04 law intact)', () => {
    const s = code();
    const interruption = slice(
      s,
      'func handleAudioSessionInterruption',
      'func handleAudioSessionRouteChange',
      'interruption arm',
    );
    expect(interruption).toContain('player.timeControlStatus != .paused');
    expect(interruption).toContain('pause()');
    const route = slice(
      s,
      'func handleAudioSessionRouteChange',
      'private func ensureAudioSession()',
      'route arm',
    );
    expect(route).toContain('player.timeControlStatus != .paused');
    expect(route).toContain('pause()');
  });

  it('(9) the terminal .paused of a finished item mints no \'pause\' — the end edge stays \'ended\' (r1 major)', () => {
    const s = code();
    // The latch exists and is scoped per-load: declared false, cleared at the
    // head of loadVideo, armed by playerDidFinishPlaying BEFORE the 'ended'
    // emission, and cleared again on every honest '.playing' re-start.
    expect(s).toContain('private var didFinishPlaying = false');
    const load = slice(s, 'private func loadVideo()', 'override func observeValue', 'loadVideo');
    expect(load).toContain('didFinishPlaying = false');
    const finish = slice(s, 'func playerDidFinishPlaying()', '#if os(iOS)', 'playerDidFinishPlaying');
    const latchIdx = finish.indexOf('didFinishPlaying = true');
    const endedIdx = finish.indexOf('onPlaybackEvent?(["event": "ended"])');
    expect(latchIdx).toBeGreaterThan(-1);
    expect(latchIdx).toBeLessThan(endedIdx); // latched before JS moves on
    const handler = slice(
      s,
      'keyPath == "timeControlStatus"',
      'keyPath == "isPlaybackBufferEmpty"',
      'timeControlStatus handler',
    );
    // '.playing' un-latches: a re-start after an end must announce again.
    const playingIdx = handler.indexOf('case .playing:');
    const clearIdx = handler.indexOf('didFinishPlaying = false', playingIdx);
    const playEmitIdx = handler.indexOf('onPlaybackEvent?(["event": "play"])', playingIdx);
    expect(clearIdx).toBeGreaterThan(playingIdx);
    expect(clearIdx).toBeLessThan(playEmitIdx);
    // '.paused' is guarded: the emission sits inside a condition that tests
    // BOTH the latch and the at-item-end helper (the two settle orders).
    const pausedIdx = handler.indexOf('case .paused:');
    const pauseEmitIdx = handler.indexOf('onPlaybackEvent?(["event": "pause"])', pausedIdx);
    expect(pauseEmitIdx).toBeGreaterThan(pausedIdx);
    const guard = handler.slice(pausedIdx, pauseEmitIdx);
    expect(guard).toContain('!didFinishPlaying');
    expect(guard).toContain('!Self.itemEndSettled(observed)');
    // The helper itself: bounded only by a real ready item at its end — an
    // unknown/live duration never counts as "at end".
    const helper = slice(s, 'private static func itemEndSettled', 'func playerDidFinishPlaying', 'itemEndSettled');
    expect(helper).toContain('item.status == .readyToPlay');
    expect(helper).toContain('duration.isFinite');
    expect(helper).toContain('duration > 0');
    expect(helper).toContain('position >= duration - 0.01');
    // Nothing else in the file may write the latch.
    expect((s.match(/didFinishPlaying = (true|false)/g) ?? []).length).toBe(4);
  });

  it('(10) the handler reads the observed AVPlayer, not the live player? property (r1 info)', () => {
    const handler = slice(
      codeLines(read('PhlixPlayerView.swift', SWIFT)),
      'keyPath == "timeControlStatus"',
      'keyPath == "isPlaybackBufferEmpty"',
      'timeControlStatus handler',
    );
    // A callback racing cleanup()'s strip must not be answered with the NEW
    // player's state — the switch is on the object KVO handed us.
    expect(handler).toContain('object as? AVPlayer');
    expect(handler).toContain('switch observed.timeControlStatus');
    expect(handler).not.toContain('switch player?.timeControlStatus');
  });
});
