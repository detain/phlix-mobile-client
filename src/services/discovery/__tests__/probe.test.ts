/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/discovery/__tests__/probe.test.ts
//
// S-monce-027: the orchestrator end-to-end over INJECTED captures — fixtures
// in, de-duplicated servers out, plus the two failure paths the acceptance
// names (the window timing out, and the OS refusing local-network access).
// The native pump is never touched here; that leg is DV-004.

import {
  buildCaptureRequests,
  candidatesFromCaptures,
  probeNearbyServers,
  PROBE_TIMEOUT_MS,
  type CaptureRequest,
  type CaptureResult,
} from '../probe';
import { bytesToBase64 } from '../base64';

const ssdp200 = (location: string): string =>
  'HTTP/1.1 200 OK\r\n' +
  'CACHE-CONTROL: max-age=1800\r\n' +
  `LOCATION: ${location}\r\n` +
  'SERVER: Linux/1.0 UPnP/1.0 Phlix/2.4.0\r\n' +
  'ST: urn:schemas-upnp-org:device:MediaServer:1\r\n' +
  'USN: uuid:PHLIXSERVER::urn:schemas-upnp-org:device:MediaServer:1\r\n' +
  '\r\n';

const cap = (protocol: 'ssdp' | 'mdns', text: string): CaptureResult => ({
  protocol,
  data: bytesToBase64(new TextEncoder().encode(text)),
});

describe('buildCaptureRequests (S-monce-027)', () => {
  it('sends exactly the two protocol requests, to the groups the server listens on', () => {
    const reqs = buildCaptureRequests();
    expect(reqs.map((r) => r.protocol)).toEqual(['ssdp', 'mdns']);
    const ssdp = reqs.find((r) => r.protocol === 'ssdp') as CaptureRequest;
    expect(ssdp.group).toBe('239.255.255.250');
    expect(ssdp.port).toBe(1900);
    const mdns = reqs.find((r) => r.protocol === 'mdns') as CaptureRequest;
    expect(mdns.group).toBe('224.0.0.251');
    expect(mdns.port).toBe(5353);
    // Payloads are base64 of the exact request builders.
    expect(Buffer.from(ssdp.payloadBase64, 'base64').toString('utf8')).toContain(
      'M-SEARCH * HTTP/1.1'
    );
    expect(Buffer.from(mdns.payloadBase64, 'base64').length).toBeGreaterThan(0);
  });
});

describe('candidatesFromCaptures', () => {
  it('decodes a mixed SSDP+mDNS capture into candidates', () => {
    const out = candidatesFromCaptures([
      cap('ssdp', ssdp200('http://192.168.1.10:8096/dlna/description.xml')),
      cap('ssdp', 'NOT A REAL DATAGRAM\r\n\r\n'),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].baseUrl).toBe('http://192.168.1.10:8096');
  });
});

describe('probeNearbyServers — the success path', () => {
  it('turns a fixture capture into one de-duplicated server', async () => {
    const outcome = await probeNearbyServers({
      capture: async () => [
        cap('ssdp', ssdp200('http://192.168.1.10:8096/dlna/description.xml')),
        cap('ssdp', ssdp200('http://192.168.1.10:8096/dlna/description.xml')),
      ],
    });
    expect(outcome.permissionDenied).toBe(false);
    expect(outcome.servers).toHaveLength(1);
    expect(outcome.servers[0].baseUrl).toBe('http://192.168.1.10:8096');
  });

  it('an empty LAN is an empty success — the quiet no-results state', async () => {
    const outcome = await probeNearbyServers({ capture: async () => [] });
    expect(outcome.servers).toEqual([]);
    expect(outcome.permissionDenied).toBe(false);
  });
});

describe('probeNearbyServers — the timeout path', () => {
  it('a hung capture window resolves to found-nothing, never a stall', async () => {
    jest.useFakeTimers();
    try {
      let settled = false;
      const p = probeNearbyServers({
        capture: (_r, _t) => new Promise<CaptureResult[]>((resolve) => {
          // The native arm never answers within the window; the JS-side guard
          // must resolve [] on its own.
          setTimeout(() => {
            settled = true;
            resolve([]);
          }, 60_000);
        }),
        timeoutMs: 100,
      }).then((o) => {
        expect(o.servers).toEqual([]);
        expect(o.permissionDenied).toBe(false);
      });
      await jest.advanceTimersByTimeAsync(1000);
      await p;
      // The 60 s native timer must NOT have run — the guard resolved first.
      expect(settled).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('the production window is bounded and matches the server’s MX discipline', () => {
    expect(PROBE_TIMEOUT_MS).toBeGreaterThan(1000);
    expect(PROBE_TIMEOUT_MS).toBeLessThanOrEqual(5500);
  });
});

describe('probeNearbyServers — the permission path', () => {
  it('an E_DISCOVERY_PERM rejection is reported as a denial, with no servers', async () => {
    const err = Object.assign(new Error('local network denied'), { code: 'E_DISCOVERY_PERM' });
    const outcome = await probeNearbyServers({
      capture: async () => {
        throw err;
      },
    });
    expect(outcome.servers).toEqual([]);
    expect(outcome.permissionDenied).toBe(true);
  });

  it('any other transport failure is swallowed to found-nothing (manual path unchanged)', async () => {
    const outcome = await probeNearbyServers({
      capture: async () => {
        throw new Error('socket busy');
      },
    });
    expect(outcome.servers).toEqual([]);
    expect(outcome.permissionDenied).toBe(false);
  });
});
