/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT —
// legitimate. The laws are SET EQUALITIES across the linking table, the
// param-list declarations and the navigator registrations (plus a scanned
// Settings call-site set); a silent no-op route is invisible to any element
// tree, so no renderer test can express them. Not a behavior proxy.

// src/navigation/__tests__/registeredRoutesGuard.test.ts
//
// S-mobile-once-01 (phlix-mobile-once-001 critical + phlix-mobile-once-059 low).
//
// routeRegistration.gate.test.ts pins the DECLARED-vs-REGISTERED triangle
// (every param-list key has a <X.Screen>, every Screen name is declared, the
// ParentalControls registration and the SeasonDetail retirement hold). What
// that gate never reads is the LINKING TABLE and the SETTINGS ROW call sites
// — so once-001's bug class (the Settings "Parental Controls" row naming a
// route no surface actually served) could still re-form there. This guard
// closes those surfaces:
//
//   1. THE LINKING TABLE IS HONEST: every key in PHLIX_LINKING_CONFIG must be
//      declared in the param list AND registered on the navigator that owns
//      its nesting slot (root -> Stack/RootStackParamList, Main -> Tab,
//      Main.Home -> HomeStack, Main.Library -> LibraryStack). An unmapped
//      nesting slot is a finding, not a shrug: the table growing a branch
//      this guard has not adjudicated fails loud until CONTEXT_BY_PATH is
//      extended deliberately. This enforces linking.ts's own prose LAW
//      ("only routes that actually EXIST in RootNavigator are mapped").
//   2. EVERY SETTINGS ROW TARGET IS REGISTERED — the literal once-001 ask.
//      Call sites are SCANNED from SettingsScreen.tsx, never hand-listed, so
//      a new row is covered the day it ships.
//   3. THE PARENTAL CONTROLS SURFACE IS REACHABLE END TO END: declared,
//      registered, present in the linking table, and
//      `phlix://parental-controls` resolves to the ParentalControls leaf
//      through the real production pipeline (resolvePhlixUrl +
//      getStateFromPath — the linking.test.ts seam, index-following like its
//      leafOf: v7 appends the matched route AFTER the initial branch).
//   4. THE SEASONDETAIL PHANTOM STAYS EXTINCT HERE TOO: no param-list
//      declaration and no key at ANY depth of the linking table (once-059
//      purge; the navigator-side pin lives in the gate).
//
// Downstream steps (33/44-era) extend the same trio — types + navigator +
// linking together; every assertion here is DERIVED (sets compared to
// sets), so consistent additions pass untouched. Only DRIFT reddens this file.

import fs from 'fs';
import path from 'path';
import { getStateFromPath } from '@react-navigation/native';
import type { NavigationState } from '@react-navigation/native';

import {
  PHLIX_LINKING_CONFIG,
  resolvePhlixUrl,
} from '../linking';

/** Seam: adapt the library's generic resolver to resolvePhlixUrl's loosely
 *  typed injected-parameter contract (linking.test.ts libraryResolver
 *  idiom — same cast, same annotation, so tsc stays honest). */
const libraryResolver = (
  p: string,
  options: unknown
): NavigationState | Partial<NavigationState> | undefined =>
  getStateFromPath(
    p,
    options as Parameters<typeof getStateFromPath>[1]
  ) as NavigationState | Partial<NavigationState> | undefined;

const read = (...parts: string[]): string =>
  fs.readFileSync(path.resolve(__dirname, '..', '..', ...parts), 'utf8');

const nav = read('navigation', 'RootNavigator.tsx');
const types = read('types', 'navigation.ts');
const settings = read('screens', 'SettingsScreen.tsx');

/** Mirrors routeRegistration.gate.test.ts: every `<X.Screen name="Y">`
 *  registration grouped by the navigator object that owns it. */
function registeredNames(navigatorObject: string): string[] {
  const names: string[] = [];
  const re = /(\w+)\.Screen\s+name="(\w+)"/g;
  let m = re.exec(nav);
  while (m !== null) {
    if (m[1] === navigatorObject) {
      names.push(m[2]);
    }
    m = re.exec(nav);
  }
  return names;
}

/** Mirrors routeRegistration.gate.test.ts: top-level keys of an
 *  `export type X = { ... };` block — exactly-two-space-indented lines. */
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

type ConfigNode = {
  initialRouteName?: string;
  screens?: Record<string, string | ConfigNode>;
};

const CONFIG = PHLIX_LINKING_CONFIG as unknown as ConfigNode;

/** Nesting slot -> (navigator object, param list) that must own its keys. */
const CONTEXT_BY_PATH: Record<string, readonly [string, string]> = {
  '': ['Stack', 'RootStackParamList'],
  Main: ['Tab', 'TabParamList'],
  'Main.Home': ['HomeStack', 'HomeStackParamList'],
  'Main.Library': ['LibraryStack', 'LibraryStackParamList'],
};

