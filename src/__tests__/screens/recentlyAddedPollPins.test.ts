/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/screens/recentlyAddedPollPins.test.ts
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
