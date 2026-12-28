/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/store/serverScope.ts
//
// M-MOBILE-18 (review mobile__gameux M-G): the hub server switch changed
// `activeServerId`/`effectiveServerUrl` and persisted — while every screen
// kept rendering the OLD server's cached rows, and queued writes carrying the
// OLD server's media/item ids survived to fire against the NEW server (a
// favorite/play/download id from server A addressed at server B is at best a
// 404 and at worst an unrelated same-id title). The switch must therefore be
// ATOMIC: caches drop in the same frame the server identity moves, and the
// remaining async writers disarm through their generation stamps (see
// PlaybackProgressReporter) or through this sweep (download queue, pending
// play-media).
//
// This module is the SINGLE cascade owner. Dependency law: hubStore imports
// this module — this module must never import hubStore (the graph stays
// acyclic and the cascade stays testable without the hub auth surface).

import { useCollectionStore } from '../stores/useCollectionStore';
import { useFavoritesStore } from '../stores/useFavoritesStore';
// S-mdata-002 (finding mobile-data-002): the admin rails (users, nowPlaying,
// server settings, backups, logs, metrics, relay state) and the passkey list
// are server-addressed caches like every other read cache — they join the
// sweep. NOTE the webauthn edge: useWebAuthnStore → WebAuthnService →
// useAuthStore → this module is a load cycle; it is safe because every call
// across these edges is deferred (actions/subscriber bodies, never module
// scope) and this cascade reads its stores only at call time.
import { useAdminStore } from '../stores/useAdminStore';
import { useWebAuthnStore } from '../stores/useWebAuthnStore';
// S-mobile-once-10 (phlix-mobile-once-008): the hub member surfaces cache
// rows addressed to the hub roster / active server, so a server-identity
// move must drop them in the same frame like every other read cache.
import { useHubRequestsStore } from '../stores/useHubRequestsStore';
import { useSharedWithMeStore } from '../stores/useSharedWithMeStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useLiveTvStore } from '../stores/useLiveTvStore';
import { useMusicStore } from '../stores/useMusicStore';
import { usePhotoStore } from '../stores/usePhotoStore';
import { useProfileStore } from '../stores/useProfileStore';
import { useSearchStore } from '../stores/useSearchStore';
import { useWatchHistoryStore } from '../stores/useWatchHistoryStore';
import { useDownloadStore } from './downloadStore';
import { useSyncplayStore } from './syncplayStore';

/**
 * Drop every piece of state that is addressed by the PREVIOUS active server:
 * read caches first (they must never render as the new server's truth), then
 * the queued old-id mutations that could still walk into the new server.
 *
 * Deliberately NOT touched — every omission is a documented decision, also
 * carried in .reviews/fixlog/M-MOBILE-18__fix.md:
 * - `usePlayerStore`: the current stream URL is already resolved and bound to
 *   the old server, so the bytes keep playing honestly; blanking it would
 *   kill the audio the user is hearing. Its progress writes are disarmed by
 *   the PlaybackProgressReporter generation stamp instead.
 * - `useSyncplayStore` room state: the socket is still live in the old
 *   server's room — clearing `currentGroup` would lie about a join the user
 *   is still in (the M-MOBILE-16 session-lifecycle law, same posture as cast).
 * - `useCastStore`: disconnects only on explicit action or the server's own
 *   `active: false` (M-MOBILE-16).
 * - `useSettingsStore` / `useAuthStore`: the direct-login server and JWT are
 *   user config, outside a hub switch's blast radius.
 *
 * S-mdata-002 (finding mobile-data-002): the former bullet here claimed
 * `useAdminStore` / `useWebAuthnStore` were "not server-data caches" — that
 * was false. Their rows (admin users, nowPlaying, server settings, backups,
 * logs, metrics, relay state; registered passkeys) are ALL fetched from and
 * addressed to the active server, so both stores now reset in this sweep
 * below and stay empty until each screen's loader re-fires against the new
 * server.
 */
export function resetServerScopedState(): void {
  // 1. Read caches — old-server rows must never present as new-server truth.
  useLibraryStore.getState().reset();
  useFavoritesStore.getState().reset();
  useWatchHistoryStore.getState().reset();
  useSearchStore.getState().reset();
  useCollectionStore.getState().reset();
  useMusicStore.getState().reset();
  usePhotoStore.getState().reset();
  useLiveTvStore.getState().reset();
  useProfileStore.getState().reset();
  useSharedWithMeStore.getState().reset();
  useHubRequestsStore.getState().reset();
  // S-mdata-002: the admin surfaces and the passkey roster are server-
  // addressed caches too — they drop in the same frame like every rail above.
  useAdminStore.getState().reset();
  useWebAuthnStore.getState().reset();

  // 2. Queued old-server-id mutations that could still fire post-switch.
  useSyncplayStore.getState().discardPendingPlayMedia();
  // S-mdata-017 (phlix-mobile-data-004): cancel the old-id queued/paused rows,
  // then sweep the cancelled population they join. cancelUnfinishedTasks drops
  // the fileless marks and keeps the byte-owning ones as 'cancelled';
  // clearCancelled then forgets every cancelled row (and its file), so the
  // cancelled census stays bounded across N switches instead of accumulating a
  // full `item` copy per old-server task forever.
  // S-mdata-018 (phlix-mobile-data-005): both verbs are async now — a row
  // that names bytes leaves only once the bridge confirms them gone. The
  // cascade stays synchronous and does NOT await: every fileless drop and
  // every status mark lands in the same frame as the cache resets above
  // (each verb's body runs to its first await synchronously), and the
  // confirmation-gated half writes back through the store's own persist
  // chain. A row the bridge cannot confirm is kept flagged rather than
  // silently orphaned — visibility over boundedness, per the finding.
  useDownloadStore.getState().cancelUnfinishedTasks();
  useDownloadStore.getState().clearCancelled();
}
