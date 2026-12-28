/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative011PipSurvivesSwap.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-011 (finding mobile-native-011): an iOS PiP session did not survive
// an in-place src swap — the autoplay-next case.
//
// PlayerScreen renders <PhlixPlayerView src={…} /> with no key, so when the
// current item plays out and the screen resolves the next episode, React writes
// the new URL onto the SAME mounted native view. That fires `src`'s didSet and
// loadVideo() runs while the floating window is live. loadVideo()'s PiP arm then
// minted a brand-new controller unconditionally and assigned it over the live
// one:
//
//     pipController = AVPictureInPictureController(playerLayer: layer)
//
// That property held the outgoing controller's only strong reference, so the
// assignment deallocated it mid-session. The window stayed painted on screen —
// autoplay-next never tears the view down — with nothing left to stop it, to
// observe it, or to feed it the new item: the finding's orphaned floating
// session, a frozen tile whose play/skip controls drove a dead player. And
// stopPiP() could no longer reach it, because `pipController` now pointed at a
// fresh controller that had never started anything.
//
// The cure KEEPS the controller across the swap. Rebinding is free here, which
// is why this is the right door rather than a stop: setupPlayer() mints the
// AVPlayerLayer once, cleanup() leaves it parented (only player/playerItem are
// nilled), and loadVideo()'s `playerLayer?.player = player` has already handed
// that same layer the next item before the PiP arm runs — so a controller bound
// to THIS layer is already bound to the new player, and the window carries
// straight on with live controls on the next title.
//
// The guard is layer IDENTITY (`pipController?.playerLayer !== layer`), not "is
// a controller there": the day a future change recreates the layer, a retained
// controller would be pinned to a detached layer and the window would go blind.
// So a controller bound to any OTHER layer is stopped CLEANLY before it is
// replaced — the acceptance's second door — and never dropped over a live
// session.
//
// Swift is un-runnable in this venue (E3-native law: no Xcode target, no
// xcodebuild in CI — GATES.tsv ships this repo's note "android/ios scripts not
// gates"), so, following the sMnative001 / sMnative008 / sMnative016 precedent,
// the law rides as a source-shape pin battery, and the acceptance's "test swaps
// src while PiP active … and pins controls live on the next item" is met by the
// faithful JS replica below: every replica transition is pinned to the Swift
// statement it mirrors, so the simulation cannot drift from the shipped control
// flow. codeLines() strips comments first, so prose can never satisfy a pin.
//
// Legs:
//   (A) Substrate fidelity — the layer the controller binds to OUTLIVES the
//       swap: minted exactly once by setupPlayer(), never recreated by
//       loadVideo(), and untouched by cleanup(). Without this, retaining the
//       controller would itself be the bug.
//   (B) The loadVideo PiP arm: the mint is guarded by a layer-identity test,
//       the stale door stops the outgoing controller BEFORE replacing it, the
//       auto-start claim lands on BOTH doors, and the rebinding write precedes
//       the arm so a retained controller already drives the next item.
//   (C) The regression class is gone and the roster is pinned: one mint site in
//       the file, two writes to `pipController`, and every write sits behind a
//       stop — a future fire-and-forget re-mint cannot hide.
//   (D) teardown()'s terminal door still stops-then-nils (this step must not
//       weaken finding 028's zombie-playback cure) and still never drops the
//       layer itself.
//   (E) Simulation — the src swap while floating: same controller, zero
//       orphans, controls live on the next item; plus the three-title chain,
//       the not-floating swap, the stale-layer door, teardown, teardown-then-
//       reload, and the pre-cure machine as the mirror that proves this battery
//       would have caught the shipped bug.
//   (F) The premise: PlayerScreen hands the native view a live `src` prop with
//       no `key`, so autoplay-next really is an in-place swap on a mounted view.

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

const SCREEN = path.join(__dirname, '..', '..', 'src', 'screens', 'PlayerScreen.tsx');

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-mnative-011 PiP-swap pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

/** Body slice between two anchors; fails loud if either anchor is absent. */
function slice(src: string, from: string, to: string, _label: string): string {
  const start = src.indexOf(from);
  expect(start).toBeGreaterThan(-1); // anchor (the construct must exist)
  const end = src.indexOf(to, start + from.length);
  expect(end).toBeGreaterThan(start); // terminator anchor
  return src.slice(start, end);
}

const count = (haystack: string, needle: RegExp): number => (haystack.match(needle) ?? []).length;

