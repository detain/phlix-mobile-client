/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/__tests__/formatters.test.ts
import {
  formatTime,
  formatFileSize,
  formatRuntime,
  formatRelativeTime,
  truncateText,
  pluralize,
} from '../formatters';

describe('formatters', () => {
  describe('formatTime', () => {
    it('formats seconds to MM:SS when under an hour', () => {
      expect(formatTime(0)).toBe('0:00');
      expect(formatTime(30)).toBe('0:30');
      expect(formatTime(59)).toBe('0:59');
      expect(formatTime(60)).toBe('1:00');
      expect(formatTime(90)).toBe('1:30');
      expect(formatTime(125)).toBe('2:05');
      expect(formatTime(3599)).toBe('59:59');
    });

    it('formats seconds to H:MM:SS when over an hour', () => {
      expect(formatTime(3600)).toBe('1:00:00');
      expect(formatTime(3661)).toBe('1:01:01');
      expect(formatTime(7200)).toBe('2:00:00');
      expect(formatTime(36599)).toBe('10:09:59');
    });

    it('handles fractional seconds by rounding down', () => {
      expect(formatTime(0.9)).toBe('0:00');
      expect(formatTime(30.7)).toBe('0:30');
      expect(formatTime(59.9)).toBe('0:59');
    });

    // M-MOBILE-27: garbage in, honest zero out — never NaN/-x artifacts.
    // (Finite-but-absurd values like 1e303 are the SEEK clamp's business,
    // not the label formatter's — see clampSeekSeconds.)
    it('answers 0:00 for non-finite and negative inputs', () => {
      expect(formatTime(Number.POSITIVE_INFINITY)).toBe('0:00');
      expect(formatTime(NaN)).toBe('0:00');
      expect(formatTime(-5)).toBe('0:00');
    });
  });

  describe('formatFileSize', () => {
    it('formats bytes to B', () => {
      expect(formatFileSize(0)).toBe('0 B');
      expect(formatFileSize(512)).toBe('512 B');
    });

    it('formats bytes to KB', () => {
      expect(formatFileSize(1024)).toBe('1 KB');
      expect(formatFileSize(1536)).toBe('1.5 KB');
      expect(formatFileSize(10240)).toBe('10 KB');
    });

    it('formats bytes to MB', () => {
      expect(formatFileSize(1048576)).toBe('1 MB');
      expect(formatFileSize(1572864)).toBe('1.5 MB');
      expect(formatFileSize(104857600)).toBe('100 MB');
    });

    it('formats bytes to GB', () => {
      expect(formatFileSize(1073741824)).toBe('1 GB');
      expect(formatFileSize(1610612736)).toBe('1.5 GB');
    });

    it('formats bytes to TB', () => {
      expect(formatFileSize(1099511627776)).toBe('1 TB');
    });

    it('rounds to two decimal places', () => {
      expect(formatFileSize(1536)).toBe('1.5 KB');
      expect(formatFileSize(1048576 + 524288)).toBe('1.5 MB');
    });
  });

  describe('formatRuntime', () => {
    it('formats ticks to minutes when under an hour', () => {
      expect(formatRuntime(0)).toBe('0 min');
      expect(formatRuntime(600000000)).toBe('1 min');
      expect(formatRuntime(6000000000)).toBe('10 min');
      expect(formatRuntime(35400000000)).toBe('59 min');
    });

    it('formats ticks to hours and minutes when over an hour', () => {
      expect(formatRuntime(36000000000)).toBe('1h 0m');
      expect(formatRuntime(36600000000)).toBe('1h 1m');
      expect(formatRuntime(54000000000)).toBe('1h 30m');
      expect(formatRuntime(72000000000)).toBe('2h 0m');
    });
  });

  describe('formatRelativeTime', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-08-01T12:00:00Z'));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('returns "Just now" for times under a minute', () => {
      const date = new Date('2026-08-01T11:59:30Z');
      expect(formatRelativeTime(date)).toBe('Just now');
    });

    it('formats minutes ago', () => {
      const date = new Date('2026-08-01T11:59:00Z');
      expect(formatRelativeTime(date)).toBe('1 minute ago');
    });

    it('formats multiple minutes ago', () => {
      const date = new Date('2026-08-01T11:55:00Z');
      expect(formatRelativeTime(date)).toBe('5 minutes ago');
    });

    it('formats hours ago', () => {
      const date = new Date('2026-08-01T10:00:00Z');
      expect(formatRelativeTime(date)).toBe('2 hours ago');
    });

    it('formats multiple hours ago', () => {
      const date = new Date('2026-08-01T06:00:00Z');
      expect(formatRelativeTime(date)).toBe('6 hours ago');
    });

    it('formats days ago', () => {
      const date = new Date('2026-07-31T12:00:00Z');
      expect(formatRelativeTime(date)).toBe('1 day ago');
    });

    it('formats multiple days ago', () => {
      const date = new Date('2026-07-27T12:00:00Z');
      expect(formatRelativeTime(date)).toBe('5 days ago');
    });

    it('returns locale date string for dates over a week old', () => {
      const date = new Date('2026-06-01T12:00:00Z');
      expect(formatRelativeTime(date)).toBe('6/1/2026');
    });
  });

  describe('truncateText', () => {
    it('returns original text if under maxLength', () => {
      expect(truncateText('Hello', 10)).toBe('Hello');
      expect(truncateText('Hello', 5)).toBe('Hello');
    });

    it('truncates text with the app-wide single-character ellipsis', () => {
      // M-MOBILE-64: `…` is the canonical ellipsis; the kept prefix is
      // maxLength - 1 chars, so the result never exceeds maxLength.
      expect(truncateText('Hello World', 8)).toBe('Hello W…');
      expect(truncateText('Very long text here', 10)).toBe('Very long…');
    });

    it('handles edge case of maxLength of 3', () => {
      expect(truncateText('Hello', 3)).toBe('He…');
    });

    it('handles text exactly at maxLength', () => {
      expect(truncateText('Hello', 5)).toBe('Hello');
    });

    it('handles empty string', () => {
      expect(truncateText('', 10)).toBe('');
    });

    it('handles string longer than maxLength by exactly 3', () => {
      // Single-character `…` keeps maxLength-1 characters of the prefix.
      expect(truncateText('Hello', 2)).toBe('H…');
    });
  });

  describe('pluralize', () => {
    // S-ui-26 (phlix-mobile-ui-009): the acceptance pin. The count and its
    // noun leave the helper as ONE copy phrase — screens no longer stitch
    // `count + ' ' + word + 's'` fragments (the old naive rule rendered an
    // honest '1' as '1 minutes' / '1 items').
    it('renders the count of one as the singular phrase', () => {
      expect(pluralize(1, 'minute')).toBe('1 minute');
    });

    it('renders counts above one with the regular plural', () => {
      expect(pluralize(2, 'minute')).toBe('2 minutes');
      expect(pluralize(15, 'minute')).toBe('15 minutes');
      expect(pluralize(120, 'item')).toBe('120 items');
    });

    it('renders zero as the plural — the English "other" category', () => {
      expect(pluralize(0, 'item')).toBe('0 items');
    });

    it("takes irregular nouns from the explicit plural slot, not +'s'", () => {
      // A naive `word + 's'` implementation returns '2 persons' here; the
      // helper never builds the plural form without being told to.
      expect(pluralize(2, 'person', 'people')).toBe('2 people');
      expect(pluralize(1, 'person', 'people')).toBe('1 person');
    });

    it('follows the Intl category for fractional counts', () => {
      // Intl.PluralRules('en') only calls 1 (and 1.0) "one" — the value is
      // still formatted first, so 1.5 lands on the plural.
      expect(pluralize(1.5, 'minute')).toBe('1.5 minutes');
      expect(pluralize(1.0, 'minute')).toBe('1 minute');
    });

    it('covers the phrases the migrated hand-rolled sites render', () => {
      // S-mui-013 (phlix-mobile-ui-014): CastScreen, the four admin screens
      // and the SyncPlay modal/overlay used to stitch these with a local
      // `n === 1 ? '' : 's'` ternary; the helper output is byte-identical,
      // so these pins are what the screens now depend on.
      expect(pluralize(1, 'device')).toBe('1 device');
      expect(pluralize(2, 'device')).toBe('2 devices');
      expect(pluralize(1, 'backup')).toBe('1 backup');
      expect(pluralize(4, 'backup')).toBe('4 backups');
      expect(pluralize(1, 'file')).toBe('1 file');
      expect(pluralize(9, 'file')).toBe('9 files');
      expect(pluralize(1, 'provider')).toBe('1 provider');
      expect(pluralize(3, 'provider')).toBe('3 providers');
      expect(pluralize(1, 'setting')).toBe('1 setting');
      expect(pluralize(12, 'setting')).toBe('12 settings');
      expect(pluralize(1, 'member')).toBe('1 member');
      expect(pluralize(2, 'member')).toBe('2 members');
      expect(pluralize(0, 'member')).toBe('0 members');
      expect(pluralize(1, 'other')).toBe('1 other');
      expect(pluralize(2, 'other')).toBe('2 others');
    });
  });
});
