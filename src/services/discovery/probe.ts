/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/discovery/probe.ts
//
// S-monce-027 (finding mobile-once-028): the orchestrator the login screen
// calls. It builds the two requests (SSDP M-SEARCH + mDNS PTR), runs one
// bounded native capture window, parses every returned datagram, and de-dupes
// to the list — with the timeout path made explicit and injectable so the
// whole thing is unit-testable on node against fixtures, no live multicast.
//
// The capture seam is a parameter (`capture`, defaulting to the native
// wrapper). Tests pass a fake that returns captured fixtures or that hangs
// past the window; production passes the real pump. This is the same
// injected-fakes law DV-002's accountErasure suite runs on.

import { runProbe, probeErrorCode } from '../../native/PhlixDiscovery';
import { bytesToBase64 } from './base64';
import {
  buildMSearch,
  SSDP_MULTICAST_ADDRESS,
  SSDP_PORT,
  parseSsdpDatagram,
} from './ssdp';
import { buildPhlixPtrQuery, parseMdnsPacket } from './mdns';
import { base64ToBytes } from './base64';
import { dedupeServers } from './reducer';
import type { DiscoveredCandidate, DiscoveredServer } from './types';

/** One capture request handed to the native pump. */
export interface CaptureRequest {
  protocol: 'ssdp' | 'mdns';
  group: string;
  port: number;
  payloadBase64: string;
}

/** A captured datagram as the pump returns it. */
export interface CaptureResult {
  protocol: 'ssdp' | 'mdns';
  data: string;
}

/** How long the whole LAN window stays open. The server clamps M-SEARCH `MX`
 *  to 5 s (SsdpSearchResponder.php:95); 3.5 s is a responsive-but-fair wait
 *  that still lets the periodic NOTIFY (30 s cadence, already in flight) land. */
export const PROBE_TIMEOUT_MS = 3500;

/** Build the two requests the probe sends. Exported so a test can pin the
 *  exact wire bytes without a native module. */
export function buildCaptureRequests(): CaptureRequest[] {
  const msearch = utf8Bytes(buildMSearch());
  const ptr = buildPhlixPtrQuery();
  return [
    {
      protocol: 'ssdp',
      group: SSDP_MULTICAST_ADDRESS,
      port: SSDP_PORT,
      payloadBase64: bytesToBase64(msearch),
    },
    {
      protocol: 'mdns',
      group: '224.0.0.251',
      port: 5353,
      payloadBase64: bytesToBase64(ptr),
    },
  ];
}

// Local UTF-8 encoder (kept here so the request builder has no cross-module
// cycle with base64.ts's codec helpers, which only expose the decode side this
// file otherwise needs).
/* eslint-disable no-bitwise -- UTF-8 encoding is shift-and-mask byte
 * arithmetic by definition (same file law as src/syncplay/sha256.ts). */
function utf8Bytes(text: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const cp = text.codePointAt(i) as number;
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
      i += 1;
    }
  }
  return new Uint8Array(out);
}

/** Outcome of one probe: the servers found, plus whether the OS refused
 *  local-network access (the iOS permission-denied branch — the screen shows
 *  the manual path either way, but can say WHY nothing appeared). */
export interface ProbeOutcome {
  servers: DiscoveredServer[];
  /** True when the native arm rejected with E_DISCOVERY_PERM. */
  permissionDenied: boolean;
}

/** Raised by the orchestrator's own deadline when the capture never settles.
 *  It carries no `code`, so `probeNearbyServers`'s catch treats it exactly
 *  like a transport failure: found nothing, permission NOT denied. */
class ProbeTimeoutError extends Error {
  constructor() {
    super('LAN discovery window elapsed');
    this.name = 'ProbeTimeoutError';
  }
}

/** Parse the full set of captured datagrams into candidates (exported for the
 *  pure parsing test, which feeds fixtures directly). */
export function candidatesFromCaptures(captures: CaptureResult[]): DiscoveredCandidate[] {
  const out: DiscoveredCandidate[] = [];
  for (const c of captures) {
    const bytes = base64ToBytes(c.data);
    if (c.protocol === 'ssdp') {
      const parsed = parseSsdpDatagram(utf8Decode(bytes));
      if (parsed !== null) {
        out.push(parsed);
      }
    } else {
      out.push(...parseMdnsPacket(bytes));
    }
  }
  return out;
}

function utf8Decode(bytes: Uint8Array): string {
  // SSDP headers are ASCII by spec; a byte-accurate TextDecoder is the
  // runtime's job when present, else this ASCII-safe fold (non-ASCII only
  // ever appears inside a friendlyName we then ignore on the SSDP path).
  if (typeof TextDecoder !== 'undefined') {
    try {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    } catch {
      /* fall through to the manual decoder below */
    }
  }
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    s += String.fromCharCode(bytes[i] < 0x80 ? bytes[i] : 0xfffd);
  }
  return s;
}

/** The default capture: the real native pump. The BOUND lives in
 *  `probeNearbyServers` (one guard over every capture, injected or native),
 *  so a hung native arm can never hang the login screen. */
async function defaultCapture(
  requests: CaptureRequest[],
  timeoutMs: number
): Promise<CaptureResult[]> {
  return runProbe(JSON.stringify(requests), timeoutMs);
}

/**
 * Probe the LAN once. Never throws: an empty list is a success, a permission
 * denial is reported through the outcome, and any other transport failure is
 * swallowed to "found nothing" — the manual-URL path is the fallback in every
 * case (the acceptance's quiet no-results state, unchanged).
 *
 * The timeout is the ORCHESTRATOR'S LAW, not the capture's: whatever capture
 * is in play (the native arm, a test fake), the probe resolves found-nothing
 * at `timeoutMs` + a 500 ms grace past the native window's own deadline.
 */
export async function probeNearbyServers(
  opts: {
    capture?: (requests: CaptureRequest[], timeoutMs: number) => Promise<CaptureResult[]>;
    timeoutMs?: number;
  } = {}
): Promise<ProbeOutcome> {
  const capture = opts.capture ?? defaultCapture;
  const timeoutMs = opts.timeoutMs ?? PROBE_TIMEOUT_MS;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const guard = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new ProbeTimeoutError()), timeoutMs + 500);
  });

  try {
    const captures = await Promise.race([capture(buildCaptureRequests(), timeoutMs), guard]);
    return { servers: dedupeServers(candidatesFromCaptures(captures)), permissionDenied: false };
  } catch (err) {
    // A timeout or a transport failure is "found nothing"; ONLY an explicit
    // OS permission refusal is distinguished, so the screen can say why.
    const code = probeErrorCode(err);
    return {
      servers: [],
      permissionDenied: code === 'E_DISCOVERY_PERM',
    };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