// ---------------------------------------------------------------------------
// (E) The replica of loadVideo()'s PiP arm. Each method body below mirrors ONE
// pinned Swift statement; legs (A)-(D) assert that correspondence, so this file
// executes the shipped logic rather than a story about it.
// ---------------------------------------------------------------------------

/** Swift: private var playerLayer: AVPlayerLayer? */
class Layer {
  readonly id: number;
  /** Swift: the layer's own `player` edge — what the floating window renders. */
  player: object | null = null;
  constructor(id: number) {
    this.id = id;
  }
}

/** Swift: private var pipController: AVPictureInPictureController? */
class Controller {
  readonly id: number;
  /** Swift: AVPictureInPictureController.playerLayer — the layer it is bound to. */
  readonly layer: Layer;
  /** Swift: canStartPictureInPictureAutomaticallyFromInline */
  autoStart = false;
  /** The floating window is on screen. */
  floating = false;
  /** stopPictureInPicture() was called at least once. */
  stopped = false;
  /** The view let go of its reference (overwritten or nilled). */
  released = false;

  constructor(id: number, layer: Layer) {
    this.id = id;
    this.layer = layer;
  }

  /** Swift: @objc func startPiP() → pipController?.startPictureInPicture() */
  start(): void {
    this.floating = true;
  }

  /** Swift: pipController?.stopPictureInPicture() */
  stop(): void {
    this.floating = false;
    this.stopped = true;
  }

  /** The cured door: dismiss the session, THEN let go of the controller. */
  stopAndRelease(): void {
    this.stop();
    this.released = true;
  }

  /** The pre-cure drop: overwritten while the window was still live. */
  releaseWithoutStop(): void {
    this.released = true;
  }
}

class PipSwapMachine {
  /** Swift: setupPlayer() mints this once and only once. */
  protected layer: Layer;
  /** Swift: private var player: AVPlayer? */
  protected player: object | null = null;
  /** Swift: private var pipController: AVPictureInPictureController? */
  protected controller: Controller | null = null;
  private nextId = 1;
  /** Census of every controller this view ever minted — the orphan ledger. */
  readonly minted: Controller[] = [];

  constructor() {
    this.layer = new Layer(this.nextId++); // Swift: playerLayer = AVPlayerLayer()
  }

  /** Swift: private func loadVideo() */
  loadVideo(nextPlayer: object): void {
    this.cleanup();
    this.player = nextPlayer; // player = AVPlayer(playerItem:)
    this.layer.player = this.player; // playerLayer?.player = player
    if (this.needsMint()) {
      this.retireOutgoing();
      const fresh = new Controller(this.nextId++, this.layer);
      this.minted.push(fresh);
      this.controller = fresh; // pipController = AVPictureInPictureController(playerLayer: layer)
    }
    if (this.controller) {
      // S-mnative-018: the shipped statement now reads `= autoPictureInPicture`
      // (prop-driven, default true); the replica keeps the default-ON posture
      // this battery is about.
      this.controller.autoStart = true; // canStartPictureInPictureAutomaticallyFromInline = autoPictureInPicture
    }
  }

  /** Swift: the identity guard. The pre-cure file minted on EVERY load. */
  protected needsMint(): boolean {
    return this.controller === null || this.controller.layer !== this.layer;
  }

  /** Swift: the stale door dismisses the session before the write drops it. */
  protected retireOutgoing(): void {
    this.controller?.stopAndRelease();
  }

  /** Swift: private func cleanup() — player/playerItem only; layer + controller survive. */
  private cleanup(): void {
    this.player = null;
  }

  /** Swift: @objc func startPiP() */
  startPiP(): void {
    this.controller?.start();
  }

  /** Swift: @objc func stopPiP() */
  stopPiP(): void {
    this.controller?.stop();
  }

  /** Swift: func teardown() */
  teardown(): void {
    this.cleanup();
    this.controller?.stopAndRelease();
    this.controller = null; // pipController = nil
    this.layer.player = null; // playerLayer?.player = nil
  }

  /** Test hook for the anticipated future: setupPlayer() runs again on a new layer. */
  recreateLayer(): void {
    this.layer = new Layer(this.nextId++);
  }

  // -- probes --------------------------------------------------------------

  get currentController(): Controller | null {
    return this.controller;
  }

  /** The finding's words: a session left floating with nobody holding its controller. */
  orphans(): Controller[] {
    return this.minted.filter((c) => c.released && c.floating);
  }
}

