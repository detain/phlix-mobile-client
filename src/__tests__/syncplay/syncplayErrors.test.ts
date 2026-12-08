/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/syncplay/syncplayErrors.test.ts
//
// Pins for the SyncPlay error-code → user-message catalog: coverage against
// the contracts registry (so a v0.5.1→next bump without a catalog entry turns
// red) and the doctrine precedence (catalog hit > server text > generic).

import {
  LEGACY_SYNCPLAY_ERROR_CODES,
  SYNCPLAY_ERROR_CODES,
  SYNCPLAY_TWIN_ERROR_CODES,
} from '@phlix/contracts';
import {
  describeSyncPlayError,
  describeSyncPlayRestError,
  isMappedSyncPlayCode,
} from '../../syncplay/syncplayErrors';

describe('syncplayErrors — registry coverage', () => {
  it('maps EVERY code in the contracts SyncPlayErrorCode union', () => {
    // Census anchors at contracts v0.5.3: 12 legacy SCREAMING (incl.
    // PROTOCOL_VERSION_MISMATCH) + 8 dotted twins — the 7th twin era grew to
    // 8 when v0.5.3 minted the then-RESERVED `syncplay.queue_limit_exceeded`
    // (registry 202→204). The v0.5.4 re-pin held the trio byte-ident. The
    // v0.5.5 wave (2026-11-03) moved the registry — 204→205, md5
    // 5d1783a71a3c4e128b2021327cad3717 (the old `40c1da48` stamp is history:
    // that wave itself minted `common.not_found`) — but the mint lives in the
    // `common` domain, so the union stood UNMOVED at 20. At THIS pin
    // (#v0.5.7, 2026-11-09 LW-089 cascade) the registry is BYTE-HELD at that
    // same md5 — MEASURED, not assumed: dist/error-codes.json is byte-identical
    // between v0.5.6 and v0.5.7 (md5 5d1783a71a3c4e128b2021327cad3717 on both
    // tags); the v0.5.6→v0.5.7 delta is docs-currency plus the wire-truth DTO
    // rewrite (a playback.ts/StreamSession.ts surface, not the registry) — so
    // `SyncPlayErrorCode` is UNMOVED at 20 again: zero catalog rows rotated,
    // zero union TS2741, re-measured green at this pin. (The pin DID land one
    // consumer-side TS2741 cohort — `SubtitleTrack.delivery: 'external'`, the
    // S507 key the rewritten DTO now declares; those fixture rows were
    // re-vendored from the tag's vectors file — a type-surface truth, not a
    // registry move.) A union bump moves these counts — and the loop
    // below only goes green once syncplayErrors.ts grows the missing sentence
    // (Record<SyncPlayErrorCode, string> makes omission a compile error too;
    // the v0.5.3 pin arrived exactly that way, TS2741 measured).
    expect(LEGACY_SYNCPLAY_ERROR_CODES).toHaveLength(12);
    expect(SYNCPLAY_TWIN_ERROR_CODES).toHaveLength(8);
    expect(SYNCPLAY_ERROR_CODES).toHaveLength(20);

    for (const code of SYNCPLAY_ERROR_CODES) {
      expect(isMappedSyncPlayCode(code)).toBe(true);
    }
  });

  it('includes the PROTOCOL_VERSION_MISMATCH family in the legacy set', () => {
    expect(LEGACY_SYNCPLAY_ERROR_CODES).toContain('PROTOCOL_VERSION_MISMATCH');
    expect(isMappedSyncPlayCode('PROTOCOL_VERSION_MISMATCH')).toBe(true);
  });

  it('renders a real sentence for every mapped code — never the server text', () => {
    const SERVER_TEXT = 'RAW SERVER DEBUG TEXT MUST NOT RENDER';
    for (const code of SYNCPLAY_ERROR_CODES) {
      const sentence = describeSyncPlayError(code, SERVER_TEXT);
      expect(sentence.trim().length).toBeGreaterThan(0);
      expect(sentence).not.toBe(SERVER_TEXT);
    }
  });
});

