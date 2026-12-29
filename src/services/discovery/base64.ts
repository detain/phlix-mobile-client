/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/discovery/base64.ts
//
// S-monce-027: tiny dependency-free base64 + UTF-8 codecs for the LAN
// discovery bridge. The native capture layer hands raw UDP datagrams back as
// base64 strings (mDNS payloads are binary and cannot ride a JS string
// safely), so both directions need a codec here rather than a Buffer — RN's
// Buffer polyfill is not guaranteed in every runtime, and this estate already
// hand-rolls its binary helpers (src/syncplay/sha256.ts is the precedent).

const B64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/* eslint-disable no-bitwise -- a base64/UTF-8 codec IS accumulator shift and
 * mask arithmetic; every use here is uint byte math, never defensive coding
 * against object types (src/syncplay/sha256.ts carries the same file law). */

/** Standard-alphabet base64 (with padding) of `bytes`. */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : -1;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : -1;
    const n =
      (b0 << 16) | ((b1 < 0 ? 0 : b1) << 8) | (b2 < 0 ? 0 : b2);
    out += B64_ALPHABET[(n >> 18) & 63];
    out += B64_ALPHABET[(n >> 12) & 63];
    out += b1 < 0 ? '=' : B64_ALPHABET[(n >> 6) & 63];
    out += b2 < 0 ? '=' : B64_ALPHABET[n & 63];
  }
  return out;
}

/** Decode standard-alphabet base64 (padding optional) to bytes; '' on garbage. */
export function base64ToBytes(text: string): Uint8Array {
  const clean = text.replace(/[=]+$/, '').replace(/\s+/g, '');
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let acc = 0;
  let bits = 0;
  let at = 0;
  for (let i = 0; i < clean.length; i++) {
    const v = B64_ALPHABET.indexOf(clean[i]);
    if (v < 0) {
      return new Uint8Array(0);
    }
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[at++] = (acc >> bits) & 0xff;
    }
  }
  return bytes.subarray(0, at);
}

/**
 * Decode bytes as UTF-8, replacing malformed sequences (the WHATWG "replacement
 * bytes" behaviour, U+FFFD per invalid sequence) — never throws. SSDP headers
 * are ASCII by spec; the lenient path only matters for hostile datagrams.
 *
 * The error accounting matches `new TextDecoder('utf-8', { fatal: false })`
 * byte-for-byte (pinned against it in the suite), because a decoder that
 * consumes one byte of a truncated sequence and then re-flags its own
 * continuation bytes emits a replacement character per orphaned byte — a
 * different string than the platform's, and the difference is exactly where a
 * hostile advertisement would hide.
 */
export function bytesToUtf8(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
      continue;
    }
    let need: number;
    let cp: number;
    if ((b0 & 0xe0) === 0xc0) {
      need = 1;
      cp = b0 & 0x1f;
    } else if ((b0 & 0xf0) === 0xe0) {
      need = 2;
      cp = b0 & 0x0f;
    } else if ((b0 & 0xf8) === 0xf0) {
      need = 3;
      cp = b0 & 0x07;
    } else {
      // A stray continuation byte or an invalid lead (0xF8-0xFF): one U+FFFD,
      // consume exactly one byte.
      out += '\uFFFD';
      i += 1;
      continue;
    }

    // Walk the continuation bytes that are actually present and legal, so a
    // truncated tail costs ONE replacement for the whole partial sequence.
    let consumed = 0;
    let bad: number | null = null;
    for (let k = 1; k <= need; k++) {
      const at = i + k;
      if (at >= bytes.length) {
        break; // end of buffer with the sequence incomplete
      }
      const bk = bytes[at];
      if ((bk & 0xc0) !== 0x80) {
        bad = k; // an invalid byte mid-sequence
        break;
      }
      cp = (cp << 6) | (bk & 0x3f);
      consumed = k;
    }

    if (bad !== null) {
      // The invalid byte is NOT consumed — it gets its own U+FFFD on the next
      // pass (or decodes as a lead), matching the platform decoder.
      out += '\uFFFD';
      i += bad;
      continue;
    }
    if (consumed < need) {
      out += '\uFFFD';
      i += 1 + consumed;
      continue;
    }
    // Over-long, surrogate, and beyond-U+10FFFF encodings are rejected whole.
    const minFor = need === 1 ? 0x80 : need === 2 ? 0x800 : 0x10000;
    if (cp > 0x10ffff || cp < minFor || (cp >= 0xd800 && cp <= 0xdfff)) {
      out += '\uFFFD';
      i += 1 + need;
      continue;
    }
    if (cp < 0x10000) {
      out += String.fromCharCode(cp);
    } else {
      const v = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff));
    }
    i += 1 + need;
  }
  return out;
}

/** UTF-8-encode a JS string. */
export function utf8ToBytes(text: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let cp = text.codePointAt(i) as number;
    if (cp > 0xffff) {
      i += 1;
    }
    if (cp < 0x80) {
      out.push(cp);
    } else if (cp < 0x800) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    }
  }
  return new Uint8Array(out);
}
