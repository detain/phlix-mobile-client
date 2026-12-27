/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/aboutScreen.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: MIXED - the version
// single-source ban and the docs-link table census are STRUCTURAL (a second
// source of truth is invisible to a render tree); the phlix://about
// resolution leg drives the PRODUCTION resolvePhlixUrl/getStateFromPath -
// real behavior, not a source proxy.
//
// S-mobile-once-44 (phlix-mobile-once-044 [low]) gate — About screen honesty.
//
// The m01 registeredRoutesGuard already keeps the route triangle HONEST
// (every linking key declared + registered; every Settings navigate() target
// registered; its scans are derived, so About is covered the day it shipped).
// This gate owns the two laws the guard cannot see:
//
//   1. VERSION SINGLE SOURCE (versionSync lineage): the About screen's
//      version copy is DERIVED from package.json. A hardcoded literal here
//      would mint the second source of truth versionSync exists to prevent,
//      so the scan refuses it — and the runtime pin proves the derived
//      export equals the package.json value.
//   2. THE ABOUT TRIO IS PRESENT, NOT JUST CONSISTENT: the guard compares
//      surfaces to each other; a route absent from ALL three passes it
//      vacuously. These pins name About explicitly, plus a real end-to-end
//      `phlix://about` resolution through the production pipeline
//      (resolvePhlixUrl + getStateFromPath, index-following like the guard's
//      ParentalControls leg — v7 appends the matched route after the initial
//      branch).
//
// fs reads follow the routeManifest.gate.test.ts idiom (no React renderer is
// installed in this project's test environment).

import fs from 'fs';
import path from 'path';
import { getStateFromPath } from '@react-navigation/native';
import type { NavigationState } from '@react-navigation/native';

import { PHLIX_LINKING_CONFIG, resolvePhlixUrl } from '../../navigation/linking';
import AboutScreen, { APP_VERSION, PHLIX_USER_DOC_LINKS } from '../AboutScreen';

/** Seam: adapt the library's generic resolver to resolvePhlixUrl's loosely
 *  typed injected-parameter contract (registeredRoutesGuard libraryResolver
 *  idiom — same cast, same annotation, so tsc stays honest). */
const libraryResolver = (
  p: string,
  options: unknown
): NavigationState | Partial<NavigationState> | undefined =>
  getStateFromPath(
    p,
    options as Parameters<typeof getStateFromPath>[1]
  ) as NavigationState | Partial<NavigationState> | undefined;

/** __dirname = src/screens/__tests__; SRC names src/ for every read. */
const SRC = path.resolve(__dirname, '..', '..');
const read = (...parts: string[]): string =>
  fs.readFileSync(path.join(SRC, ...parts), 'utf8');

const aboutSource = read('screens', 'AboutScreen.tsx');
const settingsSource = read('screens', 'SettingsScreen.tsx');
const typesSource = read('types', 'navigation.ts');
const navSource = read('navigation', 'RootNavigator.tsx');
const pkgVersion: string = JSON.parse(
  fs.readFileSync(path.resolve(SRC, '..', 'package.json'), 'utf8')
).version;

describe('aboutScreen.gate — version single source (versionSync lineage)', () => {
  it('the screen derives its version from the package.json import', () => {
    expect(aboutSource).toContain("from '../../package.json'");
    expect(APP_VERSION).toBe(pkgVersion);
    expect(APP_VERSION).not.toBe('');
  });

  it('the screen carries NO hardcoded version literal (anti second-source)', () => {
    expect(aboutSource).not.toMatch(/["']1\.0\.0["']/);
    expect(aboutSource).not.toMatch(/Version 1\.0\.0/);
  });

  it('the default export is a component', () => {
    expect(typeof AboutScreen).toBe('function');
  });
});

describe('aboutScreen.gate — user doc links are docs-only HTTPS', () => {
  it('the link table is non-empty with unique non-empty labels', () => {
    expect(PHLIX_USER_DOC_LINKS.length).toBeGreaterThanOrEqual(3);
    const labels = PHLIX_USER_DOC_LINKS.map((l) => l.label);
    expect(new Set(labels).size).toBe(labels.length);
    for (const label of labels) {
      expect(label.trim()).not.toBe('');
    }
  });

  it('every link is an HTTPS url on the published docs site', () => {
    for (const link of PHLIX_USER_DOC_LINKS) {
      expect(link.url).toMatch(/^https:\/\/detain\.github\.io\/phlix-docs\//);
    }
  });
});

describe('aboutScreen.gate — the About trio exists on all three surfaces', () => {
  it('declared in RootStackParamList', () => {
    expect(typesSource).toMatch(/^ {2}About:/m);
  });

  it('registered lazily on the root Stack', () => {
    expect(navSource).toMatch(/Stack\.Screen\s+name="About"/);
    expect(navSource).toContain("require('../screens/AboutScreen').default");
  });

  it('present in the linking table under a param-free path', () => {
    expect(PHLIX_LINKING_CONFIG.screens).toHaveProperty('About', 'about');
  });

  it('the Settings row names the route', () => {
    expect(settingsSource).toMatch(/navigation\.navigate\(\s*['"]About['"]\s*\)/);
  });

  it('phlix://about resolves to the About leaf (production pipeline)', () => {
    const state = resolvePhlixUrl(
      'phlix://about',
      libraryResolver
    ) as { routes?: { name?: string }[]; index?: number } | undefined;
    expect(state).toBeDefined();
    const routes = state?.routes ?? [];
    // v7 appends the matched route AFTER the initialRouteName branch —
    // follow index, not routes[0] (guard leafOf law).
    const active = routes[state?.index ?? routes.length - 1];
    expect(active?.name).toBe('About');
  });
});
