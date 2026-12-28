/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMonce003PlatformPasskeyEntitlement.gate.test.ts
//
// Gate category: STRUCTURAL INVARIANT — legitimate. iOS platform passkeys are
// a codesigning fact no JS renderer can execute (the file under ceremony,
// PhlixWebAuthn.swift, carries the UNTESTED-in-CI device-only disclosure), so
// following the recorded cure used by sMnative028IsSupportedLaws.gate.test.ts
// and sNative14WebAuthnLaws.gate.test.ts the law rides here as a fail-loud
// source-shape pin battery over the REAL entitlements file, the REAL pbxproj,
// the REAL Swift bridge — plus the CI-executable JS half, which runs the pure
// helper and the service gate for real. `codeLines()` strips comments first,
// so prose can never satisfy a CODE pin.
//
// S-monce-003 (finding mobile-once-002, owner ruling 2026-12-27 n22: bulk go
// — build-out preference): the chosen law is option (b) of the acceptance —
// gate isSupported() on entitlement capability and route non-entitled rpIds to
// security-key/hybrid only, hiding the platform option — NOT option (a)'s
// scope-to-official-hosting-only with the UI still offering the ceremony.
// The entitlement itself is real either way: a `webcredentials:phlix.app`
// Associated Domains entry wired through CODE_SIGN_ENTITLEMENTS in BOTH
// target configurations. Without an app-side entitlement every store-signed
// platform ceremony is dead on arrival no matter what the server's AASA says.
//
// Legs:
//   (1) the entitlement file exists, parses, and carries EXACTLY ONE
//       `webcredentials:` entry — `phlix.app` — under the
//       com.apple.developer.associated-domains key (comments stripped first,
//       so the docblock's own mentions can never satisfy the count).
//   (2) the pbxproj really wires it: exactly two CODE_SIGN_ENTITLEMENTS
//       settings (Debug + Release target configs), both naming the file's
//       path, plus the PBXFileReference and the group child — a setting
//       pointing at a file Xcode never sees is decoration.
//   (3) three mirrors, one list: the entitlements domain, the Swift constant
//       `entitledPlatformPasskeyDomain` and the JS
//       ENTITLED_PLATFORM_PASSKEY_DOMAINS are equal — add a domain on one
//       side alone and this leg fails loud.
//   (4) the JS coverage law EXECUTES: platformPasskeyEntitledForHost is
//       Apple's Associated Domains rule — equality plus ANY-depth subdomain
//       ride — and NOT the bounded one-label suffix of the rpId binding
//       matcher (a suffix-lookalike like `phlix.app.evil.example` or
//       `evilphlix.app` is refused).
//   (5) the JS gate (option (b)'s hide-the-affordance half) EXECUTES ON iOS:
//       webAuthnService.isSupported() answers false for a connected host
//       outside the entitlement WITHOUT consulting the native module, and
//       passes the native answer through for an entitled host (apex or
//       subdomain).
//   (5b) the entitlement arm is iOS-only (r1 fix round, major): an Associated
//       Domains entitlement is an Apple codesigning fact with no Android
//       counterpart, so under Platform.OS === 'android' a self-hosted host
//       must still reach the native Credential-Manager probe and pass its
//       answer through, in both directions (true and false).
//   (6) the Swift bridge enforces the same list fail-closed: `entitledDomainCovers`
//       is defined once and called by BOTH ceremonies, after the S-native-15
//       binding refusal and before any provider is constructed; the single
//       `rp_id_not_entitled` door rejects through `rejectNotEntitled` with a
//       self-describing message that the REAL pure helper
//       `webauthnErrorMessage` classifies as the passkeys-unavailable
//       sentence (never the cancel sentence).
//   (7) the docs name the APP-SIDE duty (the acceptance's last clause): both
//       README.md and .claude/rules/native-modules.md carry
//       CODE_SIGN_ENTITLEMENTS + webcredentials:phlix.app + the hybrid
//       routing law. Prose is pinned only HERE, where prose is the
//       deliverable.

