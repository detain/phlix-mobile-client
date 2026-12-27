/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/chipsTouchTargets.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: MIXED - the geometry
// describes run the pure touchTargets seam (real behavior, not source
// pins); the a11y halves are STRUCTURAL attribute censuses (button role,
// selected state, combined label - the prop is the law; no layout engine
// exists to measure the pill).
//
// Touch-target + spoken-state law for the chip rails (finding mobile-ui-024,
// S-mui-021). Pre-cure, every chip in ProfileSelectScreen's rating picker and
// MediaFilterControls' rating/sort pickers announced a bare glyph with no
// selected state, and the pills sat under the 44pt platform floor (~25–29pt);
// the sheet's "Clear" was a bare-text TouchableOpacity with NO style at all.
//
// Mirrors searchRailTouchTargets.test.ts: the geometry lives in the pure
// module the screens actually spread (`src/utils/touchTargets.ts`), and the
// platform floor is asserted against a LITERAL here — raising the constant
// can never self-satisfy the law. The a11y half is honest fs source-read pins
// (precedent: w12L10TouchTargets.test.ts): this repo ships no layout
// renderer, so the pins hold the two laws each site needed — the accessible
// NAME + selected STATE on every chip pressable, and the 44pt floor carried
// by the style the control renders with.

import * as fs from 'fs';
import * as path from 'path';
import {
  CHIP_TARGET_MIN_SIZE_PT,
  CHIP_TOUCH_LAYOUT,
} from '../../utils/touchTargets';

const read = (rel: string) =>
  fs.readFileSync(path.resolve(__dirname, '../../../', rel), 'utf8');

const PLATFORM_MIN_TOUCH_PT = 44;

describe('chip touch-target floor is the platform minimum (mobile-ui-024)', () => {
  it('pins the chip minimum at the platform floor', () => {
    expect(CHIP_TARGET_MIN_SIZE_PT).toBeGreaterThanOrEqual(PLATFORM_MIN_TOUCH_PT);
  });

  it('gives every chip a >=44x44pt touch rect from layout alone', () => {
    // No hitSlop by construction: chips wrap in rows separated by 8pt
    // margins, so shared slop would make neighbour rects claim the same
    // point — the minimum must come from the laid-out size itself.
    expect(CHIP_TOUCH_LAYOUT.minHeight).toBeGreaterThanOrEqual(PLATFORM_MIN_TOUCH_PT);
    expect(CHIP_TOUCH_LAYOUT.minWidth).toBeGreaterThanOrEqual(PLATFORM_MIN_TOUCH_PT);
  });

  it('centres the ink and refuses padding-only sizing', () => {
    expect(CHIP_TOUCH_LAYOUT.alignItems).toBe('center');
    expect(CHIP_TOUCH_LAYOUT.justifyContent).toBe('center');
    // The old defect shape (a pill whose height is only its padding + ink)
    // must not creep back into the shared layout.
    expect(Object.keys(CHIP_TOUCH_LAYOUT)).not.toContain('paddingVertical');
  });
});

describe('ProfileSelectScreen rating chips (mobile-ui-024)', () => {
  const source = read('src/screens/ProfileSelectScreen.tsx');

  it('every rating chip is announced as a button carrying its selected state', () => {
    expect(source).toContain('accessibilityRole="button"');
    expect(source).toMatch(/accessibilityState=\{\{ selected: active \}\}/);
  });

  it('the selected chip folds the state into its single spoken label', () => {
    // 'PG-13, selected' when picked, the bare rating otherwise — the state
    // survives without the #0066cc fill.
    expect(source).toMatch(/accessibilityLabel=\{active \? `\$\{label\}, selected` : label\}/);
  });

  it('the chip style carries the shared 44pt floor', () => {
    // [^}]* spans the cure comment between the brace and the spread.
    expect(source).toMatch(/ratingChip: \{[^}]*\.\.\.CHIP_TOUCH_LAYOUT,/s);
  });
});

describe('MediaFilterControls rating + sort chips (mobile-ui-024)', () => {
  const source = read('src/screens/search/MediaFilterControls.tsx');

  it('both chip maps announce button + selected state', () => {
    // Two selected-state sites: the rating chips and the sort chips.
    const selectedSites =
      source.split('accessibilityState={{ selected: active }}').length - 1;
    expect(selectedSites).toBe(2);
  });

  it('each chip folds the state into a combined spoken label', () => {
    expect(source).toMatch(/accessibilityLabel=\{active \? `\$\{rating\}, selected` : rating\}/);
    expect(source).toMatch(/accessibilityLabel=\{active \? `\$\{sort\}, selected` : sort\}/);
  });

  it('the chip style carries the shared 44pt floor', () => {
    expect(source).toMatch(/chip: \{[^}]*\.\.\.CHIP_TOUCH_LAYOUT,/s);
  });

  it('the bare-text Clear is now a named 44pt button', () => {
    // It used to be <TouchableOpacity onPress=…> with no style and no label.
    expect(source).toMatch(/style=\{filterStyles\.clearButton\}/);
    expect(source).toMatch(/accessibilityLabel="Clear all filters"/);
    expect(source).toMatch(/clearButton: \{[^}]*\.\.\.CHIP_TOUCH_LAYOUT,/s);
  });

  it('the orderToggle clears 44pt and speaks the order in words', () => {
    expect(source).toMatch(/orderToggle: \{[^}]*\.\.\.CHIP_TOUCH_LAYOUT,/s);
    // The ↓/↑ arrow must not be the only thing a screen reader gets.
    expect(source).toMatch(/accessibilityLabel=\{\s*\n?\s*controls\.draft\.order === 'desc'/);
    expect(source).toContain("'Sort order: Descending'");
    expect(source).toContain("'Sort order: Ascending'");
  });
});
