/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/screens/a11yAnnounceAndHeaderPins.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT —
// legitimate. The law is the PRESENCE OF AN ATTRIBUTE (live region, header
// role) plus a two-sided count equality that makes the census anti-rot: a
// renderer would have to exist to read props off a tree, and this repo ships
// none — but even with one, an attribute's absence-from-count is exactly the
// thing only a source scan can convict (the decorative-glyph lesson). Not a
// behavior proxy: no gesture, layout or announcement audio is claimed.
//
// Source-read pins (w04L4StructuralPins.test.ts / wmin61UiPins.test.ts
// precedent) for the S-ui-16 a11y sweep [phlix-mobile-ui-018, -053]:
//
// - ui-018: dynamic inline error copy must be announced. Every error Text
//   the sweep converted carries accessibilityLiveRegion="polite" so TalkBack
//   / VoiceOver read the message when it appears or changes — a screen-reader
//   user retrying a login previously got silent failure.
// - ui-053: section headers must be exposed. The section-title family
//   ('Access schedules' / 'Blocked tags' / 'Admin' / Settings & Admin
//   dashboard groups) carries accessibilityRole="header" so the a11y rotor
//   can navigate the screen by section instead of one flat text stream.
//
// The pins are TWO-SIDED: not only must the converted sites keep their
// attribute, a NEW error/sectionTitle Text without the attribute reddens the
// law (the count equality), so the census cannot silently rot back.

import fs from 'fs';
import path from 'path';

const read = (...parts: string[]): string =>
  fs.readFileSync(path.resolve(__dirname, '..', '..', ...parts), 'utf8');

/** Count `<Text ...STYLE_PATTERN ...>` opening tags satisfying `predicate`. */
const countTextTags = (
  source: string,
  styleRe: RegExp,
  predicate?: (tag: string) => boolean,
): { total: number; ok: number } => {
  const tags = source.match(/<Text\b[^>]*>/g) ?? [];
  const relevant = tags.filter((t) => styleRe.test(t));
  const ok = predicate ? relevant.filter(predicate).length : relevant.length;
  return { total: relevant.length, ok };
};

const announced = (t: string): boolean =>
  /accessibilityLiveRegion="polite"/.test(t);
const headerRole = (t: string): boolean =>
  /accessibilityRole="header"/.test(t);

describe('S-ui-16 / ui-018 — inline error copy is announced (live regions)', () => {
  it('the consolidated ErrorView banner announces its message (covers every full-page error site)', () => {
    const src = read('components', 'ui', 'ErrorView.tsx');
    const { total, ok } = countTextTags(
      src,
      /style=\{styles\.message\}/,
      announced,
    );
    expect(total).toBe(1);
    expect(ok).toBe(total);
  });

  it('LoginScreen inline auth error is a live region', () => {
    const src = read('screens', 'LoginScreen.tsx');
    const { total, ok } = countTextTags(
      src,
      /style=\{styles\.errorText\}/,
      announced,
    );
    expect(total).toBeGreaterThan(0);
    expect(ok).toBe(total);
  });

  it('ParentalControlsScreen inline errors (gate + retry helper) are live regions', () => {
    const src = read('screens', 'ParentalControlsScreen.tsx');
    const { total, ok } = countTextTags(
      src,
      /style=\{styles\.errorText\}/,
      announced,
    );
    expect(total).toBeGreaterThan(0);
    expect(ok).toBe(total);
  });

  it('LibraryScreen partial-failure banners are live regions', () => {
    const src = read('screens', 'LibraryScreen.tsx');
    const { total, ok } = countTextTags(
      src,
      /style=\{styles\.pageErrorText\}/,
      announced,
    );
    expect(total).toBeGreaterThan(0);
    expect(ok).toBe(total);
  });

  it('hub error (S-mui-024: now in HubSignInModal) + AdminLibraries failed-job path + Downloads failed status are live regions', () => {
    for (const [parts, style] of [
      // S-mui-024 (finding mobile-ui-031): the hub sign-in sheet — and its
      // announced error line — left SettingsScreen for the component.
      [['components', 'settings', 'HubSignInModal.tsx'], /style=\{styles\.hubErrorText\}/],
      [['screens', 'AdminLibrariesScreen.tsx'], /style=\{styles\.errorPath\}/],
      [['screens', 'DownloadsScreen.tsx'], /\[styles\.statusText,\s*\{\s*color:\s*getStatusColor\('failed'\)\s*\}\]/],
    ] as const) {
      const src = read(...parts);
      const { total, ok } = countTextTags(src, style, announced);
      expect(total).toBeGreaterThan(0);
      expect(ok).toBe(total);
    }
  });

  it('admin plugin/auth-provider schema + catalog errors and SyncPlay modal errors are live regions', () => {
    for (const [parts, style] of [
      [['screens', 'admin', 'AdminPluginsScreen.tsx'], /style=\{styles\.schemaError\}/],
      [['screens', 'admin', 'AdminPluginsScreen.tsx'], /style=\{styles\.errorRowText\}/],
      [['screens', 'admin', 'AdminAuthProvidersScreen.tsx'], /style=\{styles\.schemaError\}/],
      [['components', 'syncplay', 'SyncPlayModal.tsx'], /style=\{styles\.errorText\}/],
    ] as const) {
      const src = read(...parts);
      const { total, ok } = countTextTags(src, style, announced);
      expect(total).toBeGreaterThan(0);
      expect(ok).toBe(total);
    }
  });

  it('ErrorBoundary fallback message is a live region', () => {
    const src = read('components', 'ErrorBoundary.tsx');
    const { total, ok } = countTextTags(
      src,
      /testID="errorBoundaryMessage"/,
      announced,
    );
    expect(total).toBe(1);
    expect(ok).toBe(total);
  });
});

