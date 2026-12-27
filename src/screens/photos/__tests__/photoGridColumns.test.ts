/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/photos/__tests__/photoGridColumns.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate (conduit law). The seam-import and single-definition legs
// forbid a fork back to a local constant - a re-forked screen still renders
// correctly on a phone, so only the source can convict it. The column math
// itself is pinned behaviorally in dimensionsPolicy.test.ts (pure seam).
//
// S-ui-42 (phlix-mobile-ui-071): the Photos album grid (was GRID_COLUMNS=2)
// and the album thumb grid (was GRID_COLUMNS=3) froze their column count, so
// tablets showed half-empty rows while SearchScreen already scaled through the
// pure `searchGridColumns` seam. The cure IMPORTS the seam — these pins are
// the conduit law: ripping the binding out (a new local constant, or a literal
// numColumns) reddens CI, per the SearchScreen pin in
// src/__tests__/utils/dimensionsPolicy.test.ts.

import * as fs from 'fs';
import * as path from 'path';

const SCREENS = path.resolve(__dirname, '../../');

const sourceOf = (file: string): string =>
  fs.readFileSync(path.join(SCREENS, file), 'utf8');

describe.each(['PhotosScreen.tsx', 'PhotoAlbumScreen.tsx'])(
  '%s: photo grid columns ride the shared seam',
  (file) => {
    const source = sourceOf(file);

    it('imports searchGridColumns from the single shared seam (no fork)', () => {
      // The seam lives in the search family; photo screens must not copy the
      // ladder locally nor park a second definition anywhere.
      expect(source).toMatch(
        /import \{ searchGridColumns \} from '\.\/search\/searchScreenHelpers';/
      );
      expect(source).not.toMatch(/searchGridColumns\s*=/);
      expect(source).not.toMatch(/const GRID_COLUMNS\b/);
    });

    it('derives the column count from the live window width', () => {
      // One seam call feeds both numColumns and the cell-geometry math, so a
      // rotation/fold re-lays out the grid from the same number.
      expect(source).toMatch(
        /const columns = searchGridColumns\(width\);/
      );
      expect(source).toMatch(/numColumns=\{columns\}/);
      expect(source).not.toMatch(/numColumns=\{\d+\}/);
    });

    it('sizes cells from the same width the count came from', () => {
      // The cell math must divide by `columns`, never a frozen literal.
      expect(source).toMatch(/\(width - GRID_GAP \* \(columns [+-] 1\)\) \/ columns/);
    });
  }
);

describe('the seam itself stays the single source of the column law', () => {
  const seam = sourceOf('search/searchScreenHelpers.ts');

  it('remains defined exactly once in the screens tree', () => {
    expect(seam.match(/export const searchGridColumns = /g)).toHaveLength(1);
  });

  it('both photo screens import it from this module (not a re-export shim)', () => {
    for (const file of ['PhotosScreen.tsx', 'PhotoAlbumScreen.tsx']) {
      expect(sourceOf(file)).toMatch(
        new RegExp(
          String.raw`import \{ searchGridColumns \} from '\./search/searchScreenHelpers'`
        )
      );
    }
  });
});
