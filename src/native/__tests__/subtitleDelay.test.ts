/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/native/__tests__/subtitleDelay.test.ts
//
// S-monce-049 (finding phlix-mobile-once-066): the executable specification
// of the subtitle render-delay law — web's captionRenderTime mirrored, the
// ±10 s / 0.1 s window, and the VTT cue-stamp rewrite the Android text
// loader executes. The Kotlin twin parity rides as source pins in
// src/__tests__/sMonce049SubtitleDelay.gate.test.ts (E3-native: Kotlin is
// un-runnable in this venue).

import {
  SUBTITLE_DELAY_MAX_SECONDS,
  captionRenderTime,
  formatSubtitleDelay,
  normalizeSubtitleDelaySeconds,
  shiftVttCueStamps,
} from '../subtitleDelay';

describe('normalizeSubtitleDelaySeconds — web reader law (S-ui-once-16)', () => {
  it('passes an in-window, on-grid value through untouched', () => {
    expect(normalizeSubtitleDelaySeconds(0)).toBe(0);
    expect(normalizeSubtitleDelaySeconds(2.5)).toBe(2.5);
    expect(normalizeSubtitleDelaySeconds(-2)).toBe(-2);
    expect(normalizeSubtitleDelaySeconds(SUBTITLE_DELAY_MAX_SECONDS)).toBe(10);
    expect(normalizeSubtitleDelaySeconds(-SUBTITLE_DELAY_MAX_SECONDS)).toBe(-10);
  });

  it('clamps into the ±10 s window', () => {
    expect(normalizeSubtitleDelaySeconds(9001)).toBe(10);
    expect(normalizeSubtitleDelaySeconds(-9001)).toBe(-10);
    expect(normalizeSubtitleDelaySeconds(10.5)).toBe(10);
    expect(normalizeSubtitleDelaySeconds(-10.5)).toBe(-10);
  });

  it('quantizes onto the 0.1 s grid (round, so stepper float dust lands exact)', () => {
    expect(normalizeSubtitleDelaySeconds(1.24)).toBe(1.2);
    expect(normalizeSubtitleDelaySeconds(1.26)).toBe(1.3);
    expect(normalizeSubtitleDelaySeconds(0.1 + 0.1 + 0.1)).toBe(0.3);
    expect(normalizeSubtitleDelaySeconds(-0.049999)).toBe(-0);
  });

  it('refuses non-finite and non-number to 0 (the raw read)', () => {
    expect(normalizeSubtitleDelaySeconds(Number.NaN)).toBe(0);
    expect(normalizeSubtitleDelaySeconds(Number.POSITIVE_INFINITY)).toBe(0);
    expect(normalizeSubtitleDelaySeconds(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(normalizeSubtitleDelaySeconds('2' as unknown as number)).toBe(0);
    expect(normalizeSubtitleDelaySeconds(null as unknown as number)).toBe(0);
    expect(normalizeSubtitleDelaySeconds(undefined as unknown as number)).toBe(0);
  });
});

describe('captionRenderTime — the verbatim web law', () => {
  it('paints the cues of t − delay: positive delay reads back into the past', () => {
    // The finding's scenario: a subtitle appearing 2 s LATE is corrected by
    // delay −2 — at media time 3 the overlay paints the cues of 3 − (−2) = 5.
    expect(captionRenderTime(3, -2)).toBe(5);
    expect(captionRenderTime(5, 2)).toBe(3);
    expect(captionRenderTime(10, 0)).toBe(10);
  });

  it('refuses a non-finite delay to 0 (raw media-time read)', () => {
    expect(captionRenderTime(7, Number.NaN)).toBe(7);
    expect(captionRenderTime(7, Number.POSITIVE_INFINITY)).toBe(7);
  });
});

describe('shiftVttCueStamps — the cue-stamp twin of the web window law', () => {
  const DOC = [
    'WEBVTT',
    '',
    '00:05.000 --> 00:08.000',
    'Hello world',
    '',
    '00:10.000 --> 00:12.500',
    'Second cue',
  ].join('\n');

  it('shifts every cue timing line by +delay', () => {
    const shifted = shiftVttCueStamps(DOC, 2);
    expect(shifted).toContain('00:00:07.000 --> 00:00:10.000');
    expect(shifted).toContain('00:00:12.000 --> 00:00:14.500');
    // The cue text and the header ride along untouched.
    expect(shifted).toContain('Hello world');
    expect(shifted.startsWith('WEBVTT\n')).toBe(true);
  });

  it('the acceptance scenario: a subtitle 2 s late plays correctly with a −2 s setting', () => {
    // A cue stamped [5, 8) on a file that runs 2 s behind the audio. Web
    // paints it while 5 ≤ t − delay < 8; with delay = −2 that is t ∈ [3, 6).
    // The cue-stamp twin shifts the file by −2: the cue is stamped [3, 6)
    // and the engine windows it at the RAW media time — the identical paint
    // window. At t = 3 the cue is up; at t = 8 it is down (it would have
    // been up at 8 without the −2 correction).
    const delay = -2;
    const shifted = shiftVttCueStamps(DOC, delay);
    expect(shifted).toContain('00:00:03.000 --> 00:00:06.000');
    // Paint-window equality at the boundary samples:
    for (const t of [2.9, 3.0, 4.5, 5.9, 6.0, 8.0]) {
      const render = captionRenderTime(t, delay);
      const webPaints = render >= 5 && render < 8;
      const rawPaints = t >= 3 && t < 6; // shifted stamps, raw engine window
      expect(rawPaints).toBe(webPaints);
    }
  });

  it('zero and non-finite delays return the document untouched', () => {
    expect(shiftVttCueStamps(DOC, 0)).toBe(DOC);
    expect(shiftVttCueStamps(DOC, Number.NaN)).toBe(DOC);
    expect(shiftVttCueStamps(DOC, Number.POSITIVE_INFINITY)).toBe(DOC);
  });

  it('normalizes the delay first: an off-scale value clamps into the window', () => {
    // 9001 → +10 s: 00:05.000 → 00:15.000, not 02:30:05.000.
    expect(shiftVttCueStamps(DOC, 9001)).toContain('00:00:15.000 --> 00:00:18.000');
  });

  it('clamps a negative shift at 0: no cue is stamped before the media starts', () => {
    const early = ['WEBVTT', '', '00:01.000 --> 00:02.000', 'Early'].join('\n');
    expect(shiftVttCueStamps(early, -2)).toContain('00:00:00.000 --> 00:00:00.000');
  });

  it('keeps everything that is not a cue timing line byte-intact', () => {
    const rich = [
      'WEBVTT - title with 00:01.000 --> 00:02.000 inside',
      'NOTE spacing 00:01.000 --> 00:02.000',
      'STYLE::cue { color: white }',
      'X-TIMESTAMP-MAP=MPEGTS:900000,LOCAL:00:00:00.000',
      '',
      '1',
      '00:01.000 --> 00:02.000 align:start position:10%',
      'cue text',
      '',
      '0:03.500 --> 0:04.000',
      'mm:ss form',
    ].join('\n');
    const shifted = shiftVttCueStamps(rich, 1);
    // Header/NOTE lines carry no `-->` grammar the spec recognizes as a cue
    // timing line at column 0… the title line DOES match the stamp shape,
    // so the honest law is: only well-formed timing lines move.
    expect(shifted).toContain('WEBVTT - title with 00:01.000 --> 00:02.000 inside');
    expect(shifted).toContain('NOTE spacing 00:01.000 --> 00:02.000');
    expect(shifted).toContain('STYLE::cue { color: white }');
    expect(shifted).toContain('X-TIMESTAMP-MAP=MPEGTS:900000,LOCAL:00:00:00.000');
    expect(shifted).toContain('00:00:02.000 --> 00:00:03.000 align:start position:10%');
    expect(shifted).toContain('cue text');
    // mm:ss (hours omitted) parses and lands in canonical hh:mm:ss.mmm.
    expect(shifted).toContain('00:00:04.500 --> 00:00:05.000');
    expect(shifted).toContain('mm:ss form');
  });

  it('round-trips CRLF documents byte-intact apart from the shifted stamps', () => {
    const crlf = 'WEBVTT\r\n\r\n00:05.000 --> 00:08.000\r\nHello\r\n';
    const shifted = shiftVttCueStamps(crlf, 2);
    expect(shifted).toBe('WEBVTT\r\n\r\n00:00:07.000 --> 00:00:10.000\r\nHello\r\n');
  });

  it('tolerates 1-3 digit fractions and leading whitespace', () => {
    expect(shiftVttCueStamps('  00:05.5 --> 00:08.25', 1)).toBe(
      '  00:00:06.500 --> 00:00:09.250',
    );
  });
});

describe('formatSubtitleDelay — the Settings row copy', () => {
  it('spells the neutral value and signs the rest', () => {
    expect(formatSubtitleDelay(0)).toBe('Synced (0.0 s)');
    expect(formatSubtitleDelay(2)).toBe('+2.0 s');
    expect(formatSubtitleDelay(-2)).toBe('−2.0 s');
    expect(formatSubtitleDelay(0.3)).toBe('+0.3 s');
  });

  it('formats the NORMALIZED value, never the raw stored dust', () => {
    expect(formatSubtitleDelay(9001)).toBe('+10.0 s');
    expect(formatSubtitleDelay(Number.NaN)).toBe('Synced (0.0 s)');
  });
});
