/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/discovery/__tests__/ssdp.test.ts
//
// S-monce-027: the SSDP parser, driven by CAPTURED FIXTURES — every datagram
// below is byte-framed from the server's own composers on master
// 2026-12-29 (SsdpSearchResponder::buildResponse(),
// SsdpAdvertiser::sendNotify(), Discovery\Ssdp\SsdpSocket::buildNotify()), so
// a green suite here means the client parses what the server actually
// broadcasts. No live multicast runs on this box; the on-device leg is
// DV-004 in docs/device-verification.md.

import {
  buildMSearch,
  isPhlixAdvertised,
  locationOrigin,
  parseSsdpDatagram,
  SEARCH_TARGET,
  SSDP_MULTICAST_ADDRESS,
  SSDP_PORT,
} from '../ssdp';

/** Frame a 200 OK exactly as SsdpSearchResponder::buildResponse() composes it. */
function ok200(target: string, usn: string, location: string): string {
  return (
    'HTTP/1.1 200 OK\r\n' +
    'CACHE-CONTROL: max-age=1800\r\n' +
    'DATE: Mon, 29 Dec 2026 12:00:00 GMT\r\n' +
    'EXT:\r\n' +
    `LOCATION: ${location}\r\n` +
    'SERVER: Linux/1.0 UPnP/1.0 Phlix/2.4.0\r\n' +
    `ST: ${target}\r\n` +
    `USN: ${usn}\r\n` +
    '\r\n'
  );
}

/** Frame an alive NOTIFY exactly as SsdpAdvertiser::sendNotify() composes it. */
function notifyAlive(target: string, usn: string, location: string): string {
  return (
    'NOTIFY * HTTP/1.1\r\n' +
    `HOST: ${SSDP_MULTICAST_ADDRESS}:${SSDP_PORT}\r\n` +
    'CACHE-CONTROL: max-age=1800\r\n' +
    `NT: ${target}\r\n` +
    'NTS: ssdp:alive\r\n' +
    `LOCATION: ${location}\r\n` +
    'SERVER: Linux/1.0 UPnP/1.0 Phlix/2.4.0\r\n' +
    `USN: ${usn}\r\n` +
    '\r\n'
  );
}

// The DLNA stack's USN (SsdpAdvertiser::USN) and the Discovery stack's
// (SsdpDiscovery.php:200) — both are Phlix and must be accepted.
const DLNA_USN = 'uuid:PHLIXSERVER';
const DISCOVERY_USN = 'uuid:phlix-server-0f6f3a8c-1f1e-4b5c-9c3a-7c2b1d0e9f88';
const LOCATION = 'http://192.168.1.10:8096/dlna/description.xml';

describe('buildMSearch (S-monce-027)', () => {
  it('names the device type the server answers to and the group it listens on', () => {
    const m = buildMSearch();
    expect(m).toContain(`ST: ${SEARCH_TARGET}\r\n`);
    expect(m).toContain(`HOST: ${SSDP_MULTICAST_ADDRESS}:${SSDP_PORT}\r\n`);
    // The responder requires MAN exactly (SsdpSearchResponder.php:135-177).
    expect(m).toContain('MAN: "ssdp:discover"\r\n');
    expect(m).toMatch(/^M-SEARCH \* HTTP\/1\.1\r\n/);
    expect(m.endsWith('\r\n\r\n')).toBe(true);
  });

  it('asks an MX the server will honor (clamped to 5)', () => {
    const mx = Number(/MX: (\d+)/.exec(buildMSearch())?.[1]);
    expect(mx).toBeGreaterThanOrEqual(1);
    expect(mx).toBeLessThanOrEqual(5);
  });
});

