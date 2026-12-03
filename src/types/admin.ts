/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/types/admin.ts
//
// Admin domain types (slice E6a). Field names mirror the phlix-server admin
// payloads VERBATIM — snake_case, NO camelCase remapping. Booleans the server
// stores as MySQL TINYINT (0/1) are typed `boolean` here because the admin JSON
// encoder emits them as JSON booleans; callers should still treat them as
// truthy/falsy and not strictly `=== true`.

/** User account lifecycle status (server ENUM). */
export type UserStatus = 'pending' | 'active' | 'disabled';

/**
 * An admin-visible user row from `GET /admin/users` / `GET /admin/users/{id}`.
 * `display_name`, timestamps and `last_login` may be null on a fresh account.
 */
export interface AdminUser {
  id: string;
  username: string;
  email: string;
  display_name: string | null;
  is_admin: boolean;
  status: UserStatus;
  created_at: string | null;
  updated_at: string | null;
  last_login: string | null;
}

/** Body for `POST /admin/users`. `is_admin` defaults to false server-side. */
export interface CreateUserInput {
  username: string;
  email: string;
  password: string;
  is_admin?: boolean;
}

/** Body for `PUT /admin/users/{id}` — all fields optional (partial update). */
export interface UpdateUserInput {
  username?: string;
  email?: string;
  password?: string;
}

/** Scan/rescan/metadata job kind (server `library_jobs.job_type`). */
export type JobType = 'scan' | 'rescan' | 'metadata';

/** Library job lifecycle status. */
export type JobStatus = 'queued' | 'running' | 'completed' | 'failed';

/**
 * A library scan/rescan/metadata job row
 * (`GET /libraries/{id}/scan-status` / `.../scan-history`).
 */
export interface ScanJob {
  id: string;
  library_id: string;
  job_type: JobType;
  status: JobStatus;
  current_path?: string | null;
  progress_percent?: number | null;
  created_at: string;
  started_at?: string | null;
  completed_at?: string | null;
  error_message?: string | null;
}

/** Body for `POST /libraries`. */
export interface CreateLibraryInput {
  name: string;
  type: string;
  paths: string[];
  options?: Record<string, unknown>;
  series_per_directory?: boolean;
}

/** Body for `PUT /libraries/{id}` — all fields optional (partial update). */
export interface UpdateLibraryInput {
  name?: string;
  type?: string;
  paths?: string[];
  options?: Record<string, unknown>;
  series_per_directory?: boolean;
}

// ── Dashboard row types (`/admin/dashboard/*` → { success, data, count }) ──

/** An active playback session from `GET /admin/dashboard/now-playing`. */
export interface NowPlayingSession {
  session_id?: string;
  user_id?: string;
  username?: string;
  media_item_id?: string;
  media_title?: string;
  device_name?: string;
  position_ticks?: number;
  duration_ticks?: number;
  progress_percent?: number;
  state?: string;
  started_at?: string;
  [key: string]: unknown;
}

/** A top user row from `/admin/dashboard/top-users` or `/admin/stats/top-users`. */
export interface TopUser {
  user_id?: string;
  username?: string;
  display_name?: string | null;
  play_count?: number;
  total_duration?: number;
  [key: string]: unknown;
}

/** A top media row from `/admin/dashboard/top-media` or `/admin/stats/top-media`. */
export interface TopMedia {
  media_item_id?: string;
  title?: string;
  name?: string;
  type?: string;
  play_count?: number;
  poster_url?: string;
  [key: string]: unknown;
}

/** A storage summary row from `/admin/dashboard/storage` or `/admin/stats/storage`. */
export interface StorageStat {
  library_id?: string;
  library_name?: string;
  item_count?: number;
  total_size?: number;
  [key: string]: unknown;
}

/** A recent-activity entry from `GET /admin/dashboard/activity`. */
export interface ActivityEntry {
  id?: string;
  user_id?: string;
  username?: string;
  action?: string;
  media_item_id?: string;
  media_title?: string;
  created_at?: string;
  [key: string]: unknown;
}

