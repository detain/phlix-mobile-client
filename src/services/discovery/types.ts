/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/discovery/types.ts
//
// S-monce-027 (finding mobile-once-028): the shared shapes for "Nearby
// servers" LAN discovery. The protocol logic lives in this directory and is
// pure (no sockets, no React Native) so it runs on node under Jest against
// captured fixtures; the socket pump that produces the raw datagrams is the
// native `PhlixDiscovery` module and is device-only (see
// docs/device-verification.md DV-004).
//
// A DISCOVERED SERVER IS DERIVED FROM AN UNTRUSTED LAN DATAGRAM. The
// phlix-server estate treats an SSDP `LOCATION` as attacker-influenced input
// and pins it to the datagram source (`Phlix\Common\Net\LanEndpointGuard` —
// source-pinning is the primary law). This client cannot pin a source on the
// JS side (the native socket hands back the datagram body, not its peer
// address), so the client's compensating posture is narrower: a discovered
// entry only ever FILLS A TEXT FIELD the viewer can read and edit before
// signing in — it is never auto-dialled, and the https-by-default law for a
// hand-typed address (audit M6, `normalizeServerUrl`) is untouched. Cleartext
// `http://` reaching the field is honest: it is exactly what the server's own
// `LOCATION` advertises for a LAN box, and it is visible before it is used.

/** Where a candidate was learned. */
export type DiscoverySource = 'ssdp-200' | 'ssdp-notify' | 'mdns';

/**
 * One server as advertised on the wire, before de-duplication. A single
 * physical server produces several of these (SSDP answers once per matching
 * search target, and both SSDP and mDNS may be seen); the reducer collapses
 * them by `host:port`.
 */
export interface DiscoveredCandidate {
  source: DiscoverySource;
  /** Origin URL of the server, e.g. `http://192.168.1.10:8096` — the value a tap writes into the Server field. */
  baseUrl: string;
  host: string;
  port: number;
  /** Human-readable name when the advertisement carried one (mDNS TXT `friendlyName`). */
  friendlyName?: string;
  /** SSDP Unique Service Name (`uuid:…`), when the candidate came from SSDP. */
  usn?: string;
  /** SSDP search target echoed on a 200 OK (`ST`), when the candidate came from a search response. */
  st?: string;
  /** Raw `SERVER` header value, kept for the Phlix-detection disclosure and display. */
  serverHeader?: string;
  /** `CACHE-CONTROL: max-age=<n>` seconds, when present. */
  maxAgeSec?: number;
}

/** A de-duplicated server ready to render in the login list. */
export interface DiscoveredServer {
  /** Stable identity for the list (host:port). */
  id: string;
  /** What a tap writes into the Server field. */
  baseUrl: string;
  host: string;
  port: number;
  /** Display label: the advertised friendly name, else the host. */
  name: string;
  source: DiscoverySource;
}

/** A raw captured datagram as the native module returns it: protocol tag + base64 of the UDP payload. */
export interface RawDatagram {
  protocol: 'ssdp' | 'mdns';
  /** base64 (standard alphabet) of the received UDP datagram bytes. */
  data: string;
}
