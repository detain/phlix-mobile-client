/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/types/playback.ts
//
// NOTE on units: `position_ticks` / `duration_ticks` are 100ns TICKS (the server
// session-progress contract). Media `runtime` (see `src/types/media.ts`) is in
// SECONDS — do not conflate the two.

// The ABR quality ladder rung shape is the single source of truth in
// `@phlix/contracts` (`Rendition`, added in v0.2.0 / step B1). Re-export it here
// so the transcode job/status shapes below can carry the server's `variants[]`
// without redeclaring a divergent local copy (G3).
export type { Rendition, RenditionId, QualitySelection } from '@phlix/contracts';
import type { Rendition, AudioTrack, SubtitleTrack } from '@phlix/contracts';

export interface StreamInfo {
  url: string;
  /**
   * Short-lived, signed direct-play URL (`/media/{id}/stream?exp&sig`). The media
   * server gates the stream route, and the native players (AVPlayer/ExoPlayer) are
   * handed a bare URI with no Authorization header — so when the server provides
   * this signed URL the player must use it instead of `url`. Optional: older
   * servers omit it (the player falls back to `url`).
   */
  stream_url?: string;
  protocol: 'hls' | 'http';
  container: string;
  size: number;
  bitrate: number;
  duration_seconds: number;
}

/**
 * Track shapes — S404 local-mirror retirement.
 *
 * This file used to RE-DECLARE `SubtitleTrack`/`AudioTrack` with a required
 * `display_title` (and optional `url`). That pair was a fiction: phlix-server's
 * authoritative `StreamTrackShaper` (verified at `01340633`) never emitted a
 * `display_title` key (zero hits in server `src/`). `@phlix/contracts` v0.4.5
 * corrected its playback.ts pair to the honest wire shape, so the local
 * mirror is retired and the wire types are re-exported verbatim — audio rows
 * carry `id, index, stream_index, codec, language, channels,
 * bitrate (always, nullable), title (nullable), default`; subtitle rows carry
 * `id, index, stream_index, language, label, codec, source, delivery
 * (`'external'` — every subtitle is a signed sidecar, S507/AD-8; required in
 * the DTO since the contracts v0.5.7 wire-truth rewrite), hearing_impaired,
 * url (signed path, null without itemId)`. Consumers that display a track
 * read `label` (subtitle) / `title ?? language` (audio) — never a key the
 * wire does not emit. The PlayerScreen transcode picker builds its rows in
 * exactly that honest shape.
 */
export type { AudioTrack, SubtitleTrack } from '@phlix/contracts';

/** Skip marker boundaries — populated from /api/v1/media/{id}/playback-info. */
export interface SkipMarkers {
  skip_intro_start: number | null;
  skip_intro_end: number | null;
  skip_outro_start: number | null;
  skip_outro_end: number | null;
}

// ── Markers / playback-info (server contract; all positions are SECONDS) ──────

/** A single marker window. `start_seconds`/`end_seconds` are SECONDS. */
export interface Marker {
  start_seconds: number;
  end_seconds: number;
}

/** A chapter — a marker with a display title. Positions in SECONDS. */
export interface Chapter {
  start_seconds: number;
  end_seconds: number;
  title: string;
}

/**
 * One-call markers/chapters source:
 * `GET /api/v1/media/{id}/playback-info`.
 * Reconciled to the server shape. `intro_marker`/`outro_marker` are null when
 * the item has no detected intro/outro. All positions are SECONDS.
 *
 * S407: the track rails are REQUIRED members because the server ALWAYS emits
 * both keys (`MediaItemController::getPlaybackInfo()` json at :373-374, rows
 * shaped by `StreamTrackShaper::audioTracks()/subtitleTracks()` — verified at
 * server `01340633`, re-verified at the contracts v0.5.7 wire-truth rewrite
 * server `a63dc0db`). An absent key is a wire bug, not an option — same
 * required-if-server-sends logic as the `dash_url` presence pin below, pinned
 * in both directions in `src/types/__tests__/playback.test.ts`. The row types
 * are the playback.ts WIRE pair (S404 ruling), never the `Stream*` DB mirror.
 */
export interface PlaybackInfo {
  item_id: string;
  intro_marker: Marker | null;
  outro_marker: Marker | null;
  chapters: Chapter[];
  /** Free-form server hint for skip-button presentation (shape not fixed). */
  skip_button_spec?: unknown;
  /** Audio rows of the played item — the picker's source of truth. */
  audio_tracks: AudioTrack[];
  /** Text-subtitle rows (bitmap rows are server-skipped). */
  subtitle_tracks: SubtitleTrack[];
}

// ── Transcode lifecycle (server contract) ────────────────────────────────────

/**
 * Status values reported by the transcode pipeline (mobile-data-033: the
 * union is CLOSED — the historical `| string` arm erased it to `string`, so a
 * renamed or garbage status was type-visible as an ordinary value and the
 * TranscodeManager ladder polled it silently to the deadline).
 *
 * The members are the vocabulary the wire actually carries: phlix-server's
 * `TranscodeManager::getJobReadiness()` reports the `transcode_jobs.status`
 * DB column verbatim — `ENUM('queued','running','completed','failed',
 * 'cancelled')` — and of those only `running`/`completed`/`failed`/`cancelled`
 * are ever written or readable today (`queued`/`pending` are pinned
 * never-written by the server's schema-truth test, so they stay OUT here and
 * fail loud like any other unknown). `encoding` and `ready` are the client's
 * historical in-flight/ready aliases, still honored by the ladder's readiness
 * logic. An unrecognized string keeps being VISIBLE without re-opening this
 * union: both transcode shapes carry the verbatim wire value on `status_raw`
 * (client-filled by `TranscodeManager`'s ladder gate).
 */
