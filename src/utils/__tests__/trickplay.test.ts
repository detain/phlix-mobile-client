/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/__tests__/trickplay.test.ts
//
// S-monce-030 (finding mobile-once-031): the unit tests the acceptance names —
// "tile math + URL construction" — pinned as PURE laws (no renderer, no
// network; the repo has none, see SeekBar.test.tsx). These are the rules the
// scrub band is only correct if they hold:
//
//   1. the sheet is MEASURED from the timeline, not assumed from a hard-coded
//      6×10, and the measurement is exact against the geometry phlix-server's
//      `FfmpegRunner::writeTrickplayTimeline()` actually emits;
//   2. a scrub position picks the NEAREST labelled thumb (labels are interval
//      midpoints), clamped at both ends, ties earlier;
//   3. the preview layout crops that tile out of the sheet by translating the
//      whole sheet inside a clipped window, at a uniform scale;
//   4. the cache identity of an artefact is its PATH with the minted
//      `exp`/`sig`/`pid` query STRIPPED (the token changes per advertiser call
//      for the same bytes);
//   5. the rail/timeline parsers reject junk rather than throwing — every
//      failure reads as "no preview", never a crash at the player.
//
// The server-geometry fixture below is built from the producer's own constants
// (columns 6, thumb 160×90, margin 2, padding 1, `x = margin + col*(w+pad)`,
// `y = margin + row*(h+pad)`, `time = (i+0.5)*interval`) so a drift in this
// client's understanding of the sheet is convicted against the real layout.

import {
  measureTrickplaySheet,
  parseTrickplayRail,
  parseTrickplayTimeline,
  trickplayCacheKey,
  trickplayPreviewLayout,
  trickplayRailIsUsable,
  trickplayTile,
  trickplayTileForSeconds,
  trickplayTileForTime,
  TRICKPLAY_MAX_TIMELINE_ENTRIES,
  TRICKPLAY_PREVIEW_WIDTH,
  type TrickplayTimelineEntry,
} from '../trickplay';

// ── the server-shaped fixture ───────────────────────────────────────────────
const COLS = 6;
const THUMB_W = 160;
const THUMB_H = 90;
const MARGIN = 2;
const PADDING = 1;
const STRIDE_X = THUMB_W + PADDING; // 161
const STRIDE_Y = THUMB_H + PADDING; // 91
const INTERVAL = 10; // seconds per thumb

/** Reproduce `writeTrickplayTimeline()` for `count` thumbs. */
function serverTimeline(count: number): TrickplayTimelineEntry[] {
  const rows: TrickplayTimelineEntry[] = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / COLS);
    const col = i % COLS;
    rows.push({
      time: (i + 0.5) * INTERVAL,
      x: MARGIN + col * STRIDE_X,
      y: MARGIN + row * STRIDE_Y,
    });
  }
  return rows;
}

const SHEET_60 = serverTimeline(60);

