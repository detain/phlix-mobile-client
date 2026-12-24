#!/usr/bin/env node
/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// scripts/generate-ios-app-icons.mjs
/**
 * Deterministic provisional AppIcon renderer (phlix-mobile-once-005).
 *
 * Reads ios/PhlixMobile/Images.xcassets/AppIcon.appiconset/Contents.json and
 * renders EVERY declared slot from ONE source design: a diagonal violet ->
 * deep-indigo gradient carrying a white play triangle, supersample-
 * anti-aliased, fully opaque (PNG color type 2, so the ios-marketing slot
 * satisfies the App Store no-alpha rule by construction). Every pixel comes
 * from integer and multiply/add/subtract/divide math only — no Math.pow, no
 * host image tool — so reruns
 * on one machine reproduce the committed bytes exactly (verified: two probe
 * runs hash-identical; PNG bytes carry no timestamps; IDAT stability holds
 * per Node zlib build).
 *
 * This is deliberately BRAND-NEUTRAL PROVISIONAL art: it closes the
 * "catalog shipped empty" defect class and gives archives a real icon.
 * Final store artwork + real archive rendering (xcodebuild on a Mac) stay
 * the owner-gated store lane; regenerate through this one script when the
 * final design lands so the sizes stay consistent by construction.
 *
 * Usage:
 *   npm run generate:ios-icons                         # documented entry point (package.json script)
 *   node scripts/generate-ios-app-icons.mjs            # render into the catalog + add filenames to Contents.json
 *   node scripts/generate-ios-app-icons.mjs --out DIR  # render PNGs into DIR only (determinism probe; touches nothing)
 */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG = path.join(
  ROOT,
  'ios',
  'PhlixMobile',
  'Images.xcassets',
  'AppIcon.appiconset'
);

const argv = process.argv.slice(2);
const outFlag = argv.indexOf('--out');
if (outFlag !== -1 && argv[outFlag + 1] === undefined) {
  console.error('--out requires a directory argument');
  process.exit(2);
}
const OUT_DIR = outFlag !== -1 ? path.resolve(argv[outFlag + 1]) : CATALOG;

/** Source-design constants (unit space 0..1, y downward). */
const COLOR_TOP_LEFT = [0x6d, 0x28, 0xd9]; // violet
const COLOR_BOTTOM_RIGHT = [0x1e, 0x1b, 0x4b]; // deep indigo
const TRIANGLE = [
  [0.36, 0.24],
  [0.78, 0.5],
  [0.36, 0.76],
]; // white play mark, centroid at (0.5, 0.5); y-down counter-clockwise
// winding so the signed-edge tests stay positive INSIDE.
const SUPERSAMPLE = 4; // per axis
const VIGNETTE = 8; // percent darkening toward the corners

const filenameFor = (img) => {
  if (
    typeof img.size !== 'string' ||
    typeof img.scale !== 'string' ||
    typeof img.idiom !== 'string'
  ) {
    throw new Error(`slot missing size/scale/idiom: ${JSON.stringify(img)}`);
  }
  return `AppIcon-${img.size}@${img.scale}.png`;
};

/* ---------------------------------------------------------------- PNG core */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

const crc32 = (buf) => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};

/** Encode an RGB (no alpha) raster as a PNG buffer. */
const encodePng = (size, rgb) => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: truecolor, no alpha
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // adaptive filtering (we emit filter 0 rows)
  ihdr[12] = 0; // no interlace
  const stride = size * 3;
  const raw = Buffer.alloc(size * (stride + 1));
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

/* ------------------------------------------------------------ source design */

/** Signed edge test: >0 when p is on the inner side of a->b. */
const edge = (ax, ay, bx, by, px, py) => (bx - ax) * (py - ay) - (by - ay) * (px - ax);

const insideTriangle = (u, v) => {
  const [a, b, c] = TRIANGLE;
  return (
    edge(a[0], a[1], b[0], b[1], u, v) >= 0 &&
    edge(b[0], b[1], c[0], c[1], u, v) >= 0 &&
    edge(c[0], c[1], a[0], a[1], u, v) >= 0
  );
};

const renderIcon = (size) => {
  const rgb = Buffer.alloc(size * size * 3);
  const [r1, g1, b1] = COLOR_TOP_LEFT;
  const [r2, g2, b2] = COLOR_BOTTOM_RIGHT;
  const twoN = 2 * size;
  const sub = SUPERSAMPLE;
  const weight = 1 / (sub * sub);
  let o = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      // Diagonal gradient t in (0,1) from top-left to bottom-right.
      const t = (x + y + 1) / twoN;
      // Mild corner vignette; only + - * / and integer steps -> bit-stable.
      const du = x + 0.5 - size / 2;
      const dv = y + 0.5 - size / 2;
      const dNorm = (du * du + dv * dv) / ((size / 2) * (size / 2)); // 0..~2
      const shade = 100 - Math.round((VIGNETTE * dNorm) / 2);
      const bgR = Math.round((r1 + (r2 - r1) * t) * shade / 100);
      const bgG = Math.round((g1 + (g2 - g1) * t) * shade / 100);
      const bgB = Math.round((b1 + (b2 - b1) * t) * shade / 100);
      // Supersampled coverage of the play triangle.
      let hits = 0;
      for (let sy = 0; sy < sub; sy += 1) {
        const v = (y + (sy + 0.5) / sub) / size;
        for (let sx = 0; sx < sub; sx += 1) {
          const u = (x + (sx + 0.5) / sub) / size;
          if (insideTriangle(u, v)) {
            hits += 1;
          }
        }
      }
      const cov = hits * weight;
      rgb[o] = Math.round(bgR + (255 - bgR) * cov);
      rgb[o + 1] = Math.round(bgG + (255 - bgG) * cov);
      rgb[o + 2] = Math.round(bgB + (255 - bgB) * cov);
      o += 3;
    }
  }
  return encodePng(size, rgb);
};

/* ----------------------------------------------------------------- driver */

fs.mkdirSync(OUT_DIR, { recursive: true });
const contentsPath = path.join(CATALOG, 'Contents.json');
const catalog = JSON.parse(fs.readFileSync(contentsPath, 'utf8'));
if (!Array.isArray(catalog.images) || catalog.images.length === 0) {
  throw new Error('Contents.json has no images array');
}

let rendered = 0;
for (const img of catalog.images) {
  const [wRaw, hRaw] = String(img.size).split('x').map(Number);
  const scale = Number(String(img.scale).replace('x', ''));
  if (!Number.isInteger(wRaw) || wRaw !== hRaw || !Number.isInteger(scale)) {
    throw new Error(`unparsable slot: ${JSON.stringify(img)}`);
  }
  const px = wRaw * scale;
  const name = filenameFor(img);
  fs.writeFileSync(path.join(OUT_DIR, name), renderIcon(px));
  img.filename = name;
  rendered += 1;
  console.log(`rendered ${name} (${px}x${px})`);
}

if (OUT_DIR === CATALOG) {
  // Catalog mode: add the filenames (declaration order preserved, keys in
  // filename/idiom/scale/size order) and re-emit in Xcode's 2-space style.
  const normalized = {
    images: catalog.images.map((img) => ({
      filename: img.filename,
      idiom: img.idiom,
      scale: img.scale,
      size: img.size,
    })),
    info: catalog.info,
  };
  fs.writeFileSync(
    contentsPath,
    `${JSON.stringify(normalized, null, 2)}\n`
  );
  console.log(`Contents.json now carries ${rendered} filenames`);
} else {
  console.log(`probe mode: ${rendered} PNGs written to ${OUT_DIR} (catalog untouched)`);
}
