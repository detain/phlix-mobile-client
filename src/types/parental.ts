/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/types/parental.ts
/**
 * Parental-control wire types — hand-copies retired (S-contracts-23,
 * finding phlix-contracts-016).
 *
 * This module used to RE-DECLARE `DayOfWeek`, `AccessSchedule`,
 * `ProfileTag` and `ProfileStreamLimit` under an "aligned with
 * @phlix/contracts v0.4.4" stamp while the package pin had long moved to
 * v0.5.8 — stale mirrors with a LIVE divergence: phlix-server's stream
 * limits are snake_case on the wire (`profile_id`, `max_concurrent_streams`,
 * `max_total_bandwidth_kbps` — `StreamLimitController` reads and emits
 * exactly those keys, per `ProfileStreamLimit::toArray()`), and the local
 * camelCase `ProfileStreamLimit` typed a shape the wire never carries: the
 * camelCase PUT body this client sent was rejected
 * (`Invalid max_concurrent_streams: must be a positive integer`) on every
 * save, and the GET response was read through fiction-typed fields.
 *
 * Per the `src/types/playback.ts` `Rendition`/`AudioTrack` precedent the
 * four declarations are retired and re-exported verbatim from the pinned
 * `@phlix/contracts` package — the single source of truth.
 * `AccessSchedule`/`ProfileTag` keep their historical `profileId` member by
 * the contracts' documented S234 scope; the GET read paths map the wire
 * `profile_id` key to it in `src/api/ParentalControlsManager.ts`.
 */
export type {
  DayOfWeek,
  AccessSchedule,
  ProfileTag,
  ProfileStreamLimit,
} from '@phlix/contracts';
