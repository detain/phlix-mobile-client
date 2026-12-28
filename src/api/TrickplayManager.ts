/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/TrickplayManager.ts
//
// S-monce-030 (review mobile-once-031): the fetch half of trickplay scrub
// previews. Two reads, one per server artefact:
//
//  1. `GET /api/v1/media/{id}/trickplay` (Bearer-authed, through apiClient) —
//     the ADVERTISER. It answers `{sprite_url, timeline_url, trickplay_bif_url?}`
//     where every URL is a freshly MINTED signed path (server S-http-03: the
//     `/trickplay/…` byte routes sit behind SignedUrlMiddleware precisely
//     because a scrubber loads them through `<img>`/raw fetches that cannot
//     attach a header). Signed-URL rule honoured HERE: the token is the proof,
//     so this client never attaches its own Authorization to a byte fetch and
//     never rewrites a minted path — a re-written path fails HMAC verification.
//  2. `timeline.json` over the RAW lane (`fetch`) — the byte read. It rides
//     `absolutizeApiPathAsync`, the single lawful join for a server-signed path
//     (S407 / S-data-23): a relay-proxied session must dial the host that
//     actually served the token, and a hand-joined base URL would HMAC-fail.
//
// The sprite BYTES are never fetched here: `<Image>` loads them and React
// Native's own image cache holds them, so this manager only hands out the
// absolutized minted URL beside the measured sheet.
//
// Caching law: the timeline is a static file whose IDENTITY is its PATH — the
// minted `exp`/`sig`/`pid` query changes on every advertiser call for the same
// bytes, so the cache key strips it (`trickplayCacheKey`). A null sheet is
// cached too, so a broken rail cannot turn every drag into a fresh fetch. The
// cache is bounded (oldest evicted): one entry is a few KB and an item's
// scrubbing re-reads it once, but an unbounded map keyed by server output is a
// memory leak with a remote trigger.
//
// Failure posture: this whole feature is OPTIONAL polish. A rail that 404s, an
// unparseable envelope, a dead byte lane or an over-the-cap item all resolve to
// `null`, and the caller keeps the time-only drag display it has always shown.
// Nothing on this path may throw at the player.

import apiClient, { absolutizeApiPathAsync } from './client';
import {
  measureTrickplaySheet,
  parseTrickplayRail,
  parseTrickplayTimeline,
  trickplayCacheKey,
  trickplayRailIsUsable,
  type TrickplayPreview,
  type TrickplayRail,
  type TrickplaySheet,
} from '../utils/trickplay';

/** How many items' sheets stay measured in memory (oldest evicted). */
export const TRICKPLAY_SHEET_CACHE_LIMIT = 8;

class TrickplayManager {
  /**
   * Measured sheets keyed by the sprite artefact's TOKENLESS path. A `null`
   * value is a remembered "this sheet is not usable" — see the caching law.
   */
  private cache: Map<string, TrickplaySheet | null> = new Map();

  /**
   * The advertiser call. Returns null for "this server carries no trickplay
   * rail for this item": a missing sprite is an empty success on that route
   * (both keys present and null) and an unknown/over-cap item 404s — both read
   * the same way to a scrubber.
   */
  async getRail(itemId: string): Promise<TrickplayRail | null> {
    try {
      const raw = await apiClient.get<unknown>(`/media/${encodeURIComponent(itemId)}/trickplay`);
      return parseTrickplayRail(raw);
    } catch {
      return null;
    }
  }

  /**
   * Everything the drag band needs for one item: the absolutized, freshly
   * minted sprite URL plus the sheet measured from its timeline. Null when
   * there is nothing to draw (no rail, or a rail whose sheet cannot be
   * measured) — the caller then renders the time-only preview.
   */
  async getPreview(itemId: string): Promise<TrickplayPreview | null> {
    const rail = await this.getRail(itemId);
    if (!trickplayRailIsUsable(rail)) {
      return null;
    }
    const spritePath = rail.sprite_url;
    const timelinePath = rail.timeline_url;
    const key = trickplayCacheKey(spritePath);

    let sheet = this.cache.get(key);
    if (sheet === undefined) {
      sheet = await this.fetchSheet(timelinePath);
      this.remember(key, sheet);
    }
    if (sheet === null) {
      return null;
    }
    // The token is re-minted per advertiser call, so the URL is always taken
    // from THIS rail — never from the cache.
    return { spriteUrl: await absolutizeApiPathAsync(spritePath), sheet };
  }

  /**
   * Raw byte read of `timeline.json`. No Authorization BY DESIGN: the minted
   * `exp`/`sig`/`pid` in the path is the credential (server S-http-03), and a
   * vault bearer must never ride to a host the signature was not minted for.
   */
  private async fetchSheet(timelinePath: string): Promise<TrickplaySheet | null> {
    try {
      const url = await absolutizeApiPathAsync(timelinePath);
      const reply = await fetch(url);
      if (!reply.ok) {
        return null;
      }
      return measureTrickplaySheet(parseTrickplayTimeline(await reply.json()));
    } catch {
      return null;
    }
  }

  /** Insert as newest, evicting past the bound. */
  private remember(key: string, sheet: TrickplaySheet | null): void {
    this.cache.delete(key);
    this.cache.set(key, sheet);
    while (this.cache.size > TRICKPLAY_SHEET_CACHE_LIMIT) {
      const oldest = this.cache.keys().next();
      if (oldest.done === true) {
        break;
      }
      this.cache.delete(oldest.value);
    }
  }

  /** Test seam: drop every cached sheet. */
  clearCache(): void {
    this.cache.clear();
  }
}

export const trickplayManager = new TrickplayManager();
export default trickplayManager;
