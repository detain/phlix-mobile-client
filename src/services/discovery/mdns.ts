/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/discovery/mdns.ts
//
// S-monce-027 (finding mobile-once-028): the mDNS half of "Nearby servers".
// PURE LOGIC — an RFC 6762 DNS-message reader over captured bytes; the
// datagrams arrive through the native capture seam.
//
// ## The wire contract this matches (phlix-server master, read 2026-12-29)
//
// - Service type `_phlix._tcp.local.`, instance name
//   `Phlix._phlix._tcp.local.`, announced with TXT pairs
//   `serverId=…` and `friendlyName=…` —
//   `Phlix\Discovery\DiscoveryManager::announcePhlixServer()`
//   (phlix-server/src/Discovery/DiscoveryManager.php:143-147).
// - Multicast group/port 224.0.0.251:5353
//   (`Phlix\Discovery\Mdns\MdnsSocket::MULTICAST_ADDR` / `PORT`,
//   phlix-server/src/Discovery/Mdns/MdnsSocket.php:28,31).
// - Record types the server's own parser knows (MdnsSocket.php:34-44): PTR 12,
//   TXT 16, SRV 33, A 1, AAAA 28.
//
// A responder announces with SRV (target host + port) + TXT pairs, and the
// host's address rides an A/AAAA glue record. The endpoint a login field
// needs is therefore SRV.port + the A record for SRV.target; the TXT
// `friendlyName` is the display label. A PTR alone names an instance without
// an address — not enough to fill a field, so it is collected only as a
// known-instance hint, never emitted as a candidate.
//
// Untrusted-input law (same posture as ssdp.ts): every length read off the
// wire is bounds-checked against the packet, compression pointers must point
// strictly backward (a forward/self pointer is a decompression bomb — the
// server's parser enforces the identical rule, MdnsSocket.php:397-406), and a
// malformed packet yields zero candidates, never a throw.

/* eslint-disable no-bitwise -- a DNS-message reader IS 16-bit big-endian
 * offset arithmetic and the QR/compression flag bits; every use here is uint
 * math over captured bytes, never defensive coding against object types
 * (src/syncplay/sha256.ts carries the same file law). */

import type { DiscoveredCandidate } from './types';
import { bytesToUtf8 } from './base64';

/** mDNS service type the server registers (DiscoveryManager.php:144). */
export const PHLIX_MDNS_SERVICE_TYPE = '_phlix._tcp.local.';

const TYPE_A = 1;
const TYPE_PTR = 12;
const TYPE_TXT = 16;
const TYPE_SRV = 33;
const TYPE_AAAA = 28;

const MAX_PTR_JUMPS = 10;
const MAX_NAME_LABELS = 128;

interface NameResult {
  /** Lowercased dotted name with a trailing dot, e.g. `phlix._phlix._tcp.local.` */
  name: string;
  /** Offset just past the name (following the FIRST pointer once, per RFC 1035 §4.1.4). */
  next: number;
}

/** Decode a DNS name with compression-pointer guard; null on malformed input. */
function readName(bytes: Uint8Array, offset: number): NameResult | null {
  let at = offset;
  let next = -1;
  let jumps = 0;
  const labels: string[] = [];
  while (true) {
    if (at >= bytes.length) {
      return null;
    }
    const len = bytes[at];
    if (len === 0) {
      at += 1;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      if (at + 1 >= bytes.length) {
        return null;
      }
      const ptr = ((len & 0x3f) << 8) | bytes[at + 1];
      if (next < 0) {
        next = at + 2;
      }
      // Strictly backward only: a forward or self pointer is a bomb.
      if (ptr >= at) {
        return null;
      }
      jumps += 1;
      if (jumps > MAX_PTR_JUMPS) {
        return null;
      }
      at = ptr;
      continue;
    }
    if ((len & 0xc0) !== 0) {
      return null; // reserved label type
    }
    if (labels.length >= MAX_NAME_LABELS) {
      return null;
    }
    if (at + 1 + len > bytes.length) {
      return null;
    }
    labels.push(labelText(bytes.subarray(at + 1, at + 1 + len)));
    at += 1 + len;
  }
  return {
    name: labels.map((l) => l.toLowerCase()).join('.') + '.',
    next: next < 0 ? at : next,
  };
}