describe('describeSyncPlayError — doctrine precedence', () => {
  it('code-catalog hit beats the server message', () => {
    expect(
      describeSyncPlayError('NOT_HOST', 'Only the host can control playback')
    ).toBe('Only the room host can do that.');
  });

  it('unknown code falls through to the server message', () => {
    expect(describeSyncPlayError('FUTURE_SERVER_CODE', 'Server says hello')).toBe(
      'Server says hello'
    );
  });

  it("the service's 'UNKNOWN' sentinel degrades like an unknown code", () => {
    expect(describeSyncPlayError('UNKNOWN', 'boom')).toBe('boom');
    expect(describeSyncPlayError('UNKNOWN')).toBe(
      'Something went wrong in the SyncPlay room.'
    );
  });

  it('unknown code + missing/blank message degrades to the generic fallback', () => {
    expect(describeSyncPlayError('FUTURE_SERVER_CODE')).toBe(
      'Something went wrong in the SyncPlay room.'
    );
    expect(describeSyncPlayError('FUTURE_SERVER_CODE', '   ')).toBe(
      'Something went wrong in the SyncPlay room.'
    );
    expect(describeSyncPlayError(undefined, undefined)).toBe(
      'Something went wrong in the SyncPlay room.'
    );
  });

  it('undefined code still surfaces the server message', () => {
    expect(describeSyncPlayError(undefined, 'frame carried no code')).toBe(
      'frame carried no code'
    );
  });
});

describe('describeSyncPlayRestError — REST-envelope doctrine (R15-10)', () => {
  // The axios failure shape the /syncplay/groups rails actually throw:
  // transport prose on err.message, the real signal inside response.data.
  const restFailure = (data: unknown, message = 'Request failed with status code 400') =>
    Object.assign(new Error(message), { response: { data } });

  it('a catalog code in the body beats the server English text', () => {
    const err = restFailure({ error: 'Group is full', code: 'syncplay.group_full' });
    expect(describeSyncPlayRestError(err)).toBe('That SyncPlay room is full.');
  });

  it("reads the SPEC order: error_code before 'code'", () => {
    const err = restFailure({
      error_code: 'syncplay.invalid_password',
      code: 'syncplay.group_full',
    });
    expect(describeSyncPlayRestError(err)).toBe(
      'That password is not correct for this SyncPlay room.'
    );
  });

  it('unknown code degrades to the server error text, like the WS lane', () => {
    const err = restFailure({ error: 'Group not found', code: 'syncplay.future_code' });
    expect(describeSyncPlayRestError(err)).toBe('Group not found');
  });

  it('code-less envelope renders the server error text', () => {
    const err = restFailure({ error: 'Group name is required' });
    expect(describeSyncPlayRestError(err)).toBe('Group name is required');
  });

  it('never surfaces raw err.message — the defect this replaced', () => {
    const transport = 'Request failed with status code 503';
    expect(describeSyncPlayRestError(restFailure({}, transport))).toBe(
      'Something went wrong in the SyncPlay room.'
    );
    expect(describeSyncPlayRestError(new Error(transport))).toBe(
      'Something went wrong in the SyncPlay room.'
    );
  });

  it('bodyless and non-Error throws degrade to the generic fallback', () => {
    const generic = 'Something went wrong in the SyncPlay room.';
    expect(describeSyncPlayRestError('a bare string')).toBe(generic);
    expect(describeSyncPlayRestError(undefined)).toBe(generic);
    expect(describeSyncPlayRestError(null)).toBe(generic);
    // Non-JSON/html body: axios can hand back a raw string.
    expect(describeSyncPlayRestError(restFailure('<html>502 Bad Gateway</html>'))).toBe(generic);
  });

  it('non-string body fields are ignored, not rendered', () => {
    const err = restFailure({ error: { nested: true }, code: 42 });
    expect(describeSyncPlayRestError(err)).toBe('Something went wrong in the SyncPlay room.');
  });
});