/** A playback-stats row from `GET /admin/stats/playback`. */
export interface PlaybackStat {
  date?: string;
  play_count?: number;
  unique_users?: number;
  total_duration?: number;
  [key: string]: unknown;
}

// ── Plugins (E10c) — `PluginAdminController` + `PluginCatalogController` ──
//
// Envelopes are BARE `{plugins}` / `{plugin}` / `{sources}` etc (NOT the
// `{success,data}` shape). Settings VALUES are free-form per-plugin → typed
// `unknown` (callers coerce by the declared schema `type`).

/** An installed-plugin row from `GET /admin/plugins`. */
export interface Plugin {
  id: string;
  name: string;
  version: string;
  type: string;
  entry?: string;
  enabled: boolean;
  installed_at?: string | null;
  signed?: boolean;
  settings?: Record<string, unknown>;
  [key: string]: unknown;
}

/**
 * One field's declaration in a plugin's `settings_schema`. `type` is the field
 * kind the form renders (string/number/bool/…); `secret` masks the input.
 */
export interface PluginSettingSchema {
  type: string;
  required?: boolean;
  secret?: boolean;
  label?: string;
  description?: string;
  [key: string]: unknown;
}

/** Full plugin detail from `GET /admin/plugins/{name}` (adds the settings schema). */
export interface PluginDetail {
  name: string;
  version: string;
  type: string;
  enabled: boolean;
  installed_at?: string | null;
  settings_schema?: Record<string, PluginSettingSchema>;
  settings?: Record<string, unknown>;
  [key: string]: unknown;
}

/** A plugin entry inside a catalog (`catalogs[].plugins[]`). */
export interface CatalogPlugin {
  name: string;
  version: string;
  installed: boolean;
  enabled: boolean;
  [key: string]: unknown;
}

/** One catalog source's resolved listing. */
export interface PluginCatalog {
  source: string;
  name: string;
  plugins: CatalogPlugin[];
}

/** A per-source fetch error from `GET /admin/plugins/catalog`. */
export interface CatalogError {
  source: string;
  error: string;
}

/** Whole `GET /admin/plugins/catalog` payload. */
export interface CatalogResponse {
  default_source: string;
  sources: string[];
  catalogs: PluginCatalog[];
  errors: CatalogError[];
}

// ── Auth providers (E10c) — `AuthProviderController` ──

/** A provider row from `GET /admin/auth-providers`. */
export interface AuthProvider {
  name: string;
  supports_authentication: boolean;
  [key: string]: unknown;
}

/**
 * The JSON-schema describing a provider's config, from
 * `GET /admin/auth-providers/{name}/config-schema`. Free-form JSON-schema →
 * `unknown`-valued map (there is NO config WRITE route — schema is read-only).
 */
export type AuthProviderConfigSchema = Record<string, unknown>;

// ── Server settings (E10c) — `AdminSettingsController` ──
//
// ENVELOPED `{success, data:{...}}` on the wire → the manager unwraps `.data`
// into this shape. Setting VALUES are free-form → `unknown`.

/** Unwrapped `GET|PUT /admin/settings` payload. */
export interface ServerSettings {
  settings: Record<string, unknown>;
  overridden: string[];
  types: Record<string, string>;
}

// ── Backup (E10d) — `BackupController` ──
//
// ENVELOPED on the wire `{success, data|message, count?}`. The manager unwraps
// `.data` for the list / schema reads; mutating ops surface `.message`.

/** A backup record from `GET /admin/backup/list`. */
export interface Backup {
  id: string;
  created_at: string;
  label: string;
  size: number;
}

/** The auto-backup schedule from `GET /admin/backup/schedule` (unwrapped `.data`). */
export interface BackupSchedule {
  auto_backup_interval_days: number;
  retention_count: number;
  next_scheduled_backup: string | null;
  next_scheduled_backup_iso: string | null;
}

/** Body for `PUT /admin/backup/schedule` — both fields optional (partial). */
export interface UpdateBackupScheduleInput {
  auto_backup_interval_days?: number;
  retention_count?: number;
}

// ── Logs (E10d) — `LogController` — BARE envelopes ──