/**
 * Decode a DNS label's / TXT item's bytes as UTF-8. A non-ASCII `friendlyName`
 * (e.g. "Studio Café") is advertised as UTF-8 by the server's announcer, so
 * these bytes go through `bytesToUtf8`, which matches the platform decoder
 * byte-for-byte (malformed sequences → U+FFFD, pinned in base64.test.ts). A
 * latin1 `String.fromCharCode` fold would render mojibake in the row label the
 * login screen shows (S-monce-027 round 1).
 */
function labelText(bytes: Uint8Array): string {
  return bytesToUtf8(bytes);
}

function readU16(bytes: Uint8Array, at: number): number | null {
  if (at + 1 >= bytes.length) {
    return null;
  }
  return (bytes[at] << 8) | bytes[at + 1];
}

interface SrvTarget {
  instance: string;
  target: string;
  port: number;
}

/** Parse one SRV RDATA: priority, weight, port, target name. */
function parseSrv(bytes: Uint8Array, rdataStart: number, rdataEnd: number): SrvTarget | null {
  if (rdataStart + 6 > rdataEnd) {
    return null;
  }
  const port = readU16(bytes, rdataStart + 4);
  if (port === null) {
    return null;
  }
  const target = readName(bytes, rdataStart + 6);
  if (target === null || target.next > rdataEnd) {
    return null;
  }
  return { instance: '', target: target.name, port };
}

/** Parse TXT RDATA: one or more length-prefixed `key=value` strings. */
function parseTxt(bytes: Uint8Array, rdataStart: number, rdataEnd: number): Record<string, string> {
  const props: Record<string, string> = {};
  let at = rdataStart;
  while (at < rdataEnd) {
    const len = bytes[at];
    at += 1;
    if (at + len > rdataEnd) {
      break;
    }
    const item = labelText(bytes.subarray(at, at + len));
    at += len;
    const eq = item.indexOf('=');
    if (eq > 0) {
      props[item.slice(0, eq)] = item.slice(eq + 1);
    }
  }
  return props;
}

function addrToText(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i++) {
    parts.push(String(bytes[i]));
  }
  return parts.join('.');
}

function ipv6ToText(bytes: Uint8Array): string {
  const groups: string[] = [];
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    groups.push(((bytes[i] << 8) | bytes[i + 1]).toString(16));
  }
  return groups.join(':');
}

/**
 * Parse one mDNS response/announcement packet into Phlix candidates.
 * A packet with no SRV+address for a `_phlix._tcp` instance yields [].
 */