/** All route keys at every depth of the config (extinction pins + teeth). */
function allConfigKeys(node: ConfigNode): string[] {
  const keys = Object.keys(node.screens ?? {});
  for (const key of keys) {
    const child = node.screens?.[key];
    if (typeof child === 'object') {
      keys.push(...allConfigKeys(child));
    }
  }
  return keys;
}

/** Walk the config collecting every (key, slot) its owning navigator or
 *  param list does not back. */
function linkingTableFindings(): string[] {
  const findings: string[] = [];
  const walk = (node: ConfigNode, slotPath: string): void => {
    const context = CONTEXT_BY_PATH[slotPath];
    if (context === undefined) {
      findings.push(
        `linking config nests under '${slotPath}' with no guard mapping — ` +
          'extend CONTEXT_BY_PATH deliberately, never silently'
      );
      return;
    }
    const [navigatorObject, typeName] = context;
    const registered = registeredNames(navigatorObject);
    const declared = declaredKeys(typeName);
    for (const key of Object.keys(node.screens ?? {})) {
      if (!declared.includes(key)) {
        findings.push(
          `linked route '${key}' (slot '${slotPath || '/'}') is not declared in ${typeName}`
        );
      }
      if (!registered.includes(key)) {
        findings.push(
          `linked route '${key}' (slot '${slotPath || '/'}') is not registered on <${navigatorObject}>`
        );
      }
      const child = node.screens?.[key];
      if (typeof child === 'object') {
        walk(child, slotPath ? `${slotPath}.${key}` : key);
      }
    }
  };
  walk(CONFIG, '');
  return findings;
}

describe('registeredRoutesGuard — linking table honesty (once-001 law)', () => {
  it('every PHLIX_LINKING_CONFIG key is declared AND registered for its slot', () => {
    expect(linkingTableFindings()).toEqual([]);
  });

  it('the walker actually walks (anti-vacuity: real table, real navigators)', () => {
    expect(allConfigKeys(CONFIG).length).toBeGreaterThan(10);
    expect(registeredNames('Stack').length).toBeGreaterThan(10);
  });
});

describe('registeredRoutesGuard — every Settings row target is registered (once-001)', () => {
  const targets = [...settings.matchAll(/navigation\.navigate\(\s*['"](\w+)['"]/g)].map(
    (m) => m[1]
  );

  it('the Settings screen still speaks navigate() targets (scan has teeth)', () => {
    expect(targets.length).toBeGreaterThan(5);
  });

  it('each navigate target resolves to a REGISTERED root-stack route', () => {
    const registered = new Set(registeredNames('Stack'));
    const unregistered = [...new Set(targets)].filter((t) => !registered.has(t));
    expect(unregistered).toEqual([]);
  });
});

describe('registeredRoutesGuard — ParentalControls reachable end to end', () => {
  it('declared, registered, and present in the linking table', () => {
    expect(declaredKeys('RootStackParamList')).toContain('ParentalControls');
    expect(registeredNames('Stack')).toContain('ParentalControls');
    expect(CONFIG.screens).toHaveProperty('ParentalControls');
  });

  it('phlix://parental-controls resolves to the ParentalControls leaf', () => {
    const state = resolvePhlixUrl(
      'phlix://parental-controls',
      libraryResolver
    ) as { routes?: { name?: string }[]; index?: number } | undefined;
    expect(state).toBeDefined();
    const routes = state?.routes ?? [];
    // v7 appends the matched route AFTER the initialRouteName branch —
    // follow index, not routes[0] (linking.test.ts leafOf law).
    const active = routes[state?.index ?? routes.length - 1];
    expect(active?.name).toBe('ParentalControls');
  });
});

describe('registeredRoutesGuard — QuickConnect reachable end to end (S-mobile-once-33)', () => {
  it('declared, registered, and present in the linking table', () => {
    expect(declaredKeys('RootStackParamList')).toContain('QuickConnect');
    expect(registeredNames('Stack')).toContain('QuickConnect');
    expect(CONFIG.screens).toHaveProperty('QuickConnect');
  });

  it('phlix://quick-connect resolves to the QuickConnect leaf', () => {
    const state = resolvePhlixUrl(
      'phlix://quick-connect',
      libraryResolver
    ) as { routes?: { name?: string }[]; index?: number } | undefined;
    expect(state).toBeDefined();
    const routes = state?.routes ?? [];
    // v7 appends the matched route AFTER the initialRouteName branch —
    // follow index, not routes[0] (linking.test.ts leafOf law).
    const active = routes[state?.index ?? routes.length - 1];
    expect(active?.name).toBe('QuickConnect');
  });
});

describe('registeredRoutesGuard — SeasonDetail phantom stays extinct here (once-059)', () => {
  it('no param-list declares SeasonDetail and no linking key names it', () => {
    expect(types).not.toMatch(/^ {2}SeasonDetail:/m);
    expect(allConfigKeys(CONFIG)).not.toContain('SeasonDetail');
  });
});
