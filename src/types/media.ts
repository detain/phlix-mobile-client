/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/types/media.ts
//
// Reconciled to the SERVER's ground-truth media shape in E2 (the API-correctness
// slice). Field names + units come from `phlix-server` `GET /api/v1/media/{id}`:
//   - `rating` is a STRING (was `official_rating`)
//   - `runtime` is in MINUTES (TMDB metadata; was `run_time_ticks` — ticks).
//     The precise media length in SECONDS is the separate `duration` field.
//   - `type` is the full `media_items.type` column ENUM, re-exported from
//     `@phlix/contracts` rather than redeclared here (see below).
//
// NOTE on units: media `runtime` is MINUTES and `duration` is SECONDS, but
// PLAYBACK progress (`position_ticks` / `duration_ticks` in continue-watching +
// session progress) is in 100ns TICKS. Do not conflate them — see
// `src/types/playback.ts`.

/**
 * Media type discriminator — re-exported from `@phlix/contracts`, the single
 * source of truth for the `media_items.type` column ENUM (13 members: movie,
 * series, season, episode, track, music, album, artist, video, audio, book,
 * photo, audiobook).
 *
 * This was previously a hand-rolled permissive superset that added a bogus
 * `image` — a value the server never emits (the photo kind is `photo`; `image`
 * is a scanner-side label keying the media scanner's file-extension set). The
 * same stale list in the server's `MediaItemShaper::VALID_TYPES` was
 * relabelling real photo/book/audiobook/track rows as "movie"
 * (phlix-server#527).
 *
 * The superset existed to keep `=== 'music'` / `=== 'photo'` checks compiling
 * against a contracts union that lacked both. Contracts now has all 13, so the
 * divergence is gone — re-export rather than redeclare, so this cannot drift
 * again. Do not turn it back into a literal union.
 */
import type { MediaType } from '@phlix/contracts';

export type { MediaType };

/**
 * Content classes mobile can BROWSE but not CONSUME (phlix-mobile-once-008;
 * the class was SPLIT by phlix-mobile-client__once::S-monce-028, finding
 * mobile-once-029 — `audiobook` now has its own list below).
 *
 * An e-book is a READER item: the server's `/books` and `/opds` rails serve
 * paginated text with page-level progress, and the web, console and Roku
 * clients each ship a dedicated reader. Mobile renders none of that, so these
 * items must not present dead Play/Download/Cast affordances; browse and
 * detail say "not supported on mobile yet" honestly instead — and the detail
 * notice names the concrete hand-off (the server's own book-reader URL, opened
 * in the system browser) rather than leaving the member at a dead end.
 *
 * `audiobook` LEFT this list at S-monce-028 because it is not a reader item at
 * all: it is one signed audio stream per row, which is exactly what the native
 * player already plays for `track`/`audio` (MusicAlbumScreen routes those
 * through PlayerScreen and they never had a reader either). The finding's own
 * re-rate said as much — "the native player already plays audio-only items…
 * so an audiobook listener is within the existing envelope".
 *
 * Deliberately NOT `photo`: it is absent from `PLAYABLE_TYPES` already, so it
 * never gets a play button.
 */
export const MOBILE_UNSUPPORTED_TYPES: readonly MediaType[] = ['book'];

/**
 * Content classes mobile consumes as an AUDIO-ONLY listener on the existing
 * PlayerScreen path (see {@link isMobileListenerType}).
 *
 * An audiobook plays through the SAME door a music track rides —
 * `navigate('Player', { itemId, startPosition })` — so nothing new is built
 * for it, and the rails that path already reads are the listener's rails:
 *   · resume position: `GET /users/me/continue-watching` (the ONLY server
 *     source of a per-item position; `PlaybackProgressReporter` reports every
 *     PlayerScreen item, so an audiobook earns its row exactly as a track
 *     does) → `startPosition` in seconds at the navigation boundary;
 *   · progress markers: `GET /media/{id}/playback-info`'s `chapters` rail →
 *     the ticks PlayerScreen paints on the scrub bar and the detail page
 *     lists as seek markers into the one stream.
 *
 * The list is NARROW on purpose. `track` and `audio` are audio-only in the
 * same physical sense and have always played through PlayerScreen; they are
 * absent here because this class owns a piece of copy — the primary action
 * reads "Listen", not "Play" — and that copy is what this seat shipped for
 * audiobooks. Widening it would re-label screens nobody asked about.
 */
