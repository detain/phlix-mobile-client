// src/theme/navigatorChrome.contract.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: MIXED, stated per leg —
// the contrast legs are pure measurement over the palette slots (legitimate
// structural invariants: no render expresses "ink >= 4.5 on its ground"),
// and the readFileSync legs are legitimate structural censuses (a source-
// level absence cannot be convicted from a render tree; same doctrine as
// rootNavigatorBootGate). No behavior proxies here.

/**
 * S-mui-019 — theme-driven navigator chrome + AA token ink
 * (findings phlix-mobile-ui-021, phlix-mobile-ui-022, phlix-mobile-ui-025).
 *
 * WHAT IT PINS:
 *  1. THE DERIVATION — navigatorChrome() is the one mapping from a live
 *     MobilePalette to the header/tabBar option shapes, and it reads ONLY
 *     palette slots: the header background equals the palette's sheet slot
 *     for BOTH built-in palettes (Nocturne and Daylight driven through the
 *     pure function — the acceptance's "header background == palette shell"),
 *     the active tint is the palette's accent TEXT role, the inactive tint
 *     the palette's muted ink, the bar border the card surface.
 *  2. THE CONTRAST — every chrome ink — all three of them, header ink,
 *     active tint and inactive tint — clears WCAG AA 4.5:1 on the ground it
 *     paints, for the default palette AND both built-in palettes: the retired
 *     #0066cc measured 3.06 on the sheet and #dc3545 3.77; the cured
 *     accentText / textPrimary / textSecondary / dangerText pairs are
 *     re-measured here, so a palette edit that drops chrome ink sub-AA goes
 *     RED instead of shipping unreadable chrome. r1 verdict (major) is why
 *     the ACTIVE TINT is measured for the built-ins at all: r0 checked two of
 *     the three inks and let the third — the accent-as-text tint — sit at
 *     2.01 on Daylight's sheet, worse than the convicted #0066cc. The accent
 *     has two package roles and the chrome reads the right one: --accent is
 *     the FILL (paired with --text-on-accent), --accent-text is the INK
 *     (Daylight ships #924d10 for exactly this reason). On-accent ink is
 *     measured against the link FILL (white-on-amber is 2.1:1 — the fills
 *     moved with the accent precisely so this arm stays green).
 *  3. THE ROSTER — the three migrated files joined the MW-123 raw-hex
 *     ratchet in .eslintrc.js, and the convicted hexes are census-pinned
 *     absent from their sources (a source-level absence cannot be convicted
 *     from a render tree; same doctrine as rootNavigatorBootGate).
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license MIT
 */

import * as fs from 'fs';
import * as path from 'path';

// RootNavigator imports the vector-icon package for the tab glyphs; it ships
// ESM-only and jest cannot require it (the inert stand-in the nav suites use).
// navigatorChrome itself touches no icons — the import is only to consume the
// REAL derivation, never a copy of it.
jest.mock('@react-native-vector-icons/material-icons/static', () => ({
  __esModule: true,
  default: 'MaterialIcons',
}));

import { colors } from './tokens';
import { builtInPalette } from './serverTheme';
import { navigatorChrome } from '../navigation/RootNavigator';
import { contrastRatio } from '../utils/textScalePolicy';

const SRC_ROOT = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(SRC_ROOT, rel), 'utf8');

const AA_NORMAL_TEXT = 4.5;