export type TranscodeStatusValue =
  | 'encoding'
  | 'ready'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

/** Every recognized {@link TranscodeStatusValue} — the ladder's wire gate. */
export const KNOWN_TRANSCODE_STATUS_VALUES: readonly TranscodeStatusValue[] = [
  'encoding',
  'ready',
  'running',
  'completed',
  'failed',
  'cancelled',
];

/**
 * Runtime membership test for the narrowed union. The wire is untrusted at
 * runtime (JSON), so this — not the type — decides whether a status the
 * server reported is known.
 */
export const isTranscodeStatusValue = (
  value: unknown,
): value is TranscodeStatusValue =>
  (KNOWN_TRANSCODE_STATUS_VALUES as readonly unknown[]).includes(value);

/**
 * A signed subtitle track returned alongside a transcode job. `url` is an
 * ABSOLUTE signed VTT URL — use it directly (do NOT join onto axios baseURL).
 */
export interface TranscodeSubtitle {
  language: string;
  url: string;
}

/**
 * S11-tail contract stamp — an erased type-level string literal marking the
 * `dash_url` reconciliation (absence pin → presence pin) in this file and its
 * test. Code-resident by design; carries no runtime footprint.
 */
export type DashUrlContractStamp = 'S11TAILFIXX9Q7';

/**
 * `POST /api/v1/media/{id}/transcode` response. `master_url`/`hls_url` are
 * ABSOLUTE signed URLs.
 *
 * NOTE (S11-tail, 2026-09): these two transcode shapes stay a LOCAL MIRROR,
 * not a re-export, because consumers narrowed them deliberately — `subtitles`
 * is the `{language, url}` pair the player actually reads (narrower than
 * contracts' `TranscodeSubtitleTrack` rows) and `variants` tolerates a legacy
 * pre-ABR server (contracts requires the key). The re-export rule in
 * `.claude/rules/api-managers.md` binds shapes mirrored VERBATIM; a mirrored
 * shape must still mirror the TRUTH, which is what this reconciliation
 * restores.
 *
 * `dash_url` (contracts S325 fold-in at v0.4.4): phlix-server S59 restored
 * what S11 removed. The key is ALWAYS present, `string | null` — a signed
 * `/dash/{job}/manifest.mpd` when the job actually published a manifest, null
 * otherwise (an mpegts job — the S60 rollback — and jobs created before S60
 * flipped the shipped default to fmp4, whose manifest `manifest.mpd` never
 * existed). `@phlix/contracts` re-declared it required on
 * `TranscodeStartResponse`/`TranscodeStatusResponse`; this local mirror follows.
 *
 * The PRESENCE is pinned at the type level by
 * `src/types/__tests__/playback.test.ts` ("declares dash_url on both transcode
 * shapes") — `tsc --noEmit` is what kills a removal or an optionalisation;
 * jest transpiles without type-checking and stays green.
 */
export interface TranscodeJob {
  job_id: string;
  master_url: string;
  hls_url: string;
  dash_url: string | null;
  status: TranscodeStatusValue;
  /**
   * The raw wire `status` string verbatim, copied by `TranscodeManager`'s
   * ladder gate before it narrows `status` (mobile-data-033). Client-filled,
   * hence optional — direct wire readers may not carry it — it is what keeps
   * the value the server actually sent visible after the closed union
   * stopped typing unknowns.
   */
  status_raw?: string;
  reused: boolean;
  subtitles: TranscodeSubtitle[];
  /**
   * The playable ABR quality ladder (server A7). Highest-first; each rung's
   * `url` is an ABSOLUTE signed `media_v{id}.m3u8`. `null`/absent for a legacy
   * pre-ABR server, in which case the client shows only Auto (native ABR on the
   * master). See `@phlix/contracts` `Rendition`.
   */
  variants?: Rendition[] | null;
  /**
   * Ready-before-complete fast path (phlix-mobile-data-041): a server that has
   * the master playlist on disk when the job-creation response is built can
   * report `playlist_ready: true` here, and `TranscodeManager.prepare()` then
   * begins playback immediately instead of forcing the first status poll.
   * OPTIONAL by contract: phlix-server's start response carries readiness only
   * on `GET /transcode/{job}/status` (`TranscodeStatus.playlist_ready`), and
   * `@phlix/contracts` `TranscodeStartResponse` has no such key — an absent
   * field means "not known ready at start" and keeps today's poll path, so
   * old and current servers stay honest without a server leg landing first.
   */
  playlist_ready?: boolean;
}

/**
 * `GET /api/v1/transcode/{jobId}/status` response. `progress` is 0-100.
 *
 * `dash_url` is present here too — same `string | null` contract as
 * {@link TranscodeJob.dash_url}. Server `TranscodeController::status()` signs
 * `dashManifestUrl($jobId)` on every reply (null unless the job published a
 * `manifest.mpd`); no `hls_url` on this endpoint (master_url only).
 */
export interface TranscodeStatus {
  job_id: string;
  status: TranscodeStatusValue;
  /** Verbatim wire `status` string — see {@link TranscodeJob.status_raw}. */
  status_raw?: string;
  segments: number;
  playlist_ready: boolean;
  progress: number;
  master_url: string;
  dash_url: string | null;
  subtitles: TranscodeSubtitle[];
  /** Same ABR ladder as {@link TranscodeJob.variants} (server A7). */
  variants?: Rendition[] | null;
}

export interface PlaybackSession {
  id: string;
  user_id: string;
  media_item_id: string;
  server_id: string;
  client_name: string;
  device_id: string;
}