import { existsSync, readFileSync } from 'fs';
import * as path from 'path';
import { Platform } from 'react-native';
import {
  ENTITLED_PLATFORM_PASSKEY_DOMAINS,
  platformPasskeyEntitledForHost,
  webAuthnService,
} from '../services/WebAuthnService';
import { getApiBaseUrl } from '../api/client';
import * as PhlixWebAuthn from '../native/PhlixWebAuthn';
import { webauthnErrorMessage } from '../screens/webauthn/webauthnHelpers';

jest.mock('../api/client', () => ({
  ...jest.requireActual('../api/client'),
  getApiBaseUrl: jest.fn(() => 'https://phlix.app/api/v1'),
}));

jest.mock('../native/PhlixWebAuthn', () => ({
  __esModule: true,
  isSupported: jest.fn(),
  register: jest.fn(),
  authenticate: jest.fn(),
}));

const mockedNative = PhlixWebAuthn as jest.Mocked<typeof PhlixWebAuthn>;
const mockedApiBaseUrl = getApiBaseUrl as jest.MockedFunction<
  typeof getApiBaseUrl
>;

const realOS = Platform.OS;

// Platform.ios.js exposes OS as a plain property, but flip it through
// defineProperty anyway — the recorded precedent (PhlixPhotoSaver.test.ts)
// shows a bare assignment can be silently ignored once the module is
// transpiled, and a leg that never changes platform proves nothing.
function setPlatformOS(os: 'android' | 'ios'): void {
  Object.defineProperty(Platform, 'OS', {
    value: os,
    writable: true,
    configurable: true,
    enumerable: true,
  });
}

afterAll(() => {
  // Same narrowing the PhlixPhotoSaver.test.ts precedent uses: this suite
  // only ever flips between the two mobile platforms.
  setPlatformOS(realOS as 'android' | 'ios');
});

const IOS = path.join(__dirname, '..', '..', 'ios');
const ENTITLEMENTS = path.join(
  IOS,
  'PhlixMobile',
  'PhlixMobile.entitlements',
);
const PBXPROJ = path.join(
  IOS,
  'PhlixMobile.xcodeproj',
  'project.pbxproj',
);
const SWIFT = path.join(
  IOS,
  'LocalPods',
  'PhlixPlayer',
  'PhlixWebAuthn.swift',
);

function read(label: string, file: string): string {
  if (!existsSync(file)) {
    throw new Error(
      `s-monce-003 entitlement pin cannot be measured: ${label} is missing — FAIL LOUD.`,
    );
  }
  return readFileSync(file, 'utf8');
}

/** Strip whole-line comments so prose never satisfies a code-shape pin. */
function codeLines(body: string): string {
  return body
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//') && !l.trimStart().startsWith('*'))
    .join('\n');
}

