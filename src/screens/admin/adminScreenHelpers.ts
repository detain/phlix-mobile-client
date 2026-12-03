/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/admin/adminScreenHelpers.ts
//
// Pure, side-effect-free helpers extracted from the admin Users + Libraries
// screens (slice E6b) so the screen-only logic is unit-testable without
// rendering React Native. Everything here is deterministic; no I/O, no timers.

import type {
  AdminUser,
  UserStatus,
  ScanJob,
  JobStatus,
  PluginSettingSchema,
  MaintenanceJobStatus,
  NetworkStatus,
} from '../../types/admin';
import { formatFileSize } from '../../utils/formatters';

/** The user-status filter the AdminUsers screen exposes ("all" = no filter). */
export type UserStatusFilter = 'all' | UserStatus;

/** The ordered set of filter chips rendered above the user list. */
export const USER_STATUS_FILTERS: UserStatusFilter[] = [
  'all',
  'pending',
  'active',
  'disabled',
];

/**
 * Filter a user list by the selected status chip. `'all'` returns the list
 * unchanged. Comparison is on the server `status` field verbatim.
 */
export const filterUsersByStatus = (
  users: AdminUser[],
  filter: UserStatusFilter
): AdminUser[] => {
  if (filter === 'all') {
    return users;
  }
  return users.filter((u) => u.status === filter);
};

/**
 * Parse the free-text "paths" field of the create/edit library modal into a
 * clean string[]. Accepts comma- AND/OR newline-separated input, trims each
 * entry, and drops blanks/duplicates (preserving first-seen order).
 */
export const parsePathsInput = (raw: string): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\n,]+/)) {
    const path = part.trim();
    if (path.length === 0) {
      continue;
    }
    if (seen.has(path)) {
      continue;
    }
    seen.add(path);
    out.push(path);
  }
  return out;
};

/** Render a string[] of paths back into the multiline editor value. */
export const pathsToInput = (paths: string[] | undefined): string =>
  (paths ?? []).join('\n');

/**
 * Poll predicate: a scan/rescan/metadata job is "active" (and therefore the
 * status poll should keep running) only while it is queued or running. A
 * `null` job (no job on record) is NOT active. `completed`/`failed` are
 * terminal — the caller must stop + clear its interval when this returns false.
 */
export const isJobActive = (
  status: JobStatus | null | undefined
): status is 'queued' | 'running' =>
  status === 'queued' || status === 'running';

/** Convenience: derive activeness directly from a (possibly null) ScanJob. */
export const isScanJobActive = (job: ScanJob | null | undefined): boolean =>
  isJobActive(job?.status);

/**
 * Short human badge for a scan job, e.g. "Scanning… 42%" / "Completed" /
 * "Failed". Tolerates missing progress. Returns null when there is no job.
 */
export const scanJobBadge = (job: ScanJob | null | undefined): string | null => {
  if (!job) {
    return null;
  }
  const pct =
    typeof job.progress_percent === 'number'
      ? ` ${Math.round(job.progress_percent)}%`
      : '';
  switch (job.status) {
    case 'queued':
      return 'Queued';
    case 'running':
      return `${verbForJobType(job.job_type)}…${pct}`;
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    default:
      return job.status;
  }
};

/** Present-progressive verb for a job kind, used in the running badge. */
export const verbForJobType = (jobType: ScanJob['job_type']): string => {
  switch (jobType) {
    case 'scan':
      return 'Scanning';
    case 'rescan':
      return 'Rescanning';
    case 'metadata':
      return 'Matching';
    default:
      return 'Working';
  }
};

/**
 * Library `type` values the create/edit picker offers.
 *
 * The `libraries.type` ENUM is SEVEN members — migration 035 added `book` AND
 * `audiobook`:
 *
 *     enum('movie','series','music','photo','video','book','audiobook')
 *
 * `audiobook` was missing here, so an audiobook library could not be created
 * from mobile, and editing one highlighted no chip (the picker had nothing to
 * match) while saving resubmitted an unlisted value.
 *
 * NOTE this is the LIBRARY-kind vocabulary, NOT `MediaType` (the 13-member
 * `media_items.type` ENUM). They overlap but are distinct.
 */
export const LIBRARY_TYPES = [
  'movie',
  'series',
  'music',
  'photo',
  'book',
  'video',
  'audiobook',
] as const;

export type LibraryType = (typeof LIBRARY_TYPES)[number];