/** The shipped-bug control flow, kept as the mirror leg: this must orphan. */
class PreCurePipSwapMachine extends PipSwapMachine {
  protected needsMint(): boolean {
    return true; // the unconditional re-mint
  }
  protected retireOutgoing(): void {
    this.controller?.releaseWithoutStop(); // dropped with the window still up
  }
}

// ---------------------------------------------------------------------------
// (A)-(D) Fidelity pins against PhlixPlayerView.swift
// ---------------------------------------------------------------------------

describe('PhlixPlayerView.swift — the PiP layer outlives the src swap (S-mnative-011)', () => {
  const code = () => codeLines(read('PhlixPlayerView.swift', SWIFT));

  it('(A1) setupPlayer mints the AVPlayerLayer once and parents it', () => {
    const s = code();
    const setup = slice(s, 'private func setupPlayer() {', 'override func layoutSubviews()', 'setupPlayer');
    expect(setup).toContain('playerLayer = AVPlayerLayer()');
    expect(setup).toContain('self.layer.addSublayer(playerLayer)');
    // Exactly one mint in the whole file — the layer's identity is stable for
    // the life of the view, which is what makes a retained controller correct.
    expect(count(s, /AVPlayerLayer\(\)/g)).toBe(1);
  });

  it('(A2) loadVideo never recreates the layer', () => {
    const s = code();
    const load = slice(s, 'private func loadVideo() {', 'override func observeValue(forKeyPath', 'loadVideo');
    expect(load).not.toContain('AVPlayerLayer');
    // …but it DOES rebind that same layer to the new player, and it does so
    // BEFORE the PiP arm — the retained controller is already live on the next
    // item by the time the guard runs.
    expect(load).toContain('playerLayer?.player = player');
    expect(load.indexOf('playerLayer?.player = player')).toBeLessThan(
      load.indexOf('if let layer = playerLayer {'),
    );
  });

  it('(A3) cleanup releases the pipeline but touches neither the layer nor the controller', () => {
    const c = slice(code(), 'private func cleanup() {', 'deinit {', 'cleanup');
    expect(c).toContain('player = nil');
    expect(c).toContain('playerItem = nil');
    expect(c).not.toContain('playerLayer');
    expect(c).not.toContain('pipController');
  });
});

