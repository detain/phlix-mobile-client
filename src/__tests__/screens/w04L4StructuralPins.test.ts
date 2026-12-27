/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/screens/w04L4StructuralPins.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT —
// legitimate, with the SleepTimer block TRIMMED per its own cure-path.
// MW-014's legs pin TypeScript type-shape (a RouteProp annotation is a
// compile-time fact no element tree can carry); the MW-015/S-mui-006 block
// keeps only the legs a regex can see and a render cannot (WHERE the tick
// decision lives, WHO owns the countdown state, the guard SHAPE). The
// 'cancel paths clear WITHOUT firing' leg is DELETED: it asserted only
// WHAT THE TIMER DOES, and src/components/player/__tests__/SleepTimer.test.tsx
// (S-ui-09) is the named behavioral twin that owns that law for real
// ('startTimer(0) … disarms and fires nothing'; 'clearTimer … stops the
// countdown silently').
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

describe('MW-015 + S-mui-006 — sleep-timer terminal arm and countdown ownership', () => {
  // S-ui-09 (phlix-mobile-ui-066): the FAKE-TIMER BEHAVIORAL law now lives in
  // src/components/player/__tests__/SleepTimer.test.tsx — cancel clears without
  // firing, expiry fires once, and the S-mui-006 render-count pin proves the
  // armed countdown costs the screen zero commits. These source pins stay as
  // structural defense-in-depth (the regexes cannot see what behavior tests
  // can), but any future question of "what does the timer DO" is answered by
  // that file.
  //
  // S-mui-006 (finding phlix-mobile-ui-007) rotated the countdown's OWNER:
  // the per-second value left PlayerScreen's state entirely and rides the
  // PlaybackTick observable (the S-ui-07 island primitive) that
  // SleepTimerDisplay self-subscribes to. The MW-015 law those pins defend —
  // a pure decrement, terminal side effects decided by the zero TRANSITION
  // and never by work inside a state updater (React 19 StrictMode
  // double-invokes updaters) — is re-pinned on the new shape, not relaxed:
  // there is no countdown state updater left to pollute at all.
  const sleep = read('components', 'player', 'SleepTimer.tsx');
  const player = read('screens', 'PlayerScreen.tsx');

  // Slice out the shared hook's tick callback (the block between the arrow's
  // braces and the 1000 ms interval argument) — the region whose purity is
  // the law.
  const tick = sleep.match(
    /useAppActiveInterval\(\s*\(\) => \{([\s\S]*?)\n\s*\},\s*\n\s*1000,/
  );

  // [S-mui-016 trim] The leg this block used to carry — 'the cancel paths
  // clear WITHOUT firing (no onFire call in either arm)' — is DELETED: it
  // was a pure behavior proxy, and src/components/player/__tests__/
  // SleepTimer.test.tsx (S-ui-09) tests both cancel arms for real
  // ('startTimer(0) … disarms and fires nothing'; 'clearTimer … stops the
  // countdown silently'). Per this header's own cure-path, the structural
  // legs below stay (they pin WHERE the decision lives — invisible to any
  // behavior test), the WHAT-IT-DOES leg goes to its twin.
  it('the tick is a PURE observable decrement', () => {
    expect(tick).not.toBeNull();
    expect(tick![1]).toContain('Math.max(0, prev - 1)');
    expect(tick![1]).toContain('tick.set(next)');
  });

  it('the terminal arm is the zero transition, guarded so it fires once', () => {
    // `prev > 0` is what separates EXPIRY (the countdown moved INTO zero)
    // from the inert dead ticks after it, and from a cancel: the cancel
    // paths zero the observable from OUTSIDE this callback, where the
    // transition guard can never see them (ui-012 stays intact).
    expect(tick![1]).toMatch(/if \(next === 0 && prev > 0\) \{/);
    expect(tick![1]).toMatch(/setRunning\(false\);\s*\n\s*onFire\(\);/);
    // MW-015's StrictMode law survives as the stronger shape: no countdown
    // updater exists any more for the dev double-invoke to duplicate.
    expect(sleep).not.toMatch(/setRemainingSeconds\(\(prev\)/);
  });

  it('S-mui-006: the 1 Hz value lives in the display island, not PlayerScreen', () => {
    // The screen destructures the observable + the armed flag — never the
    // per-second number — and the badge self-subscribes.
    expect(player).not.toMatch(/\bremainingSeconds\b/);
    expect(player).toContain('const { tick: sleepTick, running: sleepArmed, startTimer, clearTimer } = useSleepTimer(');
    expect(player).toContain('<SleepTimerDisplay onPress={() => setShowSleepTimer(true)} tick={sleepTick} />');
    // The display owns the only countdown state left in the module, fed by
    // its own subscription.
    expect(sleep).toMatch(
      /const \[remainingSeconds, setRemainingSeconds\] = useState\(tick\.get\(\)\);/
    );
    expect(sleep).toMatch(
      /useEffect\(\(\) => tick\.subscribe\(\(\) => setRemainingSeconds\(tick\.get\(\)\)\), \[tick\]\);/
    );
  });
});