describe('parseSsdpDatagram — 200 OK search responses', () => {
  it('accepts a Phlix DLNA MediaServer reply and keeps the LOCATION origin', () => {
    const c = parseSsdpDatagram(ok200(SEARCH_TARGET, `${DLNA_USN}::${SEARCH_TARGET}`, LOCATION));
    expect(c).not.toBeNull();
    expect(c?.source).toBe('ssdp-200');
    // The login field wants the ROOT, not the description path.
    expect(c?.baseUrl).toBe('http://192.168.1.10:8096');
    expect(c?.host).toBe('192.168.1.10');
    expect(c?.port).toBe(8096);
    expect(c?.st).toBe(SEARCH_TARGET);
    expect(c?.maxAgeSec).toBe(1800);
    expect(c?.serverHeader).toBe('Linux/1.0 UPnP/1.0 Phlix/2.4.0');
  });

  it('accepts every target the responder echoes (one per advertisedTargets entry)', () => {
    // SsdpSearchResponder::advertisedTargets(): rootdevice, the bare USN, the
    // device type, and the two service types — all five arrive on the wire for
    // an ssdp:all search and all five are the same server.
    const targets = [
      'upnp:rootdevice',
      DLNA_USN,
      SEARCH_TARGET,
      'urn:schemas-upnp-org:service:ContentDirectory:1',
      'urn:schemas-upnp-org:service:ConnectionManager:1',
    ];
    for (const t of targets) {
      const usn = t === DLNA_USN ? DLNA_USN : `${DLNA_USN}::${t}`;
      const c = parseSsdpDatagram(ok200(t, usn, LOCATION));
      expect(c?.baseUrl).toBe('http://192.168.1.10:8096');
    }
  });

  it('accepts the Discovery-stack USN prefix too', () => {
    const c = parseSsdpDatagram(
      ok200(SEARCH_TARGET, `${DISCOVERY_USN}::${SEARCH_TARGET}`, LOCATION)
    );
    expect(c?.baseUrl).toBe('http://192.168.1.10:8096');
  });

  it('splits a bracketed IPv6 LOCATION into host and port (S-monce-027 round 1)', () => {
    // The round-1 regex stopped at the first colon inside the literal:
    // `http://[fe80::1]:8096` parsed host `[fe80` with the port group
    // unparticipating → port 80, and two IPv6 servers collapsed into one
    // dedupe id. The server's own composer emits IPv4 today
    // (SsdpAdvertiser.php:981-985), so this pins parser shape, not live
    // impact — the reducer's IPv6 leg hand-built the host and never drove
    // this path.
    const c = parseSsdpDatagram(
      ok200(
        SEARCH_TARGET,
        `${DLNA_USN}::${SEARCH_TARGET}`,
        'http://[fe80::1]:8096/dlna/description.xml'
      )
    );
    expect(c?.baseUrl).toBe('http://[fe80::1]:8096');
    expect(c?.host).toBe('fe80::1');
    expect(c?.port).toBe(8096);
    // A bracketed literal with no explicit port falls to the scheme default,
    // and a second IPv6 server stays distinct from the first.
    const c2 = parseSsdpDatagram(ok200(SEARCH_TARGET, DLNA_USN, 'http://[fe80::2]/desc.xml'));
    expect(c2?.host).toBe('fe80::2');
    expect(c2?.port).toBe(80);
  });

  it('ignores a NON-Phlix MediaServer (a Jellyfin/Plex/minidlna box)', () => {
    const foreign =
      'HTTP/1.1 200 OK\r\n' +
      'CACHE-CONTROL: max-age=1800\r\n' +
      'LOCATION: http://192.168.1.20:8096/description.xml\r\n' +
      'SERVER: Ubuntu/16.04 DLNADOC/1.50 UPnP/1.0 MiniDLNA/1.3.2\r\n' +
      `ST: ${SEARCH_TARGET}\r\n` +
      'USN: uuid:8f5a6b7c-1111-2222-3333-444455556666\r\n' +
      '\r\n';
    expect(parseSsdpDatagram(foreign)).toBeNull();
  });

  it('rejects a LOCATION that is not a plain http(s) origin', () => {
    for (const bad of [
      'ftp://192.168.1.10:8096/x.xml',
      'http://192.168.1.10:8096@evil.example/x.xml',
      'http:///x.xml',
      'not-a-url',
      '',
    ]) {
      expect(parseSsdpDatagram(ok200(SEARCH_TARGET, DLNA_USN, bad))).toBeNull();
    }
  });

  it('rejects a reply with no LOCATION at all', () => {
    const noLoc =
      'HTTP/1.1 200 OK\r\n' +
      'SERVER: Linux/1.0 UPnP/1.0 Phlix/2.4.0\r\n' +
      `ST: ${SEARCH_TARGET}\r\n` +
      `USN: ${DLNA_USN}\r\n\r\n`;
    expect(parseSsdpDatagram(noLoc)).toBeNull();
  });
});

