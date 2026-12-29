/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/discovery/ssdp.ts
//
// S-monce-027 (finding mobile-once-028): the SSDP half of "Nearby servers".
// PURE LOGIC — parsing and framing only, no sockets; the datagrams arrive
// through the native capture seam and the fixtures in
// src/services/discovery/__tests__ are the test surface.
//
// ## The wire contract this matches (phlix-server master, read 2026-12-29)
//
// - Search target `ST`: `urn:schemas-upnp-org:device:MediaServer:1` —
//   `Phlix\Dlna\SsdpSearchResponder::DEVICE_TYPE`
//   (phlix-server/src/Dlna/SsdpSearchResponder.php:67). The responder answers
//   an M-SEARCH once per matching target and echoes the MATCHED target in the
//   reply's `ST` (:256-275 `buildResponse()`), never the raw `ssdp:all`.
// - Multicast group/port: `239.255.255.250:1900`
//   (`Phlix\Dlna\SsdpAdvertiser::SSDP_MULTICAST_ADDRESS` / `SSDP_PORT`,
//   phlix-server/src/Dlna/SsdpAdvertiser.php:53,56).
// - Periodic `NOTIFY * HTTP/1.1` with `NTS: ssdp:alive`, one per target
//   (SsdpAdvertiser.php:730-756 `sendNotify()`).
// - `USN`: `uuid:PHLIXSERVER` (SsdpAdvertiser.php:83) for the DLNA stack, or
//   `uuid:phlix-server-…` for the Discovery stack
//   (phlix-server/src/Discovery/Ssdp/SsdpDiscovery.php:200,
//   phlix-server/src/Dlna/DlnaServer.php:31); composed as
//   `uuid:…::{target}` except the bare device-UUID target
//   (SsdpSearchResponder.php:221-228 `usnFor()`).
// - `SERVER:` header: `{OS}/1.0 UPnP/1.0 Phlix/{version}`
//   (SsdpSearchResponder.php:242-245 `serverHeader()`).
// - `LOCATION:`: `http://{ip}:{port}/dlna/description.xml` where the port is
//   the HTTP server port the provider wires in
//   (phlix-server/src/Dlna/SsdpAdvertiser.php:981-985 `getLocationUrl()`;
//   phlix-server/src/Common/Container/Providers/DlnaServicesProvider.php:88
//   resolves it from `config/server.php` `server.port`, default 8096; the
//   path constant is `Phlix\Dlna\DlnaRoutes::DESCRIPTION`,
//   phlix-server/src/Dlna/DlnaRoutes.php:41). The LOGIN field needs the
//   server ROOT, so the candidate keeps the LOCATION's origin only.
//
// ## Why a Phlix discriminator, not just "any MediaServer"
//
// `urn:schemas-upnp-org:device:MediaServer:1` is a shared UPnP type — Jellyfin,
// Plex and minidlna boxes answer the same search. The acceptance is "lists
// discovered PHLEX servers", so a datagram only becomes a candidate when the
// advertisement names Phlix: the `SERVER` header carries `Phlix/…`, or the
// `USN` carries the Phlix UUID prefix. A renderer or NAS on the segment is
// silently ignored.

import type { DiscoveredCandidate } from './types';

/** SSDP multicast group advertised by the server (SsdpAdvertiser.php:53). */
export const SSDP_MULTICAST_ADDRESS = '239.255.255.250';

/** SSDP port (SsdpAdvertiser.php:56). */
export const SSDP_PORT = 1900;

/** The device type the server answers to (SsdpSearchResponder.php:67). */
export const SEARCH_TARGET = 'urn:schemas-upnp-org:device:MediaServer:1';

/** `MX` we ask for; the server clamps to 5 (SsdpSearchResponder.php:95). */
export const SEARCH_MX_SECONDS = 2;

/**
 * Build the M-SEARCH request. Framed like the server's own searchers
 * (phlix-server/src/Discovery/Ssdp/SsdpSocket.php:316-321) so the responder's
 * parser — which requires `MAN: "ssdp:discover"` and a target it knows
 * (SsdpSearchResponder.php:135-177) — answers us.
 */
export function buildMSearch(): string {
  return (
    'M-SEARCH * HTTP/1.1\r\n' +
    `HOST: ${SSDP_MULTICAST_ADDRESS}:${SSDP_PORT}\r\n` +
    'MAN: "ssdp:discover"\r\n' +
    `MX: ${SEARCH_MX_SECONDS}\r\n` +
    `ST: ${SEARCH_TARGET}\r\n` +
    'USER-AGENT: PhlixMobile/1.0\r\n' +
    '\r\n'
  );
}

/** Header block of an SSDP datagram as a case-insensitive map. */
function parseHeaders(datagram: string): Record<string, string> | null {
  // A datagram is a status/request line plus CRLF headers; tolerate bare LF
  // the way the server's own parsers do. Bound the work: the server caps an
  // inbound datagram at 2048 bytes (SsdpSearchResponder.php:104), so anything
  // past that is noise we do not walk.
  const text = datagram.slice(0, 2048);
  const lines = text.split(/\r?\n/);
  if (lines.length === 0) {
    return null;
  }
  const headers: Record<string, string> = {};
  for (const line of lines.slice(1)) {
    if (line === '') {
      break;
    }
    const at = line.indexOf(':');
    if (at <= 0) {
      continue;
    }
    const key = line.slice(0, at).trim().toLowerCase();
    const value = line.slice(at + 1).trim();
    if (key !== '') {
      headers[key] = value;
    }
  }
  return headers;
}

