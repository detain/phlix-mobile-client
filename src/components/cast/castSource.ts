/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/cast/castSource.ts
//
// Pure source-selection helper for the cast handoff (S-monce-047, finding
// mobile-once-064). Same law as castPillHelpers.ts: a total function over
// state — renders nothing, touches no hooks — so the device-decodability law
// is unit-pinned without a renderer.

import type { StreamInfo } from '../../types/playback';

/**
 * S-ui-18 (phlix-mobile-ui-022) marker mirror: PlayerScreen owns the
 * `isLocal` flag on the StreamInfo it synthesises for disk playback, and
 * the flag rides the object itself (no parallel state to desync), so a
 * local source is recognised from the object here too — a disk path is
 * never castable and must fall through to the mint.
 */
const isLocalSource = (info: StreamInfo): boolean =>
  (info as StreamInfo & { readonly isLocal?: boolean }).isLocal === true;

/**
 * Pick the URL handed to a cast device, from the phone's ACTIVE source.
 *
 * `playbackManager.getStreamUrl` mints the raw signed DIRECT-PLAY URL and
 * is not device-aware: on a transcode-fallback title (exotic codec) the
 * phone itself already refused those bytes, and a TV is no more capable
 * than the phone. So while the phone plays a server-transcoded HLS ladder,
 * the device gets the phone's active rendition URL — the master playlist
 * under Auto, the pinned rung's media playlist otherwise — exactly what
 * `streamInfo.url` tracks through startTranscodeFallback and
 * handleQualitySelect. Every other state (direct play, nothing loaded, a
 * local download) keeps the press-time mint: a detail payload's signed URL
 * can go stale mid-watch (S-mobile-once-16 law), so it is re-minted at
 * press, never reused from state.
 */
export const castSourceUrl = (
  activeStream: StreamInfo | null,
  mintDirectPlay: () => Promise<string | undefined>,
): Promise<string | undefined> => {
  if (activeStream && activeStream.protocol === 'hls' && !isLocalSource(activeStream)) {
    return Promise.resolve(activeStream.url);
  }
  return mintDirectPlay();
};
