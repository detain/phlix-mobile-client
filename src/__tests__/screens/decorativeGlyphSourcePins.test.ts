/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/screens/decorativeGlyphSourcePins.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT —
// legitimate. Attribute + count-equality census (a glyph's
// accessibilityRole/hide-from-accessibility prop and the per-file equality
// that stops the census rotting): the row renderers are module-private
// closures, and even where callable, an attribute's ABSENT-FROM-COUNT is
// exactly what no element-tree assertion can convict at scale. The
// flexDirection leg is the documented no-layout-engine exception. Not a
// behavior proxy.
//
// Source-structure pins for mobile-ui-054 (phlix-mobile-client__ui::S-mui-041),
// the decorative-glyph step. Sibling law: w04L4StructuralPins.test.ts /
// wmin61UiPins.test.ts / a11yAnnounceAndHeaderPins.test.ts — read the file,
// match the sites, assert the attribute.
//
// Why source pins instead of a render tree: four of the sites live on screens
// whose row components are module-private (DownloadItemRow, the PlayerScreen
// badge block, the two ListHeaderComponent buttons), so no component body is
// callable from a test. These files are the S-mui-041 r1 review's other two
// lessons:
//
//  - the "+ Schedule" regression: two SIBLING Texts inside a style with no
//    flexDirection render as two stacked lines under RN's column default, and
//    jest has no layout engine — so a regex on the style is the only gate that
//    can see the stacking (r1 major 1).
//  - the ⤓ arm: the finding text mis-cited the offline badge as
//    DownloadsScreen.tsx:2118; the only ⤓ in src is PlayerScreen.tsx's E4
//    badge, and it shipped unmarked. The census equality below is what stops
//    that from being silently dropped again (r1 major 2).
//
// TWO-SIDED: each site must keep its hide/presentation attribute, and the
// per-file counts must stay equal — a new unmarked decoration glyph in these
// files reddens the count, and so does deleting the visible copy the glyph
// decorates.

import fs from 'fs';
import path from 'path';

const read = (...parts: string[]): string =>
  fs.readFileSync(path.resolve(__dirname, '..', '..', ...parts), 'utf8');

/** All `<Text …>` opening tags in `source`. */
const textTags = (source: string): string[] => source.match(/<Text\b[^>]*>/g) ?? [];

/** Drop `{/* … *\/}` block comments so a glyph census counts RENDERED copy,
 *  not the narration that explains the glyph. (`//` line comments too.) */
const stripComments = (source: string): string =>
  source.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\/[^\n]*/g, '');

/** Recursively collect every .ts/.tsx under `dir`, absolute paths. */
function walkTs(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTs(full));
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

/** A decoration glyph is silenced by a role or by a hide — RN's own
 *  aria-hidden equivalents are `accessibilityElementsHidden` (iOS) and
 *  `importantForAccessibility="no"` (Android); `accessibilityRole=
 *  "presentation"` is what the plan prescribed. Accept any of them: a
 *  device pass may prefer the hide, and the law is "silent", not "one prop". */
const silenced = (tag: string): boolean =>
  /accessibilityRole="presentation"|accessibilityElementsHidden|importantForAccessibility="no"/.test(
    tag
  );

describe('S-mui-041 / mobile-ui-054 — DownloadsScreen action glyphs are decoration', () => {
  it('every actionBtnText glyph carries a hide/presentation role (▶️ ⏸️ 🔄 ✕ 🗑️)', () => {
    const src = read('screens', 'DownloadsScreen.tsx');
    const glyphs = textTags(src).filter((t) => /style=\{styles\.actionBtnText\}/.test(t));
    // Census equality, two-sided: 2 × ▶️ (play + resume), ⏸️, 🔄, ✕, 🗑️.
    expect(glyphs.length).toBe(6);
    const unmarked = glyphs.filter((t) => !silenced(t));
    expect(unmarked).toEqual([]);
  });

  it('the marked glyphs sit on buttons that carry their own accessibilityLabel', () => {
    // The decoration law only holds while the WORDS exist: each glyph button
    // must be labelled, or silencing the glyph silences the control.
    const src = read('screens', 'DownloadsScreen.tsx');
    for (const label of [
      'Resume download',
      'Pause download',
      'Retry download',
      'Cancel download',
      'Delete download',
      'Play offline download',
    ]) {
      expect(src).toContain(`accessibilityLabel="${label}"`);
    }
  });
});

