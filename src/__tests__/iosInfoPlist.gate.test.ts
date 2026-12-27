/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/iosInfoPlist.gate.test.ts
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Config/manifest/version equivalence pin against a data file
// that IS the source of truth; no runtime render expresses the equality.
// Not a behavior proxy.

/**
 * fs-gate precedent: androidPermissions.gate.test.ts / versionSync.test.ts.
 * Review mobile__casualgamer #3 (MAJORS): iOS 14+ gates LOCAL-NETWORK access
 * through a TCC-style privacy prompt keyed on NSLocalNetworkUsageDescription.
 * That gate is separate from App Transport Security — the plist's
 * NSAllowsLocalNetworking (MOB-9) lifts ATS for LAN hosts, but it does NOT
 * supply the usage-description string, so without this key the prompt
 * cannot appear and connections to LAN server addresses are silently denied
 * on modern iOS. Second pin guards
 * the class of defect already trimmed once (empty-string
 * NSLocationWhenInUseUsageDescription, M-MOBILE-17): a declared usage
 * description that is blank is worse than none — it ships a prompt with no
 * purpose text.
 *
 * MOB-9 (round-2026-11-11, Major): the ATS dict is pinned to
 * NSAllowsLocalNetworking=true with NO NSAllowsArbitraryLoads — arbitrary
 * loads let any internet FQDN ride plaintext http; local networking exempts
 * only IP literals / .local / single-label LAN hosts (WAN-refusal posture).
 *
 * S-native-10c (phlix-mobile-native-006 part 3/3): the background-transfer
 * leg pins UIBackgroundModes to carry BOTH audio and fetch, and every
 * declared value to sit inside Apple's fourteen documented modes — the
 * invented-transfer-value class (there is no download mode; relaunch is
 * daemon-driven) stays convicted. Mutation-proven both ways.
 */
import fs from 'fs';
import path from 'path';

const plist = fs.readFileSync(
  path.resolve(__dirname, '../../ios/PhlixMobile/Info.plist'),
  'utf8'
);

describe('ios/PhlixMobile/Info.plist local-network privacy (review mobile__casualgamer #3)', () => {
  it('declares NSLocalNetworkUsageDescription with a real purpose string', () => {
    const match = plist.match(
      /<key>NSLocalNetworkUsageDescription<\/key>\s*<string>([^<]*)<\/string>/
    );
    expect(match).not.toBeNull();
    expect((match as RegExpMatchArray)[1].trim()).not.toBe('');
  });

  it('carries no empty NS*UsageDescription string (blank prompt class)', () => {
    const offenders: string[] = [];
    const pattern = /<key>(NS\w*UsageDescription)<\/key>\s*<string>([^<]*)<\/string>/g;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(plist)) !== null) {
      if (m[2].trim() === '') {
        offenders.push(m[1]);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('ios/PhlixMobile/Info.plist biometric privacy (review mobile-native-004 / S-mnative-004)', () => {
  it('declares NSFaceIDUsageDescription with a real purpose string (Face ID gate can arm)', () => {
    // The keychain vault's biometric marker slot is written under
    // ACCESS_CONTROL.BIOMETRY_ANY (SecureStorage.enableBiometric). iOS
    // refuses the Local Authentication read for a bundle that never
    // declared why it needs biometry, so without this key the biometric
    // switch could never arm on any device. Blank is worse than absent
    // (ships a prompt with no purpose text) — the sweep above covers
    // blankness; this pin is the existence half.
    const match = plist.match(
      /<key>NSFaceIDUsageDescription<\/key>\s*<string>([^<]*)<\/string>/
    );
    expect(match).not.toBeNull();
    expect((match as RegExpMatchArray)[1].trim()).not.toBe('');
  });
});

describe('ios/PhlixMobile/Info.plist ATS posture (MOB-9)', () => {
  const atsMatch = plist.match(
    /<key>NSAppTransportSecurity<\/key>\s*<dict>([\s\S]*?)<\/dict>/
  );

  it('declares an NSAppTransportSecurity dict', () => {
    expect(atsMatch).not.toBeNull();
  });

  it('allows local networking (LAN http) via NSAllowsLocalNetworking=true', () => {
    const ats = (atsMatch as RegExpMatchArray)[1];
    expect(ats).toMatch(/<key>NSAllowsLocalNetworking<\/key>\s*<true\/>/);
  });

  it('never re-opens arbitrary loads anywhere in the plist (WAN plaintext refusal)', () => {
    // Keys only — the explanatory XML comment may name the retired key.
    expect(plist).not.toMatch(/<key>NSAllowsArbitraryLoads\w*<\/key>/);
    expect(plist).not.toMatch(/<key>NSExceptionDomains<\/key>/);
  });
});

describe('ios/PhlixMobile/Info.plist export compliance (review phlix-mobile-once-052)', () => {
  it('declares ITSAppUsesNonExemptEncryption=false (no per-upload prompt)', () => {
    // App Store Connect re-asks the export-compliance question on EVERY
    // upload unless the bundle declares its encryption posture. Phlix's
    // crypto is OS-provided only (keychain, passkeys, SecRandomCopyBytes —
    // all exemption-eligible), so the honest declaration is present AND
    // false: a missing key re-opens the prompt, a <true/> would misstate
    // the posture. Pin binds the exact boolean, not mere presence.
    const match = plist.match(
      /<key>ITSAppUsesNonExemptEncryption<\/key>\s*<(true|false)\/>/
    );
    expect(match).not.toBeNull();
    expect((match as RegExpMatchArray)[1]).toBe('false');
  });
});

describe('ios/PhlixMobile/Info.plist background transfer mode (S-native-10 / phlix-mobile-native-006)', () => {
  // Apple's documented UIBackgroundModes value set. There is deliberately
  // NO download/background-transfer value: relaunch of a background
  // URLSession is daemon-driven. 'fetch' is the closest DECLARED mode for
  // continuing network content retrieval and is the entry the plan
  // mandates; anything outside this list fails App Store validation.
  const DOCUMENTED_MODES = [
    'audio',
    'bluetooth-central',
    'bluetooth-peripheral',
    'external-accessory',
    'fetch',
    'location',
    'nearby-interaction',
    'network-authentication',
    'newsstand-content',
    'processing',
    'push-to-talk',
    'remote-notification',
    'screen-capture',
    'voip',
  ];

  function backgroundModes(): string[] {
    const match = plist.match(
      /<key>UIBackgroundModes<\/key>\s*<array>([\s\S]*?)<\/array>/
    );
    expect(match).not.toBeNull(); // key + array must exist: fail loud
    return Array.from(
      (match as RegExpMatchArray)[1].matchAll(/<string>([^<]*)<\/string>/g),
    ).map((m) => m[1]);
  }

  it('declares BOTH audio and fetch in UIBackgroundModes (download survival arm)', () => {
    const modes = backgroundModes();
    expect(modes).toContain('audio');
    expect(modes).toContain('fetch');
  });

  it('every declared UIBackgroundModes value is an Apple-documented one (no invented transfer mode)', () => {
    const offenders = backgroundModes().filter(
      (mode) => !DOCUMENTED_MODES.includes(mode),
    );
    expect(offenders).toEqual([]);
  });
});