describe('measureTrickplaySheet — the grid is read from the data', () => {
  it('measures the real 6×10 sheet: 6 columns, 10 rows, 161×91 stride', () => {
    const sheet = measureTrickplaySheet(SHEET_60);
    expect(sheet).not.toBeNull();
    expect(sheet!.columns).toBe(6);
    expect(sheet!.rows).toBe(10);
    expect(sheet!.strideX).toBe(STRIDE_X);
    expect(sheet!.strideY).toBe(STRIDE_Y);
  });

  it('derives the sheet extent as last-edge + one stride (the tile-filter math)', () => {
    const sheet = measureTrickplaySheet(SHEET_60)!;
    // 6 cols: last x = 2 + 5*161 = 807, + stride 161 = 968.
    expect(sheet.sheetWidth).toBe(807 + STRIDE_X);
    // 10 rows: last y = 2 + 9*91 = 821, + stride 91 = 912.
    expect(sheet.sheetHeight).toBe(821 + STRIDE_Y);
  });

  it('does NOT assume 6×10: a 4-column grid measures as 4 columns', () => {
    // A sheet the producer laid out with 4 columns, not 6 — the measurement
    // must follow the DATA, so the distinct-x count is 4 and distinct-y is 5.
    const fourCol: TrickplayTimelineEntry[] = [];
    for (let i = 0; i < 20; i++) {
      fourCol.push({
        time: (i + 0.5) * INTERVAL,
        x: MARGIN + (i % 4) * STRIDE_X,
        y: MARGIN + Math.floor(i / 4) * STRIDE_Y,
      });
    }
    const sheet = measureTrickplaySheet(fourCol)!;
    expect(sheet.columns).toBe(4);
    expect(sheet.rows).toBe(5);
    // Extent follows the 4-wide grid: last x = 2 + 3*161 = 485, + stride = 646.
    expect(sheet.sheetWidth).toBe(485 + STRIDE_X);
  });

  it('returns null for a sheet that cannot be measured (fewer than two cells)', () => {
    expect(measureTrickplaySheet([])).toBeNull();
    expect(measureTrickplaySheet([SHEET_60[0]])).toBeNull();
  });

  it('returns null for a single-column or single-row sheet (no second edge to measure)', () => {
    // Every entry shares one x → columns cannot be counted.
    const oneCol = SHEET_60.map((e) => ({ ...e, x: 2 }));
    expect(measureTrickplaySheet(oneCol)).toBeNull();
    // Every entry shares one y → rows cannot be counted.
    const oneRow = SHEET_60.map((e) => ({ ...e, y: 2 }));
    expect(measureTrickplaySheet(oneRow)).toBeNull();
  });

  it('returns null for a degenerate stride (two cells at the same coordinate)', () => {
    // Same x set of size 1 after dedup — cannot measure a horizontal stride.
    expect(measureTrickplaySheet([{ time: 0, x: 0, y: 0 }, { time: 1, x: 0, y: 5 }])).toBeNull();
  });
});

describe('trickplayTileForTime — pick the nearest labelled thumb', () => {
  it('maps a scrub position to the thumb whose midpoint label is closest', () => {
    // Thumb 3 is labelled at 35 s (midpoint of [30,40)); 33 s is nearest to it.
    const tile = trickplayTileForTime(SHEET_60, 33)!;
    expect(tile.time).toBe(35);
    expect(tile).toEqual(SHEET_60[3]);
  });

  it('picks the exact label when the position lands on one', () => {
    expect(trickplayTileForTime(SHEET_60, 255)!.time).toBe(255); // index 25
  });

  it('clamps an out-of-range scrub to the first / last thumb (never nothing)', () => {
    expect(trickplayTileForTime(SHEET_60, -500)).toEqual(SHEET_60[0]);
    expect(trickplayTileForTime(SHEET_60, 99999)).toEqual(SHEET_60[59]);
  });

  it('a tie picks the EARLIER thumb (no forward flicker on re-render)', () => {
    // 30 s sits exactly between thumb 2 (25 s) and thumb 3 (35 s).
    const tie = trickplayTileForTime(SHEET_60, 30)!;
    expect(tie.time).toBe(25);
  });

  it('a non-finite position falls back to the first thumb, never NaN', () => {
    expect(trickplayTileForTime(SHEET_60, NaN)).toEqual(SHEET_60[0]);
  });

  it('returns null for an empty sheet', () => {
    expect(trickplayTileForTime([], 10)).toBeNull();
  });
});

describe('trickplayTile / trickplayTileForSeconds — the crop rect', () => {
  const sheet = measureTrickplaySheet(SHEET_60)!;

  it('a tile is the entry origin plus one stride in each axis', () => {
    const tile = trickplayTileForSeconds(sheet, 33)!;
    expect(tile).toEqual({ x: SHEET_60[3].x, y: SHEET_60[3].y, width: STRIDE_X, height: STRIDE_Y });
  });

  it('the crop window is one stride wide so no slice of the next thumb bleeds in', () => {
    // Column 0 tile spans [2, 163); the next thumb starts at 163. Exactly abuts.
    const col0 = trickplayTileForSeconds(sheet, 3)!;
    expect(col0.x + col0.width).toBe(163);
  });

  it('null when either half is missing', () => {
    expect(trickplayTile(null, SHEET_60[0])).toBeNull();
    expect(trickplayTile(sheet, null)).toBeNull();
  });
});