/**
 * Does this advertisement name a Phlix server?
 * `SERVER: Linux/1.0 UPnP/1.0 Phlix/<version>` (serverHeader()) or a Phlix
 * device UUID prefix in `USN` (`uuid:PHLIXSERVER` / `uuid:phlix-server-`).
 */
export function isPhlixAdvertised(
  serverHeader: string | undefined,
  usn: string | undefined
): boolean {
  if (serverHeader !== undefined && /phlix\//i.test(serverHeader)) {
    return true;
  }
  if (usn !== undefined && /^uuid:(phlixserver|phlix-server-)/i.test(usn)) {
    return true;
  }
  return false;
}

/**
 * Reduce a LOCATION URL to its origin (`scheme://host:port`), or null when the
 * value is not a usable http(s) URL. The login field wants the server ROOT;
 * the `/dlna/description.xml` path is the DLNA description, not the API.
 *
 * Deliberately narrow: no userinfo (a `@` would smuggle credentials into a
 * field the viewer then signs into), scheme restricted to http/https, host
 * restricted to the characters a real address has. The estate's
 * LanEndpointGuard pins LOCATION to the datagram SOURCE — that law needs the
 * peer address, which the JS layer does not see; the compensating controls
 * are this narrow grammar plus the fact that a tap only fills an editable
 * text field (see types.ts).
 */
export function locationOrigin(location: string | undefined): string | null {
  if (location === undefined || location === '') {
    return null;
  }
  const m = /^(https?):\/\/([^/?#]+)(?:[/?#]|$)/i.exec(location);
  if (m === null) {
    return null;
  }
  const scheme = m[1].toLowerCase();
  const authority = m[2];
  if (authority.includes('@') || !/^[A-Za-z0-9._~:%[\]-]+$/.test(authority)) {
    return null;
  }
  return `${scheme}://${authority}`;
}

/**
 * Parse one received SSDP datagram — an `HTTP/1.1 200 OK` search response or
 * an unsolicited `NOTIFY` (ssdp:alive) — into a candidate, or null when it is
 * not a Phlix server we can use.
 */
export function parseSsdpDatagram(datagram: string): DiscoveredCandidate | null {
  const firstLine = datagram.split(/\r?\n/, 1)[0] ?? '';
  let source: DiscoveredCandidate['source'];
  if (/^HTTP\/1\.[01] 200\b/i.test(firstLine)) {
    source = 'ssdp-200';
  } else if (/^NOTIFY\s+\*\s+HTTP\/1\.[01]/i.test(firstLine)) {
    source = 'ssdp-notify';
  } else {
    // M-SEARCH from another control point, byebye, or junk: never a device.
    return null;
  }

  const headers = parseHeaders(datagram);
  if (headers === null) {
    return null;
  }

  if (source === 'ssdp-notify' && headers.nts !== 'ssdp:alive') {
    // ssdp:byebye (and anything malformed) is an expiry, not a discovery.
    return null;
  }

  const st = headers.st;
  const nt = headers.nt;
  const usn = headers.usn;
  const serverHeader = headers.server;
  if (!isPhlixAdvertised(serverHeader, usn)) {
    return null;
  }

  const baseUrl = locationOrigin(headers.location);
  if (baseUrl === null) {
    return null;
  }
  // The host group accepts a bracketed IPv6 literal FIRST. The old
  // `([^:/]+)` stopped at the first colon INSIDE `[fe80::1]` — host parsed as
  // `[fe80`, the optional port group never participated, and every IPv6
  // server collapsed onto host `[fe80` port 80 in the dedupe key
  // (S-monce-027 round 1; the server's own composer emits IPv4 today —
  // SsdpAdvertiser.php:981-985 — so this pins parser shape, not live impact).
  const parsed = /^https?:\/\/(\[[^\]]+\]|[^:/]+)(?::(\d+))?/i.exec(baseUrl);
  if (parsed === null) {
    return null;
  }
  const host = parsed[1].replace(/^\[(.*)\]$/, '$1');
  const port = parsed[2] !== undefined ? Number(parsed[2]) : /^https:/i.test(baseUrl) ? 443 : 80;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return null;
  }

  const maxAge = /max-age\s*=\s*(\d+)/i.exec(headers['cache-control'] ?? '');

  return {
    source,
    baseUrl,
    host,
    port,
    usn,
    // A 200 echoes the matched target in ST; a NOTIFY names it in NT. Either
    // way that is the header the server treats as authoritative (the reply
    // composer picks ST per SsdpSearchResponder.php:265, the NOTIFY NT per
    // SsdpAdvertiser.php:742).
    st: source === 'ssdp-200' ? st : nt,
    serverHeader,
    maxAgeSec: maxAge !== null ? Number(maxAge[1]) : undefined,
  };
}
