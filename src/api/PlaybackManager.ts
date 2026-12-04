/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/PlaybackManager.ts
import apiClient from './client';
import { setActiveSessionId } from './client';
import { libraryManager } from './LibraryManager';

// None of the methods below call a non-existent route.
// (The former TODO(E3) claiming transcode/markers/subtitles were pending was
// deleted as stale: TranscodeManager.startTranscode and
// MarkerManager.getMarkers ship in this directory. The accurate, still-open
// TODO(E3) resume-total caveat lives at DownloadService.beginDownload.)

export interface CreateSessionParams {
  deviceId: string;
  deviceName?: string;
  deviceType?: string;
}

export interface ReportProgressParams {
  mediaItemId: string;
  positionTicks: number;
  durationTicks?: number;
  isPaused?: boolean;
}

class PlaybackManager {
  /**
   * Open a playback session → POST /api/v1/sessions → { session_id }.
   * Idempotent per device_id. Records the id for `X-Phlix-Session-ID`.
   */
  async createSession(params: CreateSessionParams): Promise<string> {
    const res = await apiClient.post<{ session_id: string }>('/sessions', {
      device_id: params.deviceId,
      device_name: params.deviceName,
      device_type: params.deviceType,
    });
    setActiveSessionId(res.session_id);
    return res.session_id;
  }

  /**
   * Report playback progress → POST /api/v1/sessions/{id}/progress → { message }.
   * `positionTicks` / `durationTicks` are 100ns TICKS (not seconds).
   */
  async reportProgress(sessionId: string, progress: ReportProgressParams): Promise<void> {
    await apiClient.post<{ message: string }>(`/sessions/${encodeURIComponent(sessionId)}/progress`, {
      media_item_id: progress.mediaItemId,
      position_ticks: progress.positionTicks,
      duration_ticks: progress.durationTicks,
      is_paused: progress.isPaused,
    });
  }

  /**
   * Finalize an item's playback in a session →
   * POST /api/v1/sessions/{id}/complete → { message, reached_end }.
   *
   * `reachedEnd: true` (the natural end of the media) marks the item WATCHED
   * server-side and drops it from Continue Watching while finalizing the
   * watch-time stats; `false` clears the resume point instead. Progress ticks
   * alone never leave the row in a finished state — this is the only end
   * signal the server reads.
   */
  async completeSession(
    sessionId: string,
    mediaItemId: string,
    reachedEnd = true,
  ): Promise<void> {
    await apiClient.post<{ message: string; reached_end: boolean }>(
      `/sessions/${encodeURIComponent(sessionId)}/complete`,
      {
        media_item_id: mediaItemId,
        reached_end: reachedEnd,
      },
    );
  }

  /** End a playback session → DELETE /api/v1/sessions/{id} → { message }. */
  async endSession(sessionId: string): Promise<void> {
    await apiClient.delete<{ message: string }>(`/sessions/${encodeURIComponent(sessionId)}`);
    setActiveSessionId(null);
  }

  /**
   * Resolve the signed direct-play URL for an item. The server mints
   * `stream_url` on the media detail payload (`GET /api/v1/media/{id}`); the
   * native player consumes it directly (it carries its own HMAC signature, so no
   * Authorization header is needed). Replaces the non-existent
   * `POST /media/{id}/stream`.
   */
  async getStreamUrl(itemId: string): Promise<string | undefined> {
    const item = await libraryManager.getMediaItem(itemId);
    return item.stream_url;
  }

  /**
   * Manually mark an item WATCHED → POST /api/v1/media/{id}/watched (empty
   * body) → { message: 'Item marked as watched.' }.
   *
   * This is the DETAIL-LEVEL manual mark (S-mobile-once-36 priority 1): it
   * completes the item server-side the way `reached_end` does at the end of a
   * session — the row becomes watched, it drops out of Continue Watching, and
   * Next Up advances past it. Distinct from `completeSession` (which carries
   * watch-time stats) and from favorite/rating (user_data axes).
   */
  async markWatched(itemId: string): Promise<void> {
    await apiClient.post<{ message: string }>(`/media/${encodeURIComponent(itemId)}/watched`);
  }

  /**
   * Manually mark an item UNWATCHED → POST /api/v1/media/{id}/unwatched
   * (empty body) → { message: 'Item marked as unwatched.' }. Clears the
   * account-level watched flag (the badge goes away) — and that is ALL it
   * does: per the server's S438 ruling the resume rails signal off
   * playback_state only, never the watched flag, so un-marking does not
   * converge the item back into Continue Watching / Next Up, and consumed
   * finalize positions are not resurrected.
   */
  async markUnwatched(itemId: string): Promise<void> {
    await apiClient.post<{ message: string }>(`/media/${encodeURIComponent(itemId)}/unwatched`);
  }
}

export const playbackManager = new PlaybackManager();
export default playbackManager;