describe('navigatorChrome — the palette is the whole chrome (mobile-ui-021)', () => {
  it('header background == the palette sheet, ink == the palette text, for both built-ins', () => {
    for (const id of ['nocturne', 'daylight'] as const) {
      const palette = builtInPalette(id);
      const chrome = navigatorChrome(palette);
      expect(chrome.header.headerStyle.backgroundColor).toBe(palette.sheetBackground);
      expect(chrome.header.headerTintColor).toBe(palette.textPrimary);
      expect(chrome.tabBar.tabBarStyle.backgroundColor).toBe(palette.sheetBackground);
      expect(chrome.tabBar.tabBarStyle.borderTopColor).toBe(palette.cardSurface);
      expect(chrome.tabBar.tabBarActiveTintColor).toBe(palette.accentText);
      expect(chrome.tabBar.tabBarInactiveTintColor).toBe(palette.textSecondary);
    }
  });

  it('chrome inks clear AA 4.5 on the ground they paint (default + both built-ins)', () => {
    const palettes = [
      colors,
      builtInPalette('nocturne'),
      builtInPalette('daylight'),
    ];
    for (const palette of palettes) {
      const chrome = navigatorChrome(palette);
      // ALL THREE chrome inks, for every palette the built-in picker can
      // serve — r1's major was exactly this loop measuring two of three and
      // letting the active tint reach 2.01 on Daylight's sheet.
      expect(contrastRatio(chrome.header.headerTintColor, palette.sheetBackground)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(contrastRatio(chrome.tabBar.tabBarActiveTintColor, palette.sheetBackground)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(contrastRatio(chrome.tabBar.tabBarInactiveTintColor, palette.sheetBackground)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    }
  });

  it('the accent FILL is not readable as ink on Daylight — the chrome reads --accent-text, not --accent', () => {
    // The r1 verdict's measurement, literal-pinned so a regression that
    // re-points the tint at the FILL slot goes RED on the failing arm
    // (self-consistency cannot launder it: the convicted value is the
    // number, the cured value is the floor).
    const daylight = builtInPalette('daylight');
    expect(contrastRatio(daylight.link, daylight.sheetBackground)).toBeLessThan(AA_NORMAL_TEXT);
    expect(contrastRatio(daylight.accentText, daylight.sheetBackground)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    // The two package roles really are separate colors on Daylight — if the
    // package ever unifies them, this pin says so loudly.
    expect(daylight.accentText).not.toBe(daylight.link);
    // The text role clears AA on every ground a migrated ink actually paints
    // (sheet chrome, app-background screens, card surfaces) for all three
    // built-ins and the boot palette.
    for (const palette of [colors, builtInPalette('nocturne'), builtInPalette('daylight'), builtInPalette('midnight')]) {
      expect(contrastRatio(palette.accentText, palette.sheetBackground)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(contrastRatio(palette.accentText, palette.appBackground)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(contrastRatio(palette.accentText, palette.cardSurface)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    }
  });

  it('the focused-tab pill wash follows the theme (no retired CON-23 blue composite)', () => {
    // r1's minor: the pill kept rgba(0,102,204,0.22) — the convicted brand
    // as an rgba() literal, legal under the MW-123 scope note but still the
    // retired value. The wash now rides the package --accent-soft slot, and
    // the retired composite is census-pinned absent from the source.
    expect(read('navigation/RootNavigator.tsx')).not.toMatch(/rgba\(\s*0\s*,\s*102\s*,\s*204/);
    for (const id of ['nocturne', 'daylight', 'midnight'] as const) {
      expect(builtInPalette(id).accentSoft).toMatch(/^rgba\(/);
    }
    // Daylight's wash is its own, not the nocturne carry-over.
    expect(builtInPalette('daylight').accentSoft).not.toBe(builtInPalette('nocturne').accentSoft);
  });

  it('the migrated files read the TEXT role at every accent-as-ink site', () => {
    // Census, same doctrine as the quoted-hex legs below: the r1 verdict
    // names the sites (tab tint + focused glyph, Login spinner / mode toggle /
    // passkey text + ring, ProfileSelect active ring / badge / action
    // buttons). The invariant that keeps them cured: the FILL slot may appear
    // ONLY as a background — anywhere else the accent is ink or outline paint
    // and must read accentText.
    for (const rel of ['navigation/RootNavigator.tsx', 'screens/LoginScreen.tsx', 'screens/ProfileSelectScreen.tsx']) {
      const lines = read(rel).split('\n');
      for (const line of lines) {
        if (/palette\.link\b/.test(line)) {
          expect(line).toMatch(/backgroundColor:/);
        }
      }
    }
  });

  it('the cured accent-text ink beats the convicted #0066cc on the sheet ground', () => {
    // The measurement that made mobile-ui-021 a finding: #0066cc on the
    // sheet is 3.06 (sub-AA); the accent slot clears it. Literal-pinned so
    // a regression to the retired hex cannot pass by self-consistency.
    expect(contrastRatio('#0066cc', colors.sheetBackground)).toBeLessThan(AA_NORMAL_TEXT);
    expect(contrastRatio(navigatorChrome(colors).tabBar.tabBarActiveTintColor, colors.sheetBackground)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  });
});

describe('AA token ink on the migrated surfaces (mobile-ui-022/025)', () => {
  it('dangerText ink clears AA where the convicted #dc3545 sat', () => {
    expect(contrastRatio('#dc3545', colors.sheetBackground)).toBeLessThan(AA_NORMAL_TEXT);
    expect(contrastRatio(colors.dangerText, colors.sheetBackground)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    expect(contrastRatio(colors.dangerText, colors.cardSurface)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  });

  it('on-accent ink clears AA on the link fill (the fills moved with the accent)', () => {
    expect(contrastRatio(colors.textOnAccent, colors.link)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    // The built-in palettes share the accent/on-accent pair; re-measure.
    for (const id of ['nocturne', 'daylight'] as const) {
      const palette = builtInPalette(id);
      expect(contrastRatio(palette.textOnAccent, palette.link)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    }
  });

  it('the notice/pill inks clear AA on their card ground', () => {
    expect(contrastRatio(colors.noticeInk, colors.cardSurface)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    expect(contrastRatio(colors.textPrimary, colors.cardSurface)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    // Non-text UI (the pill's warning border): the 3:1 WCAG 1.4.11 floor.
    expect(contrastRatio(colors.warningInk, colors.cardSurface)).toBeGreaterThanOrEqual(3);
  });
});

describe('the migrated files left the convicted hexes (source census)', () => {
  const migrated = [
    'navigation/RootNavigator.tsx',
    'screens/LoginScreen.tsx',
    'screens/ProfileSelectScreen.tsx',
  ];

  it.each(migrated)('%s carries no quoted raw-hex literal', (rel) => {
    // Same selector shape the ESLint ratchet enforces: a quoted #-hex
    // Literal anywhere in the file is red (rgba() composites stay legal per
    // the MW-123 scope note).
    expect(read(rel)).not.toMatch(/['"]#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})['"]/);
  });

  it('RootNavigator never resurrects the hardcoded sheet chrome', () => {
    expect(read('navigation/RootNavigator.tsx')).not.toMatch(/#1a1a2e/);
  });

  it.each(migrated)('%s never resurrects the retired accent or the sub-AA error ink as a color site', (rel) => {
    // Quoted-literal scope — the same shape the ESLint ratchet enforces
    // (repo doctrine keeps the retired hexes alive in PROSE as the census
    // record; tokens.ts and the roster files carry that precedent).
    expect(read(rel)).not.toMatch(/['"]#0066cc['"]/);
    expect(read(rel)).not.toMatch(/['"]#dc3545['"]/);
  });

  it('the three files are on the MW-123 ratchet roster (grow-only)', () => {
    const rc = read('../.eslintrc.js');
    for (const rel of migrated) {
      expect(rc).toContain(`'src/${rel}'`);
    }
  });
});