export const MOBILE_LISTENER_TYPES: readonly MediaType[] = ['audiobook'];

/**
 * The affordance copy — single source for the browse badge and the detail
 * notice so the two surfaces cannot drift (tests pin it verbatim).
 */
export const MOBILE_UNSUPPORTED_LABEL = 'Not supported on mobile yet';

/**
 * Is this media type a mobile-unplayable content class? Only the gated class
 * above answers true; unknown input answers supported and falls through to the
 * `utils/mediaType` allowlist, which already hides the play button for
 * anything without a stream.
 */
export const isMobileUnsupportedType = (type: unknown): boolean =>
  typeof type === 'string' &&
  MOBILE_UNSUPPORTED_TYPES.includes(type.trim().toLowerCase() as MediaType);

/**
 * Is this media type an audio-only listener class (audiobook)? These items are
 * NOT in {@link isMobileUnsupportedType} — they play through the existing
 * PlayerScreen audio path, riding the ordinary playable affordance set (Cast,
 * Download, Watch Party all render for a track and now for an audiobook —
 * the S-mobile-once-08 suppression of the merged class is lifted for this
 * half and KEPT for the e-book half). What the class owns is its copy: the
 * detail screen's primary action reads "Listen"/"Resume listening" instead of
 * "Play"/"Resume" (see MediaDetailScreen and the S-monce-028 pin suites).
 */
export const isMobileListenerType = (type: unknown): boolean =>
  typeof type === 'string' &&
  MOBILE_LISTENER_TYPES.includes(type.trim().toLowerCase() as MediaType);

/** The listener-class affordance copy (S-monce-028), pinned verbatim. */
export const MOBILE_LISTENER_LABEL = 'Listen';

export interface MediaStream {
  stream_index: number;
  stream_type: string;
  codec: string;
}

export interface MediaItem {
  id: string;
  name: string;
  type: MediaType;
  overview?: string;
  poster_url?: string;
  backdrop_url?: string;
  year?: number;
  /** Content rating label, e.g. "PG-13" (server `rating`, a string). */
  rating?: string;
  /** Runtime in MINUTES (server `runtime`, TMDB metadata). */
  runtime?: number;
  /** Precise media length in SECONDS (server `duration`); player scrubber length. */
  duration?: number;
  genres?: string[];
  director?: string;
  actors?: string[];
  // Hierarchy (series → season → episode). Episode.parent_id is the SEASON id.
  parent_id?: string | null;
  season_number?: number;
  episode_number?: number;
  episode_title?: string;
  // Present on detail (`GET /media/{id}`) responses.
  streams?: MediaStream[];
  /** Signed direct-play URL minted by the server on the detail payload. */
  stream_url?: string;
  // Present on `GET /users/me/continue-watching` items (resume info). The
  // server re-attaches these TOP-LEVEL after shaping
  // (`PlaybackController::getContinueWatching`); there is NO
  // `progress_percent` on the wire — percentages are derived client-side from
  // the tick pair (see `utils/resumePositions`).
  /** Resume position in 100ns TICKS (continue-watching). */
  position_ticks?: number;
  /** Full media length in 100ns TICKS (continue-watching). */
  duration_ticks?: number;
  /** The shaped row's media id, re-attached by the continue-watching rail. */
  media_item_id?: string;
  /** ISO timestamp from `GET /users/me/recently-watched`. */
  watched_at?: string;
  /**
   * Per-user data. On `GET /media/{id}` (favorites E10) this is
   * `{favorite, rating}` when authenticated and `null` when not — so the field
   * is `UserData | null`. Absent on most list payloads.
   */
  user_data?: UserData | null;
}

/**
 * Per-user data block the server attaches on `GET /media/{id}` (when
 * authenticated; `null` for guests) and on each `GET /users/me/favorites`
 * item. Wire truth is the server's `user_item_data` row — exactly these four
 * fields (`WebPortalRouter::resolveUserData`, `MediaUserDataController`).
 *
 * There are NO resume fields here: the server never sends
 * `resume_position_ticks` / `playback_position_ticks` / `is_watched`. The
 * resume position lives ONLY on the continue-watching rail rows (top-level
 * `position_ticks`) — see `utils/resumePositions`.
 *
 * `rating` is the USER's 1–10 score and is `null` (not absent) when unset; it is
 * distinct from `MediaItem.rating`, which is the content-rating label string.
 * `like_level` is the signed −2..2 thumbs axis (0 = not set).
 */
