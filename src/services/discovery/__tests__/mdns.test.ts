/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/discovery/__tests__/mdns.test.ts
//
// S-monce-027: the mDNS parser over SYNTHESIZED RFC 6762 response packets.
// The fixtures are built to the exact shape the server announces on master
// (DiscoveryManager.php:143-147: instance `Phlix._phlix._tcp.local.`, type
// `_phlix._tcp.local.`, TXT pairs `serverId=…` + `friendlyName=…`; the
// responder — avahi or the iOS/Android NWConnection equivalent — carries the
// SRV + address glue beside them). No live multicast runs on this box; the
// on-device leg is DV-004.

/* eslint-disable no-bitwise -- the test-side DNS builder packs 16-bit fields
 * with shift/mask and the fuzz seeds wrap bytes with & 0xff; same uint law as
 * the module under test. */

import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { transformFileSync } from '@babel/core';

import {
  buildPhlixPtrQuery,
  parseMdnsPacket,
  PHLIX_MDNS_SERVICE_TYPE,
} from '../mdns';

// --- tiny DNS message builder (test-side only) -----------------------------

function encName(name: string): number[] {
  const out: number[] = [];
  for (const label of name.replace(/\.$/, '').split('.')) {
    out.push(label.length);
    for (let i = 0; i < label.length; i++) {
      out.push(label.charCodeAt(i));
    }
  }
  out.push(0);
  return out;
}

function u16(n: number): number[] {
  return [(n >> 8) & 0xff, n & 0xff];
}

function txtRdata(pairs: Record<string, string>): number[] {
  const out: number[] = [];
  for (const [k, v] of Object.entries(pairs)) {
    const s = `${k}=${v}`;
    out.push(s.length);
    for (let i = 0; i < s.length; i++) {
      out.push(s.charCodeAt(i));
    }
  }
  return out;
}

interface RR {
  name: string;
  type: number;
  rdata: number[];
}

function buildResponse(answers: RR[], questions: { name: string; type: number }[] = []): Uint8Array {
  const body: number[] = [];
  for (const q of questions) {
    body.push(...encName(q.name), ...u16(q.type), ...u16(1));
  }
  for (const a of answers) {
    body.push(
      ...encName(a.name),
      ...u16(a.type),
      ...u16(1), // class IN
      0, 0, 0, 120, // ttl
      ...u16(a.rdata.length),
      ...a.rdata
    );
  }
  const head = [
    ...u16(0), // id
    0x80 | 0x00, 0x00, // flags: response, no error
    ...u16(questions.length),
    ...u16(answers.length),
    ...u16(0),
    ...u16(0),
  ];
  return new Uint8Array([...head, ...body]);
}

const PTR = 12;
const TXT = 16;
const SRV = 33;
const A = 1;

const INSTANCE = 'Phlix._phlix._tcp.local.';
const TARGET = 'phlix-server.local.';

function srvRdata(port: number, target: string): number[] {
  return [...u16(0), ...u16(0), ...u16(port), ...encName(target)];
}

function aRdata(ip: string): number[] {
  return ip.split('.').map((n) => Number(n));
}

// --- the decompression-bomb guard, pinned against regression ---------------
//
// `readName` refuses a compression pointer that is not strictly BEHIND itself
// (a forward/self pointer) and caps the jump budget. Both checks are
// load-bearing: a hand-built packet of two mutually-pointing IN-BOUNDS
// compression pointers HANGS the parser if BOTH guards are deleted, and no
// in-process assertion can see a synchronous infinite loop (Jest's
// testTimeout cannot interrupt it). So the cyclic case runs the REAL parser in
// a child process under a hard kill, exactly as the round-1 verdict required.
// The child loads a CommonJS build of the current mdns.ts (compiled here with
// the same @babel transform Jest uses, so it is the shipped code, not a copy) —
// neuter the guard in mdns.ts and this leg reddens.

const DISCOVERY_DIR = path.resolve(__dirname, '..');
const BABEL_TS = require.resolve('@babel/plugin-transform-typescript');
const BABEL_CJS = require.resolve('@babel/plugin-transform-modules-commonjs');

/** Compile the current mdns.ts + base64.ts to CJS in a temp dir; return the
 *  mdns.js path. base64.ts is the one runtime import mdns.ts keeps (its
 *  `import type` of ./types is erased by the TS transform). */
function compileRealMdnsToCjs(outDir: string): string {
  for (const file of ['mdns.ts', 'base64.ts']) {
    const result = transformFileSync(path.join(DISCOVERY_DIR, file), {
      babelrc: false,
      configFile: false,
      plugins: [BABEL_TS, BABEL_CJS],
    });
    if (result === null || result.code === null || result.code === undefined) {
      throw new Error(`babel could not compile ${file} for the bomb-guard child`);
    }
    fs.writeFileSync(path.join(outDir, file.replace(/\.ts$/, '.js')), result.code);
  }
  return path.join(outDir, 'mdns.js');
}

/** Two mutually-pointing, IN-BOUNDS compression pointers: offset 12 → 14
 *  (forward: refused by the `ptr >= at` guard), offset 14 → 12 (backward:
 *  refused only by the jump cap). With either guard intact the decode returns
 *  [] at once; with BOTH deleted the parser spins forever. */
