/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/__tests__/quarantineProse.test.ts
//
// S-data-30 (phlix-mobile-data-026): the edge matrix for the single prose
// sanitizer the whole client shares. `api/client.ts` and the SyncPlay WS/REST
// lanes both render server-sourced text through `quarantineServerProse`, and
// until now its only coverage was benign sentences riding along with the
// error-message tests. This suite pins the sanitizer against the shapes the
// review flagged: URLs must never render live, zero-width/RTL junk must never
// reassemble into a clickable scheme, control noise must collapse to a single
// line, and the 140-char cap must count the POST-sanitization text — with the
// 139/140/141 boundary itself on the table.
//
// Law under test (quarantineProse.ts): mask-then-strip-then-collapse-then-cap.
// The order matters for two of these pins, and they say so where they bite.
// All invisible characters in this file are spelled as \u escapes on purpose:
// a test that pins invisible-character handling must not itself depend on
// invisible bytes surviving the editor round-trip.

import { quarantineServerProse } from '../quarantineProse';

const ZWSP = '\u200b';
const ZWNJ = '\u200c';
const ZWJ = '\u200d';
const RTL = '\u202e';
const LTR = '\u200e'; // LTR mark - in the strip family, unlike NNBSP below
const NNBSP = '\u202f'; // narrow NBSP: NOT in the strip class - pinned to fold via \s collapse
const LS = '\u2028';
const PS = '\u2029';
const BOM = '\ufeff';
const NUL = '\u0000';
const SOH = '\u0001';
const BEL = '\u0007';
const US = '\u001f';
const DEL = '\u007f';

describe('quarantineServerProse — honest prose passes through', () => {
  it('leaves a plain sentence untouched', () => {
    expect(quarantineServerProse('Only the room host can do that.')).toBe(
      'Only the room host can do that.',
    );
  });

  it('collapses runs of whitespace and trims the ends', () => {
    expect(quarantineServerProse('  hello   world \n\t again ')).toBe('hello world again');
  });

  it('folds multi-line server text onto one line', () => {
    const out = quarantineServerProse('line one\r\nline two\nline three');
    expect(out).toBe('line one line two line three');
    expect(out).not.toMatch(/[\r\n]/);
  });

  it('maps the empty string to the empty string (callers use "" as "no copy")', () => {
    expect(quarantineServerProse('')).toBe('');
  });
});

describe('quarantineServerProse — URLs never render live', () => {
  it('masks an https URL inside a sentence', () => {
    expect(quarantineServerProse('Go to https://evil.test/re-auth now')).toBe('Go to [link] now');
  });

  it('masks an http URL and a bare www. host', () => {
    expect(quarantineServerProse('see http://a.test/x and www.b.test/y')).toBe('see [link] and [link]');
  });

  it('masks uppercase schemes (the regex is gi-pinned)', () => {
    expect(quarantineServerProse('redirect HTTP://EVIL.TEST/LOGIN denied')).toBe('redirect [link] denied');
  });

  it('swallows query strings and trailing non-space junk in one mask', () => {
    expect(quarantineServerProse('visit https://x.test/p?token=<script>&next=1.')).toBe('visit [link]');
  });

  it('keeps the mask when a URL starts the string', () => {
    expect(quarantineServerProse('https://phish.test ONLY trusted door')).toBe('[link] ONLY trusted door');
  });
});

