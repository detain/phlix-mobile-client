/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/discovery/__tests__/reducer.test.ts
//
// S-monce-027: de-dup + the tap reducer. The dedup case is the real shape of
// one scan of one server: the responder answers an ssdp:all search with FIVE
// datagrams (advertisedTargets()), the periodic NOTIFY carries the same five,
// and mDNS may land alongside — ten-plus candidates, one server.

import { dedupeServers, serverFieldForTap } from '../reducer';
import type { DiscoveredCandidate } from '../types';

const c = (over: Partial<DiscoveredCandidate>): DiscoveredCandidate => ({
  source: 'ssdp-200',
  baseUrl: 'http://192.168.1.10:8096',
  host: '192.168.1.10',
  port: 8096,
  ...over,
});

describe('dedupeServers (S-monce-027)', () => {
  it('collapses the five SSDP targets of one server to one row', () => {
    const targets = [
      'upnp:rootdevice',
      'uuid:PHLIXSERVER',
      'urn:schemas-upnp-org:device:MediaServer:1',
      'urn:schemas-upnp-org:service:ContentDirectory:1',
      'urn:schemas-upnp-org:service:ConnectionManager:1',
    ];
    const out = dedupeServers(
      targets.map((st) => c({ st, usn: `uuid:PHLIXSERVER::${st}` }))
    );
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe('192.168.1.10:8096');
    expect(out[0].baseUrl).toBe('http://192.168.1.10:8096');
  });

  it('collapses an SSDP + mDNS pair for the same box, and the mDNS friendlyName upgrades the label', () => {
    const out = dedupeServers([
      c({}),
      c({ source: 'mdns', friendlyName: 'Studio Phlix', usn: 'uuid:PHLIXSERVER' }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].name).toBe('Studio Phlix');
  });

  it('keeps two servers on the same host at different ports apart', () => {
    const out = dedupeServers([
      c({}),
      c({ baseUrl: 'http://192.168.1.10:8097', port: 8097 }),
    ]);
    expect(out.map((s) => s.id)).toEqual(['192.168.1.10:8096', '192.168.1.10:8097']);
  });

  it('keeps two servers on the same port at different hosts apart', () => {
    const out = dedupeServers([
      c({}),
      c({ baseUrl: 'http://192.168.1.11:8096', host: '192.168.1.11' }),
    ]);
    expect(out).toHaveLength(2);
  });

  it('a NOTIFY seen before the matching 200 is re-tagged to the fresher signal', () => {
    const out = dedupeServers([
      c({ source: 'ssdp-notify' }),
      c({ source: 'ssdp-200' }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].source).toBe('ssdp-200');
  });

  it('falls back to the host as the label when nothing advertised a name', () => {
    const out = dedupeServers([c({})]);
    expect(out[0].name).toBe('192.168.1.10');
  });

  it('is stable-sorted by name then host then port', () => {
    const out = dedupeServers([
      c({ baseUrl: 'http://10.0.0.2:8096', host: '10.0.0.2', port: 8096 }),
      c({ baseUrl: 'http://10.0.0.1:8096', host: '10.0.0.1', port: 8096, friendlyName: 'Alpha' }),
      c({ baseUrl: 'http://10.0.0.3:8096', host: '10.0.0.3', port: 8096, friendlyName: 'Beta' }),
    ]);
    expect(out.map((s) => s.name)).toEqual(['10.0.0.2', 'Alpha', 'Beta']);
  });

  it('maps an IPv6 bracket host onto a bare host key', () => {
    const out = dedupeServers([
      c({ baseUrl: 'http://[fe80::1]:8096', host: '[fe80::1]', port: 8096 }),
    ]);
    expect(out[0].id).toBe('fe80::1:8096');
  });

  it('an empty scan is an empty list (the quiet no-results state)', () => {
    expect(dedupeServers([])).toEqual([]);
  });
});

describe('serverFieldForTap (S-monce-027)', () => {
  it('writes the advertised origin VERBATIM — the http:// LAN scheme is not rewritten to https', () => {
    // The audit-M6 https-by-default law is for a scheme-LESS hand-typed
    // address. An advertisement carries an explicit scheme; silently
    // upgrading it would dial a TLS handshake the LAN server does not serve.
    const [entry] = dedupeServers([c({})]);
    expect(serverFieldForTap(entry)).toBe('http://192.168.1.10:8096');
  });

  it('an advertised https origin rides through unchanged', () => {
    const [entry] = dedupeServers([
      c({ baseUrl: 'https://phlix.example.com:8096', host: 'phlix.example.com' }),
    ]);
    expect(serverFieldForTap(entry)).toBe('https://phlix.example.com:8096');
  });
});