export interface UserData {
  /** User's 1–10 rating; `null`/absent when unrated (server `user_data.rating`). */
  rating?: number | null;
  /** Whether the user favorited this item (server `user_data.favorite`). */
  favorite?: boolean;
  /** Signed −2..2 thumbs axis; 0 when unset (server `user_data.like_level`). */
  like_level?: number;
  /** Seen/unseen flag (server `user_data.watched`). */
  watched?: boolean;
}

export interface Series extends MediaItem {
  type: 'series';
  series_name?: string;
}

/**
 * A season is a media item with `parent_id = seriesId` and `season_number` set
 * (server `GET /media?parentId={seriesId}`). Modeled as a MediaItem rather than
 * a bespoke shape so the children endpoint can return it directly.
 */
export interface Season extends MediaItem {
  type: 'season';
  season_number?: number;
}

/**
 * An episode is a media item with `parent_id = seasonId` (NOT seriesId) and
 * `season_number` + `episode_number` set (`GET /media?parentId={seasonId}`).
 */
export interface Episode extends MediaItem {
  type: 'episode';
  episode_number?: number;
  season_number?: number;
}

export interface Movie extends MediaItem {
  type: 'movie';
}

export interface Library {
  id: string;
  name: string;
  /**
   * Server library kind — the `libraries.type` ENUM, which is SEVEN members
   * and is NOT the same vocabulary as {@link MediaType} (`media_items.type`,
   * 13 members). They overlap but are distinct; do not merge them.
   *
   *     enum('movie','series','music','photo','video','book','audiobook')
   *
   * This union previously declared `audio` and `image`, neither of which the
   * server can ever send (`image` is a scanner-side extension-set label; the
   * column calls that kind `photo`), while OMITTING `book` and `audiobook`,
   * which migration 035 made real.
   */
  type: 'movie' | 'series' | 'music' | 'photo' | 'video' | 'book' | 'audiobook';
  item_count?: number;
  paths?: string[];
  /** Series libraries: one directory per series. May arrive top-level or under options. */
  series_per_directory?: boolean;
  options?: { series_per_directory?: boolean } & Record<string, unknown>;
}

/**
 * A trailer entry from `GET /api/v1/media/{id}/trailers`
 * (`ExtrasController::getTrailers` — the server's `Trailer::toArray`).
 *
 * Wire truth is snake_case with the FULL field set (id, media_item_id, title,
 * source, url, duration, quality, is_local, file_path) — do not trim it to a
 * bespoke shape. `url` is populated for EVERY row: external links (YouTube/
 * TMDB https) and local trailers alike — the server's local scan emits
 * `url: 'file://' . $path` alongside `file_path` (TrailerResolver), so
 * presence of `url` does NOT mean the row is openable on-device. The detail
 * screen arms its trailer press door (Linking.openURL, S-monce-023) ONLY on
 * an http(s) scheme; `file://`/foreign-scheme rows stay informational cards.
 */
export interface Trailer {
  id: string;
  media_item_id?: string;
  title?: string;
  /** Provider label, e.g. "tmdb" / "youtube". */
  source?: string;
  url?: string;
  duration?: number;
  quality?: string;
  is_local?: boolean;
  file_path?: string;
}

/**
 * A similarity row from `GET /api/v1/media/{id}/similar`
 * (`WebPortalRouter::getSimilarItems`).
 *
 * NOTE the CAMEL-CASE `posterUrl`: this endpoint's rows are NOT shaped by
 * `MediaItemShaper` — the server builds them by hand and the key really is
 * `posterUrl` on the wire (verified against `phlix-server`). Every other
 * endpoint in this client is snake_case; do not "fix" this one to match.
 * `id` is a real media item id, so rows are navigable to detail.
 */
export interface SimilarItem {
  id: string;
  title: string;
  posterUrl?: string | null;
  year?: number | null;
  /** Server-side similarity score (ordering is already applied). */
  score?: number | null;
  /** Human-readable why-this recommendation, when the server has one. */
  reason?: string | null;
}

/**
 * A token session from `GET /api/v1/auth/sessions` (CP-029/D-1a
 * session-family revocation). `current` marks the session the request's own
 * token belongs to; revoking it is allowed server-side (the device logs
 * itself out), so the UI must treat that row's Revoke as a logout path.
 */
export interface AuthSession {
  id: string;
  current?: boolean;
  created_at?: string | null;
  last_used_at?: string | null;
  device_type?: string | null;
  device_name?: string | null;
}
