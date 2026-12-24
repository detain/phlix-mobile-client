/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/trackLanguage.ts
//
// S-mobile-once-22 (finding phlix-mobile-once-023): the stored default
// audio/subtitle languages used to be pure theater — SettingsScreen
// persisted them (mirroring the server's preferred_audio_language /
// preferred_subtitle_language) and NOTHING on the playback side ever read
// them. This module is the one matcher both consumers use: PlayerScreen's
// playback-info / transcode rails and the DownloadOptionsSheet subtitle
// pick. Same law as the pure sibling components/player/quality.ts
// (seedQualitySelection): a persisted free string is honoured only when it
// actually matches an available row, otherwise today's fallback stands.

/**
 * Curated ISO 639-2 → 639-1 alias map covering the SettingsScreen picker
 * vocabulary (LANGUAGE_OPTIONS in src/screens/SettingsScreen.tsx: en, es,
 * fr, de, it, pt, ru, ja, zh). The server's `language` rows are BCP 47 tags
 * and ffprobe commonly stores the three-letter form ('eng', 'spa', 'jpn' —
 * the DownloadOptionsSheet fixtures prove it), while the mobile picker
 * WRITES two-letter codes, so a raw string compare would silently never
 * match — the exact theater class this finding indicts. Tags outside the
 * curated map pass through by primary subtag (an 'nld' row only matches an
 * 'nld'/'nld-XX' preference, never an invented alias); extending the map is
 * the honest fix if the picker vocabulary grows.
 */
const LANGUAGE_ALIASES: Readonly<Record<string, string>> = {
  eng: 'en',
  spa: 'es',
  fre: 'fr',
  fra: 'fr',
  ger: 'de',
  deu: 'de',
  ita: 'it',
  por: 'pt',
  rus: 'ru',
  jpn: 'ja',
  chi: 'zh',
  zho: 'zh',
};

/**
 * Reduce a BCP 47 tag to its comparable core: trimmed, lowercased, primary
 * subtag only ('en-US' → 'en', 'zh-Hans' → 'zh'), then folded through the
 * curated alias map ('eng' → 'en'). The 'und' (undocumented) sentinel has
 * no alias — it only ever matches another 'und', never a real preference.
 */
export function normalizeLanguageTag(tag: string): string {
  const primary = tag.trim().toLowerCase().split('-')[0];
  return LANGUAGE_ALIASES[primary] ?? primary;
}

/**
 * True when a track's language satisfies a stored preference. Compares
 * NORMALIZED primary subtags, so both 'en'→'en-GB' and 'en-US'→'en'
 * directions match, and the 639-2/639-1 alias family collapses. An empty
 * (or whitespace-only) preference matches NOTHING — the caller's fallback
 * (Off for subtitles, native default for audio) must stand when the user
 * never chose a language.
 */
export function languageMatches(preferred: string, trackLanguage: string): boolean {
  const wanted = normalizeLanguageTag(preferred);
  if (wanted === '') {
    return false;
  }
  return wanted === normalizeLanguageTag(trackLanguage);
}

/** The minimum rail-row surface the seeder needs — both contracts wire rows
 * (`AudioTrack`/`SubtitleTrack`) satisfy it; keep it structural so the
 * helper never depends on the full DTO. */
export interface LanguageAddressableTrack {
  id: string;
  language: string;
}

/**
 * Seed a track pick from a stored language preference: the FIRST matching
 * row in wire order wins (deterministic, mirrors how the pickers list the
 * rails), `null` when nothing matches — preference absent, blank,
 * non-string, or no rail row satisfies it — so callers fall back to
 * today's behavior (subtitle Off / native audio default) unchanged.
 */
export function seedTrackForLanguage<T extends LanguageAddressableTrack>(
  tracks: readonly T[] | null | undefined,
  preferred: string | null | undefined,
): T | null {
  if (typeof preferred !== 'string' || preferred.trim() === '') {
    return null;
  }
  if (!Array.isArray(tracks)) {
    return null;
  }
  return tracks.find((track) => languageMatches(preferred, track.language)) ?? null;
}