describe('S-mui-041 / mobile-ui-054 — the two + buttons stay one line, and the + stays silent', () => {
  it('LiveTvRecordingsScreen: the + Schedule button declares a row direction', () => {
    // The landing commit split "+ Schedule" into two SIBLING Texts (the
    // presentation-marked + and the word). RN's default flex direction is
    // column, so without this the button renders as two stacked lines — a
    // layout regression jest cannot see. Either cure shape is legal (a single
    // nested Text, like PasskeysScreen); this pin accepts the sibling form
    // only while the style carries flexDirection: 'row'.
    const src = read('screens', 'LiveTvRecordingsScreen.tsx');
    const buttonStyle = src.slice(
      src.indexOf('createButton: {'),
      src.indexOf('createButtonText: {')
    );
    expect(buttonStyle).toContain("flexDirection: 'row'");
  });

  it('LiveTvRecordingsScreen: exactly one + decoration, and the word keeps its own Text', () => {
    const src = read('screens', 'LiveTvRecordingsScreen.tsx');
    const labels = textTags(src).filter((t) => /style=\{styles\.createButtonText\}/.test(t));
    expect(labels.length).toBe(2);
    expect(labels.filter((t) => silenced(t)).length).toBe(1);
    // The meaning half: "Schedule" is still on screen, unmarked.
    expect(labels.some((t) => !silenced(t))).toBe(true);
    expect(src).toContain('>Schedule</Text>');
  });

  it('PasskeysScreen: the + is a nested child of the labelled Text, not a sibling', () => {
    // Nested Text is one native text view, so the button cannot stack and the
    // words stay aggregated. The r1 review pointed at this site as the
    // correct shape; pin it so a refactor into siblings cannot regress.
    const src = read('screens', 'PasskeysScreen.tsx');
    expect(src).toMatch(
      /<Text style=\{styles\.addButtonText\}>\s*<Text[^>]*accessibilityRole="presentation"[^>]*>\+ <\/Text>Add a passkey/
    );
  });
});

describe('S-mui-041 / mobile-ui-054 — the ⤓ offline badge (the arm the seat mis-cited)', () => {
  it('PlayerScreen: the ⤓ decoration is hidden and the badge keeps its words', () => {
    // The finding named 'DownloadsScreen.tsx:2118 ⤓ Offline'; the only ⤓ in
    // src is here (E4 offline badge, commit 2ebf78e), and the seat Files list
    // never named this file — so the arm was unmet in the landing commit.
    // Cured in the fix round; this pin is what keeps it cured.
    //
    // The glyph shares one Text with the word ("⤓ Offline"), so it is hidden
    // as a NESTED presentation child (the PasskeysScreen idiom the r1 review
    // called correct) — marking the outer Text would silence "Offline" too.
    // The outer match tolerates other PROPS (S-mui-007 added the
    // TEXT_MAX_FONT_SIZE_MULTIPLIER ceiling there): what is pinned is the
    // nested presentation shape and the spoken word, not a prop-free tag.
    const src = read('screens', 'PlayerScreen.tsx');
    expect((stripComments(src).match(/⤓/g) ?? []).length).toBe(1);
    expect(src).toMatch(
      /<Text style=\{styles\.offlineBadgeText\}[^>]*>\s*<Text[^>]*accessibilityRole="presentation"[^>]*>⤓ <\/Text>Offline/
    );
    // The meaning half: the parent View carries the spoken words.
    expect(src).toContain('accessibilityLabel="Playing offline"');
  });

  it('repo census: ⤓ appears exactly once under src (comment-stripped), in PlayerScreen', () => {
    // Guards the mis-citation itself: the finding pointed at a DownloadsScreen
    // line that does not exist; the real ⤓ is PlayerScreen's. Walking src and
    // counting the glyph (comments stripped, so this file's own narration and
    // the explanatory block comment don't self-count) pins that there is
    // exactly one — a second one forces someone to decide if it is decoration.
    const srcRoot = path.resolve(__dirname, '..', '..');
    const hits = walkTs(srcRoot)
      .filter((f) => !f.endsWith('decorativeGlyphSourcePins.test.ts'))
      .flatMap((f) => {
        const n = (stripComments(fs.readFileSync(f, 'utf8')).match(/⤓/g) ?? []).length;
        return n > 0 ? [path.relative(srcRoot, f)] : [];
      });
    expect(hits).toEqual(['screens/PlayerScreen.tsx']);
  });
});

describe('S-mui-041 / mobile-ui-054 — ErrorView and SyncPlayModal decoration (source half)', () => {
  it('ErrorView: the ⚠️ is presentation and the message keeps its live region', () => {
    const src = read('components', 'ui', 'ErrorView.tsx');
    const icons = textTags(src).filter((t) => /style=\{styles\.icon\}/.test(t));
    expect(icons.length).toBe(1);
    expect(silenced(icons[0])).toBe(true);
    expect(src).toContain('accessibilityLiveRegion="polite"');
  });

  it('SyncPlayModal: the 👑 and ▶ decorations are marked, and the join row speaks a full sentence', () => {
    const src = read('components', 'syncplay', 'SyncPlayModal.tsx');
    const marked = textTags(src).filter((t) => silenced(t));
    // Census: the crown, the ▶ join arrow, nothing else in this file.
    expect(marked.length).toBe(2);
    // The label must fold the meta line's facts in — an explicit parent label
    // replaces the aggregated child text on iOS, so `Join ${room.name}` alone
    // would drop "N members • Host: X" from the announcement (r1 minor).
    // S-mui-014 (mobile-ui-015): the sentence is one catalog template now —
    // the pin follows the bytes into `syncplay.modal.room_join_label`.
    expect(src).toMatch(
      /accessibilityLabel=\{t\('syncplay\.modal\.room_join_label', \{\s*name: room\.name,\s*members: pluralize\(room\.memberCount, 'member'\),\s*host: room\.hostName,\s*\}\)\}/
    );
  });
});