describe('quarantineServerProse — zero-width junk cannot forge a scheme', () => {
  // The pins in this block all assert the SAME two invariants: no live
  // scheme survives, and no invisible character survives. Exact spacing in
  // the outputs is part of the contract: the strip step leaves a visible
  // space behind, so an attacker's "h<ZWSP>ttp" degrades to a non-clickable
  // "h ttp" instead of silently becoming "http".

  it('breaks a ZWSP-forged http scheme apart ("h ttp://..." is not a URL)', () => {
    const out = quarantineServerProse(`h${ZWSP}ttp://evil.test`);
    expect(out).toBe('h ttp://evil.test');
    expect(out).not.toMatch(/https?:\/\//i);
  });

  it('breaks a ZWSP-forged colon apart ("http ://..." is not a URL)', () => {
    const out = quarantineServerProse(`http${ZWSP}://evil.test`);
    expect(out).toBe('http ://evil.test');
    expect(out).not.toMatch(/https?:\/\//i);
  });

  it('breaks a ZWSP-forged www. host apart', () => {
    const out = quarantineServerProse(`ww${ZWSP}w.evil.test`);
    expect(out).toBe('ww w.evil.test');
    expect(out).not.toMatch(/www\./i);
  });

  it('masks a real scheme hiding behind a leading zero-width (mask runs BEFORE strip)', () => {
    // "<ZWSP>https://evil.test": the \b in the mask regex sits between the
    // zero-width and the "h", so the URL leg matches first and the whole
    // tail becomes [link] — the invisible prefix never rescues it.
    expect(quarantineServerProse(`${ZWSP}https://evil.test`)).toBe('[link]');
  });

  it('folds a narrow no-break space: survives the strip class, collapses via \s', () => {
    const out = quarantineServerProse(`a${NNBSP}b  c${NNBSP}`);
    expect(out).toBe('a b c');
  });

  it('a bidi override inside a scheme cannot produce a live URL — but the char SURVIVES (gap pinned, not blessed)', () => {
    // Edge-matrix finding (S-data-30): the strip class covers U+200B-U+200F /
    // U+2028 / U+2029 / U+FEFF, but NOT the U+202A-U+202E directional
    // overrides. The forgery still fails — the mask regex can never match
    // across the override, so no clickable scheme renders — yet the invisible
    // bidi control ships to the Text component. Pinned as-is; a sanitizer
    // widening to /u202a-/u202e should red this test on purpose.
    const out = quarantineServerProse(`htt${RTL}p://evil.test`);
    expect(out).not.toMatch(/https?:\/\//i);
    expect(out).toBe(`htt\u202ep://evil.test`);
  });

  it('leaves no invisible characters of any pinned family behind', () => {
    // The PINNED families: zero-width set U+200B-U+200F, line/para separators,
    // BOM. Bidi overrides are excluded — their survival is pinned above.
    const nasty = `a${ZWSP}${ZWNJ}${ZWJ}${LTR}${LS}${PS}${BOM}b`;
    const out = quarantineServerProse(nasty);
    expect(out).not.toMatch(/[\u200b-\u200f\u2028\u2029\ufeff]/);
    expect(out).toBe('a b');
  });
});

describe('quarantineServerProse — control characters collapse away', () => {
  it('replaces C0/C1 control bytes with the collapsing space', () => {
    const out = quarantineServerProse(`alert${SOH}bell${BEL}esc${US}end`);
    expect(out).toBe('alert bell esc end');
  });

  it('kills every newline the message tries to smuggle', () => {
    const out = quarantineServerProse('one\n\ntwo\r\rthree\r\n\nfour');
    expect(out).toBe('one two three four');
  });

  it('turns DEL into the collapsing space too', () => {
    const out = quarantineServerProse(`a${DEL}b`);
    expect(out).toBe('a b');
  });

  it('returns "" for pure junk (a control-only message has nothing to say)', () => {
    expect(quarantineServerProse(`${NUL}${ZWSP} \n`)).toBe('');
  });
});

describe('quarantineServerProse — the 140-char cap is measured after sanitization', () => {
  it('passes exactly 140 characters through untouched (boundary stays whole)', () => {
    const raw = 'a'.repeat(140);
    const out = quarantineServerProse(raw);
    expect(out).toHaveLength(140);
    expect(out).not.toContain('…');
  });

  it('truncates 141 characters to 139 + one ellipsis (QUARANTINE_MAX is the OUTPUT length)', () => {
    const raw = 'a'.repeat(141);
    const out = quarantineServerProse(raw);
    expect(out).toHaveLength(140);
    expect(out).toBe('a'.repeat(139) + '…');
  });

  it('caps a wall of text hard: 500 chars of spam never reach the screen', () => {
    const raw = 'spam '.repeat(100); // 500 chars
    const out = quarantineServerProse(raw);
    // 499 surviving chars collapse-trim to "spam ... spam"; the cap cuts at
    // 139 and replaces the 140th with the ellipsis.
    expect(out).toBe(`${'spam '.repeat(27)}spam…`);
    expect(out).toHaveLength(140);
  });

  it('counts the MASKED URL, not the raw one — a 200-char link is one [link] for the cap', () => {
    const longUrl = `https://evil.test/${'x'.repeat(200)}`;
    const raw = `go ${longUrl} now`;
    const out = quarantineServerProse(raw);
    expect(out).toBe('go [link] now'); // 12 chars, nowhere near the cap
  });

  it('a sentence that only overflows because of junk stays capped after the junk collapses', () => {
    const body = 'b'.repeat(150);
    const out = quarantineServerProse(`${body} ${' '.repeat(300)}`);
    expect(out).toBe('b'.repeat(139) + '…');
  });
});

describe('quarantineServerProse — combined shapes (the sanitizer is one pass, in order)', () => {
  it('mask → strip → collapse in one sentence at once', () => {
    // The control byte hides INSIDE the URL run, so the mask eats it whole;
    // the zero-width between "click" and the space degrades to one space.
    const raw = `click${ZWSP} https://evil.test/a${SOH}b   NOW\n`;
    const out = quarantineServerProse(raw);
    expect(out).toBe('click [link] NOW');
    expect(out).not.toMatch(/https?:\/\//i);
  });

  it('an oversized masked-URL sentence caps to 140 and still carries no live link', () => {
    const raw = `https://evil.test/deep/path?a=b ${'lead '.repeat(40)}`;
    const out = quarantineServerProse(raw);
    expect(out).toHaveLength(140);
    expect(out).toMatch(/^\[link\]/);
    expect(out).toMatch(/…$/);
    expect(out).not.toContain('https://');
  });

  it('idempotence where it matters: re-quarantining already-clean output changes nothing', () => {
    const once = quarantineServerProse(`visit https://evil.test/x with${ZWSP} care`);
    expect(once).toBe('visit [link] with care');
    expect(quarantineServerProse(once)).toBe(once);
  });
});