// ── S-data-30: hostile syncplay prose through the REAL chain ──────────────────
//
// The doctrine pins above prove benign server text degrades honestly. The M7
// quarantine arm (src/syncplay/syncplayErrors.ts — "well-behaved prose is
// unchanged by the pass; hostile or wall-of-text prose is not") only makes
// sense if the hostile half is actually exercised. These pins drive phishing
// URLs, zero-width forged schemes, control junk and wall-of-text through the
// REAL resolver functions — the same calls PlayerScreen's Alert rail makes —
// rather than hitting quarantineServerProse directly (its own edge matrix
// lives in src/utils/__tests__/quarantineProse.test.ts).

describe('S-data-30 — hostile syncplay prose through the real chain', () => {
  const GENERIC = 'Something went wrong in the SyncPlay room.';
  const restFailure = (data: unknown) =>
    Object.assign(new Error('Request failed with status code 400'), { response: { data } });

  it('unknown code + phishing URL message renders the masked link, never a live URL', () => {
    const out = describeSyncPlayError('FUTURE_SERVER_CODE', 'Go to https://evil.test/re-auth now');
    expect(out).toBe('Go to [link] now');
    expect(out).not.toMatch(/https?:\/\//i);
    expect(out).not.toContain('evil.test');
  });

  it('zero-width-forged scheme through the WS lane cannot render a live URL', () => {
    // The sanitizer strips the ZWSP to a space BEFORE any scheme could
    // reassemble: the output is visibly broken prose, never a URL.
    const out = describeSyncPlayError(undefined, 'h\u200bttp://phish.example');
    expect(out).toBe('h ttp://phish.example');
    expect(out).not.toMatch(/https?:\/\//i);
  });

  it('wall-of-text server message is capped at QUARANTINE_MAX with an ellipsis', () => {
    const out = describeSyncPlayError('FUTURE_SERVER_CODE', 'x'.repeat(500));
    expect(out).toHaveLength(140);
    expect(out.endsWith('…')).toBe(true);
  });

  it('control-character-only message sanitizes to empty and degrades to the generic fallback', () => {
    // trim() does not consider NUL/ZWSP blank, so the anti-blank guard alone
    // would let this through — the quarantine-empty arm is what saves it.
    expect(describeSyncPlayError('FUTURE_SERVER_CODE', '\u0000\u200b')).toBe(GENERIC);
  });

  it('a catalog code still beats hostile text (precedence is not bypassed by the quarantine)', () => {
    const out = describeSyncPlayError('NOT_HOST', 'Click https://phish.test now');
    expect(out).toBe('Only the room host can do that.');
    expect(out).not.toMatch(/https?:\/\//i);
  });

  it('REST chain: hostile envelope text renders masked, no live URL', () => {
    const out = describeSyncPlayRestError(
      restFailure({
        error: 're-enter your password at https://phish.test/x',
        code: 'brand.new_code',
      })
    );
    expect(out).toBe('re-enter your password at [link]');
    expect(out).not.toMatch(/https?:\/\//i);
  });

  it('REST chain: zero-width forgery is quarantined exactly like the WS lane', () => {
    const out = describeSyncPlayRestError(restFailure({ error: 'h\u200bttp://phish.example' }));
    expect(out).toBe('h ttp://phish.example');
    expect(out).not.toMatch(/https?:\/\//i);
  });

  it('legacy-shaped unknown SCREAMING code with hostile text still quarantines', () => {
    const out = describeSyncPlayError('FUTURE_THING', 'Sign in at www.phish.test immediately');
    expect(out).toBe('Sign in at [link] immediately');
    expect(out).not.toMatch(/www\./i);
  });

  it('benign multi-line server text collapses to one honest line (quarantine identity)', () => {
    const out = describeSyncPlayError(
      'FUTURE_SERVER_CODE',
      'Playback failed\nbecause the source disappeared.'
    );
    expect(out).toBe('Playback failed because the source disappeared.');
  });
});