/** Collapse whitespace (and comment markers) so wrapped prose reads. */
function prose(src: string): string {
  return src
    .replace(/^\s*\/\/\/?/gm, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/** The webcredentials domains actually carried by the entitlements file. */
function entitledDomainsFromPlist(): string[] {
  // XML comments first: the file's own docblock names the law and must not
  // double-count as entries.
  const stripped = read('PhlixMobile.entitlements', ENTITLEMENTS).replace(
    /<!--[\s\S]*?-->/g,
    '',
  );
  const keyCount = (
    stripped.match(/<key>com\.apple\.developer\.associated-domains<\/key>/g) ?? []
  ).length;
  expect(keyCount).toBe(1);
  const array = stripped.match(
    /<key>com\.apple\.developer\.associated-domains<\/key>\s*<array>([\s\S]*?)<\/array>/,
  );
  expect(array).not.toBeNull();
  const entries = [...(array as RegExpMatchArray)[1].matchAll(/<string>([^<]*)<\/string>/g)].map(
    (m) => m[1].trim(),
  );
  // Every entry in THIS key must be a webcredentials association — no other
  // domain family sneaks a free pass into the passkey law.
  for (const entry of entries) {
    expect(entry.startsWith('webcredentials:')).toBe(true);
  }
  return entries.map((e) => e.slice('webcredentials:'.length).toLowerCase());
}

describe('PhlixMobile.entitlements — one real webcredentials entitlement (S-monce-003 leg 1)', () => {
  it('(1) the file carries exactly one webcredentials entry: phlix.app', () => {
    expect(existsSync(ENTITLEMENTS)).toBe(true);
    expect(entitledDomainsFromPlist()).toEqual(['phlix.app']);
  });
});

describe('project.pbxproj — CODE_SIGN_ENTITLEMENTS wired in Debug AND Release (S-monce-003 leg 2)', () => {
  it('(2) both target configurations sign with the entitlements file, and Xcode can see the file', () => {
    const pbx = read('project.pbxproj', PBXPROJ);
    const settings = [...pbx.matchAll(/CODE_SIGN_ENTITLEMENTS = ([^;]+);/g)].map(
      (m) => m[1].trim(),
    );
    // Debug + Release target configurations — exactly two, no project-level
    // duplicate that would let one config silently miss the entitlement.
    expect(settings).toEqual([
      'PhlixMobile/PhlixMobile.entitlements',
      'PhlixMobile/PhlixMobile.entitlements',
    ]);
    // The setting must point at a file the project actually references.
    expect(pbx).toContain('name = PhlixMobile.entitlements; path = PhlixMobile/PhlixMobile.entitlements;');
    expect(pbx).toContain('/* PhlixMobile.entitlements */,');
  });
});

describe('the domain list is mirrored three ways (S-monce-003 leg 3)', () => {
  it('(3) entitlements file == Swift constant == JS gate list', () => {
    const fromPlist = entitledDomainsFromPlist();
    const swift = codeLines(read('PhlixWebAuthn.swift', SWIFT));
    const swiftConst = swift.match(
      /private static let entitledPlatformPasskeyDomain = "([^"]+)"/,
    );
    expect(swiftConst).not.toBeNull();
    const jsList = [...ENTITLED_PLATFORM_PASSKEY_DOMAINS].map((d) =>
      d.trim().toLowerCase(),
    );
    // One domain per side, and all three sides agree exactly.
    expect(fromPlist).toEqual(['phlix.app']);
    expect(jsList).toEqual(fromPlist);
    expect(jsList).toEqual([(swiftConst as RegExpMatchArray)[1].toLowerCase()]);
    expect(jsList).toEqual(['phlix.app']);
  });
});

describe('platformPasskeyEntitledForHost — Apple coverage law, not the binding matcher (S-monce-003 leg 4)', () => {
  it('(4) equality and ANY-depth subdomains pass; suffix-lookalikes and foreign hosts fail', () => {
    // Apple's matching rule: the bare domain AND every subdomain of it.
    expect(platformPasskeyEntitledForHost('phlix.app')).toBe(true);
    expect(platformPasskeyEntitledForHost('api.phlix.app')).toBe(true);
    expect(platformPasskeyEntitledForHost('a.b.phlix.app')).toBe(true);
    expect(platformPasskeyEntitledForHost(' PHLIX.APP ')).toBe(true);
    // NOT the bounded one-label suffix of rpIdIsHostOrOneLabelSuffix: depth
    // is free here, but the DOT is mandatory and the ride is a suffix of the
    // HOST, never a substring.
    expect(platformPasskeyEntitledForHost('phlix.app.evil.example')).toBe(false);
    expect(platformPasskeyEntitledForHost('evilphlix.app')).toBe(false);
    expect(platformPasskeyEntitledForHost('notphlix.app')).toBe(false);
    expect(platformPasskeyEntitledForHost('home.lan.example')).toBe(false);
    expect(platformPasskeyEntitledForHost('')).toBe(false);
    expect(platformPasskeyEntitledForHost('app')).toBe(false);
  });
});