function cyclicInBoundsPacket(): number[] {
  const head = [...u16(0), 0x80, 0x00, ...u16(0), ...u16(1), ...u16(0), ...u16(0)];
  // A pointer pair (2 RR worth of name bytes) then a well-formed SRV RDATA so
  // the ONLY reason nothing is emitted is the guard, not a truncation.
  const name = [0xc0, 0x0e, 0xc0, 0x0c];
  const srv = [
    ...u16(SRV),
    ...u16(1),
    0, 0, 0, 120,
    ...u16(8),
    ...u16(0),
    ...u16(0),
    ...u16(8096),
    0, // target: root label — terminates if the name were ever accepted
  ];
  return [...head, ...name, ...srv];
}

// --- the Phlix announcement ------------------------------------------------

describe('parseMdnsPacket — the Phlix announcement', () => {
  it('resolves SRV + A glue + TXT friendlyName into one candidate', () => {
    const packet = buildResponse([
      { name: PHLIX_MDNS_SERVICE_TYPE, type: PTR, rdata: encName(INSTANCE) },
      { name: INSTANCE, type: SRV, rdata: srvRdata(8096, TARGET) },
      { name: INSTANCE, type: TXT, rdata: txtRdata({ serverId: 'uuid:PHLIXSERVER', friendlyName: 'Studio Phlix' }) },
      { name: TARGET, type: A, rdata: aRdata('192.168.1.10') },
    ]);
    const out = parseMdnsPacket(packet);
    expect(out).toHaveLength(1);
    expect(out[0].baseUrl).toBe('http://192.168.1.10:8096');
    expect(out[0].host).toBe('192.168.1.10');
    expect(out[0].port).toBe(8096);
    expect(out[0].friendlyName).toBe('Studio Phlix');
    expect(out[0].usn).toBe('uuid:PHLIXSERVER');
    expect(out[0].source).toBe('mdns');
  });

  it('decodes a non-ASCII friendlyName as UTF-8, not latin1 mojibake', () => {
    // The round-1 defect: TXT/names went through a `String.fromCharCode`-per-
    // byte (latin1) fold, so the server advertising `friendlyName=Studio Café`
    // rendered "Studio CafÃ©" in the row label. `bytesToUtf8` now decodes it
    // correctly; this fixture pins it — the OLD fold yields "Studio CafÃ©".
    const item = 'friendlyName=Studio Café';
    const itemBytes = Array.from(new TextEncoder().encode(item));
    const rdata = [itemBytes.length, ...itemBytes];
    const packet = buildResponse([
      { name: INSTANCE, type: SRV, rdata: srvRdata(8096, TARGET) },
      { name: INSTANCE, type: TXT, rdata },
      { name: TARGET, type: A, rdata: aRdata('192.168.1.10') },
    ]);
    const out = parseMdnsPacket(packet);
    expect(out).toHaveLength(1);
    expect(out[0].friendlyName).toBe('Studio Café');
  });

  it('a PTR alone (no SRV/address yet) yields nothing dialable', () => {
    const packet = buildResponse([
      { name: PHLIX_MDNS_SERVICE_TYPE, type: PTR, rdata: encName(INSTANCE) },
    ]);
    expect(parseMdnsPacket(packet)).toEqual([]);
  });

  it('an SRV with no address glue yields nothing (cannot fill a field)', () => {
    const packet = buildResponse([
      { name: INSTANCE, type: SRV, rdata: srvRdata(8096, TARGET) },
    ]);
    expect(parseMdnsPacket(packet)).toEqual([]);
  });

  it('ignores a NON-phlix service (a printer’s _ipps._tcp announcement)', () => {
    const packet = buildResponse([
      { name: 'Printer._ipps._tcp.local.', type: SRV, rdata: srvRdata(631, 'printer.local.') },
      { name: 'printer.local.', type: A, rdata: aRdata('192.168.1.50') },
    ]);
    expect(parseMdnsPacket(packet)).toEqual([]);
  });

  it('parses a response that also carries a question (our PTR reply)', () => {
    const packet = buildResponse(
      [
        { name: INSTANCE, type: SRV, rdata: srvRdata(8096, TARGET) },
        { name: TARGET, type: A, rdata: aRdata('192.168.1.10') },
      ],
      [{ name: PHLIX_MDNS_SERVICE_TYPE, type: PTR }]
    );
    expect(parseMdnsPacket(packet)[0]?.baseUrl).toBe('http://192.168.1.10:8096');
  });
});

