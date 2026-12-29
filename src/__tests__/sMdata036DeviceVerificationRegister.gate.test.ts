/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMdata036DeviceVerificationRegister.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. The fact under test is the EXISTENCE AND CONTENT of a
// documentation register plus the disclosure annotations on a mock-backed test
// block; no runtime render expresses "this claim is owed hardware evidence",
// and the platform behavior itself cannot be executed here at all (that is the
// finding). Not a behavior proxy — the register IS the deliverable.
//
// S-mdata-036 (finding mobile-data-016): the Live TV stream resolve bets on
// `fetch(url, { redirect: 'manual' })` — RN's fetch is the whatwg polyfill over
// OkHttp (Android) and NSURLSession (iOS), and a PER-REQUEST manual redirect has
// historically not been honored on both. Where the engine auto-follows, the
// probe sees no Location, every play attempt lands on the honest
// 'no readable redirect' throw, and the feature is DEAD on that platform. The
// mirror suite replaces global.fetch with a double that ANSWERS 302 + Location
// on request, so it certifies a mock's behavior, never the platform's — the
// exact defect class the finding names ("it certifies a platform behavior it
// cannot exercise").
//
// The cure this step lands (the client-side half; the durable half is the
// server-side JSON stream-url route, an OWNER decision, still requested by the
// CAVEAT docblock):
//   - docs/device-verification.md — the register, with row DV-001: four OWED
//     arms, one per platform × tuner-host-scheme pair (Android's cleartext
//     policy and iOS's ATS can each turn a redirect the other follows, so a
//     two-arm table would hide a scheme-specific failure).
//   - the mirror block in src/api/__tests__/LiveTvManager.test.ts states what
//     it does and does not certify, at its own head.
//   - the probe and the CAVEAT in src/api/LiveTvManager.ts name the owed
//     evidence and the fail-safe posture.
//   - README indexes the doc; DEVELOPER.md points new obligations at it.
//
// Legs:
//   (A) The register: the row exists, names the finding, both engines, both
//       tuner schemes, four arms, none of them filled, and states the
//       dead-not-degraded consequence plus the owner-gated durable cure.
//   (B) The mirror suite's disclosure: present INSIDE the block it qualifies,
//       with the premise it discloses still true (the double really does
//       fabricate 302 + Location) — an anti-vacuity pair.
//   (C) The client posture while DV-001 is OWED: the probe still asks for the
//       manual redirect and still reads the header (code lines, not prose), and
//       the fail-safe is intact — the raw admin-gated endpoint is never
//       returned to the player.
//   (D) The doc surfaces that must lead a reader to the register.

import { readFileSync, existsSync } from 'fs';
import * as path from 'path';

const ROOT = path.join(__dirname, '..', '..');
const REGISTER = path.join(ROOT, 'docs', 'device-verification.md');
const MANAGER = path.join(ROOT, 'src', 'api', 'LiveTvManager.ts');
const MIRROR = path.join(
  ROOT,
  'src',
  'api',
  '__tests__',
  'LiveTvManager.test.ts',
);
const README = path.join(ROOT, 'README.md');
const DEVELOPER = path.join(ROOT, 'DEVELOPER.md');