describe('trickplayPreviewLayout — crop the tile by translating the sheet', () => {
  const sheet = measureTrickplaySheet(SHEET_60)!;

  it('the window is the requested width by one scaled stride tall', () => {
    const layout = trickplayPreviewLayout(sheet, 33)!;
    expect(layout.windowWidth).toBe(TRICKPLAY_PREVIEW_WIDTH);
    // scale = 168/161, so the window height is one row scaled by the same factor.
    const scale = TRICKPLAY_PREVIEW_WIDTH / STRIDE_X;
    expect(layout.windowHeight).toBeCloseTo(STRIDE_Y * scale, 6);
  });

  it('the whole sheet is drawn at the SAME uniform scale (tile keeps its aspect)', () => {
    const layout = trickplayPreviewLayout(sheet, 33)!;
    const scale = TRICKPLAY_PREVIEW_WIDTH / STRIDE_X;
    expect(layout.imageWidth).toBeCloseTo(sheet.sheetWidth * scale, 6);
    expect(layout.imageHeight).toBeCloseTo(sheet.sheetHeight * scale, 6);
  });

  it('the offsets are the NEGATIVE scaled tile origin (slides the tile to 0,0)', () => {
    const layout = trickplayPreviewLayout(sheet, 33)!;
    const tile = trickplayTileForSeconds(sheet, 33)!;
    const scale = TRICKPLAY_PREVIEW_WIDTH / STRIDE_X;
    expect(layout.offsetX).toBeCloseTo(-tile.x * scale, 6);
    expect(layout.offsetY).toBeCloseTo(-tile.y * scale, 6);
    expect(layout.offsetX).toBeLessThanOrEqual(0);
    expect(layout.offsetY).toBeLessThanOrEqual(0);
  });

  it('a later scrub shifts BOTH offsets further negative (the sheet slides up-left)', () => {
    const early = trickplayPreviewLayout(sheet, 3)!;
    const late = trickplayPreviewLayout(sheet, 583)!;
    expect(late.offsetX).toBeLessThan(early.offsetX);
    expect(late.offsetY).toBeLessThan(early.offsetY);
  });

  it('null for a missing sheet or a non-positive preview width', () => {
    expect(trickplayPreviewLayout(null, 33)).toBeNull();
    expect(trickplayPreviewLayout(sheet, 33, 0)).toBeNull();
    expect(trickplayPreviewLayout(sheet, 33, -10)).toBeNull();
  });
});

describe('trickplayCacheKey — the artefact identity is its PATH, token stripped', () => {
  it('strips the minted exp/sig/pid query', () => {
    expect(
      trickplayCacheKey('/trickplay/m1/sprite.jpg?exp=1700000000&sig=abc123&pid=p-9'),
    ).toBe('/trickplay/m1/sprite.jpg');
  });

  it('two re-mints of the same artefact share ONE cache key (the whole point)', () => {
    const a = trickplayCacheKey('/trickplay/m1/sprite.jpg?exp=1&sig=x&pid=p');
    const b = trickplayCacheKey('/trickplay/m1/sprite.jpg?exp=999&sig=y&pid=q');
    expect(a).toBe(b);
  });

  it('an already-tokenless path is unchanged', () => {
    expect(trickplayCacheKey('/trickplay/m1/sprite.jpg')).toBe('/trickplay/m1/sprite.jpg');
  });

  it('works on an absolute signed URL too', () => {
    expect(
      trickplayCacheKey('https://srv.test/trickplay/m1/sprite.jpg?exp=1&sig=z'),
    ).toBe('https://srv.test/trickplay/m1/sprite.jpg');
  });

  it('a path that is nothing but a query falls back to itself (never an empty key)', () => {
    expect(trickplayCacheKey('?exp=1&sig=z')).toBe('?exp=1&sig=z');
  });
});