/** A log-file entry from `GET /admin/logs`. */
export interface LogFile {
  name: string;
  size: number;
  modified_at: string;
}

/**
 * Tail output from `GET /admin/logs/tail` (single file → `file` set) or
 * `GET /admin/logs/tail-all` (merged → `files` set). `lines` is the tail body.
 */
export interface LogTail {
  file?: string;
  files?: string[];
  lines: string[];
  truncated: boolean;
}

// ── FS browse (E10d) — `FsBrowseController` ──
//
// ENVELOPED `{success, data}`; the manager unwraps `.data`. Directories only.

/** One directory entry from `GET /admin/fs/browse`. */
export interface FsEntry {
  name: string;
  path: string;
}

/**
 * A directory listing (unwrapped `.data`). `path`/`parent` are null at the
 * filesystem roots (empty/absent `?path=`). `entries` are sub-directories only.
 */
export interface FsListing {
  path: string | null;
  parent: string | null;
  entries: FsEntry[];
}

// ── Health (admin parity slice S-mobile-once-37) — `HealthController` ──
//
// BARE payloads (no success/data envelope); server shapes are camelCase here
// (they read worker-shared state, not DB rows), unlike the snake_case
// maintenance/metrics payloads below.

/** The `relay` block of `GET /health/relay` (worker-shared relay snapshot). */
export interface RelayHealthSnapshot {
  connected: boolean;
  active: boolean;
  reconnectAttempts: number;
  lastDisconnectTime: string | null;
  activeSessions: number;
  lastConnectError: string | null;
  lastConnectErrorAt: string | null;
  stale: boolean;
}

/** The `hub` block of `GET /health/relay` (hub-side enrollment/heartbeat view). */
export interface RelayHubHealth {
  lastSuccessfulHeartbeat: string | null;
  consecutiveFailures: number;
  lastLatencyMs: number | null;
  stale: boolean;
  isEnrolled: boolean;
  enrollmentExpiresAt: string | null;
}

/** Body of `GET /health/relay`. */
export interface RelayHealth {
  relay: RelayHealthSnapshot;
  hub: RelayHubHealth;
}

/** `GET /health/network` status ladder: <100ms healthy, <=500ms degraded, else offline. */
export type NetworkStatus = 'healthy' | 'degraded' | 'offline';

/** Body of `GET /health/network` (`stale`/`error` only on the not-measured arms). */
export interface NetworkHealth {
  latencyMs: number | null;
  status: NetworkStatus;
  measuredAt: string;
  stale?: boolean;
  error?: string;
}

// ── Active streams (S-mobile-once-37) — `StreamLimitController` (admin group) ──
//
// BARE payload; snake_case DB rows verbatim.

/** One live stream row from `GET /admin/profiles/{id}/active-streams`. */
export interface ActiveStream {
  id: number;
  profile_id: string;
  device_id: string;
  session_id: string;
  started_at: string;
  last_heartbeat_at: string;
  /** Server default `'direct'`; transcode arms vary by deployment. */
  stream_type: string;
}

/** Body of `GET /admin/profiles/{id}/active-streams`. */
export interface ActiveStreamsResponse {
  active_streams: ActiveStream[];
  count: number;
}

// ── Maintenance (S-mobile-once-37) — `MaintenanceController` ──
//
// Lists are ENVELOPED `{success, data, count}`; a single job is
// `{success, data}`; actions answer with `{success, task, mode, ...}`.

/** Execution mode declared by the server task catalogue. */
export type MaintenanceMode = 'sync' | 'queued';

/** One entry of `GET /admin/maintenance/tasks` (the quick-action catalogue). */
export interface MaintenanceTaskEntry {
  task: string;
  mode: MaintenanceMode;
  label: string;
  description: string;
  destructive: boolean;
}

/** Job lifecycle: queued → running → completed | failed. */
export type MaintenanceJobStatus = 'queued' | 'running' | 'completed' | 'failed';

/**
 * A maintenance job row (`decodeRow`). `id` is a server minted UUID string.
 * `params` is `{}`-or-`[]` on the wire for an empty parameter set (PHP
 * json_decode assoc quirk) — never dereference an index blindly.
 */
