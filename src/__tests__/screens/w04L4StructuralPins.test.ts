/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/screens/w04L4StructuralPins.test.ts
//
// Source-read pins (wmin61UiPins.test.ts precedent) for the two MW-lane items
// whose law is STRUCTURAL — no @testing-library/renderHook infra exists in
// this repo (and inventing it for one pin would mean a dependency this wave
// must not add), so the fix's shape is pinned against the real sources:
//
// - MW-014 (review mobile__crossfe): the screens must type their routes from
//   the GLOBAL param lists in src/types/navigation.ts; the private twins
//   (PlayerRouteParams / DetailRouteParams) are retired for good.
// - MW-015 (review mobile__crossfe): the sleep-timer tick must be a PURE
//   decrement and the terminal handling (clear + fire) must live in the
//   transition effect — side effects inside a setState updater double-fire
//   under React 19 StrictMode (dev), dispatching the pause twice.

import fs from 'fs';
import path from 'path';

const read = (...parts: string[]): string =>
  fs.readFileSync(path.resolve(__dirname, '..', '..', ...parts), 'utf8');

describe('MW-014 — route params ride the global RootStackParamList', () => {
  const player = read('screens', 'PlayerScreen.tsx');
  const detail = read('screens', 'MediaDetailScreen.tsx');

  it('PlayerScreen types its route via RouteProp<RootStackParamList, "Player">', () => {
    expect(player).toContain("useRoute<RouteProp<RootStackParamList, 'Player'>>");
    expect(player).toContain("from '../types/navigation'");
  });

  it('the local PlayerRouteParams twin is retired (and its replace() site moved)', () => {
    expect(player).not.toMatch(/\bPlayerRouteParams\b/);
    // The second historic consumer — the episode-advance replace() cast —
    // now speaks the global list too.
    expect(player).toContain("RootStackParamList['Player']");
  });

  it('MediaDetailScreen derives its route from the Home|Library stacks union it mounts on', () => {
    // Registered twice in RootNavigator.tsx (:144 Home stack, :166 Library
    // stack); SearchStackParamList also declares MediaDetail but never
    // mounts this screen, so it is NOT part of the pin.
    expect(detail).toContain(
      "RouteProp<HomeStackParamList | LibraryStackParamList, 'MediaDetail'>"
    );
    expect(detail).not.toMatch(/\bDetailRouteParams\b/);
  });

  it('the single global declarations still carry the shapes (Player + MediaDetail)', () => {
    const nav = read('types', 'navigation.ts');
    expect(nav).toContain('Player: {');
    expect(nav).toContain("MediaDetail: { itemId: string };");
  });
});

describe('MW-015 — sleep-timer terminal arm lives outside the state updater', () => {
  // S-ui-09 (phlix-mobile-ui-066): the FAKE-TIMER BEHAVIORAL law now lives in
  // src/components/player/__tests__/SleepTimer.test.tsx — cancel clears without
  // firing, expiry fires once. These source pins stay as structural
  // defense-in-depth (the regexes cannot see what behavior tests can), but any
  // future question of "what does the timer DO" is answered by that file.
  //
  // S-ui-41 (phlix-mobile-ui-072) rotated the region BELOW to the new shape:
  // the hand-owned intervalRef became the shared AppState-aware tick
  // (useAppActiveInterval) and the "still-armed handle" guard became a
  // `running` flag (a handle cannot be read on a paused-but-armed hook). The
  // MW-015 law those pins defend — pure decrement updater, terminal side
  // effects live in the transition effect — is re-pinned on the new shape,
  // not relaxed: the tick still only decrements, and EXPIRY vs CANCEL is
  // still decided by the armed flag at the moment zero is reached.
  const sleep = read('components', 'player', 'SleepTimer.tsx');

  // Slice out the shared hook's tick callback (from the arrow to the 1000 ms
  // interval argument) — the region whose purity is the law.
  const tick = sleep.match(/useAppActiveInterval\(\s*\(\) => ([\s\S]*?),\s*\n\s*1000,/);

  it('the tick is a PURE decrement updater', () => {
    expect(tick).not.toBeNull();
    expect(tick![1]).toContain('Math.max(0, prev - 1)');
  });

  it('no clearTimer/onFire side effect survives inside the updater', () => {
    expect(tick![1]).not.toContain('clearTimer');
    expect(tick![1]).not.toContain('onFire');
  });

  it('the terminal arm is a transition effect guarded by the still-armed flag', () => {
    // The guard is what separates EXPIRY (fire) from explicit cancel
    // (startTimer(0)/clearTimer have already disarmed `running`) — pinned by
    // shape, mirroring the intervalRef law it replaces.
    expect(sleep).toMatch(
      /if \(remainingSeconds === 0 && running\)/
    );
    expect(sleep).toMatch(/setRunning\(false\);\s*\n\s*onFire\(\);/);
  });
});
