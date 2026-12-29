/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/UserManager.ts
import apiClient from './client';
import { MediaItem, Trailer, SimilarItem, AuthSession } from '../types/media';

/**
 * Server-synced user settings (`GET/PUT /api/v1/users/me/settings`).
 * Field names are the server's whitelist verbatim. All optional — older servers
 * or a fresh account may omit any of them.
 */
export interface UserSettings {
  max_streams?: number;
  max_bitrate?: number;
  preferred_audio_language?: string;
  preferred_subtitle_language?: string;
  subtitle_mode?: string;
  default_content_rating?: string;
  transcoding_preferences?: Record<string, unknown>;
  theme?: string;
}

class UserManager {
  // GET /api/v1/users/me/settings → { settings }
  async getSettings(): Promise<UserSettings> {
    const res = await apiClient.get<{ settings: UserSettings }>('/users/me/settings');
    return res.settings;
  }

  // PUT /api/v1/users/me/settings → { message }
  async updateSettings(partial: Partial<UserSettings>): Promise<void> {
    await apiClient.put<{ message: string }>('/users/me/settings', partial);
  }

  // GET /api/v1/users/me/continue-watching → { items }
  async getContinueWatching(): Promise<MediaItem[]> {
    const res = await apiClient.get<{ items: MediaItem[] }>('/users/me/continue-watching');
    return res.items;
  }

  // GET /api/v1/users/me/recently-watched → { items }
  async getRecentlyWatched(): Promise<MediaItem[]> {
    const res = await apiClient.get<{ items: MediaItem[] }>('/users/me/recently-watched');
    return res.items;
  }

  // DELETE /api/v1/users/me/history/{mediaItemId} → { message }
  async deleteHistoryItem(mediaItemId: string): Promise<void> {
    await apiClient.delete<{ message: string }>(`/users/me/history/${encodeURIComponent(mediaItemId)}`);
  }

  // DELETE /api/v1/users/me/history → { message }
  async clearHistory(): Promise<void> {
    await apiClient.delete<{ message: string }>('/users/me/history');
  }

  /**
   * DELETE /api/v1/users/me/avatar → { message } (S-monce-004, finding
   * mobile-once-003): the served self-delete rail for the profile image —
   * the server drops the stored file AND clears the row's avatar column
   * (UserAvatarController::deleteAvatar). First caller is the account-
   * erasure sweep in src/utils/accountErasure.ts.
   */
  async deleteAvatar(): Promise<void> {
    await apiClient.delete<{ message: string }>('/users/me/avatar');
  }

  /**
   * Next Up rail → GET /api/v1/users/me/next-up?limit → { items }.
   *
   * Wire truth (S-mobile-once-36 priority 2): rows are shaped IDENTICALLY to
   * continue-watching (`MediaItemShaper::shape` plus top-level `position_ticks`
   * / `duration_ticks` / `media_item_id` — the next episode server-side resets
   * both tick fields to 0), so the existing resume helpers apply unchanged.
   * Server default limit is 20, clamped 1..50.
   */
  async getNextUp(limit = 20): Promise<MediaItem[]> {
    const res = await apiClient.get<{ items: MediaItem[] }>('/users/me/next-up', { limit });
    return res.items;
  }

  /**
   * Most Watched rail → GET /api/v1/media/most-watched?limit → { items,
   * total, limit, offset }. Global trending by play_count DESC (priority 2's
   * second home rail). Only `items` is consumed; the pagination envelope is
   * kept honest in the type comment rather than discarded blind.
   */
  async getMostWatched(limit = 20): Promise<MediaItem[]> {
    const res = await apiClient.get<{ items: MediaItem[]; total?: number }>('/media/most-watched', {
      limit,
    });
    return res.items;
  }

  /**
   * Trailers for an item → GET /api/v1/media/{id}/trailers → { trailers,
   * count } (priority 3). `id` is path-encoded; the server always sends the
   * `trailers` key (empty list when none).
   */
  async getTrailers(itemId: string): Promise<Trailer[]> {
    const res = await apiClient.get<{ trailers: Trailer[]; count?: number }>(
      `/media/${encodeURIComponent(itemId)}/trailers`,
    );
    return res.trailers;
  }

  /**
   * Similar items → GET /api/v1/media/{id}/similar?limit → { items }
   * (priority 3). NOTE: these rows use the camelCase `posterUrl` key — that
   * is the server's hand-built shape for this endpoint, not a typo to fix.
   */
  async getSimilar(itemId: string, limit = 10): Promise<SimilarItem[]> {
    const res = await apiClient.get<{ items: SimilarItem[] }>(
      `/media/${encodeURIComponent(itemId)}/similar`,
      { limit },
    );
    return res.items;
  }

  /**
   * Token sessions for the signed-in user → GET /api/v1/auth/sessions →
   * { sessions } (priority 4; CP-029/D-1a session family — these are login
   * sessions, NOT the legacy /me/sessions device registry).
   */
  async listAuthSessions(): Promise<AuthSession[]> {
    const res = await apiClient.get<{ sessions: AuthSession[] }>('/auth/sessions');
    return res.sessions;
  }

  /**
   * Revoke one token session → DELETE /api/v1/auth/sessions/{id} → 204
   * (idempotent; unknown id → 404 { error: 'Session not found' }).
   */
  async revokeAuthSession(sessionId: string): Promise<void> {
    await apiClient.delete(`/auth/sessions/${encodeURIComponent(sessionId)}`);
  }
}

export const userManager = new UserManager();
export default userManager;
