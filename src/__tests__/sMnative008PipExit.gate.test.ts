/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative008PipExit.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Native bridge-surface census over the real Swift/Kotlin/Gradle
// sources: no JS test renderer can execute or inspect a native arm, so the
// parsed source IS the observable and the law is the shape of the bridge.
// Not a behavior proxy.
//
// S-mnative-008 (finding mobile-native-008): Android's
// onPictureInPictureModeChanged fires its FALSE edge on BOTH ways out of the
// floating window, and the pre-cure MainActivity treated every false edge as
// "the user closed the window" — so tapping the expand arrow paused playback
// that should have carried on in the bigger surface.
//
// The cure makes the false edge only an ARM signal and renders the verdict
// from the activity's own posture: onResume (expand) settles it without a
// pause, onStop (the task moved; onUserLeaveHint is belt evidence) settles it
// WITH one. Kotlin has no CI-executable harness in this venue (no test
// source set, no robolectric dependency — same UNTESTED-in-CI disclosure the
// MainActivity header carries), so, following the S-mnative-013/027/033
// precedent, the law rides as a source-shape pin battery, and the
// acceptance's "test simulates both edges" is met by the faithful JS replica
// below: every replica transition is pinned to the Kotlin statement it
// mirrors, so the simulation cannot drift from the shipped control flow.
//
// Legs:
//   (A) Fidelity pins — MainActivity.kt (comments stripped, so prose can
//       never satisfy a code pin) carries the arm/resolve state machine:
//       the edge arms or settles by posture, onResume/onStop/onUserLeaveHint
//       feed it, resolve forwards once and only on dismissal evidence.
//   (B) The regression class is gone: no direct onPhlixPictureInPicture-
//       Dismissed() call survives inside the false-edge block, and the old
//       "documented hook for the user closed the window" comment — the one
//       that equated false with dismissal — has been rewritten.
//   (C) Simulation — both edges, in both callback orderings, plus the
//       dangling-arm, double-signal, Home-while-floating and later-unrelated-
//       stop cases.

import { readFileSync } from 'fs';
import * as path from 'path';

const ACTIVITY = path.join(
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
  'MainActivity.kt',
);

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

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-mnative-008 grammar pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

/** Tail slice from one anchor to end-of-file; fail-loud on missing anchor. */
function tail(src: string, from: string, _label: string): string {
  const start = src.indexOf(from);
  expect(start).toBeGreaterThan(-1); // anchor must exist
  return src.slice(start);
}

// ---------------------------------------------------------------------------
// (C) The replica of MainActivity's PiP exit state machine. Each method body
// below mirrors ONE pinned Kotlin block; the fidelity legs assert that
// correspondence, so this file executes the shipped logic rather than a
// story about it.
// ---------------------------------------------------------------------------

class PipExitMachine {
  /** Kotlin: private var phlixActivityResumed = false */
  private resumed = false;
  /** Kotlin: private var phlixPipExitArmed = false */
  private armed = false;
  /** Kotlin: private var phlixPipUserLeaveWitness = false */
  private leaveWitness = false;
  /** Kotlin: private var phlixPipOwner (null == no live owner to notify) */
  private owner: string | null = null;
  /** Count of onPhlixPictureInPictureDismissed() forwards (= pauses). */
  readonly forwards: string[] = [];

  /** Kotlin: enterPhlixPictureInPicture — owner registered only on a real entry edge. */
  enter(entered: boolean): void {
    this.owner = entered ? 'player-view' : null;
  }

  /** Kotlin: override fun onPictureInPictureModeChanged(isInPictureInPictureMode, ..) */
  onPictureInPictureModeChanged(isInPictureInPictureMode: boolean): void {
    if (!isInPictureInPictureMode) {
      if (this.resumed) {
        this.resolve(false);
        this.owner = null;
      } else {
        this.armed = true;
        this.leaveWitness = false;
      }
    }
  }

  /** Kotlin: override fun onResume() */
  onResume(): void {
    this.resumed = true;
    this.resolve(false);
  }

  /** Kotlin: override fun onPause() */
  onPause(): void {
    this.resumed = false;
  }

  /** Kotlin: override fun onStop() */
  onStop(): void {
    this.resumed = false;
    this.resolve(true);
  }

