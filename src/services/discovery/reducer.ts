/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/discovery/reducer.ts
//
// S-monce-027 (finding mobile-once-028): collapse raw candidates into the
// list the login screen renders, and turn a tapped entry into the Server-field
// value. PURE — this is the leg the acceptance's "tap fills the server field"
// reduces to on the JS side, and it is what the unit tests drive directly.

import type { DiscoveredCandidate, DiscoveredServer } from './types';

/**
 * De-duplicate candidates to one entry per server origin.
 *
 * A single Phlix box produces several candidates per scan: SSDP answers an
 * M-SEARCH once per matching target (rootdevice, the device UUID, the MediaServer
 * device type, ContentDirectory, ConnectionManager — see
 * SsdpSearchResponder::advertisedTargets()), the periodic NOTIFY carries the
 * same set, and mDNS may be seen alongside. They all share one `LOCATION`
 * origin, so `host:port` is the collapse key. The first-seen candidate wins the
 * identity; a later candidate carrying a `friendlyName` (mDNS TXT) upgrades the
 * display label, because the TXT name is the human-readable one the operator
 * set in `config/dlna.php` `friendly_name`.
 */
export function dedupeServers(candidates: DiscoveredCandidate[]): DiscoveredServer[] {
  const byId = new Map<string, DiscoveredServer>();
  for (const c of candidates) {
    const host = c.host.replace(/^\[(.*)\]$/, '$1');
    const id = `${host}:${c.port}`;
    const existing = byId.get(id);
    if (existing === undefined) {
      byId.set(id, {
        id,
        baseUrl: c.baseUrl,
        host,
        port: c.port,
        name: c.friendlyName ?? host,
        source: c.source,
      });
      continue;
    }
    // Upgrade the label if this candidate knows a friendlier name and the
    // incumbent only ever fell back to the bare host.
    if (c.friendlyName !== undefined && existing.name === existing.host) {
      existing.name = c.friendlyName;
    }
    // A search response (ssdp-200) is a fresher signal than a passive NOTIFY;
    // let it claim the source tag so the list can show how it was found.
    if (existing.source === 'ssdp-notify' && c.source === 'ssdp-200') {
      existing.source = 'ssdp-200';
    }
  }
  // Stable, human-orderable: by name, then host, then port.
  return [...byId.values()].sort(
    (a, b) =>
      a.name.localeCompare(b.name) ||
      a.host.localeCompare(b.host) ||
      a.port - b.port
  );
}

/**
 * The Server-field value a tap on a discovered entry writes.
 *
 * The candidate's `baseUrl` is already the exact origin the server advertised
 * (`http://<ip>:<port>`), so it is returned verbatim — NOT run through
 * `normalizeServerUrl`. That function's https-by-default law (audit M6) is for
 * a scheme-LESS hand-typed address; an SSDP `LOCATION` carries an explicit
 * scheme, and rewriting an advertised `http://` LAN origin to `https://` would
 * point the viewer at a TLS handshake the LAN server does not serve. The
 * address is visible and editable in the field before sign-in, which is the
 * honesty control (see types.ts).
 */
export function serverFieldForTap(entry: DiscoveredServer): string {
  return entry.baseUrl;
}