/** Whether the `series_per_directory` toggle applies to a chosen type. */
export const supportsSeriesPerDirectory = (type: string): boolean =>
  type === 'series';

// ── Plugins / Auth-providers / Server-settings helpers (E10c) ──

/** The normalized kind of a setting/schema field input the form renders. */
export type SettingFieldKind = 'bool' | 'number' | 'string';

/**
 * A single form field derived from a plugin's `settings_schema`, flattened to
 * what the editor needs: its key, the kind of control, whether it is required /
 * secret, a human label (falls back to the key) and an optional description.
 */
export interface PluginSettingField {
  key: string;
  kind: SettingFieldKind;
  required: boolean;
  secret: boolean;
  label: string;
  description?: string;
}

/**
 * Normalize a raw schema `type` string to one of the three input kinds the form
 * supports. `bool`/`boolean` → bool; numeric kinds → number; everything else
 * (incl. unknown) falls back to a plain string input.
 */
export const settingKindForType = (type: string | undefined): SettingFieldKind => {
  switch ((type ?? '').toLowerCase()) {
    case 'bool':
    case 'boolean':
      return 'bool';
    case 'number':
    case 'int':
    case 'integer':
    case 'float':
    case 'double':
      return 'number';
    default:
      return 'string';
  }
};

/** Whether a schema field is a secret (masked) input. */
export const isSecretField = (schema: PluginSettingSchema | undefined): boolean =>
  !!schema?.secret;

/**
 * Flatten a plugin `settings_schema` map into an ORDERED field list for the
 * settings form. Object-key insertion order is preserved. An undefined/empty
 * schema yields an empty list (the screen shows "no configurable settings").
 */
export const pluginSettingFields = (
  schema: Record<string, PluginSettingSchema> | undefined
): PluginSettingField[] => {
  if (!schema) {
    return [];
  }
  return Object.keys(schema).map((key) => {
    const field = schema[key];
    return {
      key,
      kind: settingKindForType(field?.type),
      required: !!field?.required,
      secret: !!field?.secret,
      label: field?.label && field.label.trim() !== '' ? field.label : key,
      description: field?.description,
    };
  });
};

/**
 * Validate a plugin install URL. The server accepts ONLY `https://` or
 * `file://` schemes. Returns null when valid, else a human error string.
 */
export const validatePluginUrl = (url: string): string | null => {
  const trimmed = url.trim();
  if (trimmed.length === 0) {
    return 'A URL is required.';
  }
  if (!/^https:\/\//i.test(trimmed) && !/^file:\/\//i.test(trimmed)) {
    return 'URL must start with https:// or file://.';
  }
  return null;
};

/**
 * The server-settings field kind for a given key, read off the `types` map.
 * Unknown keys (no type entry) render as a plain string input.
 */
export const settingFieldType = (
  types: Record<string, string> | undefined,
  key: string
): SettingFieldKind => settingKindForType(types?.[key]);

/**
 * Coerce a raw text-input string back into the typed value the server expects
 * for a given field kind. `bool` is handled by the Switch (not this fn) — it is
 * included for completeness and accepts "true"/"1"/"yes". `number` parses a
 * finite number (falls back to the original string when unparseable so the
 * server can validate + reject rather than silently dropping). `string` passes
 * through verbatim.
 */
export const coerceSettingValue = (
  kind: SettingFieldKind,
  raw: string
): unknown => {
  switch (kind) {
    case 'bool': {
      const v = raw.trim().toLowerCase();
      return v === 'true' || v === '1' || v === 'yes';
    }
    case 'number': {
      const n = Number(raw.trim());
      return Number.isFinite(n) && raw.trim() !== '' ? n : raw;
    }
    default:
      return raw;
  }
};

/**
 * Render a (possibly non-string) setting value into the text shown in an input.
 * Objects/arrays are JSON-stringified; null/undefined become an empty string;
 * booleans/numbers are stringified.
 */
export const settingValueToInput = (value: unknown): string => {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
};

/** Whether a server-settings key is currently overridden (env/config override). */
export const isOverridden = (
  overridden: string[] | undefined,
  key: string
): boolean => !!overridden?.includes(key);

// ── Backup / Logs / FS-browse helpers (E10d) ──

/**
 * Human-readable backup size. Reuses `formatFileSize` for finite, non-negative
 * numbers; anything else (undefined/NaN/negative) renders as an em-dash so a
 * malformed `size` never throws or shows "NaN B".
 */
