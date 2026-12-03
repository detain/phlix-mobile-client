/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/fixtures/screens.ts
//
// S-ui-44 (phlix-mobile-ui-068): typed fixture factories for the in-group
// screens. Screen tests previously built loose `{ id, title }` / blob
// literals drifting from the wire interfaces (e.g. `title` is not a field
// on the real MediaItem). These factories return the REAL domain types, so
// any rename on the interface reddens tsc at the factory instead of
// silently keeping a stale test shape.

import type { PaginatedResponse } from '../../api/LibraryManager';
import type { Library, MediaItem } from '../../types/media';
import type { LetterIndex, MediaFilters } from '../../types/search';
import type { Photo } from '../../types/photo';

/**
 * Wire-name anchor for the PhotoViewer full-resolution source law: the
 * source-gate test greps the pager for `item.<this>`, so a rename of
 * `Photo.full_url` reddens tsc HERE (and the gate itself on any screen
 * that stopped honoring the field).
 */
export const PHOTO_FULL_URL_FIELD: keyof Photo = 'full_url';

/**
 * A browse-media page as the pager screens actually consume it. The full
 * `PaginatedResponse` makes `limit`/`offset` required; deferred mocks in
 * tests resolve partial pages (only `items` is load-bearing), so the
 * optional envelope fields are widened here — the ONE sanctioned form.
 */
export type MediaPageResult = Pick<PaginatedResponse<MediaItem>, 'items'> &
  Partial<PaginatedResponse<MediaItem>>;

/** A MediaItem with stable placeholder identity; override anything. */
export const makeMediaItem = (overrides?: Partial<MediaItem>): MediaItem => ({
  id: 'm1',
  name: 'Item',
  type: 'movie',
  ...overrides,
});

/**
 * A run of `n` media items indexed from `from` (ids `m{index}`), typed to
 * the real MediaItem — the pager tests' page-fill generator.
 */
export const makeMediaPage = (from: number, n = 1): MediaItem[] =>
  Array.from({ length: n }, (_, i) =>
    makeMediaItem({ id: `m${from + i}`, name: `T${from + i}` })
  );

/** A Library defaulting to the Movies/movie library the pager tests mount with. */
export const makeLibrary = (overrides?: Partial<Library>): Library => ({
  id: 'L1',
  name: 'Movies',
  type: 'movie',
  ...overrides,
});

/**
 * A letter index over the given letters, one per `count` and cumulative
 * `offset` — the envelope shape `/media/letter-index` unwraps to.
 */
export const makeLetterIndex = (letters: string[]): LetterIndex => ({
  letters: letters.map((letter, offset) => ({ letter, offset, count: 1 })),
  total: letters.length,
});

/** Empty advanced-filter state ("no filters" per hasActiveFilters). */
export const makeFilters = (overrides?: MediaFilters): MediaFilters => ({
  ...overrides,
});