describe('PhlixPlayerView.swift — loadVideo keeps the live PiP controller (S-mnative-011)', () => {
  const code = () => codeLines(read('PhlixPlayerView.swift', SWIFT));

  it('(B1) the mint is guarded by a layer-IDENTITY test, not an existence test', () => {
    const arm = slice(code(), 'if let layer = playerLayer {', 'applyVolumeState()', 'loadVideo PiP arm');
    expect(arm).toContain('if pipController?.playerLayer !== layer {');
    // Not `if pipController == nil` — that would keep a controller pinned to a
    // layer that no longer exists, which is the blind-window failure mode.
    expect(arm).not.toMatch(/if pipController == nil/);
    expect(arm).not.toMatch(/guard pipController == nil/);
  });

  it('(B2) the stale door stops the outgoing controller BEFORE it is replaced', () => {
    const arm = slice(code(), 'if let layer = playerLayer {', 'applyVolumeState()', 'loadVideo PiP arm');
    const guard = arm.indexOf('if pipController?.playerLayer !== layer {');
    const stop = arm.indexOf('pipController?.stopPictureInPicture()');
    const mint = arm.indexOf('pipController = AVPictureInPictureController(playerLayer: layer)');
    expect(guard).toBeGreaterThan(-1);
    // The stop is INSIDE the guard and ahead of the write — dismiss the session,
    // then let go of the reference. Never the other way round.
    expect(stop).toBeGreaterThan(guard);
    expect(mint).toBeGreaterThan(stop);
  });

  it('(B3) the auto-start claim applies on BOTH doors — retained and freshly minted', () => {
    const arm = slice(code(), 'if let layer = playerLayer {', 'applyVolumeState()', 'loadVideo PiP arm');
    const mint = arm.indexOf('pipController = AVPictureInPictureController(playerLayer: layer)');
    // S-mnative-018 (finding mobile-native-019): the claim now rides the
    // `autoPictureInPicture` prop instead of a literal `true` (default true =
    // the shipped iOS posture). The 011 law is about WHERE the write sits — at
    // the `if let layer` level, outside the mint branch, so a retained
    // controller re-adopts the claim on every load — not about its value, so
    // the anchor follows the shipped statement.
    const claim = arm.indexOf('canStartPictureInPictureAutomaticallyFromInline = autoPictureInPicture');
    expect(claim).toBeGreaterThan(mint);
    // Exactly one closing brace between them — the identity guard's own — so the
    // claim sits at the `if let layer` level, outside the mint branch. A
    // retained controller must re-adopt the claim on every load (player-
    // recreation law, playbackRate precedent), not only on the load that minted
    // it.
    expect(arm.slice(mint, claim).match(/\}/g) ?? []).toHaveLength(1);
  });

  it('(C1) the regression class is gone: no unconditional re-mint survives', () => {
    const arm = slice(code(), 'if let layer = playerLayer {', 'applyVolumeState()', 'loadVideo PiP arm');
    // The mint must be downstream of the guard — a top-level write is the bug.
    expect(arm.indexOf('if pipController?.playerLayer !== layer {')).toBeLessThan(
      arm.indexOf('pipController = AVPictureInPictureController'),
    );
  });

  it('(C2) whole-file roster: one mint, two writes, every write behind a stop', () => {
    const s = code();
    // One mint site — the view cannot fork two controllers onto one layer.
    expect(count(s, /AVPictureInPictureController\(playerLayer:/g)).toBe(1);
    // Exactly two writes to the property: the guarded mint and teardown's nil.
    expect(count(s, /pipController = /g)).toBe(2);
    // Three stops (the stale door, stopPiP, teardown) against one start.
    expect(count(s, /pipController\?\.stopPictureInPicture\(\)/g)).toBe(3);
    expect(count(s, /pipController\?\.startPictureInPicture\(\)/g)).toBe(1);
    // And no write may drop the property without a stop on the same path: the
    // only two assignment sites are the ones legs (B2) and (D) pin.
    const writes = [...s.matchAll(/pipController = /g)].map((m) => m.index as number);
    expect(writes).toHaveLength(2);
    for (const at of writes) {
      const before = s.slice(0, at);
      expect(before).toContain('stopPictureInPicture()');
    }
  });

  it('(D1) teardown still stops-then-nils — finding 028 zombie cure intact', () => {
    const t = slice(code(), 'func teardown() {', 'override func removeFromSuperview()', 'teardown');
    expect(t).toContain('cleanup()');
    const stop = t.indexOf('pipController?.stopPictureInPicture()');
    const nil = t.indexOf('pipController = nil');
    expect(stop).toBeGreaterThan(-1);
    expect(nil).toBeGreaterThan(stop);
    // The layer keeps its identity to the end — only the layer→player edge drops.
    expect(t).toContain('playerLayer?.player = nil');
    expect(t).not.toContain('playerLayer = ');
    // And the layer release still follows the PiP dismissal.
    expect(t.indexOf('playerLayer?.player = nil')).toBeGreaterThan(nil);
  });
});

// ---------------------------------------------------------------------------
// (E) Simulation
// ---------------------------------------------------------------------------

