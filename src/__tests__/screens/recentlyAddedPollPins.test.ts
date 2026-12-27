/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/screens/recentlyAddedPollPins.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT —
// legitimate (conduit law), as this file's own header already adjudicates:
// the behavioral high-water law rides src/services/__tests__/
// NotificationService.test.ts, and what these pins hold is the WIRING —
// which seam the interval rides, which gate enables it, which contract the
// screen may depend on — the part HomeScreen's full navigation/auth harness
// makes unrenderable by deliberate repo doctrine. The docs leg is a
// documentation census, not a behavior proxy.
//
// S-mobile-once-56 (finding phlix-mobile-once-057): source-read pins
// (w04L4StructuralPins.test.ts precedent) for the WIRING half of the interim
// push substitute. The behavioral law (high-water announce) is unit-tested
// against the notifee mock in src/services/__tests__/NotificationService.test.ts;
// what cannot be rendered there — HomeScreen's poll needs the full
// navigation/auth harness this repo deliberately does not build — is pinned
// structurally here: the interval, the gate, and the service contract the
// screen is allowed to depend on.

import fs from 'fs';
import path from 'path';

const read = (...parts: string[]): string =>
  fs.readFileSync(path.resolve(__dirname, '..', '..', ...parts), 'utf8');

describe('S-mobile-once-56 — interim new-arrivals poll wiring', () => {
  const home = read('screens', 'HomeScreen.tsx');
  const notifications = read('services', 'NotificationService.ts');

  it('the poll rides the app-active interval, never a bare setInterval', () => {
    expect(home).toContain('useAppActiveInterval');
    expect(home).toContain('RECENTLY_ADDED_POLL_MS');
    // S-mui-018 (phlix-mobile-ui-020): the cadence is an EXPORT, not a private
    // literal — the seam a fake-timer test imports instead of mirroring the
    // value (mutation probe: drop the export and this pin reddens).
    expect(home).toMatch(/export const RECENTLY_ADDED_POLL_MS = [\d_]+;/);
    expect(home).not.toMatch(/\bsetInterval\s*\(/);
  });

  it('the tick feeds the high-water service and repaints the rail', () => {
    expect(home).toContain('notifyRecentlyAdded');
    expect(home).toContain('getRecentlyAdded(20)');
    expect(home).toContain('setRecentlyAdded');
    // The watermark may advance for a superseded tick, but the PAINT must not:
    // the generation check gates setRecentlyAdded, not the announce.
    expect(home).toMatch(
      /notifyRecentlyAdded\(recent\);[\s\S]*?if \(!homeDataLoader\.isCurrent\(generation\)\) \{/
    );
  });

  it('the Notifications switch is the interval-enabled gate (reactive disarm)', () => {
    expect(home).toContain('enableNotifications');
    // enableNotifications arrives as the hook's third argument — flipping the
    // switch OFF tears the interval down (useAppActiveInterval's contract),
    // it is not a skip-inside-the-callback gate.
    expect(home).toMatch(
      /useAppActiveInterval\([\s\S]*?RECENTLY_ADDED_POLL_MS,\s*\n\s*enableNotifications\s*\n\s*\);/
    );
  });

  it('the announcement rides the general channel as new_content under a stable id', () => {
    expect(notifications).toContain("NEW_ARRIVALS_NOTIFICATION_ID = 'phlix-new-arrivals'");
    expect(notifications).toContain("data: { type: 'new_content' }");
    expect(notifications).toContain('channelId: GENERAL_CHANNEL_ID');
  });

  it('a first observation is a silent baseline (history is never announced)', () => {
    expect(notifications).toContain('newArrivalsBaselineEstablished');
  });

  // S-mobile-once-56 r1 (review MAJOR): the silent re-baseline on RE-ENABLE
  // requires a reset at the disable edge — HomeScreen cannot be rendered in
  // this repo's harness, so the wiring is pinned structurally (the WIRING is
  // the law the r1 verdict found missing; the behavior it produces is pinned
  // as a sequence in src/services/__tests__/NotificationService.test.ts).
  it('the Notifications disable edge resets the service baseline', () => {
    expect(notifications).toMatch(
      /resetNewArrivalsBaseline\(\): void \{[\s\S]*?newArrivalsBaselineEstablished = false;[\s\S]*?newArrivalsHighWaterId = null;/
    );
    expect(home).toMatch(
      /useEffect\(\(\) => \{[\s\S]*?if \(!enableNotifications\) \{[\s\S]*?notificationService\.resetNewArrivalsBaseline\(\);[\s\S]*?\}, \[enableNotifications\]\);/
    );
  });

  it('the docs state the deliberate skip (README + DEVELOPER)', () => {
    const readme = fs.readFileSync(
      path.resolve(__dirname, '..', '..', '..', 'README.md'),
      'utf8'
    );
    const developer = fs.readFileSync(
      path.resolve(__dirname, '..', '..', '..', 'DEVELOPER.md'),
      'utf8'
    );
    expect(readme).toContain('Push posture');
    expect(readme).toContain('deliberate skip');
    expect(developer).toContain('Push notifications posture');
    expect(developer).toContain('deliberate skip');
  });
});