describe('webAuthnService.isSupported — hidden platform option for non-entitled servers, iOS only (S-monce-003 leg 5)', () => {
  beforeAll(() => {
    // Pin the platform, do not lean on the Jest default: leg 5 asserts the
    // iOS arm of the law.
    setPlatformOS('ios');
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('resolves false WITHOUT consulting the native module for a self-hosted server', async () => {
    mockedApiBaseUrl.mockImplementation(() => 'https://home.lan.example/api/v1');
    await expect(webAuthnService.isSupported()).resolves.toBe(false);
    // The hide happens before the device question: an entitled-looking device
    // must not advertise a ceremony the codesigning can never run.
    expect(mockedNative.isSupported).not.toHaveBeenCalled();
  });

  it('passes the native answer through for the entitled apex', async () => {
    mockedApiBaseUrl.mockImplementation(() => 'https://phlix.app/api/v1');
    mockedNative.isSupported.mockResolvedValue(true);
    await expect(webAuthnService.isSupported()).resolves.toBe(true);
    expect(mockedNative.isSupported).toHaveBeenCalledTimes(1);
  });

  it('passes the native answer through for an entitled subdomain', async () => {
    mockedApiBaseUrl.mockImplementation(() => 'https://api.phlix.app/api/v1');
    mockedNative.isSupported.mockResolvedValue(false);
    await expect(webAuthnService.isSupported()).resolves.toBe(false);
    expect(mockedNative.isSupported).toHaveBeenCalledTimes(1);
  });
});

describe('webAuthnService.isSupported — the entitlement arm never runs on Android (S-monce-003 leg 5b)', () => {
  // r1 fix round (major): an Associated Domains entitlement is an Apple
  // codesigning fact; Android has no `webcredentials:` concept to be entitled
  // against (Credential Manager answers from its own capability probe). A
  // platform-blind gate would strip working platform passkeys from every
  // Android self-hosted server — the law the README scopes "On iOS".
  beforeAll(() => {
    setPlatformOS('android');
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('asks the native module for a self-hosted server and passes its YES through', async () => {
    mockedApiBaseUrl.mockImplementation(() => 'https://home.lan.example/api/v1');
    mockedNative.isSupported.mockResolvedValue(true);
    await expect(webAuthnService.isSupported()).resolves.toBe(true);
    // The Android bridge must reach the question at all: the entitlement list
    // is consulted iOS-only, so a false here means the codesigning fact
    // silently disabled a platform it does not govern.
    expect(mockedNative.isSupported).toHaveBeenCalledTimes(1);
  });

  it('passes the native NO through too (the answer is the device\'s, not the list\'s)', async () => {
    mockedApiBaseUrl.mockImplementation(() => 'https://home.lan.example/api/v1');
    mockedNative.isSupported.mockResolvedValue(false);
    await expect(webAuthnService.isSupported()).resolves.toBe(false);
    expect(mockedNative.isSupported).toHaveBeenCalledTimes(1);
  });
});

describe('PhlixWebAuthn.swift — fail-closed entitlement refusal in both ceremonies (S-monce-003 leg 6)', () => {
  const code = () => codeLines(read('PhlixWebAuthn.swift', SWIFT));

  it('(6a) entitledDomainCovers is defined once, called by both ceremonies, after the binding refusal and before any provider', () => {
    const src = code();
    const definition = /private static func entitledDomainCovers\(_ rpId: String\) -> Bool \{/;
    expect((src.match(new RegExp(definition.source, 'g')) ?? []).length).toBe(1);
    const calls = [...src.matchAll(/if !PhlixWebAuthn\.entitledDomainCovers\(rpId\) \{/g)];
    expect(calls.length).toBe(2);

    for (const [open, close] of [
      ['func register(', 'runCeremony(request: request, isRegistration: true'],
      ['func authenticate(', 'runCeremony(request: request, isRegistration: false'],
    ] as const) {
      const start = src.indexOf(open);
      expect(start).toBeGreaterThan(-1);
      const end = src.indexOf(close, start);
      expect(end).toBeGreaterThan(start);
      const body = src.slice(start, end);

      const mismatch = body.indexOf('"rp_id_mismatch"');
      const gate = body.indexOf('entitledDomainCovers(rpId)');
      const refusal = body.indexOf('rejectNotEntitled(reject)');
      const provider = body.indexOf('ASAuthorizationPlatformPublicKeyCredentialProvider(');
      // Binding law first (whose server is this?), then entitlement law (may
      // this build run a platform ceremony for it?), and BOTH before any
      // provider object or sheet exists.
      expect(mismatch).toBeGreaterThan(-1);
      expect(gate).toBeGreaterThan(mismatch);
      expect(refusal).toBeGreaterThan(gate);
      expect(provider).toBeGreaterThan(refusal);
      // The gate arm returns — it cannot fall through into the ceremony.
      expect(body.slice(gate, refusal + 'rejectNotEntitled(reject)'.length + 20)).toContain(
        'return',
      );
    }
  });

  it('(6b) one refusal door; its message reaches the JS UI as the passkeys-unavailable sentence', () => {
    const src = code();
    // Single door: the code token exists exactly once file-wide.
    expect((src.match(/"rp_id_not_entitled"/g) ?? []).length).toBe(1);
    // Both ceremonies go through the shared helper, never a private copy.
    expect((src.match(/rejectNotEntitled\(/g) ?? []).length).toBe(3); // 1 def + 2 calls

    // The Swift message literal must be self-describing (the hybrid routing
    // law the user sees) and must classify through the REAL pure helper as
    // the unavailable sentence — never the cancel sentence.
    const tokenAt = src.indexOf('"rp_id_not_entitled"');
    const after = src.slice(tokenAt + '"rp_id_not_entitled"'.length);
    const lit = after.match(/"((?:[^"\\]|\\.)*)"/);
    expect(lit).not.toBeNull();
    const message = (lit as RegExpMatchArray)[1];
    expect(message.length).toBeGreaterThan(40);
    expect(message.toLowerCase()).toContain('security key');
    expect(webauthnErrorMessage({ message })).toBe(
      'Passkeys are not available on this device.',
    );
    expect(webauthnErrorMessage({ message })).not.toBe(
      'Passkey prompt was cancelled.',
    );
  });
});

describe('docs name the APP-SIDE entitlement duty (S-monce-003 leg 7)', () => {
  const readme = () => read('README.md', path.join(__dirname, '..', '..', 'README.md'));
  const rules = () =>
    read(
      'native-modules.md',
      path.join(__dirname, '..', '..', '.claude', 'rules', 'native-modules.md'),
    );

  it('(7a) README: AASA is only the server-side half; the app carries the entitlement and hides the option outside it', () => {
    const text = prose(readme());
    expect(text).toContain('s-monce-003');
    expect(text).toContain('code_sign_entitlements');
    expect(text).toContain('webcredentials:phlix.app');
    expect(text).toContain('only the server-side half');
    expect(text).toContain('hides the platform option');
    // The hybrid routing sentence the acceptance demands.
    expect(text).toContain('security key');
  });

  it('(7b) native-modules rules: both halves named, the three-way mirror law recorded', () => {
    const text = prose(rules());
    expect(text).toContain('s-monce-003');
    expect(text).toContain('webcredentials:<rpid>');
    expect(text).toContain('code_sign_entitlements');
    expect(text).toContain('entitled_platform_passkey_domains');
    expect(text).toContain('entitledplatformpasskeydomain');
    expect(text).toContain('rp_id_not_entitled');
    expect(text).toContain('hybrid');
  });
});