function read(label: string, file: string): string {
  if (!existsSync(file)) {
    throw new Error(
      `s-mdata-036 device-verification pin cannot be measured: ${label} is missing — FAIL LOUD.`,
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

const count = (haystack: string, needle: RegExp): number =>
  (haystack.match(needle) ?? []).length;

/** The DV-001 arm rows of the register table. */
function armRows(register: string): string[] {
  return register
    .split('\n')
    .filter((l) => /^\|\s*DV-001-[A-Z]\s*\|/.test(l));
}

// ---------------------------------------------------------------------------
// (A) The register row
// ---------------------------------------------------------------------------

describe('docs/device-verification.md — DV-001 records the owed platform fact (S-mdata-036)', () => {
  const src = () => read('docs/device-verification.md', REGISTER);

  it('(A1) the register names the finding and the row id', () => {
    const s = src();
    expect(s).toContain('mobile-data-016');
    expect(s).toContain('DV-001');
    // The row is explicitly owed, not silently satisfied by the mock suite.
    expect(s).toMatch(/DV-001\b[^\n]*STATUS: OWED/);
  });

  it('(A2) the row states the claim as a fetch(redirect: \'manual\') platform bet', () => {
    const s = src();
    expect(s).toContain("redirect: 'manual'");
    expect(s).toContain('probeStreamEndpoint');
    // Both engines by name — "on both platforms" without the engine names is
    // the sentence that let the bet stay invisible for this long.
    expect(s).toContain('OkHttp');
    expect(s).toContain('NSURLSession');
  });

  it('(A3) the arm table is four arms: both platforms × both tuner-host schemes, all OWED', () => {
    const rows = armRows(src());
    expect(rows).toHaveLength(4);
    const table = rows.join('\n');
    // Per platform…
    expect(count(table, /Android \/ OkHttp/g)).toBe(2);
    expect(count(table, /iOS \/ NSURLSession/g)).toBe(2);
    // …and per tuner scheme, so a cleartext-only or ATS-only failure cannot
    // hide behind a single pass on the platform.
    expect(count(table, /`http:\/\/`/g)).toBeGreaterThanOrEqual(2);
    expect(count(table, /`https:\/\/`/g)).toBeGreaterThanOrEqual(2);
    // Nothing filled in from a simulation: an arm that carries a verdict
    // before hardware runs is the theater this register exists to prevent.
    for (const row of rows) {
      expect(row).toContain('_OWED_');
    }
  });

  it('(A4) the row says the failure is a dead feature, not a degraded one', () => {
    const s = src();
    expect(s).toMatch(/the feature is dead/i);
    // …and names the observable the throw carries, so a device run can
    // recognize the arm failing.
    expect(s).toContain('no readable redirect');
  });

  it('(A5) the durable cure is named as the upstream JSON route AND as an owner decision', () => {
    const s = src();
    expect(s).toMatch(/stream-url/);
    expect(s).toMatch(/owner\s+decision/i);
    expect(s).toContain('phlix-server');
    // The client-side posture while owed is stated, not left implied.
    expect(s).toMatch(/fail-safe/i);
  });

  it('(A6) the register is a standing form, not a one-off note: it carries the fill-in law and the existing obligations', () => {
    const s = src();
    // How a future row is written + how an arm is filled in.
    expect(s).toMatch(/How to fill an arm in/);
    expect(s).toMatch(/New rows follow/);
    // A `DOES NOT` verdict opens a finding rather than becoming a footnote.
    expect(s).toMatch(/DOES NOT/);
    // The obligations previously scattered across docs are listed here.
    expect(s).toContain('WebAuthn');
    expect(s).toContain('docs/pip.md');
  });
});

// ---------------------------------------------------------------------------
// (B) The mirror suite's coverage disclosure
// ---------------------------------------------------------------------------

describe('src/api/__tests__/LiveTvManager.test.ts — the mirror block says it covers a mock (S-mdata-036)', () => {
  const src = () => read('LiveTvManager.test.ts', MIRROR);

  /** The block's own text, from its section marker to its reply double. */
  function blockHead(): string {
    const s = src();
    const at = s.indexOf("describe('getChannelStreamUrl'");
    expect(at).toBeGreaterThan(-1);
    // The disclosure must sit between the section marker that opens this block
    // and the describe it qualifies — not merely somewhere in the file.
    const marker = s.lastIndexOf('── getChannelStreamUrl (manual fetch redirect resolve)', at);
    expect(marker).toBeGreaterThan(-1);
    return s.slice(marker, s.indexOf('const reply =', at));
  }

  it('(B1) the disclosure sits at the head of the block it qualifies', () => {
    const head = blockHead();
    expect(head).toMatch(/COVERAGE DISCLOSURE/);
    expect(head).toContain('mobile-data-016');
    expect(head).toContain('S-mdata-036');
    // It names the register row the owed platform half rides in.
    expect(head).toContain('docs/device-verification.md');
    expect(head).toContain('DV-001');
  });

  it('(B2) the disclosure states the mock-vs-platform law in words a reader cannot skim past', () => {
    const head = blockHead();
    expect(head).toMatch(/mock/);
    expect(head).toMatch(/never that RN|not the platform|INSTRUCTED, not observed/);
    expect(head).toMatch(/dead feature|DEAD/);
  });

  it('(B3) anti-vacuity: the premise the disclosure qualifies is still the shape of the suite — the double fabricates 302 + Location', () => {
    const s = src();
    // The reply() double answers a status and a Location header on request:
    // if the suite ever grows a REAL network leg, this pin reddens and the
    // block's disclosure must be re-read, not inherited.
    const at = s.indexOf('const reply = (init:');
    expect(at).toBeGreaterThan(-1);
    const dbl = s.slice(at, s.indexOf('beforeEach(', at));
    expect(dbl).toContain('status: init.status ?? 302');
    expect(dbl).toMatch(/get: \(k: string\)/);
    expect(dbl).toContain('init.location');
    // And global.fetch really is replaced wholesale by the legs.
    expect(s).toContain('global.fetch = jest.fn');
  });

  it('(B4) the stall/abort block carries the same honest label (it too drives a fake fetch)', () => {
    const s = src();
    const at = s.indexOf("describe('probe stall → abort");
    expect(at).toBeGreaterThan(-1);
    expect(s.slice(at, s.indexOf('it(', at))).toMatch(/STREAM_PROBE_TIMEOUT_MS/);
  });
});

// ---------------------------------------------------------------------------
// (C) The client posture while the row is OWED
// ---------------------------------------------------------------------------

describe('src/api/LiveTvManager.ts — the bet is disclosed and the fail-safe holds (S-mdata-036)', () => {
  const code = () => codeLines(read('LiveTvManager.ts', MANAGER));
  const full = () => read('LiveTvManager.ts', MANAGER);

  it('(C1) the probe really does place the bet the register is about (code, not prose)', () => {
    const s = code();
    const at = s.indexOf('const probeStreamEndpoint = async (');
    expect(at).toBeGreaterThan(-1);
    const body = s.slice(at, s.indexOf('const toPlayableStreamUrl', at));
    expect(body).toContain("redirect: 'manual',");
    expect(body).toMatch(/headers\.get\('location'\)/);
    // No axios on this lane: the raw fetch is the only thing that can keep the
    // redirect manual at all (the axios instance silently follows).
    expect(body).not.toContain('apiClient');
  });

  it('(C2) the fail-safe holds: a resolve with no readable Location throws and the raw endpoint is never returned', () => {
    const s = code();
    const at = s.indexOf('async getChannelStreamUrl(');
    expect(at).toBeGreaterThan(-1);
    const body = s.slice(at, s.indexOf('// ── Guide / EPG', at));
    // The player URL is ONLY ever the sanitized one.
    expect(body).toContain('const streamUrl = toPlayableStreamUrl(reply.location);');
    expect(body).toContain('return streamUrl;');
    // The regression class the finding warns about: relaying the admin-gated
    // endpoint (which the native player cannot fetch with a Bearer) as if it
    // were playable. `endpointUrl` is dialled, never handed back.
    expect(body).not.toMatch(/return[^;\n]*endpointUrl/);
    expect(body).not.toMatch(/return[^;\n]*\$\{endpointUrl\}/);
    // And the null-location guard is a throw, per-status read (S-mdata-034).
    expect(body).toMatch(/reply\.location === null/);
    expect(body).toContain('probeFailureForStatus(reply.status)');
  });

  it('(C3) the probe docblock discloses the platform bet and points at the register', () => {
    const s = full();
    const at = s.indexOf(' * Issue ONE raw `redirect: \'manual\'` probe');
    expect(at).toBeGreaterThan(-1);
    const doc = s.slice(at, s.indexOf('const probeStreamEndpoint', at));
    expect(doc).toContain('mobile-data-016');
    expect(doc).toContain('docs/device-verification.md');
    expect(doc).toContain('DV-001');
    expect(doc).toMatch(/DEAD on that\n \* platform|DEAD on that/);
    expect(doc).toMatch(/OWNER|owner\s+decision/i);
  });

  it('(C4) the CAVEAT still requests the server-side JSON route (the deletion is the follow-up half, gated on the owner)', () => {
    const s = full();
    const at = s.indexOf('CAVEAT (flagged upstream)');
    expect(at).toBeGreaterThan(-1);
    const doc = s.slice(at, s.indexOf('async getChannelStreamUrl(', at));
    expect(doc).toContain('stream-url');
    expect(doc).toContain('DV-001');
    expect(doc).toMatch(/OWNER DECISION/);
  });
});

// ---------------------------------------------------------------------------
// (D) The doc surfaces that must lead a reader to the register
// ---------------------------------------------------------------------------

describe('docs — the register is discoverable (S-mdata-036)', () => {
  it('(D1) README indexes it in the Documentation table', () => {
    const s = read('README.md', README);
    expect(s).toContain('[docs/device-verification.md](docs/device-verification.md)');
  });

  it('(D2) DEVELOPER.md routes new device obligations to the register', () => {
    const s = read('DEVELOPER.md', DEVELOPER);
    expect(s).toContain('docs/device-verification.md');
    expect(s).toMatch(/STATUS: OWED|OWED/);
  });

  it('(D3) the register file is where the row is claimed to live (no orphan path in prose)', () => {
    // Every `docs/device-verification.md` mention across the three code/doc
    // surfaces resolves to the file leg (A) just read — a renamed doc must
    // move its pointers in the same commit.
    for (const [label, file] of [
      ['LiveTvManager.ts', MANAGER],
      ['LiveTvManager.test.ts', MIRROR],
      ['README.md', README],
      ['DEVELOPER.md', DEVELOPER],
    ] as const) {
      const s = read(label, file);
      if (s.includes('docs/device-verification.md')) {
        expect(existsSync(REGISTER)).toBe(true);
      }
    }
    expect(existsSync(REGISTER)).toBe(true);
  });
});