export interface MaintenanceJob {
  id: string;
  task: string;
  status: MaintenanceJobStatus;
  params: Record<string, unknown>;
  result: Record<string, unknown> | null;
  error: string | null;
  requested_by: string | null;
  queued_at: string | null;
  started_at: string | null;
  completed_at: string | null;
}

/** Response of a SYNC quick action (`mode: 'sync'`, 200). */
export interface MaintenanceSyncResult {
  success: boolean;
  task: string;
  mode: 'sync';
  data: Record<string, unknown>;
}

/**
 * Response of a QUEUED quick action — 202 when a job was created, 200 when
 * one was already pending; `created` carries the distinction.
 */
export interface MaintenanceQueuedResult {
  success: boolean;
  task: string;
  mode: 'queued';
  created: boolean;
  data: { job: MaintenanceJob };
}

/** Union returned by every `POST /admin/maintenance/*` quick action. */
export type MaintenanceActionResult = MaintenanceSyncResult | MaintenanceQueuedResult;

// ── Metrics (S-mobile-once-37) — `MetricsController` ──
//
// ENVELOPED `{success, data}` (list OR object — NO count); rows are snake_case.

/** Current-window aggregate from `GET /admin/metrics/snapshot`. */
export interface MetricsSnapshot {
  bytes_in_per_sec: number;
  bytes_out_per_sec: number;
  active_connections: number;
  requests_per_sec: number;
  error_rate: number;
  p50_ms: number;
  p95_ms: number;
  p99_ms: number;
}

/** One time-series bucket from `GET /admin/metrics/history`. */
export interface MetricsHistoryBucket {
  bucket: string;
  bytes_in: number;
  bytes_out: number;
  requests: number;
  errors: number;
  p50_ms: number;
  p95_ms: number;
}

/**
 * One live connection from `GET /admin/metrics/connections` (rows newer than
 * the TTL, busiest first). Key is `connection_id` on the wire (the
 * controller docblock's `id` is stale — repository `decode`-list governs).
 */
export interface LiveConnection {
  connection_id: string;
  kind: string;
  user_id: string | null;
  remote_ip: string | null;
  session_id: string | null;
  media_item_id: string | null;
  bytes_in: number;
  bytes_out: number;
  bytes_in_rate: number;
  bytes_out_rate: number;
  opened_at: string;
  last_seen_at: string;
}

/** One route row from `GET /admin/metrics/routes` (wire keys `avg_ms`/`max_ms`). */
export interface RouteStat {
  method: string;
  route: string;
  request_count: number;
  error_count: number;
  avg_ms: number;
  max_ms: number;
}

// ── Relay control (S-mobile-once-37) — `AdminHubController` ──
//
// BARE payloads; camelCase worker-shared state (NOT DB rows).

/** Body of `GET /admin/remote/relay/status`. */
export interface RelayStatus {
  connected: boolean;
  active: boolean;
  reconnectAttempts: number;
  activeSessions: number;
  lastDisconnectTime: string | null;
  lastConnectError: string | null;
  lastConnectErrorAt: string | null;
  disabled: boolean;
  enrolled: boolean;
  stale: boolean;
  updatedAt: string | null;
  /** Reserved on the wire (always null server-side today). */
  endpoint: string | null;
  establishedAt: string | null;
}

/** Body of `POST /admin/remote/relay/enable` | `.../disable`. */
export interface RelayToggleResult {
  success: boolean;
  disabled: boolean;
  enrolled: boolean;
  takesEffectOnReload: boolean;
  message: string;
}

/**
 * Body of `POST /admin/remote/relay/ping` on the 200 arm; the 409 arm
 * (`{success:false, connected:false, ...}`) never reaches this type because
 * the api client rejects non-2xx as an error.
 */
export interface RelayPingResult {
  success: boolean;
  connected: boolean;
  active: boolean;
  latencyMs: number | null;
  lastHeartbeatAt: string | null;
  heartbeatStale: boolean;
  latencySource: 'persisted';
}