describe('parseSsdpDatagram — NOTIFY announcements', () => {
  it('accepts an ssdp:alive NOTIFY and tags the source', () => {
    const c = parseSsdpDatagram(
      notifyAlive(SEARCH_TARGET, `${DLNA_USN}::${SEARCH_TARGET}`, LOCATION)
    );
    expect(c?.source).toBe('ssdp-notify');
    expect(c?.baseUrl).toBe('http://192.168.1.10:8096');
    // A NOTIFY names the target in NT, not ST.
    expect(c?.st).toBe(SEARCH_TARGET);
  });

  it('drops an ssdp:byebye (the server going away is not a discovery)', () => {
    const byebye = notifyAlive(SEARCH_TARGET, DLNA_USN, LOCATION).replace(
      'NTS: ssdp:alive',
      'NTS: ssdp:byebye'
    );
    expect(parseSsdpDatagram(byebye)).toBeNull();
  });

  it('never mistakes another control point’s M-SEARCH for a device', () => {
    // The server's own docblock calls this exact hazard out
    // (SsdpSearchResponder.php:353-358): a NOTIFY/M-SEARCH carries USN/NT/
    // LOCATION-shaped headers and must not parse as a discovered device.
    expect(parseSsdpDatagram(buildMSearch())).toBeNull();
  });
});

describe('parseSsdpDatagram — malformed / hostile datagrams', () => {
  it('tolerates bare-LF framing and odd casing', () => {
    const c = parseSsdpDatagram(
      'HTTP/1.1 200 OK\nlocation: ' + LOCATION + '\nserver: Linux/1.0 UPnP/1.0 Phlix/2.4.0\nst: ' +
        SEARCH_TARGET + '\nusn: ' + DLNA_USN + '\n\n'
    );
    expect(c?.baseUrl).toBe('http://192.168.1.10:8096');
  });

  it('returns null on junk without throwing', () => {
    for (const junk of ['', '\r\n\r\n', 'garbage', 'HTTP/1.1 200 OK\r\n\r\n']) {
      expect(() => parseSsdpDatagram(junk)).not.toThrow();
      expect(parseSsdpDatagram(junk)).toBeNull();
    }
  });

  it('caps the header walk at the server’s own datagram bound', () => {
    // A 2048-byte prefix of an alive NOTIFY still parses (the headers we need
    // ride in the first few hundred bytes); the walk never sees the tail.
    const big = notifyAlive(SEARCH_TARGET, DLNA_USN, LOCATION) + 'X'.repeat(4096);
    expect(parseSsdpDatagram(big)?.baseUrl).toBe('http://192.168.1.10:8096');
  });
});

describe('locationOrigin', () => {
  it('keeps scheme/host/port and drops the path', () => {
    expect(locationOrigin('http://192.168.1.10:8096/dlna/description.xml')).toBe(
      'http://192.168.1.10:8096'
    );
    expect(locationOrigin('https://phlix.lan:8443/x.xml')).toBe('https://phlix.lan:8443');
    expect(locationOrigin('http://192.168.1.10/')).toBe('http://192.168.1.10');
  });

  it('refuses userinfo, odd schemes and non-URLs', () => {
    expect(locationOrigin('http://u:p@192.168.1.10:8096/x')).toBeNull();
    expect(locationOrigin('file:///etc/passwd')).toBeNull();
    expect(locationOrigin(undefined)).toBeNull();
  });
});

describe('isPhlixAdvertised', () => {
  it('matches the SERVER header shape serverHeader() composes', () => {
    expect(isPhlixAdvertised('Linux/1.0 UPnP/1.0 Phlix/2.4.0', undefined)).toBe(true);
    expect(isPhlixAdvertised('Darwin/1.0 UPnP/1.0 Phlix/1.0.0', undefined)).toBe(true);
  });

  it('matches both USN prefixes', () => {
    expect(isPhlixAdvertised(undefined, 'uuid:PHLIXSERVER::upnp:rootdevice')).toBe(true);
    expect(isPhlixAdvertised(undefined, 'uuid:phlix-server-abc')).toBe(true);
  });

  it('refuses near-misses', () => {
    expect(isPhlixAdvertised('Linux/1.0 UPnP/1.0 Phlixia/9', undefined)).toBe(false);
    expect(isPhlixAdvertised(undefined, 'uuid:PHLIX')).toBe(false);
    expect(isPhlixAdvertised(undefined, 'PHLIXSERVER')).toBe(false);
    expect(isPhlixAdvertised(undefined, undefined)).toBe(false);
  });
});
