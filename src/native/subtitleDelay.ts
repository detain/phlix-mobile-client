/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/native/subtitleDelay.ts
//
// S-monce-049 (finding phlix-mobile-once-066): the subtitle render-delay law,
// mirrored from web. The estate law lives in
// `@phlix/ui/src/components/player/captions.ts` (S-ui-once-16 /
// phlix-ui-once-020): `captionRenderTime(mediaTime, delaySeconds)` returns
// `mediaTime - delay`, so at media time t the overlay paints the cues of
// `t - delay` — a POSITIVE delay means "show captions later than the audio"
// (it reads back into the past), a leading (negative) delay reads ahead, and
// a non-finite delay is refused to 0.
//
// Mobile cannot run that law where web runs it: subtitles are rendered by the
// NATIVE player on both platforms (Media3 SubtitleView / AVPlayer's WebVTT
// layer), so no JS overlay windows the cues. The equivalent mechanism is
// CUE-STAMP REWRITE: shifting every cue's [start, end) by +delay paints the
// cue at [start+delay, end+delay), which is the same render window the web
// law computes (s ≤ t−delay < e  ⟺  s+delay ≤ t < e+delay). The rewrite
// executes in the Android text loader (SubtitleDelayDataSource.kt re-stamps
// VTT bytes at read time — the mobile counterpart of web's render-time
// window); this module is the law's executable specification: the bounds and
// quantize the store and the bridge door enforce in JS, and the shift the
// Kotlin twin mirrors line-for-line (pinned by
// src/__tests__/sMonce049SubtitleDelay.gate.test.ts).

/** The web stepper window (S-ui-once-16): ±10 s — a delay beyond ten seconds
 * means the user wants a track switch, not a delay. */
export const SUBTITLE_DELAY_MAX_SECONDS = 10;

/** The web stepper resolution: 0.1 s steps. */
export const SUBTITLE_DELAY_STEP_SECONDS = 0.1;

/**
 * The reader-normalisation law web applies to the persisted delay carrier
 * (usePreferencesStore.subtitleOffsetSeconds, S-ui-once-16): a non-finite
 * value refuses to 0, the value clamps into ±10 s and quantizes onto the
 * 0.1 s grid. Every door that accepts a delay — the store sanitize door, the
 * Settings stepper, the bridge payload — runs it through here so no lane
 * can disagree on what the stored number means.
 */
export function normalizeSubtitleDelaySeconds(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  const clamped = Math.max(
    -SUBTITLE_DELAY_MAX_SECONDS,
    Math.min(SUBTITLE_DELAY_MAX_SECONDS, value),
  );
  // Quantize onto the 0.1 s grid; round (not floor) so float dust from the
  // stepper additions (0.1+0.1+…) lands on the exact tenth.
  return Math.round(clamped * 10) / 10;
}

/**
 * Verbatim mirror of web's render-timing law (captions.ts, S-ui-once-16):
 * the media position whose cues should PAINT now under a delay. A positive
 * delay means "show captions later than the audio": at media time t the
 * overlay paints the cues of `t - delay`. A non-finite delay is refused to 0
 * — the raw media-time read — so a corrupt value can never fling the render
 * window off-scale.
 */
export function captionRenderTime(
  mediaTime: number,
  delaySeconds: number,
): number {
  const delay = Number.isFinite(delaySeconds) ? delaySeconds : 0;
  return mediaTime - delay;
}

/** One VTT cue timing line: [start] --> [end] [cue settings]. Hours may be
 * omitted; the fractional part may be 1..3 digits (spec-legal). Deliberately
 * NO end anchor and a `[\s\S]*` tail: `.` never crosses \r, so on a CRLF
 * file an anchored `$` would refuse the very lines this rewrites AND a bare
 * `(.*)` would capture the settings column but silently drop the trailing
 * \r (JS and java.util.regex agree on that one). `[\s\S]*` keeps the
 * settings column AND the \r — the line carries no \n (documents are
 * split on \n first), so CRLF files round-trip byte-intact apart from the
 * two shifted stamps. The Kotlin twin mirrors this tail exactly — pinned by
 * sMonce049SubtitleDelay.gate.test.ts leg (1). */
const VTT_CUE_TIMING_LINE =
  /^(\s*)(\d{1,2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?)(\s*-->\s*)(\d{1,2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?)([\s\S]*)/;

/** Parse one VTT timestamp (`hh:mm:ss.mmm` / `mm:ss.mmm`) into milliseconds. */
function parseVttStamp(stamp: string): number {
  const dot = stamp.indexOf('.');
  const timePart = dot < 0 ? stamp : stamp.slice(0, dot);
  const fracRaw = dot < 0 ? '' : stamp.slice(dot + 1);
  const frac = Number((fracRaw + '000').slice(0, 3));
  let seconds = 0;
  for (const unit of timePart.split(':')) {
    seconds = seconds * 60 + Number(unit);
  }
  return seconds * 1000 + frac;
}

/** Render milliseconds back as a canonical `hh:mm:ss.mmm` stamp (the form
 * VTT always accepts). Negative input clamps to 0 — a cue can never start
 * before the media does. */
function formatVttStamp(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const h = Math.floor(total / 3600000);
  const m = Math.floor((total % 3600000) / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const f = total % 1000;
  const pad = (n: number, width = 2): string => String(n).padStart(width, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(f, 3)}`;
}

/**
 * Shift every cue timing line in a WebVTT document by `+delaySeconds` —
 * the cue-stamp twin of captionRenderTime: a cue stamped [s, e) painted
 * under delay d by web's window law paints from the shifted file at the
 * RAW media time. Non-finite and zero delays return the document untouched
 * (web's own posture: delay 0 keeps the untouched engine path). Stamps that
 * would shift below 0 clamp to 0 — the one disclosed divergence from the web
 * window, which may legitimately read back past the first frame (nothing is
 * painted there either way).
 *
 * Only the two timing stamps move: cue settings after the end stamp, the
 * WEBVTT header, NOTE blocks, STYLE/cue-region declarations and the
 * X-TIMESTAMP-MAP line (which carries no `-->`) all pass through byte-intact.
 *
 * The Kotlin twin in SubtitleDelayDataSource.kt mirrors this function
 * line-for-line; the gate test pins both against the same fixtures.
 */
export function shiftVttCueStamps(text: string, delaySeconds: number): string {
  const delay = normalizeSubtitleDelaySeconds(delaySeconds);
  const shiftMs = Math.round(delay * 1000);
  if (shiftMs === 0) {
    return text;
  }
  return text
    .split('\n')
    .map((line) => {
      const match = VTT_CUE_TIMING_LINE.exec(line);
      if (match === null) {
        return line;
      }
      const [, indent, start, arrow, end, rest] = match;
      return (
        indent +
        formatVttStamp(parseVttStamp(start) + shiftMs) +
        arrow +
        formatVttStamp(parseVttStamp(end) + shiftMs) +
        // `rest` keeps any trailing cue settings AND a possible \r (the
        // [\s\S]* tail captures what `.` cannot; files split on '\n' alone
        // keep CRLF endings intact).
        rest
      );
    })
    .join('\n');
}

/** Row copy for the Settings stepper: signed one-decimal seconds, with the
 * neutral value spelled out so the row never reads as an accidental 0. */
export function formatSubtitleDelay(seconds: number): string {
  const delay = normalizeSubtitleDelaySeconds(seconds);
  if (delay === 0) {
    return 'Synced (0.0 s)';
  }
  const sign = delay > 0 ? '+' : '−';
  return `${sign}${Math.abs(delay).toFixed(1)} s`;
}
