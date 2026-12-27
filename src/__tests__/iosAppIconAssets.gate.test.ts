/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/iosAppIconAssets.gate.test.ts
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Config/manifest/version equivalence pin against a data file
// that IS the source of truth; no runtime render expresses the equality.
// Not a behavior proxy.

/**
 * fs-gate precedent: iosInfoPlist.gate.test.ts / androidPermissions.gate.test.ts.
 * Review phlix-mobile-once-005 (High): AppIcon.appiconset/Contents.json
 * declared nine icon slots while the directory carried ZERO PNG files. An
 * asset catalog of empty slots archives silently with no icon (the shipped
 * app gets the default blank placeholder), and nothing in CI or in jest ever
 * noticed. This gate makes that class of defect loudly impossible:
 *
 *   1. the slot roster itself is pinned — the nine declarations the catalog
 *      must carry (8 iPhone sizes x @2x/@3x + the 1024 ios-marketing slot);
 *      silently dropping a slot would otherwise drop its icon off the shelf;
 *   2. every declared slot must carry a non-empty "filename";
 *   3. each filename must resolve to a real file in the appiconset dir;
 *   4. each file must be git-tracked (`git ls-files`) — an icon that exists
 *      only in one working tree ships broken to every fresh clone and to CI,
 *      which is exactly the once-005 failure seen from the clone side;
 *   5. each file must parse as a real PNG: 8-byte signature, IHDR chunk,
 *      bit depth 8, color type 2/6, and IHDR width/height equal to the
 *      slot's declared size multiplied by its scale (a 40-byte stub named
 *      .png fails here, not at archive time);
 *   6. the ios-marketing slot must be alpha-free (color type 2): the App
 *      Store rejects transparent marketing images and Xcode fails the
 *      archive on exactly that.
 *
 * Lens note: unlike S-mobile-once-40's committed-bytes gate, this one reads
 * the WORKING TREE plus the git index on purpose — xcodebuild consumes the
 * catalog as files on disk, so file-level truth is what ships; the index
 * check pins the clone-level truth the finding was about.
 *
 * Provenance: every PNG is deterministic provisional art rendered from one
 * source design by scripts/generate-ios-app-icons.mjs. Actual archive icon
 * rendering (xcodebuild on a Mac) stays the owner-gated store lane.
 */
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const ROOT = path.resolve(__dirname, '../..');
const CATALOG_DIR = path.join(
  ROOT,
  'ios',
  'PhlixMobile',
  'Images.xcassets',
  'AppIcon.appiconset'
);

/** PNG spec magic number (RFC-style eight fixed bytes). */
const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

interface CatalogImage {
  idiom?: string;
  scale?: string;
  size?: string;
  filename?: string;
}

interface Catalog {
  images?: CatalogImage[];
}

/** Canonical slot roster the catalog must declare (slotKey set). */
const slotKey = (img: CatalogImage): string =>
  `${img.idiom}|${img.size}|${img.scale}`;

const EXPECTED_SLOTS = [
  'iphone|20x20|2x',
  'iphone|20x20|3x',
  'iphone|29x29|2x',
  'iphone|29x29|3x',
  'iphone|40x40|2x',
  'iphone|40x40|3x',
  'iphone|60x60|2x',
  'iphone|60x60|3x',
  'ios-marketing|1024x1024|1x',
].sort();

const catalog: Catalog = JSON.parse(
  fs.readFileSync(path.join(CATALOG_DIR, 'Contents.json'), 'utf8')
);
const images: CatalogImage[] = catalog.images ?? [];

/** Tracked paths under the appiconset dir, per the git index. */
const trackedFiles = new Set(
  execFileSync(
    'git',
    [
      'ls-files',
      '--',
      'ios/PhlixMobile/Images.xcassets/AppIcon.appiconset',
    ],
    { cwd: ROOT, encoding: 'utf8' }
  )
    .split('\n')
    .filter(Boolean)
    .map((rel) => path.basename(rel))
);

describe('iOS AppIcon catalog asset completeness (phlix-mobile-once-005)', () => {
  it('declares exactly the canonical nine icon slots', () => {
    const actual = images.map(slotKey).sort();
    expect(actual).toEqual(EXPECTED_SLOTS);
  });

  it('every declared slot carries a non-empty filename', () => {
    const offenders = images
      .filter((img) => typeof img.filename !== 'string' || img.filename === '')
      .map(slotKey);
    expect(offenders).toEqual([]);
  });

  it('every filename resolves to a real file and to a git-tracked file', () => {
    const missing = new Map<string, string[]>();
    for (const key of ['on-disk', 'git-tracked']) {
      missing.set(key, []);
    }
    for (const img of images) {
      const name = img.filename as string;
      if (!fs.existsSync(path.join(CATALOG_DIR, name))) {
        missing.get('on-disk')!.push(`${slotKey(img)} -> ${name}`);
      }
      if (!trackedFiles.has(name)) {
        missing.get('git-tracked')!.push(`${slotKey(img)} -> ${name}`);
      }
    }
    expect(missing.get('on-disk')).toEqual([]);
    expect(missing.get('git-tracked')).toEqual([]);
  });

  it('every icon is a real PNG whose IHDR matches size x scale', () => {
    const offenders: string[] = [];
    for (const img of images) {
      const name = img.filename as string;
      const file = path.join(CATALOG_DIR, name);
      if (!fs.existsSync(file)) {
        offenders.push(`${name}: file absent (covered by resolution pin)`);
        continue;
      }
      const head = Buffer.alloc(29);
      const fd = fs.openSync(file, 'r');
      try {
        fs.readSync(fd, head, 0, 29, 0);
      } finally {
        fs.closeSync(fd);
      }
      if (!head.subarray(0, 8).equals(PNG_SIGNATURE)) {
        offenders.push(`${name}: not a PNG (bad signature)`);
        continue;
      }
      if (head.toString('ascii', 12, 16) !== 'IHDR') {
        offenders.push(`${name}: first chunk is not IHDR`);
        continue;
      }
      const [wRaw, hRaw] = (img.size as string).split('x').map(Number);
      const scale = Number((img.scale as string).replace('x', ''));
      const width = head.readUInt32BE(16);
      const height = head.readUInt32BE(20);
      const bitDepth = head[24];
      const colorType = head[25];
      if (width !== wRaw * scale || height !== hRaw * scale) {
        offenders.push(
          `${name}: IHDR ${width}x${height} != ${wRaw * scale}x${hRaw * scale}`
        );
      }
      if (bitDepth !== 8 || ![0, 2, 6].includes(colorType)) {
        offenders.push(`${name}: bitDepth=${bitDepth} colorType=${colorType}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the ios-marketing icon is alpha-free (App Store rule)', () => {
    const marketing = images.find((img) => img.idiom === 'ios-marketing');
    expect(marketing).toBeDefined();
    const name = (marketing as CatalogImage).filename as string;
    const head = Buffer.alloc(26);
    const fd = fs.openSync(path.join(CATALOG_DIR, name), 'r');
    try {
      fs.readSync(fd, head, 0, 26, 0);
    } finally {
      fs.closeSync(fd);
    }
    // Color type 2 = truecolor RGB with no alpha channel.
    expect(head[25]).toBe(2);
  });
});
