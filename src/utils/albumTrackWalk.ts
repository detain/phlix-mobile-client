/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/albumTrackWalk.ts
//
// S-mobile-once-07 (phlix-mobile-client__once::S-monce-007, finding
// mobile-once-005): the sibling-track walk — the continuation engine behind
// "tapping an album track plays the album continuously". The queue store
// (useQueueStore) is the primary path (a tap builds the queue from the
// screen's already-sorted track list); this walk is the safety net for a
// track that ends with NO queue behind it (a search-result play, a hub-relay
// frame, a deep link): resolve the positional next track of its album, or the
// disclosed end-of-album stop.
//
// WHY NOT THE /media CHILDREN RAIL (the plan body named autoplayNextEpisode's
// `listAllChildren` paging engine): the server NEVER writes `parent_id` for
// music — the music hierarchy lives in the `music_*` foreign keys, not
// `media_items.parent_id` (phlix-server src/Media/Music/MusicLibraryScanner.php
// :1375, :2678, :2980; the `AND mi.parent_id IS NULL` at :3851 is an ENFORCED
// invariant, S97). `GET /media?parentId={albumId}` therefore returns NOTHING
// for an album, and a track detail row carries no `album`/`artist` strings
// either (the scanner's track metadata_json holds only the file stamp, so
// MediaItemShaper's `metadata['artist']`/`['album']` arms read null). The
// album's TRUE order — `disc_number, track_number` — exists on exactly one
// rail: `/music/*` (MusicLibraryService SELECTs `ORDER BY disc_number,
// track_number`).
//
// And there is nothing to page: `GET /music/album` embeds the WHOLE album by
// law — the per-album window is raised to the absolute batch ceiling precisely
// because "the detail view must not truncate a long compilation"
// (MusicController::getAlbum). The paging engine's law (never trust one page)
// is honored by consuming the full embedded listing and ordering it with the
// SAME pure comparator the album screen uses (`sortTracks`, disc-then-track,
// nulls last, stable) — the queue and the walk can therefore never disagree
// on what "next" means.
//
// Ordering law mirrors the server (no wraparound): the last ordered track
// answers null — the end-of-album stop the acceptance names. Trust law
// mirrors autoplayNextEpisode: a current item missing from its own album
// listing answers null, never a guess.

import { musicManager } from '../api/MusicManager';
import { normalizeAlbumTrack, sortTracks, type Album, type Track } from '../types/music';

/** The two music-rail reads the walk needs; `musicManager` satisfies it. */
export interface NextTrackWireDeps {
  // Widened to `| null` past musicManager's `Promise<Track>`: the walk treats
  // a null/foreign answer as "nothing to trust" (the ghost-track case), and a
  // rail that 404s a track id must degrade to the stop, never a crash.
  getTrack(id: string): Promise<Track | null>;
  getAlbum(name: string): Promise<Album>;
}

/**
 * The album's playback order: RAW rows → normalize → `sortTracks` (the same
 * comparator MusicAlbumScreen renders with, so screen order == walk order).
 */
export function orderedAlbumTracks(album: Album): Track[] {
  return sortTracks(album.tracks.map(normalizeAlbumTrack));
}

/**
 * Resolve the id to continue into after track `itemId` finishes, or null
 * when the correct behavior is the stop (end of album, unknown album, or a
 * track the music rail does not list).
 *
 * Throws propagate — the caller degrades any failure to the stop-behavior.
 */
export async function resolveNextTrackId(
  itemId: string,
  deps: NextTrackWireDeps = musicManager,
): Promise<string | null> {
  const current = await deps.getTrack(itemId);
  if (!current || current.id !== itemId) {
    return null; // rail answered something else: nothing to trust
  }
  const albumName = typeof current.album === 'string' && current.album !== '' ? current.album : null;
  if (albumName === null) {
    return null; // unalbumed track: refuse to guess a neighbor
  }

  const album = await deps.getAlbum(albumName);
  const ordered = orderedAlbumTracks(album);
  const idx = ordered.findIndex((t) => t.id === itemId);
  if (idx === -1) {
    return null; // current not in its own album listing — nothing to trust
  }
  const next = ordered[idx + 1];
  if (next && next.id !== itemId) {
    return next.id;
  }
  return null; // end of album — the disclosed stop (no wrap, no next-album walk)
}
