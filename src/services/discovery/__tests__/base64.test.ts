/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/discovery/__tests__/base64.test.ts
//
// S-monce-027: the codec the whole native capture seam rides on. Round-trip
// against Node's Buffer (the reference implementation the native arms'
// base64 encoders match), plus the UTF-8 edge cases hostile/foreign
// advertisements actually produce.

/* eslint-disable no-bitwise -- the fuzz seeds wrap bytes with & 0xff; same
 * uint law as the module under test. */

import { bytesToBase64, base64ToBytes, bytesToUtf8, utf8ToBytes } from '../base64';

describe('base64 codec (S-monce-027)', () => {
  const vectors: [string, string][] = [
    ['', ''],
    ['a', 'YQ=='],
    ['ab', 'YWI='],
    ['abc', 'YWJj'],
    ['abcd', 'YWJjZA=='],
    ['\x00\x01\x02', 'AAEC'],
  ];

  it.each(vectors)('encodes %j to %j', (text, expected) => {
    expect(bytesToBase64(utf8ToBytes(text))).toBe(expected);
  });

  it('decodes standard-alphabet base64 byte-exactly (fuzz vs Buffer)', () => {
    for (let seed = 0; seed < 200; seed++) {
      const len = seed % 33;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = (seed * 131 + i * 17) & 0xff;
      }
      const b64 = bytesToBase64(bytes);
      expect(b64).toBe(Buffer.from(bytes).toString('base64'));
      const back = base64ToBytes(b64);
      expect(Array.from(back)).toEqual(Array.from(bytes));
    }
  });

  it('rejects garbage instead of throwing', () => {
    expect(base64ToBytes('!!!!').length).toBe(0);
  });
});

describe('utf8 codec (S-monce-027)', () => {
  it('round-trips multibyte text', () => {
    const text = 'Phlix — Living 📺 room Ærlig';
    expect(bytesToUtf8(utf8ToBytes(text))).toBe(text);
  });

  it('replaces malformed sequences without throwing', () => {
    // A lone continuation byte, a truncated 3-byte sequence, and a surrogate.
    expect(bytesToUtf8(new Uint8Array([0x80]))).toBe('\uFFFD');
    expect(bytesToUtf8(new Uint8Array([0xe4, 0xb8]))).toBe('\uFFFD');
    expect(bytesToUtf8(new Uint8Array([0xed, 0xa0, 0x80]))).toBe('\uFFFD');
    // A truncated tail at end of buffer.
    expect(bytesToUtf8(new Uint8Array([0x41, 0xf0, 0x9f, 0x93]))).toBe('A\uFFFD');
  });

  it('matches TextDecoder on the multibyte corpus', () => {
    const td = new TextDecoder('utf-8', { fatal: false });
    for (const text of ['ü', '日本語', '📺', 'a\x00b']) {
      const bytes = utf8ToBytes(text);
      expect(bytesToUtf8(bytes)).toBe(td.decode(bytes));
    }
  });
});