  /** Kotlin: override fun onUserLeaveHint() */
  onUserLeaveHint(): void {
    if (this.armed) this.leaveWitness = true;
  }

  /** Kotlin: private fun resolvePhlixPictureInPictureExit(dismissal) */
  private resolve(dismissal: boolean): void {
    if (!this.armed) return;
    this.armed = false;
    const witness = this.leaveWitness;
    this.leaveWitness = false;
    if (dismissal || witness) {
      if (this.owner !== null) this.forwards.push(this.owner);
    }
    this.owner = null;
  }

  /** Test-side probe: is a weak owner still registered (phlixPipOwner != null)? */
  get hasLiveOwner(): boolean {
    return this.owner !== null;
  }
}

describe('MainActivity.kt — PiP false edge is an ARM, not a dismissal (S-mnative-008)', () => {
  const code = () => codeLines(read('MainActivity.kt', ACTIVITY));

  it('(A1) the three state fields exist and start false', () => {
    const s = code();
    expect(s).toContain('private var phlixPipExitArmed = false');
    expect(s).toContain('private var phlixPipUserLeaveWitness = false');
    expect(s).toContain('private var phlixActivityResumed = false');
  });

  it('(A2) the false edge branches on the activity posture: settle when resumed, arm otherwise', () => {
    const s = code();
    const hook = slice(
      s,
      'override fun onPictureInPictureModeChanged(',
      'override fun onResume()',
      'onPictureInPictureModeChanged',
    );
    expect(hook).toContain('super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)');
    // Everything below rides INSIDE the false-edge guard.
    expect(hook).toContain('if (!isInPictureInPictureMode) {');
    // The posture test comes first, and its then-arm settles as EXPANSION.
    expect(hook).toContain('if (phlixActivityResumed) {');
    expect(hook.indexOf('resolvePhlixPictureInPictureExit(dismissal = false)')).toBeGreaterThan(
      hook.indexOf('if (phlixActivityResumed) {'),
    );
    // The else-arm only arms — and arms with a clean leave witness.
    expect(hook).toContain('phlixPipExitArmed = true');
    expect(hook).toContain('phlixPipUserLeaveWitness = false');
    expect(hook.indexOf('phlixPipExitArmed = true')).toBeGreaterThan(
      hook.indexOf('resolvePhlixPictureInPictureExit(dismissal = false)'),
    );
    // The expansion path drops the weak owner outright, so no stale
    // dismissal hook survives on a view that keeps playing fullscreen.
    expect(hook.indexOf('phlixPipOwner = null')).toBeGreaterThan(
      hook.indexOf('resolvePhlixPictureInPictureExit(dismissal = false)'),
    );
    expect(hook.indexOf('phlixPipOwner = null')).toBeLessThan(
      hook.indexOf('phlixPipExitArmed = true'),
    );
    // The true edge (entering PiP) must not touch the exit state at all.
    expect(hook).not.toMatch(/if \(isInPictureInPictureMode\)/);
  });

  it('(A3) onResume settles the armed edge as expansion; onStop settles it as dismissal', () => {
    const s = code();
    const resume = slice(s, 'override fun onResume() {', 'override fun onStop()', 'onResume');
    expect(resume).toContain('super.onResume()');
    expect(resume).toContain('phlixActivityResumed = true');
    expect(resume).toContain('resolvePhlixPictureInPictureExit(dismissal = false)');
    // The flag is raised BEFORE the verdict: the resolve must not read a stale posture.
    expect(resume.indexOf('phlixActivityResumed = true')).toBeLessThan(
      resume.indexOf('resolvePhlixPictureInPictureExit('),
    );

    const stop = slice(s, 'override fun onStop() {', 'override fun onUserLeaveHint()', 'onStop');
    expect(stop).toContain('super.onStop()');
    expect(stop).toContain('phlixActivityResumed = false');
    expect(stop).toContain('resolvePhlixPictureInPictureExit(dismissal = true)');
    expect(stop.indexOf('phlixActivityResumed = false')).toBeLessThan(
      stop.indexOf('resolvePhlixPictureInPictureExit('),
    );
  });

  it('(A3b) onPause clears the resumed posture — entering PiP pauses, and a flag that survived the floating session would read every dismissal as an expansion', () => {
    const s = code();
    const pause = slice(s, 'override fun onPause() {', 'override fun onStop()', 'onPause');
    expect(pause).toContain('super.onPause()');
    expect(pause).toContain('phlixActivityResumed = false');
    // onPause must come BEFORE onStop: the stop is the dismissal verdict,
    // and the posture has to be cleared by the time it renders.
    expect(s.indexOf('override fun onPause() {')).toBeLessThan(s.indexOf('override fun onStop() {'));
  });

  it('(A4) onUserLeaveHint records the witness only against an armed edge', () => {
    const s = code();
    const hint = tail(s, 'override fun onUserLeaveHint() {', 'onUserLeaveHint');
    expect(hint).toContain('super.onUserLeaveHint()');
    expect(hint).toContain('if (phlixPipExitArmed) phlixPipUserLeaveWitness = true');
    // Unconditional arming would let a Home press while a window is LIVE
    // condemn the next expand arrow — the pairing the acceptance demands.
    expect(hint).not.toMatch(/^\s*phlixPipUserLeaveWitness = true$/m);
  });

  it('(A5) resolve forwards once, only on dismissal evidence, and always drops the owner', () => {
    const s = code();
    const resolve = tail(s, 'private fun resolvePhlixPictureInPictureExit(dismissal: Boolean) {', 'resolve');
    // One verdict per edge.
    expect(resolve).toContain('if (!phlixPipExitArmed) return');
    expect(resolve.indexOf('phlixPipExitArmed = false')).toBeLessThan(
      resolve.indexOf('phlixPipOwner?.get()?.onPhlixPictureInPictureDismissed()'),
    );
    // The witness is folded in with the posture evidence, not instead of it.
    expect(resolve).toContain('if (dismissal || leaveWitness) {');
    expect(resolve).toContain('phlixPipOwner?.get()?.onPhlixPictureInPictureDismissed()');
    // And the owner drops OUTSIDE that branch: an expanded view must never
    // keep a live dismissal hook.
    const forwardAt = resolve.indexOf('phlixPipOwner?.get()?.onPhlixPictureInPictureDismissed()');
    const dropAt = resolve.indexOf('phlixPipOwner = null', forwardAt);
    expect(dropAt).toBeGreaterThan(forwardAt);
    // Exactly one closing brace lies between them — the `if` block's own —
    // so the drop sits at function level, outside the dismissal branch.
    expect(resolve.slice(forwardAt, dropAt).match(/\}/g) ?? []).toHaveLength(1);
    // exactly one call site — the forward is not duplicated anywhere else.
    expect((s.match(/onPhlixPictureInPictureDismissed\(\)/g) ?? []).length).toBe(1);
  });

  it('(B1) the regression class is gone: no pause forward inside the false-edge block', () => {
    const s = code();
    const hook = slice(
      s,
      'override fun onPictureInPictureModeChanged(',
      'override fun onResume()',
      'onPictureInPictureModeChanged',
    );
    expect(hook).not.toContain('onPhlixPictureInPictureDismissed');
  });

  it('(B2) the :76-81 comment was rewritten to the real rule', () => {
    const raw = read('MainActivity.kt', ACTIVITY);
    // The old claim equated the false edge with the user closing the window.
    expect(raw).not.toMatch(/documented Android hook for "the user closed the/);
    expect(raw).not.toMatch(/Forward the edge to the owning view\.\s*\*\//);
    // The new docblock states both exits and names the discriminator.
    expect(raw).toContain('expand-to-fullscreen');
    expect(raw).toContain('dismissal evidence');
    expect(raw).toContain('never goes resumed');
    expect(raw).toMatch(/onStop/);
    expect(raw).toMatch(/onUserLeaveHint/);
  });

  it('(B3) the forwarded hook really is a pause (PhlixPlayerView.kt side of the law)', () => {
    const v = codeLines(read('PhlixPlayerView.kt', VIEW));
    const fn = slice(v, 'fun onPhlixPictureInPictureDismissed() {', '\n    }', 'dismissal hook');
    expect(fn).toContain('player?.pause()');
  });
});

describe('PiP exit state machine — both edges simulated (S-mnative-008)', () => {
  /**
   * The honest entry sequence: entering PiP pauses the ACTIVITY (onPause)
   * but never stops it — the window is still visible, which is precisely why
   * the pre-cure code had to lean on the mode-change hook. onStop during
   * PiP is therefore the dismissal signal, and the replica must not have
   * seen one before the exit edge.
   */
  function floating(): PipExitMachine {
    const m = new PipExitMachine();
    m.onResume(); // the app is up and playing
    m.enter(true); // enterPhlixPictureInPicture returned true
    m.onPictureInPictureModeChanged(true); // the ENTRY edge — arms nothing
    m.onPause(); // entering PiP pauses the activity ... but does not stop it
    return m;
  }

  it('expand arrow, edge-then-resume ordering: playback keeps running', () => {
    const m = floating();
    m.onPictureInPictureModeChanged(false); // arrow tapped; callback lands first
    expect(m.forwards).toEqual([]); // armed, verdict pending
    m.onResume(); // the fullscreen surface comes back
    expect(m.forwards).toEqual([]); // THE BUG: this used to pause here
  });

  it('expand arrow, resume-then-edge ordering: playback keeps running', () => {
    const m = floating();
    m.onResume(); // platform delivered the resume first
    m.onPictureInPictureModeChanged(false);
    expect(m.forwards).toEqual([]);
  });

  it('user ✕ dismissal: the owning view is told, once', () => {
    const m = floating();
    m.onPictureInPictureModeChanged(false);
    m.onUserLeaveHint();
    m.onStop(); // the task moved — no resume ever came
    expect(m.forwards).toEqual(['player-view']);
  });

  it('dismissal with no leave hint still pauses (the stop is the evidence)', () => {
    const m = floating();
    m.onPictureInPictureModeChanged(false);
    m.onStop();
    expect(m.forwards).toEqual(['player-view']);
  });

  it('stop-then-resume after an exit forwards exactly once', () => {
    const m = floating();
    m.onPictureInPictureModeChanged(false);
    m.onStop(); // dismissal
    m.onResume(); // user re-opens the app
    expect(m.forwards).toEqual(['player-view']);
  });

  it('resume-then-stop after an expansion never pauses', () => {
    const m = floating();
    m.onPictureInPictureModeChanged(false);
    m.onResume(); // expansion
    m.onStop(); // a much later, unrelated Home press in fullscreen
    expect(m.forwards).toEqual([]);
  });

  it('Home press while the window is LIVE cannot condemn a later expand', () => {
    const m = floating();
    m.onUserLeaveHint(); // Home with the window still floating — no edge yet
    m.onPictureInPictureModeChanged(false); // now the arrow
    m.onResume();
    expect(m.forwards).toEqual([]);
  });

  it('the weak owner drops on BOTH exits, so no stale dismissal hook survives an expansion', () => {
    const expanded = floating();
    expanded.onPictureInPictureModeChanged(false);
    expanded.onResume();
    expect(expanded.hasLiveOwner).toBe(false);

    const dismissed = floating();
    dismissed.onPictureInPictureModeChanged(false);
    dismissed.onStop();
    expect(dismissed.hasLiveOwner).toBe(false);
  });

  it('a failed PiP entry registers no owner, so a later false edge pauses nothing', () => {
    const m = new PipExitMachine();
    m.onResume();
    m.enter(false); // unsupported device / declined entry
    m.onPictureInPictureModeChanged(false);
    m.onStop();
    expect(m.forwards).toEqual([]);
  });

  it('the entry (true) edge leaves the exit state untouched', () => {
    const m = new PipExitMachine();
    m.onResume();
    m.enter(true);
    m.onPictureInPictureModeChanged(true);
    m.onStop(); // no false edge ever armed the machine
    expect(m.forwards).toEqual([]);
    expect(m.hasLiveOwner).toBe(true);
  });

  it('an expansion after a floating entry is never read as a resumed-posture no-op (the mirror bug)', () => {
    // Regression guard for the onPause law: if the posture flag survived
    // onPause, the false edge would take the resumed branch and the
    // dismissal would forward NOTHING — audio left running behind a closed
    // app, the M14 regression the original docblock was written to prevent.
    const m = floating();
    m.onPictureInPictureModeChanged(false);
    m.onStop();
    expect(m.forwards).toEqual(['player-view']);
  });

  it('the machine is idempotent: a second false edge cannot double-forward', () => {
    const m = floating();
    m.onPictureInPictureModeChanged(false);
    m.onStop();
    m.onPictureInPictureModeChanged(false); // a spurious repeat
    m.onResume();
    expect(m.forwards).toEqual(['player-view']);
  });
});