export function parseMdnsPacket(bytes: Uint8Array): DiscoveredCandidate[] {
  const header = readU16(bytes, 0);
  if (bytes.length < 12 || header === null) {
    return [];
  }
  // Only responses: the QR bit (header flags byte 2, bit 7) must be set.
  if ((bytes[2] & 0x80) === 0) {
    return [];
  }
  const qd = readU16(bytes, 4) ?? 0;
  const an = readU16(bytes, 6) ?? 0;
  const ns = readU16(bytes, 8) ?? 0;
  const ar = readU16(bytes, 10) ?? 0;
  const total = qd + an + ns + ar;
  if (total > 100) {
    return []; // absurd for a Phlix announcement; refuse to walk it
  }

  let at = 12;
  // Skip the question section.
  for (let q = 0; q < qd; q++) {
    const name = readName(bytes, at);
    if (name === null || at + 4 > bytes.length) {
      return [];
    }
    at = name.next + 4;
  }

  const srv: { instance: string; target: string; port: number }[] = [];
  const txt: { instance: string; props: Record<string, string> }[] = [];
  const addresses = new Map<string, string>();

  for (let r = 0; r < an + ns + ar; r++) {
    const name = readName(bytes, at);
    if (name === null) {
      break;
    }
    at = name.next;
    const type = readU16(bytes, at);
    const rdLen = readU16(bytes, at + 8);
    if (type === null || rdLen === null) {
      break;
    }
    const rdataStart = at + 10;
    const rdataEnd = rdataStart + rdLen;
    if (rdataEnd > bytes.length) {
      break;
    }
    at = rdataEnd;

    if (type === TYPE_SRV && name.name.endsWith(PHLIX_MDNS_SERVICE_TYPE)) {
      const parsed = parseSrv(bytes, rdataStart, rdataEnd);
      if (parsed !== null) {
        srv.push({ instance: name.name, target: parsed.target, port: parsed.port });
      }
    } else if (type === TYPE_TXT && name.name.endsWith(PHLIX_MDNS_SERVICE_TYPE)) {
      txt.push({ instance: name.name, props: parseTxt(bytes, rdataStart, rdataEnd) });
    } else if (type === TYPE_A && rdLen === 4) {
      addresses.set(name.name, addrToText(bytes.subarray(rdataStart, rdataEnd)));
    } else if (type === TYPE_AAAA && rdLen === 16) {
      addresses.set(name.name, `[${ipv6ToText(bytes.subarray(rdataStart, rdataEnd))}]`);
    } else if (type === TYPE_PTR) {
      // A PTR pointing at a Phlix instance is a hint the instance exists;
      // without SRV+address it cannot fill a field, so nothing is emitted.
      continue;
    }
  }

  const out: DiscoveredCandidate[] = [];
  for (const s of srv) {
    if (s.port < 1 || s.port > 65535) {
      continue;
    }
    const host = addresses.get(s.target);
    if (host === undefined) {
      continue; // SRV without glue address: nothing dialable yet
    }
    const props = txt.find((t) => t.instance === s.instance)?.props ?? {};
    const friendlyName = props.friendlyName;
    out.push({
      source: 'mdns',
      baseUrl: `http://${host}:${s.port}`,
      host,
      port: s.port,
      friendlyName: typeof friendlyName === 'string' && friendlyName !== '' ? friendlyName : undefined,
      usn: typeof props.serverId === 'string' && props.serverId !== '' ? props.serverId : undefined,
    });
  }
  return out;
}

/** Build a PTR query for the Phlix service type (the announce-side discovery).
 *
 *  The unicast-response (QU) bit is set in the QCLASS high bit (RFC 6762 §5.1,
 *  QCLASS = 0x8001). The native pump binds an EPHEMERAL source port, and an
 *  mDNS responder multicasts a plain query's answer to 224.0.0.251:5353 —
 *  which our ephemeral socket would never see. QU asks the responder to reply
 *  UNICAST to our source port instead, so the answer lands on the socket that
 *  asked. avahi (the server's announcer, MdnsDiscovery.php:148) honors QU. */
export function buildPhlixPtrQuery(): Uint8Array {
  // DNS header (id 0, flags 0 standard query, 1 question) + encoded name + QTYPE PTR + QCLASS IN|QU.
  const name = PHLIX_MDNS_SERVICE_TYPE.replace(/\.$/, '');
  const labels = name.split('.');
  const enc: number[] = [];
  for (const l of labels) {
    enc.push(l.length);
    for (let i = 0; i < l.length; i++) {
      enc.push(l.charCodeAt(i));
    }
  }
  enc.push(0);
  const packet = new Uint8Array(12 + enc.length + 4);
  packet[4] = 0;
  packet[5] = 1; // QDCOUNT = 1
  packet.set(enc, 12);
  const at = 12 + enc.length;
  packet[at] = 0;
  packet[at + 1] = TYPE_PTR;
  packet[at + 2] = 0x80; // QU: unicast the answer back to our source port
  packet[at + 3] = 1; // CLASS IN
  return packet;
}
