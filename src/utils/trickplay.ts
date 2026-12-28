/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/trickplay.ts
//
// S-monce-030 (review mobile-once-031): the pure half of trickplay scrub
// previews — the typed parse of the two server rails, the sprite-sheet
// geometry, and the tile/URL math the drag band renders. No React, no network:
// every rule the acceptance names ("tile math + URL construction") is decided
// here so it is unit-testable without a renderer (the repo has none — see
// SeekBar.test.tsx).
//
// WHICH RAIL IS REAL (and why this file does NOT read playback-info):
// the plan body for this step named "playback-info trickplay rail parse",
// but the server's `MediaItemController::getPlaybackInfo()` payload carries no
// trickplay key — the estate proved that at the contracts v0.5.9 pin and the
// LW-069 cure DELETED the fictional `trickplay` member from
// `@phlix/contracts` `PlaybackInfo` (see that file's own docblock: "the
// pre-cure declaration's `trickplay` member … were fiction no server emission
// ever produced"). The live rail is the dedicated
// `GET /api/v1/media/{id}/trickplay` route, which answers
// `{sprite_url, timeline_url, trickplay_bif_url?}` with EVERY advertised URL
// minted by `SignedUrl` (server S-http-03: the `/trickplay/…` byte routes sit
// behind SignedUrlMiddleware precisely because a scrubber loads them through
// `<img>`/raw fetches that cannot attach a Bearer header). So the rail is
// parsed from THAT route, and the URLs are consumed exactly as the server
// signed them — see `src/api/TrickplayManager.ts` for the fetch half.
//
// There is also no per-resolution ladder on this wire: one sheet per item. The
// grid is therefore MEASURED from the sheet's own timeline rather than assumed
// from server-side constants (`FfmpegRunner::TRICKPLAY_SPRITE_COLUMNS` and
// friends are private there, and a client that hard-codes them drifts the
// moment the producer retunes the sheet).
//
// Units: SECONDS end to end, like the rest of the player surface. The
// timeline's `time` labels are the MIDPOINT of the interval each thumbnail
// samples, so "nearest label" is the honest tile for a scrub position.

/** One row of `timeline.json` as `FfmpegRunner::writeTrickplayTimeline()` emits it. */
export interface TrickplayTimelineEntry {
  /** Seconds into the item — the midpoint of this thumb's interval. */
  time: number;
  /** Left edge of the thumb inside the sprite sheet, in sheet pixels. */
  x: number;
  /** Top edge of the thumb inside the sprite sheet, in sheet pixels. */
  y: number;
}

/**
 * The `GET /api/v1/media/{id}/trickplay` envelope, verbatim wire shape
 * (snake_case, like every other rail this client reads). `sprite_url` and
 * `timeline_url` are ALWAYS present and explicitly null when the item has no
 * artefacts yet — a missing sprite is an empty success on that route, not a
 * 404. `trickplay_bif_url` is add-only (present only when the `.bif` is on
 * disk) and is Roku's trick-mode archive, which this surface never loads.
 */
export interface TrickplayRail {
  sprite_url: string | null;
  timeline_url: string | null;
}

/**
 * A measured sprite sheet: the thumb grid the timeline describes, plus the
 * derived pixel geometry needed to crop one tile out of the sheet.
 */
export interface TrickplaySheet {
  entries: TrickplayTimelineEntry[];
  /** Distinct column positions on the sheet. */
  columns: number;
  /** Distinct row positions on the sheet. */
  rows: number;
  /**
   * Distance between neighbouring thumb LEFT edges (one thumb plus the gap
   * the tile filter leaves between cells). Used as the crop window so a
   * preview can never bleed a slice of the next thumb in.
   */
  strideX: number;
  /** Distance between neighbouring thumb TOP edges. */
  strideY: number;
  /**
   * Sheet extent, derived as `last cell edge + one stride`. The tile filter's
   * outer margin is `entries[0].x`/`entries[0].y` and its inter-cell padding is
   * folded into the stride, so this is within a pixel of the real sheet size;
   * the residual is uniform across the sheet and sub-pixel at preview scale.
   */
  sheetWidth: number;
  sheetHeight: number;
}