export const formatBackupSize = (bytes: number | undefined | null): string => {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
    return '—';
  }
  return formatFileSize(bytes);
};

/**
 * Validate the backup-schedule form inputs. `days` is the auto-backup interval
 * (whole days, ≥ 0 — 0 disables); `count` is how many backups to retain (≥ 1).
 * Both come from text inputs, so empty strings are treated as "unchanged" and
 * pass (the screen omits unchanged fields from the PUT). Returns null when
 * valid, else a human error string.
 */
export const validateScheduleInput = (
  days: string,
  count: string
): string | null => {
  const d = days.trim();
  if (d !== '') {
    const n = Number(d);
    if (!Number.isInteger(n) || n < 0) {
      return 'Interval must be a whole number of days (0 or more).';
    }
  }
  const c = count.trim();
  if (c !== '') {
    const n = Number(c);
    if (!Number.isInteger(n) || n < 1) {
      return 'Retention count must be a whole number of 1 or more.';
    }
  }
  return null;
};

/**
 * The parent directory path one level up from `path`, or null when there is no
 * parent (root, empty, or a single top-level segment). Normalizes by stripping
 * a trailing slash first; preserves the leading slash on absolute paths and
 * always returns at least "/" for a one-level-deep absolute path.
 */
export const parentPath = (path: string | null | undefined): string | null => {
  if (!path) {
    return null;
  }
  // Strip a single trailing slash (but keep a lone "/" as-is).
  const trimmed = path.length > 1 ? path.replace(/\/+$/, '') : path;
  if (trimmed === '' || trimmed === '/') {
    return null;
  }
  const idx = trimmed.lastIndexOf('/');
  if (idx < 0) {
    // No slash at all (a bare segment) → no parent.
    return null;
  }
  if (idx === 0) {
    // e.g. "/movies" → root "/".
    return '/';
  }
  return trimmed.slice(0, idx);
};

/** One crumb in the FS-browser breadcrumb trail. */
export interface Breadcrumb {
  label: string;
  path: string;
}

/**
 * Build a breadcrumb trail for an absolute path, e.g.
 * `/a/b/c` → [{root "/"}, {a "/a"}, {b "/a/b"}, {c "/a/b/c"}]. A null/empty
 * path yields just the root crumb. Relative paths (no leading slash) get NO
 * synthetic root — each segment accumulates verbatim.
 */
export const breadcrumbs = (path: string | null | undefined): Breadcrumb[] => {
  if (!path || path === '/') {
    return [{ label: '/', path: '/' }];
  }
  const absolute = path.startsWith('/');
  const segments = path.split('/').filter((s) => s.length > 0);
  const crumbs: Breadcrumb[] = absolute ? [{ label: '/', path: '/' }] : [];
  let acc = absolute ? '' : '';
  for (const seg of segments) {
    acc = absolute ? `${acc}/${seg}` : acc === '' ? seg : `${acc}/${seg}`;
    crumbs.push({ label: seg, path: acc });
  }
  return crumbs;
};

/** The line-count options the log tail picker exposes. */
export const LOG_LINE_OPTIONS = [200, 500, 1000] as const;

export type LogLineCount = (typeof LOG_LINE_OPTIONS)[number];

/**
 * Clamp a requested log-tail line count into the server-accepted range
 * (1–2000). Non-finite/≤0 inputs fall back to the default 200.
 */
export const clampLogLines = (lines: number | undefined): number => {
  if (typeof lines !== 'number' || !Number.isFinite(lines) || lines < 1) {
    return 200;
  }
  return Math.min(2000, Math.floor(lines));
};

// ── User-facing label maps (phlix-mobile-ui-032 / S-ui-25) ──
//
// Wire vocabularies (library kinds, plugin types, activity actions, setting
// kinds) must never reach user chrome as raw machine tokens. Each lookup below
// carries human copy for every value the server estate actually emits today and
// a sentence-cased default for anything unknown (future server enums).

const LIBRARY_TYPE_LABELS: Record<string, string> = {
  movie: 'Movies',
  series: 'TV Series',
  music: 'Music',
  photo: 'Photos',
  video: 'Videos',
  book: 'Books',
  audiobook: 'Audiobooks',
};

