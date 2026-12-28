/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/formatters.ts
/**
 * Format time in seconds to human-readable string
 */
export const formatTime = (seconds: number): string => {
  // M-MOBILE-27: total on the garbage end too. A non-finite or negative
  // input (an unclamped host position that reached UI state) used to render
  // `1e+299:59:...`-class nonsense; time labels answer "0:00" instead.
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

/**
 * Format file size in bytes to human-readable string
 */
export const formatFileSize = (bytes: number): string => {
  if (bytes === 0) {
    return '0 B';
  }

  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));

  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
};

/**
 * Format ticks (1 tick = 100 nanoseconds) to runtime string
 */
export const formatRuntime = (ticks: number): string => {
  const minutes = Math.floor(ticks / 600000000);
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours}h ${remainingMinutes}m`;
};

/**
 * Format date to relative time string
 */
export const formatRelativeTime = (date: Date): string => {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSeconds = Math.floor(diffMs / 1000);
  const diffMinutes = Math.floor(diffSeconds / 60);
  const diffHours = Math.floor(diffMinutes / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffSeconds < 60) {
    return 'Just now';
  } else if (diffMinutes < 60) {
    return `${diffMinutes} minute${diffMinutes > 1 ? 's' : ''} ago`;
  } else if (diffHours < 24) {
    return `${diffHours} hour${diffHours > 1 ? 's' : ''} ago`;
  } else if (diffDays < 7) {
    return `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;
  } else {
    return date.toLocaleDateString();
  }
};

/**
 * Truncate text with ellipsis.
 *
 * The single-character `…` is the app-wide ellipsis style (review
 * M-MOBILE-64: the UI previously mixed `...` and `…` in the same screens).
 * It also costs one column instead of three, so the kept prefix is
 * `maxLength - 1` characters and the result never exceeds `maxLength`.
 */
export const truncateText = (text: string, maxLength: number): string => {
  if (text.length <= maxLength) {
    return text;
  }
  return text.substring(0, maxLength - 1) + '…';
};

/**
 * The app's real plural helper (S-ui-26, phlix-mobile-ui-009): returns the
 * complete English count phrase ('1 minute', '2 minutes') as one copy unit.
 *
 * Screens used to stitch this themselves with a naive `word + 's'` (or a
 * local `count === 1` ternary), which rendered honest callers like a
 * sleep-timer '1' as '1 minutes' and a one-item queue as '1 items'. The
 * category now comes from Intl.PluralRules — shipped in Hermes on both
 * platforms, and the same engine phlix-ui's src/utils/plural.ts drives —
 * so the rule lives exactly once. Irregular nouns pass their plural form
 * explicitly (`pluralize(2, 'person', 'people')`).
 */
const englishPlurals = new Intl.PluralRules('en');

/**
 * The English plural CATEGORY for a count ('one' | 'other' | …) — the same
 * Intl.PluralRules decision `pluralize` makes, exposed so catalog-backed
 * one/many key pairs (S-mui-014) choose their form without a second rule
 * site. Callers pick the key; the catalog owns the bytes.
 */
export const pluralCategory = (count: number): string => englishPlurals.select(count);

export const pluralize = (
  count: number,
  singular: string,
  plural: string = `${singular}s`
): string =>
  `${count} ${englishPlurals.select(count) === 'one' ? singular : plural}`;

/**
 * Shared short-label table for the cast transport controls (S-ui-40, review
 * phlix-mobile-ui-065). `visible` is the on-screen label and stays
 * byte-identical to what the chrome has always rendered (tests query these
 * buttons by their text); `spoken` gives screen readers a glyph-free
 * description so the ⏪/⏸/⏹ symbols never carry meaning alone. One table
 * for the whole family keeps the visible/spoken pairings from drifting.
 */
export const transportLabels = {
  rewind: { visible: '⏪ 15s', spoken: 'Rewind 15 seconds' },
  forward: { visible: '15s ⏩', spoken: 'Forward 15 seconds' },
  pause: { visible: '⏸ Pause', spoken: 'Pause' },
  resume: { visible: '▶ Resume', spoken: 'Resume playback' },
  stop: { visible: '⏹ Stop', spoken: 'Stop casting' },
} as const;
