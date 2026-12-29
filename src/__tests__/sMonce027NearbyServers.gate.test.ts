/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// Gate category [S-monce-027 / finding mobile-once-028]: STRUCTURAL
// INVARIANT — legitimate. These pins hold the CROSS-SIDE contracts a mock
// render tree cannot see: the wire constants the client must share with
// phlix-server's shipped advertisements, the additive-by-law shape of the
// LoginScreen section (manual path untouched, tap fills the field VERBATIM),
// the iOS local-network declaration, and the native-module registration
// triangle. The protocol behavior itself is owned by the pure-logic suites in
// src/services/discovery/__tests__/ (fixture-driven, no live multicast).

/**
 * S-monce-027 — "Nearby servers" LAN discovery on the login screen.
 *
 * Legs:
 *   (A) wire-constant pin: the client's ST / group / port / service-type
 *       literals match the server's CURRENT composers (file:line cited in
 *       each pin) — the seat's "do not invent a protocol" law, machine-
 *       checked. If the server ever reshapes the advertisement, the matching
 *       constant here must be re-read against the cited file, never silently
 *       inherited.
 *   (B) tap-fills-verbatim law: the screen writes serverFieldForTap()'s value
 *       into the server field and NOTHING on the discovery path runs the
 *       scheme-less https upgrader (an advertised http:// origin must stay
 *       http://; audit-M6's upgrade is for hand-typed input only).
 *   (C) additive-by-law shape: the whole section renders only behind
 *       discoveryAvailable() && mode === 'signin'; the manual Server-URL
 *       input and its help copy still exist unchanged; no new TextInput was
 *       smuggled in (the autofill pins count textContentType/autoComplete).
 *   (D) the probe never throws and never auto-dials: probeNearbyServers
 *       swallows every failure into an outcome, and the only action a tap
 *       takes is setServerUrl — there is no navigation/fetch call wired to a
 *       discovered entry.
 *   (E) iOS local-network privacy: Info.plist carries
 *       NSLocalNetworkUsageDescription (pre-existing M-MOBILE-03 block — this
 *       pin keeps a future prune from silently removing it under the probe).
 *   (F) native triangle: Android package registered in MainApplication.kt,
 *       iOS bridge + Swift arm on disk, JS seam named identically on all
 *       four sides (PhlixDiscovery / runProbe).
 */

import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '..', '..');
const read = (...parts: string[]): string =>
  fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

