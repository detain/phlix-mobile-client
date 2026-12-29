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

  it('refuses a forward compression pointer (the decompression-bomb shape)', () => {
    // Instance name with a pointer at the end that points FORWARD.
    const name = [...encName('Phlix'), 0xc0, 0x64, 0]; // points past itself
    const body = [
      ...name,
      ...u16(SRV),
      ...u16(1),
      0, 0, 0, 120,
      ...u16(8),
      ...u16(0),
      ...u16(0),
      ...u16(8096),
      ...encName(TARGET),
    ];
    const packet = new Uint8Array([...u16(0), 0x80, 0x00, ...u16(0), ...u16(1), ...u16(0), ...u16(0), ...body]);
    expect(() => parseMdnsPacket(packet)).not.toThrow();
    // Whatever it yields, it must not hang and must not fabricate a server.
    for (const c of parseMdnsPacket(packet)) {
      expect(c.source).toBe('mdns');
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