describe('S-ui-16 / ui-053 — section titles are exposed as headers', () => {
  it('the named family: ParentalControls Schedules/Blocked Tags section titles carry the header role', () => {
    const src = read('screens', 'ParentalControlsScreen.tsx');
    expect(src).toContain(
      '<Text style={styles.sectionTitle} accessibilityRole="header">Access schedules</Text>',
    );
    expect(src).toContain(
      '<Text style={styles.sectionTitle} accessibilityRole="header">Blocked tags</Text>',
    );
  });

  it("the Settings 'Admin' section title carries the header role", () => {
    const src = read('screens', 'SettingsScreen.tsx');
    expect(src).toMatch(
      /<Text style=\{styles\.sectionTitle\} accessibilityRole="header">\s*Admin\s*<\/Text>/,
    );
  });

  it('every sectionTitle Text across the swept screens exposes the header role (count equality = anti-rot)', () => {
    const files = [
      ['screens', 'AdminDashboardScreen.tsx'],
      ['screens', 'ParentalControlsScreen.tsx'],
      ['screens', 'LiveTvRecordingsScreen.tsx'],
      ['screens', 'SettingsScreen.tsx'],
      ['screens', 'admin', 'AdminPluginsScreen.tsx'],
    ];
    let seen = 0;
    for (const parts of files) {
      const src = read(...parts);
      const { total, ok } = countTextTags(
        src,
        /style=\{styles\.sectionTitle\}/,
        headerRole,
      );
      expect(total).toBeGreaterThan(0);
      expect({ file: parts.join('/'), unmapped: total - ok }).toEqual({
        file: parts.join('/'),
        unmapped: 0,
      });
      seen += total;
    }
    // S-mobile-once-44: the About section title landed in the swept Settings
    // screen carrying the header role (unmapped arm stayed 0), so the
    // anti-rot count rotates 24 to 25 in the adding commit — measured-red
    // attribution, not a silent widening.
    // CI-sweep-1208: rotates 25 to 27 for the two swept-screen additions that
    // landed carrying the role — 'Server tools' in AdminDashboardScreen
    // (6648ad5 S-mobile-once-37b) and 'Appearance' in SettingsScreen
    // (d76290c S-mobile-once-38). Per-file unmapped==0 arms pass unchanged:
    // the anti-rot law held, only the census grew.
    // S-mobile-once-49 r1-cure: rotates 27 to 28 for 'Subtitle appearance'
    // joining SettingsScreen's swept section-title family in 49a6234
    // (S-mobile-once-14/-14b subtitle-appearance era), landed WITH the header
    // role — every per-file unmapped==0 arm passed unchanged at tip, so the
    // law held and only the census grew. Measured attribution at red: the
    // other four swept files are unchanged 09ff29e->tip (6/4/2/2), and
    // SettingsScreen alone grew 13 to 14.
    // S-mobile-once-10: rotates 28 to 29 for the 'Hub' section title (the
    // SharedWithMe/Requests rows) joining SettingsScreen's swept family,
    // landed WITH the header role — measured-red attribution, the per-file
    // unmapped==0 arms pass unchanged.
    expect(seen).toBe(29);
  });

  it('the MusicScreen artist header and MediaDetailScreen chapter label expose the header role', () => {
    const music = read('screens', 'MusicScreen.tsx');
    const detail = read('screens', 'MediaDetailScreen.tsx');
    // CI-sweep-1208: MediaDetailScreen's sectionLabel family grew 1 to 3 —
    // 'Trailers' and 'Similar Titles' joined 'Chapters' in 8d58457
    // (S-mobile-once-36), each landed WITH the header role (ok==total at
    // every site). Per-file expectations rotate 1/3 with attribution; the
    // role law itself is unchanged.
    for (const [src, style, expected] of [
      [music, /style=\{styles\.sectionHeader\}/, 1],
      [detail, /style=\{styles\.sectionLabel\}/, 3],
    ] as const) {
      const { total, ok } = countTextTags(src, style, headerRole);
      expect(total).toBe(expected);
      expect(ok).toBe(total);
    }
  });
});
