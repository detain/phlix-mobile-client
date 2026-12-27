/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT —
// legitimate. Declared/registered/entry-card/self-guard/doc parity is the
// wiring SHAPE of the admin slice — the same silent-no-op class the
// registration gate fights; no renderer can see a route that was never
// mounted. Not a behavior proxy.

// src/navigation/__tests__/adminParitySlice.gate.test.ts
//
// S-mobile-once-37b — the ADMIN PARITY SLICE wiring pin (part 2 of the split
// S-mobile-once-37 step). Part 1 (S-mobile-once-37) shipped the
// health/streams/tasks screens, AdminManager endpoints, and useAdminStore
// loaders but deliberately left the screens UNROUTED; part 2 routes them,
// links them from the dashboard, and documents what stays web-only.
//
// Source-read pins (routeRegistration.gate.test.ts precedent — no React
// renderer in test deps; the law here is the SHAPE of the wiring):
//   1. each slice route is DECLARED in RootStackParamList and REGISTERED by
//      Stack in RootNavigator, lazy-requiring its part-1 screen;
//   2. the Admin dashboard carries an ENTRY CARD for each slice route
//      (without one, the parity slice is unreachable — same silent-no-op
//      class the registration gate fights);
//   3. each slice screen keeps its SELF-GUARD on is_admin (routes are admin
//      only; a rewrite that drops the guard while the entry cards make the
//      screens one tap away is exactly what this pin refuses);
//   4. the README names the remaining web-only admin surfaces ("not on
//      mobile", the finding's explicit doc-note requirement).

import fs from 'fs';
import path from 'path';

const read = (...parts: string[]): string =>
  fs.readFileSync(path.resolve(__dirname, '..', '..', ...parts), 'utf8');

const nav = read('navigation', 'RootNavigator.tsx');
const types = read('types', 'navigation.ts');
const dashboard = read('screens', 'AdminDashboardScreen.tsx');
const readme = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'README.md'), 'utf8');

const SLICE: ReadonlyArray<{ route: string; screen: string }> = [
  { route: 'AdminHealth', screen: 'AdminHealthScreen' },
  { route: 'AdminStreams', screen: 'AdminStreamsScreen' },
  { route: 'AdminTasks', screen: 'AdminTasksScreen' },
];

/** Declared keys of an exported param-list type in types/navigation.ts. */
function declaredKeys(listName: string): string[] {
  const start = types.indexOf(`export type ${listName} = {`);
  expect(start).toBeGreaterThanOrEqual(0);
  const block = types.slice(start, types.indexOf('\n};', start));
  const keys: string[] = [];
  const re = /^ {2}(\w+):/gm;
  let m = re.exec(block);
  while (m) {
    keys.push(m[1]);
    m = re.exec(block);
  }
  return keys;
}

/** The Screen names registered under a given navigator object. */
function registeredNames(navigatorObject: string): string[] {
  const names: string[] = [];
  const re = new RegExp(`(\\w+)\\.Screen\\s+name="(\\w+)"`, 'g');
  let m = re.exec(nav);
  while (m) {
    if (m[1] === navigatorObject) {
      names.push(m[2]);
    }
    m = re.exec(nav);
  }
  return names;
}

describe('admin parity slice (S-mobile-once-37b)', () => {
  it('declares every slice route in RootStackParamList', () => {
    const declared = declaredKeys('RootStackParamList');
    for (const { route } of SLICE) {
      expect(declared).toContain(route);
    }
  });

  it('registers every slice route on the admin Stack with its part-1 screen', () => {
    const registered = registeredNames('Stack');
    for (const { route, screen } of SLICE) {
      expect(registered).toContain(route);
      // Lazy inline require of the exact part-1 screen file.
      const re = new RegExp(
        `name="${route}"\\s*\\n\\s*getComponent=\\{\\(\\) => require\\('../screens/admin/${screen}'\\)\\.default\\}`,
      );
      expect(nav).toMatch(re);
    }
  });

  it('links each slice route from an Admin dashboard entry card', () => {
    for (const { route } of SLICE) {
      expect(dashboard).toContain(`navigation.navigate('${route}')`);
    }
  });

  it('keeps the admin self-guard on every slice screen', () => {
    for (const { screen } of SLICE) {
      const source = read('screens', 'admin', `${screen}.tsx`);
      expect(source).toContain('is_admin');
      expect(source).toContain('Administrator access is required');
    }
  });

  it('documents the web-only admin remainder in the README', () => {
    expect(readme).toContain('NOT ON MOBILE');
    for (const surface of [
      'Webhooks',
      'Webhook Logs',
      'Remote Access',
      'DLNA server',
      'Transcoding settings',
      'Services / OAuth client',
      'updates',
      'restart',
      'Duplicates',
      'History',
      'Requests',
      'Cast device',
      'SyncPlay group',
      'Collections',
    ]) {
      expect(readme).toContain(surface);
    }
  });
});