describe('parseMdnsPacket — malformed input fails closed', () => {
  it('returns [] (never throws) on truncated and junk packets', () => {
    const good = buildResponse([
      { name: INSTANCE, type: SRV, rdata: srvRdata(8096, TARGET) },
      { name: TARGET, type: A, rdata: aRdata('192.168.1.10') },
    ]);
    expect(() => parseMdnsPacket(new Uint8Array(0))).not.toThrow();
    expect(parseMdnsPacket(new Uint8Array(0))).toEqual([]);
    // A query (QR bit clear) is not an answer.
    const query = new Uint8Array(good);
    query[2] = 0x00;
    expect(parseMdnsPacket(query)).toEqual([]);
    // Truncations at every boundary.
    for (let cut = 1; cut < good.length; cut += 7) {
      expect(() => parseMdnsPacket(good.slice(0, cut))).not.toThrow();
    }
    // A record whose rd-length overruns the packet: one TXT answer, then its
    // RDLENGTH field (after header + name + type/class/ttl) set to 0xffff.
    const liar = buildResponse([
      { name: INSTANCE, type: TXT, rdata: txtRdata({ friendlyName: 'X' }) },
    ]);
    const rdlenAt = 12 + encName(INSTANCE).length + 2 + 2 + 4;
    liar[rdlenAt] = 0xff;
    liar[rdlenAt + 1] = 0xff;
    expect(() => parseMdnsPacket(liar)).not.toThrow();
    expect(parseMdnsPacket(liar)).toEqual([]);
    // an absurd QDCOUNT cannot be walked.
    const absurd = new Uint8Array(12);
    absurd[2] = 0x80;
    absurd[5] = 0xff;
    expect(parseMdnsPacket(absurd)).toEqual([]);
  });

  it('refuses an IN-BOUNDS forward pointer that would otherwise fabricate a server', () => {
    // The round-1 verdict's core complaint: the old fixture's pointer target
    // sat OUT of bounds, so `readName`'s bounds check rejected it whether or
    // not the bomb guard existed — deleting the guard reddened nothing. Here
    // the forward pointer lands on a VALID, terminating `Phlix._phlix._tcp`
    // instance name with SRV+A glue, so removing the `ptr >= at` guard makes
    // the parser follow it and EMIT a candidate. With the guard the decode is
    // [] — this assertion has teeth.
    const srvBytes = srvRdata(8096, TARGET);
    const srvRR = [...u16(SRV), ...u16(1), 0, 0, 0, 120, ...u16(srvBytes.length), ...srvBytes];
    const aBytes = aRdata('192.168.1.10');
    const aRR = [...encName(TARGET), ...u16(A), ...u16(1), 0, 0, 0, 120, ...u16(aBytes.length), ...aBytes];
    const instanceBytes = encName(INSTANCE); // the pointer's (forward) target
    const preInstance = 12 + 2 + srvRR.length + aRR.length;
    const rec1Name = [0xc0 | (preInstance >> 8), preInstance & 0xff];
    const packet = new Uint8Array([
      ...u16(0), 0x80, 0x00, ...u16(0), ...u16(2), ...u16(0), ...u16(0),
      ...rec1Name, ...srvRR, ...aRR, ...instanceBytes,
    ]);
    expect(() => parseMdnsPacket(packet)).not.toThrow();
    expect(parseMdnsPacket(packet)).toEqual([]);
  });

  it('does not hang on an in-bounds CYCLIC pointer (guard pinned via a killed child)', () => {
    // Two mutually-pointing in-bounds labels. With EITHER guard intact the
    // decode returns [] at once; with BOTH the forward-pointer check and the
    // jump cap deleted the parser loops forever (the reviewer's exit-124).
    // A synchronous hang cannot be interrupted by Jest's testTimeout, so the
    // REAL parser runs in a child under a hard kill: if the guards regress the
    // child is killed (signal set, stdout empty) and this leg reddens.
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'px-monce027-bomb-'));
    try {
      const mdnsJs = compileRealMdnsToCjs(outDir);
      const bytes = cyclicInBoundsPacket();
      const child = [
        `const { parseMdnsPacket } = require(${JSON.stringify(mdnsJs)});`,
        `const packet = new Uint8Array(${JSON.stringify(bytes)});`,
        "const out = parseMdnsPacket(packet);",
        "process.stdout.write(out.length === 0 ? 'OK' : 'FABRICATED:' + out.length);",
      ].join('\n');
      const childFile = path.join(outDir, 'child.cjs');
      fs.writeFileSync(childFile, child);
      const res = spawnSync(process.execPath, [childFile], {
        timeout: 8000,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      // Guard intact: exits 0 printing OK. Guard regressed: killed (signal) or
      // it fabricated a server (FABRICATED:n) — both fail here.
      expect(res.signal).toBeNull();
      expect(res.stdout).toBe('OK');
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  });
});

describe('buildPhlixPtrQuery', () => {
  it('asks the group the server listens on for the Phlix service type', () => {
    const q = buildPhlixPtrQuery();
    const text = Array.from(q)
      .map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.'))
      .join('');
    expect(text).toContain('_phlix._tcp.local');
    // QTYPE = PTR (12). QCLASS = IN with the unicast-response (QU) bit set —
    // 0x8001 — so the responder answers our EPHEMERAL source port directly
    // (RFC 6762 §5.1); without QU the answer multicasts to :5353 and a probe
    // that did not bind :5353 never sees it.
    expect(Array.from(q.slice(-4))).toEqual([0, PTR, 0x80, 1]);
    // QDCOUNT = 1.
    expect(q[5]).toBe(1);
  });
});