/** Human label for a library-kind token (`movie` → `Movies`). */
export const libraryTypeLabel = (type: string | undefined): string => {
  if (!type) {
    return 'Unknown type';
  }
  return LIBRARY_TYPE_LABELS[type.toLowerCase()] ?? 'Unknown type';
};

const PLUGIN_TYPE_LABELS: Record<string, string> = {
  'metadata-provider': 'Metadata',
  scrobbler: 'Scrobbler',
  'subtitle-provider': 'Subtitles',
  'ui-theme': 'Theme',
  'auth-provider': 'Sign-in',
};

/** Human label for a plugin type token from plugin.json (`ui-theme` → `Theme`). */
export const pluginTypeLabel = (type: string | undefined): string => {
  if (!type) {
    return 'Unknown type';
  }
  return PLUGIN_TYPE_LABELS[type.toLowerCase()] ?? 'Unknown type';
};

const ACTIVITY_ACTION_LABELS: Record<string, string> = {
  login: 'Signed in',
  logout: 'Signed out',
  search: 'Searched',
  profile_change: 'Updated profile',
  register: 'Registered',
  playback_completed: 'Finished watching',
  added: 'Added an item',
  updated: 'Updated an item',
  removed: 'Removed an item',
};

/**
 * Human phrase for an activity-feed action token (auth `activity_type`,
 * library `change_type`, playback `event_type`). Unknown tokens read as
 * "Unknown action" rather than leaking the wire value.
 */
export const activityActionLabel = (action: string | undefined): string => {
  if (!action) {
    return 'Unknown action';
  }
  return ACTIVITY_ACTION_LABELS[action.toLowerCase()] ?? 'Unknown action';
};

const SETTING_KIND_LABELS: Record<SettingFieldKind, string> = {
  bool: 'Yes/No',
  number: 'Number',
  string: 'Text',
};

/** Human label for a normalized setting-field input kind (`bool` → `Yes/No`). */
export const settingKindLabel = (kind: string | undefined): string => {
  if (!kind) {
    return 'Text';
  }
  return SETTING_KIND_LABELS[kind as SettingFieldKind] ?? 'Text';
};

// ── Health / metrics / maintenance display helpers (S-mobile-once-37) ──

/**
 * Semantic tone for a network-health status; screens map tone → color token.
 * Unknown values read as 'offline' (fail-closed display, never a silent green).
 */
export const networkStatusTone = (
  status: NetworkStatus | string | null | undefined
): 'success' | 'warning' | 'error' => {
  if (status === 'healthy') {
    return 'success';
  }
  if (status === 'degraded') {
    return 'warning';
  }
  return 'error';
};

/** Latency label for the health cards: `null` → an honest dash, never 0ms. */
export const formatLatency = (ms: number | null | undefined): string =>
  typeof ms === 'number' ? `${Math.round(ms)} ms` : '—';

/** Throughput label from a bytes-per-second figure, reusing the app formatter. */
export const formatThroughput = (bytesPerSec: number | null | undefined): string =>
  typeof bytesPerSec === 'number' ? `${formatFileSize(bytesPerSec)}/s` : '—';

/** Error-rate label: the server sends a fraction (0.012), UI shows `1.2%`. */
export const formatErrorRate = (rate: number | null | undefined): string =>
  typeof rate === 'number' ? `${(rate * 100).toFixed(1)}%` : '—';

/** Convenience: a maintenance job that still has work pending/in flight. */
export const isMaintenanceJobActive = (
  status: MaintenanceJobStatus | string | null | undefined
): boolean => status === 'queued' || status === 'running';

/**
 * Short badge for a maintenance job status. Unknown statuses read through
 * verbatim (capitalized) so a server-side vocabulary addition is visible in
 * the UI rather than silently mapped to "Completed".
 */
export const maintenanceJobBadge = (
  status: MaintenanceJobStatus | string | null | undefined
): string => {
  switch (status) {
    case 'queued':
      return 'Queued';
    case 'running':
      return 'Running…';
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    default:
      return status ? String(status) : 'Unknown';
  }
};

/** Mode chip text for a catalogue entry: runs inline vs. joins the queue. */
export const maintenanceModeLabel = (mode: string | undefined): string =>
  mode === 'sync' ? 'Runs now' : mode === 'queued' ? 'Queued job' : 'Unknown mode';

/** One-line identity for an active stream row: device + what it is playing. */
export const activeStreamLabel = (
  deviceId: string,
  streamType: string | undefined
): string => `${deviceId} · ${streamType || 'direct'}`;