describe('S-monce-027: "Nearby servers" LAN discovery — structural laws', () => {
  describe('(A) wire constants match the server’s shipped advertisement', () => {
    const ssdp = read('src', 'services', 'discovery', 'ssdp.ts');
    const mdns = read('src', 'services', 'discovery', 'mdns.ts');

    it('SSDP searches the DLNA MediaServer device type the server answers', () => {
      // phlix-server src/Dlna/SsdpSearchResponder.php:67 — DEVICE_TYPE and
      // the advertised-targets list (:121-130) include exactly this ST.
      expect(ssdp).toContain("'urn:schemas-upnp-org:device:MediaServer:1'");
    });

    it('SSDP group/port are the ones the server advertises on', () => {
      // phlix-server src/Dlna/SsdpAdvertiser.php:53,56 — SSDP_GROUP / SSDP_PORT.
      expect(ssdp).toContain('239.255.255.250');
      expect(ssdp).toContain('1900');
    });

    it('the Phlix discriminator covers both server USN stacks and the SERVER header', () => {
      // phlix-server: DLNA USN `uuid:PHLIXSERVER` (SsdpAdvertiser.php:83),
      // Discovery-stack USN `uuid:phlix-server-…` (SsdpDiscovery.php:200,
      // DlnaServer.php:31), SERVER header `Phlix/{version}`
      // (SsdpSearchResponder.php:242-245).
      expect(ssdp).toMatch(/phlixserver/i);
      expect(ssdp).toContain('phlix-server-');
      expect(ssdp).toContain('Phlix/');
    });

    it('mDNS asks for the service type the server publishes', () => {
      // phlix-server src/Discovery/DiscoveryManager.php:143-147 —
      // service type `_phlix._tcp.local.`, TXT `serverId=`/`friendlyName=`.
      expect(mdns).toContain('_phlix._tcp');
      expect(mdns).toContain('friendlyName');
      // phlix-server src/Discovery/Mdns/MdnsSocket.php:28,31 — group/port.
      expect(mdns).toContain('224.0.0.251');
      expect(mdns).toContain('5353');
    });

    it('the search window respects the server’s MX clamp (answers land ≤5s of MX)', () => {
      // phlix-server SsdpSearchResponder.php:95 clamps MX to 5; the client
      // asks for MX 2 and the orchestrator's window must cover it.
      expect(ssdp).toMatch(/SEARCH_MX_SECONDS\s*=\s*2/);
      const probe = read('src', 'services', 'discovery', 'probe.ts');
      const m = probe.match(/PROBE_TIMEOUT_MS\s*=\s*(\d+)/);
      expect(m).not.toBeNull();
      expect(Number(m?.[1])).toBeGreaterThanOrEqual(2500);
    });
  });

  describe('(B) tap-fills-verbatim law', () => {
    it('the screen fills the server field with serverFieldForTap(), verbatim', () => {
      const screen = read('src', 'screens', 'LoginScreen.tsx');
      expect(screen).toContain('setServerUrl(serverFieldForTap(entry))');
    });

    it('serverFieldForTap does NOT run the https upgrader', () => {
      // audit-M6's scheme-less→https law is for TYPED input; an advertised
      // origin already carries its scheme and must survive untouched.
      const reducer = read('src', 'services', 'discovery', 'reducer.ts');
      const tapBody = reducer.slice(reducer.indexOf('export function serverFieldForTap'));
      expect(tapBody).not.toContain('normalizeServerUrl');
      expect(tapBody).toContain('entry.baseUrl');
    });
  });

  describe('(C) additive-by-law shape', () => {
    const screen = read('src', 'screens', 'LoginScreen.tsx');

    it('the section renders only behind native availability + sign-in mode', () => {
      expect(screen).toContain('showDiscovery && mode === \'signin\'');
      expect(screen).toContain('const showDiscovery = discoveryAvailable();');
    });

    it('the manual Server-URL input and its help copy are unchanged', () => {
      expect(screen).toContain('placeholder="https://phlix.example.com:8096"');
      expect(screen).toContain('No prefix connects over https');
    });

    it('no new TextInput was smuggled into the form (autofill-pin census)', () => {
      // loginScreen.gate.test.ts pins textContentType/autoComplete at
      // EXACTLY 3 each; discovery adds buttons, not fields.
      expect(screen.match(/textContentType=/g)).toHaveLength(3);
      expect(screen.match(/autoComplete=/g)).toHaveLength(3);
    });

    it('the discovery handlers add no third auth-store loading gate', () => {
      // The gate test pins `if (useAuthStore.getState().isLoading)` at
      // exactly two occurrences (handleLogin/handleSignup).
      const occurrences = screen.match(/if \(useAuthStore\.getState\(\)\.isLoading\)/g);
      expect(occurrences).toHaveLength(2);
    });
  });

  describe('(D) never throws, never auto-dials', () => {
    it('probeNearbyServers swallows every failure into an outcome', () => {
      const probe = read('src', 'services', 'discovery', 'probe.ts');
      // The catch is unconditional (no re-throw), and permission is the only
      // distinguished failure.
      expect(probe).toContain('permissionDenied: code === \'E_DISCOVERY_PERM\'');
      expect(probe).not.toMatch(/catch[^}]*throw/);
    });

    it('a discovered row does nothing but fill the field', () => {
      const screen = read('src', 'screens', 'LoginScreen.tsx');
      const section = screen.slice(
        screen.indexOf('showDiscovery && mode'),
        screen.indexOf('<Text style={styles.inputLabel}>Username</Text>')
      );
      // No navigation, no fetch, no handleLogin call inside the section.
      expect(section).not.toContain('navigation');
      expect(section).not.toContain('fetch(');
      expect(section).not.toContain('handleLogin');
    });
  });

  describe('(E) iOS local-network privacy declaration', () => {
    it('Info.plist carries NSLocalNetworkUsageDescription', () => {
      // Pre-existing M-MOBILE-03 block (ios/PhlixMobile/Info.plist:94); this
      // pin exists because the probe now DEPENDS on it at runtime.
      const plist = read('ios', 'PhlixMobile', 'Info.plist');
      expect(plist).toContain('NSLocalNetworkUsageDescription');
    });
  });

  describe('(F) native-module triangle', () => {
    it('Android: package registered in MainApplication', () => {
      const app = read(
        'android', 'app', 'src', 'main', 'java', 'com', 'phlixmobile', 'MainApplication.kt'
      );
      expect(app).toContain('import com.phlixmobile.discovery.PhlixDiscoveryPackage');
      expect(app).toContain('add(PhlixDiscoveryPackage())');
    });

    it('Android: the module name and method match the JS contract', () => {
      const mod = read(
        'android', 'app', 'src', 'main', 'java', 'com', 'phlixmobile',
        'discovery', 'PhlixDiscoveryModule.kt'
      );
      expect(mod).toContain('"PhlixDiscovery"');
      expect(mod).toContain('fun runProbe(');
    });

    it('iOS: bridge and Swift arm exist with the matching selector', () => {
      const bridge = read('ios', 'LocalPods', 'PhlixPlayer', 'PhlixDiscovery.m');
      expect(bridge).toContain('RCT_EXTERN_MODULE(PhlixDiscovery');
      expect(bridge).toContain('runProbe:');
      const swift = read('ios', 'LocalPods', 'PhlixPlayer', 'PhlixDiscovery.swift');
      expect(swift).toContain('@objc(PhlixDiscovery)');
      expect(swift).toContain('@objc(runProbe:timeoutMs:resolver:rejecter:)');
    });

    it('JS: the seam declares the same module and method', () => {
      const seam = read('src', 'native', 'PhlixDiscovery.ts');
      expect(seam).toContain('PhlixDiscovery');
      expect(seam).toContain('runProbe');
      const types = read('src', 'native', 'types.ts');
      expect(types).toContain('PhlixDiscoveryInterface');
    });
  });
});