/**
 * What a scrub surface needs to paint one preview: the absolutized, freshly
 * minted sprite URL and the sheet measured from its timeline. Minted by
 * `src/api/TrickplayManager.ts`; `null` wherever a preview is impossible.
 */
export interface TrickplayPreview {
  /** Absolute URL (signed path joined to the effective root) for <Image>. */
  spriteUrl: string;
  sheet: TrickplaySheet;
}

/** A single tile's crop rectangle in sheet pixels. */
export interface TrickplayTile {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Everything a surface needs to paint one tile at a chosen preview width:
 * the drawn size of the WHOLE sheet at that scale, and the offset that slides
 * the wanted tile into the clipped window.
 */
export interface TrickplayPreviewLayout {
  /** Width of the clipped window (== the requested preview width). */
  windowWidth: number;
  /** Height of the clipped window (one tile row at the preview scale). */
  windowHeight: number;
  /** The whole sheet drawn at the preview scale. */
  imageWidth: number;
  imageHeight: number;
  /** Translate the sheet by these so the wanted tile fills the window. */
  offsetX: number;
  offsetY: number;
}

/** Upper bound on accepted timeline rows — a rail is server input. */
export const TRICKPLAY_MAX_TIMELINE_ENTRIES = 4096;

/** Default preview width in device-independent points for the drag band. */
export const TRICKPLAY_PREVIEW_WIDTH = 168;

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function signedPath(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * Typed parse of the trickplay rail. Returns null for anything that is not the
 * documented envelope — a caller treats null as "this server carries no
 * trickplay for this item" and the scrubber keeps its time-only display.
 */
export function parseTrickplayRail(raw: unknown): TrickplayRail | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  // `sprite_url`/`timeline_url` are always present on the wire; a payload that
  // names neither is not this envelope, so it is rejected rather than read as
  // an empty rail.
  if (!('sprite_url' in record) || !('timeline_url' in record)) {
    return null;
  }
  if (record.sprite_url !== null && signedPath(record.sprite_url) === null) {
    return null;
  }
  if (record.timeline_url !== null && signedPath(record.timeline_url) === null) {
    return null;
  }
  return {
    sprite_url: record.sprite_url === null ? null : signedPath(record.sprite_url),
    timeline_url: record.timeline_url === null ? null : signedPath(record.timeline_url),
  };
}

/**
 * Typed parse of `timeline.json`: keep the rows that carry finite
 * `time`/`x`/`y`, drop everything else, and stop at
 * {@link TRICKPLAY_MAX_TIMELINE_ENTRIES}. The `generation` stamp is a
 * server-side torn-write marker with no client meaning and is not read.
 */
export function parseTrickplayTimeline(raw: unknown): TrickplayTimelineEntry[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const entries: TrickplayTimelineEntry[] = [];
  for (const row of raw) {
    if (entries.length >= TRICKPLAY_MAX_TIMELINE_ENTRIES) {
      break;
    }
    if (row === null || typeof row !== 'object') {
      continue;
    }
    const record = row as Record<string, unknown>;
    const time = finiteNumber(record.time);
    const x = finiteNumber(record.x);
    const y = finiteNumber(record.y);
    if (time === null || x === null || y === null) {
      continue;
    }
    entries.push({ time, x, y });
  }
  return entries;
}

/** Sorted, de-duplicated view of one coordinate across the grid. */
function distinctSorted(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}

/**
 * Measure a sheet from its entries. The grid is read from the DATA (distinct
 * x values are the columns, distinct y values the rows, the first gap between
 * them the stride), never from a hard-coded 6×10 — so a retuned producer still
 * previews correctly and a malformed rail still degrades to null.
 *
 * Returns null when the stride cannot be measured in one axis (a single-column
 * or single-row sheet carries no second edge to measure against); the caller
 * then shows the time-only display rather than guessing a crop box.
 */
export function measureTrickplaySheet(entries: TrickplayTimelineEntry[]): TrickplaySheet | null {
  if (entries.length < 2) {
    return null;
  }
  const xs = distinctSorted(entries.map((e) => e.x));
  const ys = distinctSorted(entries.map((e) => e.y));
  if (xs.length < 2 || ys.length < 2) {
    return null;
  }
  const strideX = xs[1] - xs[0];
  const strideY = ys[1] - ys[0];
  if (!(strideX > 0) || !(strideY > 0)) {
    return null;
  }
  return {
    entries,
    columns: xs.length,
    rows: ys.length,
    strideX,
    strideY,
    sheetWidth: xs[xs.length - 1] + strideX,
    sheetHeight: ys[ys.length - 1] + strideY,
  };
}

/**
 * The thumb whose labelled time is nearest `seconds`. Clamped by construction
 * (an out-of-range scrub picks the first/last thumb, never nothing); null only
 * for an empty sheet. Ties pick the EARLIER thumb, so a position exactly
 * between two labels never flickers forward on a re-render.
 */
export function trickplayTileForTime(
  entries: TrickplayTimelineEntry[],
  seconds: number,
): TrickplayTimelineEntry | null {
  if (entries.length === 0) {
    return null;
  }
  const target = Number.isFinite(seconds) ? seconds : 0;
  let best = entries[0];
  let bestDelta = Math.abs(best.time - target);
  for (let i = 1; i < entries.length; i++) {
    const delta = Math.abs(entries[i].time - target);
    if (delta < bestDelta) {
      best = entries[i];
      bestDelta = delta;
    }
  }
  return best;
}

/** The crop rectangle of one entry inside its sheet, or null for an empty sheet. */
export function trickplayTile(
  sheet: TrickplaySheet | null,
  entry: TrickplayTimelineEntry | null,
): TrickplayTile | null {
  if (sheet === null || entry === null) {
    return null;
  }
  return { x: entry.x, y: entry.y, width: sheet.strideX, height: sheet.strideY };
}

/**
 * The tile for a scrub position, already resolved to a crop rect.
 */
export function trickplayTileForSeconds(
  sheet: TrickplaySheet,
  seconds: number,
): TrickplayTile | null {
  return trickplayTile(sheet, trickplayTileForTime(sheet.entries, seconds));
}

/**
 * Turn a tile into the three numbers a clipped surface needs: the sheet drawn
 * at the preview scale, and the translation that parks the wanted tile inside
 * a {@link TrickplayPreviewLayout.windowWidth} × {@link windowHeight} window.
 *
 * Uniform scale on both axes (the window is one stride tall at the same scale),
 * so the tile keeps its aspect whatever the sheet's padding is.
 */
export function trickplayPreviewLayout(
  sheet: TrickplaySheet | null,
  seconds: number,
  previewWidth: number = TRICKPLAY_PREVIEW_WIDTH,
): TrickplayPreviewLayout | null {
  if (sheet === null || !(previewWidth > 0)) {
    return null;
  }
  const tile = trickplayTileForSeconds(sheet, seconds);
  if (tile === null) {
    return null;
  }
  const scale = previewWidth / sheet.strideX;
  return {
    windowWidth: previewWidth,
    windowHeight: sheet.strideY * scale,
    imageWidth: sheet.sheetWidth * scale,
    imageHeight: sheet.sheetHeight * scale,
    offsetX: -tile.x * scale,
    offsetY: -tile.y * scale,
  };
}

/**
 * URL construction for a minted trickplay path, minus the host: the signature
 * lives in the QUERY, so the cache identity of an artefact is its PATH with
 * the token stripped. Re-minting on the next playback-info/rail call changes
 * `exp`/`sig`/`pid` for the same bytes, and a cache keyed on the full URL
 * would miss every single time.
 */
export function trickplayCacheKey(signedPathOrUrl: string): string {
  const withoutQuery = signedPathOrUrl.split('?')[0];
  return withoutQuery === '' ? signedPathOrUrl : withoutQuery;
}

/**
 * A rail whose BOTH artefact URLs are present — the shape a preview needs.
 */
export type UsableTrickplayRail = TrickplayRail & {
  sprite_url: string;
  timeline_url: string;
};

/**
 * Is this rail pair usable for a preview at all? Both halves must be present:
 * a sprite without a timeline cannot be cropped, and a timeline without a
 * sprite has nothing to crop. A type predicate so a caller that passes the test
 * can read the URLs without a cast.
 */
export function trickplayRailIsUsable(
  rail: TrickplayRail | null,
): rail is UsableTrickplayRail {
  return rail !== null && rail.sprite_url !== null && rail.timeline_url !== null;
}
