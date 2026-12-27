/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/navigation/__tests__/routeRegistration.gate.test.ts
//
// phlix-mobile-ui-001 / phlix-mobile-ui-038 / phlix-mobile-ui-045 —
// source-read pins (rootNavigatorBootGate.test.ts precedent: no React
// renderer in test deps, the law here is the SHAPE of the navigator).
//
// The class of bug: a route key is DECLARED in types/navigation.ts,
// type-checks every navigate() call site, but is never REGISTERED by the
// navigator that claims that param list — so the tap is a silent no-op
// (ParentalControls, ui-001 critical) or the key is a pure phantom with no
// screen at all (SeasonDetail, ui-045). linking.ts lives by the same law —
// "only routes that actually EXIST in RootNavigator are mapped" — and this
// gate enforces it upstream of the deep-link table: for every navigator
// that RootNavigator instantiates, its declared param-list keys and its
// registered Screen names must be EXACTLY the same set.
//
// SearchStackParamList is deliberately out of scope: no navigator is ever
// built from it (its dead-list disposition is owned elsewhere in the queue
// — see w04L4StructuralPins comment); every key inside it belongs to a
// list this file already checks.

// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT —
// legitimate. The law is the declared-vs-registered SET EQUALITY of each
// navigator; no renderer-side test can see a param-list key that has no
// <X.Screen>, because the tap it convicts is a silent no-op at runtime —
// invisible to any element tree. Not a behavior proxy; nothing to migrate.

import fs from 'fs';
import path from 'path';

const read = (...parts: string[]): string =>
  fs.readFileSync(path.resolve(__dirname, '..', '..', ...parts), 'utf8');

const nav = read('navigation', 'RootNavigator.tsx');
const types = read('types', 'navigation.ts');

/**
 * Every `<X.Screen name="Y" ...>` registration, grouped by the navigator
 * object that owns it (Stack / Tab / HomeStack / LibraryStack).
 */
function registeredNames(navigatorObject: string): string[] {
  const names: string[] = [];
  const re = new RegExp('(\\w+)\\.Screen\\s+name="(\\w+)"', 'g');
  let m = re.exec(nav);
  while (m !== null) {
    if (m[1] === navigatorObject) {
      names.push(m[2]);
    }
    m = re.exec(nav);
  }
  return names;
}

/**
 * The top-level keys of an `export type X = { ... };` block in
 * types/navigation.ts — exactly-two-space-indented lines only, so nested
 * param-object fields and comment prose never leak in.
 */
function declaredKeys(typeName: string): string[] {
  const start = types.indexOf('export type ' + typeName + ' = {');
  if (start === -1) {
    throw new Error('param list not found: ' + typeName);
  }
  const end = types.indexOf('\n};', start);
  if (end === -1) {
    throw new Error('unterminated param list: ' + typeName);
  }
  const block = types.slice(start, end);
  const keys: string[] = [];
  const re = /^ {2}(\w+):/gm;
  let m = re.exec(block);
  while (m !== null) {
    keys.push(m[1]);
    m = re.exec(block);
  }
  return keys;
}

function symmetricDiff(a: string[], b: string[]): string[] {
  const onlyA = a.filter((x) => !b.includes(x));
  const onlyB = b.filter((x) => !a.includes(x));
  return [...onlyA, ...onlyB];
}

const NAVIGATORS: ReadonlyArray<readonly [string, string]> = [
  ['Stack', 'RootStackParamList'],
  ['Tab', 'TabParamList'],
  ['HomeStack', 'HomeStackParamList'],
  ['LibraryStack', 'LibraryStackParamList'],
];

describe('routeRegistration gate — declared param keys are registered routes', () => {
  for (const [navigatorObject, typeName] of NAVIGATORS) {
    it(`${typeName} keys and <${navigatorObject}.Screen> names are the same set (ui-001/ui-045 class)`, () => {
      const drift = symmetricDiff(declaredKeys(typeName), registeredNames(navigatorObject));
      expect(drift).toEqual([]);
    });
  }

  it('ParentalControls is registered, not just declared (phlix-mobile-ui-001 critical)', () => {
    expect(declaredKeys('RootStackParamList')).toContain('ParentalControls');
    expect(registeredNames('Stack')).toContain('ParentalControls');
    expect(nav).toContain("require('../screens/ParentalControlsScreen').default");
  });

  it('the SeasonDetail phantom stays retired from every list (phlix-mobile-ui-045)', () => {
    expect(nav).not.toMatch(/name="SeasonDetail"/);
    for (const [, typeName] of NAVIGATORS) {
      expect(declaredKeys(typeName)).not.toContain('SeasonDetail');
    }
  });
});

describe('routeRegistration gate — every screen route resolves lazily (phlix-mobile-ui-038)', () => {
  it('RootNavigator never imports the eager ../screens barrel', () => {
    expect(nav).not.toMatch(/from '\.\.\/screens'/);
  });

  const lazyModules = [
    'HomeScreen',
    'RecommendationsScreen',
    'MediaDetailScreen',
    'LibraryScreen',
    'SearchScreen',
    'DownloadsScreen',
    'SettingsScreen',
    'LoginScreen',
    'ParentalControlsScreen',
  ];

  for (const module of lazyModules) {
    it(`${module} is reached through an inline-require getComponent factory`, () => {
      expect(nav).toContain(`getComponent={() => require('../screens/${module}').default}`);
    });
  }
});