describe('parseTrickplayRail — the typed parse of the advertiser envelope', () => {
  it('reads a full rail (both signed URLs present)', () => {
    const rail = parseTrickplayRail({
      sprite_url: '/trickplay/m1/sprite.jpg?exp=1&sig=a',
      timeline_url: '/trickplay/m1/timeline.json?exp=1&sig=b',
    });
    expect(rail).toEqual({
      sprite_url: '/trickplay/m1/sprite.jpg?exp=1&sig=a',
      timeline_url: '/trickplay/m1/timeline.json?exp=1&sig=b',
    });
  });

  it('reads the empty-success rail (both keys present, both null)', () => {
    expect(parseTrickplayRail({ sprite_url: null, timeline_url: null })).toEqual({
      sprite_url: null,
      timeline_url: null,
    });
  });

  it('ignores the add-only trickplay_bif_url (Roku-only, never loaded here)', () => {
    const rail = parseTrickplayRail({
      sprite_url: '/s',
      timeline_url: '/t',
      trickplay_bif_url: '/b',
    });
    expect(rail).not.toBeNull();
    expect((rail as unknown as Record<string, unknown>).trickplay_bif_url).toBeUndefined();
  });

  it('rejects a payload that names neither sprite_url nor timeline_url (not this envelope)', () => {
    expect(parseTrickplayRail({ foo: 1 })).toBeNull();
    expect(parseTrickplayRail({})).toBeNull();
  });

  it('rejects a half-envelope (one key absent)', () => {
    expect(parseTrickplayRail({ sprite_url: '/s' })).toBeNull();
    expect(parseTrickplayRail({ timeline_url: '/t' })).toBeNull();
  });

  it('rejects non-string / empty URL values', () => {
    expect(parseTrickplayRail({ sprite_url: 42, timeline_url: '/t' })).toBeNull();
    expect(parseTrickplayRail({ sprite_url: '', timeline_url: '/t' })).toBeNull();
  });

  it('rejects junk (null, arrays, scalars)', () => {
    expect(parseTrickplayRail(null)).toBeNull();
    expect(parseTrickplayRail('nope')).toBeNull();
    expect(parseTrickplayRail([])).toBeNull();
  });
});

describe('trickplayRailIsUsable — both halves or nothing', () => {
  it('true only when sprite AND timeline are present', () => {
    expect(trickplayRailIsUsable({ sprite_url: '/s', timeline_url: '/t' })).toBe(true);
  });

  it('false for a null rail or either half missing', () => {
    expect(trickplayRailIsUsable(null)).toBe(false);
    expect(trickplayRailIsUsable({ sprite_url: null, timeline_url: '/t' })).toBe(false);
    expect(trickplayRailIsUsable({ sprite_url: '/s', timeline_url: null })).toBe(false);
    expect(trickplayRailIsUsable({ sprite_url: null, timeline_url: null })).toBe(false);
  });
});

describe('parseTrickplayTimeline — the typed parse of timeline.json', () => {
  it('keeps well-formed rows verbatim', () => {
    const entries = parseTrickplayTimeline([{ time: 5, x: 2, y: 2, generation: 'g' }]);
    expect(entries).toEqual([{ time: 5, x: 2, y: 2 }]);
  });

  it('drops the generation stamp (a server-side torn-write marker, no client meaning)', () => {
    const entries = parseTrickplayTimeline([{ time: 1, x: 0, y: 0, generation: 'abc' }]);
    expect(Object.keys(entries[0]).sort()).toEqual(['time', 'x', 'y']);
  });

  it('drops rows with a missing / non-finite / non-numeric coordinate', () => {
    const entries = parseTrickplayTimeline([
      { time: 1, x: 2, y: 3 },
      { time: 2, x: 2 }, // no y
      { time: NaN, x: 1, y: 1 }, // non-finite time
      { time: 3, x: '4', y: 1 }, // string coordinate
      null,
      42,
      'junk',
    ]);
    expect(entries).toEqual([{ time: 1, x: 2, y: 3 }]);
  });

  it('non-array input yields []', () => {
    expect(parseTrickplayTimeline(null)).toEqual([]);
    expect(parseTrickplayTimeline({ time: 1 })).toEqual([]);
  });

  it('caps accepted rows at the bound (a rail is server input)', () => {
    const huge = Array.from({ length: TRICKPLAY_MAX_TIMELINE_ENTRIES + 500 }, (_, i) => ({
      time: i,
      x: 0,
      y: 0,
    }));
    expect(parseTrickplayTimeline(huge)).toHaveLength(TRICKPLAY_MAX_TIMELINE_ENTRIES);
  });
});