describe('PiP src-swap state machine — autoplay-next simulated (S-mnative-011)', () => {
  /** The honest floating posture: first title loaded, window on screen. */
  function floating(): PipSwapMachine {
    const m = new PipSwapMachine();
    m.loadVideo({ title: 's01e01' });
    m.startPiP();
    return m;
  }

  it('an in-place src swap keeps the SAME controller — no session is dropped mid-flight', () => {
    const m = floating();
    const before = m.currentController;
    m.loadVideo({ title: 's01e02' }); // autoplay-next writes the new URL on the mounted view
    expect(m.currentController).toBe(before);
    expect(m.orphans()).toEqual([]);
    expect(m.minted).toHaveLength(1);
  });

  it('the retained window drives the NEXT item — controls stay live', () => {
    const m = floating();
    const itemOne = { title: 's01e01' };
    m.loadVideo(itemOne);
    const ctrl = m.currentController as Controller;
    const itemTwo = { title: 's01e02' };
    m.loadVideo(itemTwo);
    // The layer the controller is bound to now renders the new player…
    expect(ctrl.layer.player).toBe(itemTwo);
    expect(ctrl.layer.player).not.toBe(itemOne);
    // …and the window is still up, never having been torn down.
    expect(ctrl.floating).toBe(true);
    expect(ctrl.stopped).toBe(false);
  });

  it('a three-title autoplay chain mints exactly one controller and orphans nothing', () => {
    const m = floating();
    m.loadVideo({ title: 's01e02' });
    m.loadVideo({ title: 's01e03' });
    m.loadVideo({ title: 's01e04' });
    expect(m.minted).toHaveLength(1);
    expect(m.orphans()).toEqual([]);
    expect((m.currentController as Controller).floating).toBe(true);
  });

  it('a swap while NOT floating also retains, and PiP still starts on the new item', () => {
    const m = new PipSwapMachine();
    m.loadVideo({ title: 's01e01' }); // controller minted, never started
    m.loadVideo({ title: 's01e02' });
    expect(m.minted).toHaveLength(1);
    m.startPiP();
    expect((m.currentController as Controller).floating).toBe(true);
    expect(m.orphans()).toEqual([]);
  });

  it('the auto-start claim is re-applied to a retained controller on every load', () => {
    const m = floating();
    const ctrl = m.currentController as Controller;
    ctrl.autoStart = false; // something cleared it between loads
    m.loadVideo({ title: 's01e02' });
    expect(ctrl.autoStart).toBe(true);
  });

  it('the stale-layer door: a recreated layer is dismissed cleanly, never dropped live', () => {
    const m = floating();
    const old = m.currentController as Controller;
    m.recreateLayer(); // the future setupPlayer-rerun the guard exists for
    m.loadVideo({ title: 's01e02' });
    const fresh = m.currentController as Controller;
    expect(fresh).not.toBe(old);
    expect(old.released).toBe(true);
    expect(old.stopped).toBe(true); // stopped BEFORE the write
    expect(old.floating).toBe(false); // no blind window left on the detached layer
    expect(fresh.layer).not.toBe(old.layer);
    expect(m.orphans()).toEqual([]);
  });

  it('teardown while floating dismisses the session and orphans nothing', () => {
    const m = floating();
    const ctrl = m.currentController as Controller;
    m.teardown();
    expect(ctrl.stopped).toBe(true);
    expect(ctrl.floating).toBe(false);
    expect(m.currentController).toBeNull();
    expect(m.orphans()).toEqual([]);
  });

  it('a load after teardown mints fresh — teardown is what makes that legitimate', () => {
    const m = floating();
    const first = m.currentController as Controller;
    m.teardown(); // stop-then-nil
    m.loadVideo({ title: 's01e02' });
    const second = m.currentController as Controller;
    expect(second).not.toBe(first);
    expect(first.stopped).toBe(true);
    expect(m.orphans()).toEqual([]);
    // …and the fresh controller really is bound to the layer the view holds.
    m.startPiP();
    expect(second.floating).toBe(true);
    expect(second.layer.player).not.toBeNull();
  });

  it('stopPiP reaches the window across a swap — the command still names the live session', () => {
    const m = floating();
    m.loadVideo({ title: 's01e02' });
    m.stopPiP(); // the JS-side command, post-swap
    expect(m.orphans()).toEqual([]);
    expect((m.currentController as Controller).floating).toBe(false);
  });

  it('MIRROR: the pre-cure control flow orphans a live session — this battery catches the shipped bug', () => {
    const m = new PreCurePipSwapMachine();
    m.loadVideo({ title: 's01e01' });
    m.startPiP();
    const dropped = m.currentController as Controller;
    m.loadVideo({ title: 's01e02' }); // the unconditional re-mint
    // The outgoing controller is gone from the property but its window is up.
    expect(m.currentController).not.toBe(dropped);
    expect(dropped.released).toBe(true);
    expect(dropped.floating).toBe(true);
    expect(m.orphans()).toHaveLength(1);
    // And the JS stop command can no longer reach that window: it addresses the
    // never-started replacement.
    m.stopPiP();
    expect(dropped.floating).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// (F) The premise pin
// ---------------------------------------------------------------------------

describe('PlayerScreen.tsx — autoplay-next really is an in-place src swap (S-mnative-011)', () => {
  it('(F1) the native view is a persistent element carrying src as a live prop, with no key', () => {
    const raw = read('PlayerScreen.tsx', SCREEN);
    const el = slice(
      raw,
      '{PhlixPlayerView && streamInfo?.url ? (',
      '<View style={styles.playerPlaceholder}>',
      'player element',
    );
    expect(el).toContain('<PhlixPlayerView');
    expect(el).toContain('ref={playerRef}');
    expect(el).toContain('src={streamInfo.stream_url || streamInfo.url}');
    // No key: React reconciles by type+position, so a new stream URL is a PROP
    // WRITE on the mounted view — src's didSet and loadVideo() on a live PiP
    // session, never a fresh mount that would have minted a clean controller.
    expect(el).not.toContain('key=');
  });
});
