/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/__tests__/trackLanguage.test.ts
//
// S-mobile-once-22 (finding phlix-mobile-once-023): the stored default
// audio/subtitle languages must actually seed track picks. This suite pins
// the pure matcher both consumers (PlayerScreen rails, DownloadOptionsSheet)
// share. The heart of the defect was a vocabulary mismatch nobody noticed:
// the mobile picker WRITES ISO 639-1 two-letter codes while the playback-
// info wire stores BCP 47 tags the server's ffprobe pass commonly emits in
// three-letter form ('eng', 'spa', 'jpn' — see the DownloadOptionsSheet
// fixtures), so a naive `===` compare matches NOTHING and the setting stays
// theater behind a green-looking wiring. Every alias pair the map curates is
// asserted in BOTH directions, plus the fallback law: no match / blank
// preference / absent rails all yield null so today's Off/default stands.

import {
  languageMatches,
  normalizeLanguageTag,
  seedTrackForLanguage,
  type LanguageAddressableTrack,
} from '../trackLanguage';

const row = (id: string, language: string): LanguageAddressableTrack => ({ id, language });

describe('normalizeLanguageTag', () => {
  it('lowercases, trims and keeps the primary subtag', () => {
    expect(normalizeLanguageTag('EN')).toBe('en');
    expect(normalizeLanguageTag(' en-GB ')).toBe('en');
    expect(normalizeLanguageTag('zh-Hans')).toBe('zh');
    expect(normalizeLanguageTag('pt-BR')).toBe('pt');
  });

  it('folds the curated 639-2 aliases onto the picker 639-1 codes', () => {
    for (const [iso2, iso3] of [
      ['en', 'eng'],
      ['es', 'spa'],
      ['fr', 'fre'],
      ['fr', 'fra'],
      ['de', 'ger'],
      ['de', 'deu'],
      ['it', 'ita'],
      ['pt', 'por'],
      ['ru', 'rus'],
      ['ja', 'jpn'],
      ['zh', 'chi'],
      ['zh', 'zho'],
    ] as const) {
      expect(normalizeLanguageTag(iso3)).toBe(iso2);
    }
  });

  it('passes unmapped tags through by primary subtag (no invented aliases)', () => {
    expect(normalizeLanguageTag('nld')).toBe('nld');
    expect(normalizeLanguageTag('nld-UU')).toBe('nld');
    // The 'und' sentinel stays itself — it must never collapse onto a real
    // language, so an undocumented row only matches an 'und' preference.
    expect(normalizeLanguageTag('und')).toBe('und');
    expect(normalizeLanguageTag('')).toBe('');
  });
});

describe('languageMatches', () => {
  it('matches the picker code against the wire 639-2/region forms, both ways', () => {
    expect(languageMatches('en', 'eng')).toBe(true);
    expect(languageMatches('eng', 'en')).toBe(true);
    expect(languageMatches('ja', 'jpn')).toBe(true);
    expect(languageMatches('es', 'spa')).toBe(true);
    expect(languageMatches('en', 'en-US')).toBe(true);
    expect(languageMatches('en-US', 'en')).toBe(true);
  });

  it('refuses mismatches', () => {
    expect(languageMatches('en', 'spa')).toBe(false);
    expect(languageMatches('en', 'und')).toBe(false);
    expect(languageMatches('nld', 'eng')).toBe(false);
  });

  it('a blank or whitespace preference matches NOTHING (fallback law)', () => {
    expect(languageMatches('', 'eng')).toBe(false);
    expect(languageMatches('   ', 'en')).toBe(false);
  });
});

describe('seedTrackForLanguage', () => {
  const rails = [row('a', 'eng'), row('b', 'spa'), row('c', 'jpn')];

  it('picks the FIRST matching row in wire order', () => {
    expect(seedTrackForLanguage(rails, 'es')?.id).toBe('b');
    expect(seedTrackForLanguage(rails, 'jpn')?.id).toBe('c');
    // Two rows share a language: the first wins deterministically.
    expect(
      seedTrackForLanguage([row('x', 'eng'), row('y', 'eng')], 'en')?.id,
    ).toBe('x');
  });

  it('returns null on no match, blank/non-string preference or missing rails', () => {
    expect(seedTrackForLanguage(rails, 'zzz')).toBeNull();
    expect(seedTrackForLanguage(rails, '')).toBeNull();
    expect(seedTrackForLanguage(rails, '  ')).toBeNull();
    expect(seedTrackForLanguage(rails, null)).toBeNull();
    expect(seedTrackForLanguage(rails, undefined)).toBeNull();
    // Non-string is reachable from a tampered persisted blob; the door holds.
    expect(seedTrackForLanguage(rails, 123 as unknown as string)).toBeNull();
    expect(seedTrackForLanguage([], 'en')).toBeNull();
    expect(seedTrackForLanguage(null, 'en')).toBeNull();
    expect(seedTrackForLanguage(undefined, 'en')).toBeNull();
  });

  it('never invents a row for the und sentinel', () => {
    // A stored 'und' preference is honest data (the user chose "unknown"),
    // but it must not grab the first real-language row.
    expect(seedTrackForLanguage(rails, 'und')).toBeNull();
    expect(seedTrackForLanguage([row('u', 'und')], 'und')?.id).toBe('u');
  });
});
