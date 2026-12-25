/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/syncplay/HubRelayConsumer.ts
/**
 * App-level wiring for the hub-relay pending-command consumer (S298, mobile
 * half).
 *
 * Three subscriptions, all plain-function (no React renderer needed):
 *
 * 1. **Socket lifecycle ("open-whenever")** — watches the hub store and opens
 *    the `:8804` relay socket whenever hub auth exists (hubUrl + session +
 *    activeServerId). Sign-out closes it; an active-server switch re-binds it
 *    (the old socket is closed by `openHubRelayConnection`'s rebind guard).
 *    The token provider mints per (user, server) over HTTP and is re-read on
 *    every reconnect because relay tokens expire. S-data-08: a null mint
 *    paired with a lapsed store stamp fires the single-flight hub refresh —
 *    the dead-credential case the dial ladder cannot heal alone; a successful
 *    heal re-binds this socket through the store subscription below.
 *
 * 2. **Command router** — watches the syncplay store's `pendingPlayMedia`
 *    slot. On a delivered `pending_command` / `play_media` frame it consumes
 *    the slot and asks the caller to navigate the player to the media id —
 *    the mobile load-a-new-title path (PlayerScreen loads the itemId from the
 *    route, resolves a stream, and auto-plays). Delivered frames are routed
 *    ONCE per unique command (`mediaId@issuedAt`); a repeat of the same frame
 *    is consumed but not re-routed.
 *
 * 3. **OS lifecycle (MW-122, review mobile__crossfe #3)** — the `change`
 *    AppState rail routes `background`/`active` to the relay lane's suspend/
 *    resume pair. S-data-08: the `active` leg additionally re-arms a lapsed
 *    hub credential (a device that slept past `expiresAt` heals before the
 *    resumed dial leans on the socket). `inactive` is deliberately NOT a
 *    teardown — the App.tsx
 *    SyncPlay law (an iOS control-center pull or notification shade is
 *    'inactive', and tearing a dial over it churns the hub for nothing).
 *    App.tsx keeps its own AppState effect for the SyncPlay `:8097` socket;
 *    the relay half lives HERE because this consumer owns the relay socket's
 *    whole lifecycle — one owner, one teardown story.
 *
 * Mounted once from `App.tsx` at boot; `stopHubRelayConsumer()` tears both
 * subscriptions down.
 */

import { AppState } from 'react-native';
import {
  useHubStore,
  hubSessionAccessLapsed,
  healLapsedHubSession,
} from '../store/hubStore';
import { useSyncplayStore } from '../store/syncplayStore';
import { createHubRelayTokenProvider } from '../hub/RelayTokenProvider';
import {
  openHubRelayConnection,
  closeHubRelayConnection,
  handleHubRelayBackground,
  handleHubRelayForeground,
} from './hubRelay';

export interface HubRelayConsumerOptions {
  /**
   * Route a delivered play-media command to the player with the given media
   * id. The caller decides WHEN navigation is possible (e.g. a navigation ref
   * that is only ready after the NavigationContainer mounts).
   */
  navigateToPlayer: (itemId: string) => void;
}

let started = false;
let unsubscribeHub: (() => void) | null = null;
let unsubscribeSyncplay: (() => void) | null = null;
let unsubscribeAppState: { remove: () => void } | null = null;
let lastRoutedCommandKey: string | null = null;

/**
 * Open the hub-relay pending-command consumer (idempotent).
 */
export function startHubRelayConsumer(options: HubRelayConsumerOptions): void {
  if (started) {
    return;
  }
  started = true;
  lastRoutedCommandKey = null;

  // ── 1. socket lifecycle ───────────────────────────────────────────────────
  const syncSocket = (): void => {
    const { hubUrl, session, activeServerId } = useHubStore.getState();
    if (!hubUrl || !session || !activeServerId) {
      closeHubRelayConnection();
      return;
    }

    const mint = createHubRelayTokenProvider({
      hubUrl,
      serverId: activeServerId,
      getAccessToken: () => useHubStore.getState().session?.accessToken ?? null,
    });
    // S-data-08 (finding phlix-mobile-data-004): the relay-mint-failure heal
    // trigger. The provider is status-transparent (never throws, hides the
    // HTTP status) so a null mint is paired with the store's expiry stamp:
    // lapsed = the dead-credential case the capped dial ladder can't heal
    // alone → fire the single-flight refresh. A fresh stamp = a blip, which
    // the ladder already owns — do nothing here. A successful heal commits
    // through the store, and the hub-store subscription below re-binds this
    // socket with a FRESH provider (the generation bump clears stale legs).
    // S-data-08: the wrapper stays SYNC-transparent — hubRelay's MW-122 fast
    // path must not defer a plain-token connect by a microtask, so the heal
    // arms ride the branch the mint actually took (post-await for a Promise,
    // inline for a plain value).
    const tokenProvider = (): string | null | Promise<string | null> => {
      const minted = mint();
      if (minted instanceof Promise) {
        return minted.then((token) => {
          if (token === null && hubSessionAccessLapsed()) {
            // eslint-disable-next-line no-void -- fire-and-forget; the single-flight refresh owns its outcome
            void healLapsedHubSession();
          }
          return token;
        });
      }
      if (minted === null && hubSessionAccessLapsed()) {
        // eslint-disable-next-line no-void -- fire-and-forget; the single-flight refresh owns its outcome
        void healLapsedHubSession();
      }
      return minted;
    };

    openHubRelayConnection({
      serverId: activeServerId,
      hubBaseUrl: hubUrl,
      // S-mdata-027 (finding mobile-data-015): the hub account this dial is
      // bound to, alongside the server it is bound to. The relay bearer the
      // provider above mints authenticates exactly one hub user, so the
      // rebind guard needs the user to tell a same-(server, hub) account
      // swap from an idempotent re-bind. A swap re-dials below: the store
      // write that moves the user also moves `session`, so this subscription
      // re-runs syncSocket with the new identity's provider.
      hubUserId: session.userId,
      tokenProvider,
      onPendingCommand: (command) => {
        useSyncplayStore.getState().applyPendingPlayMedia(command);
      },
    });
  };
  syncSocket();
  unsubscribeHub = useHubStore.subscribe((state, prev) => {
    if (
      state.hubUrl !== prev.hubUrl ||
      state.session !== prev.session ||
      state.activeServerId !== prev.activeServerId
    ) {
      syncSocket();
    }
  });

  // ── 2. command router ─────────────────────────────────────────────────────
  const routePending = (): void => {
    const { pendingPlayMedia } = useSyncplayStore.getState();
    if (!pendingPlayMedia) {
      return;
    }
    const key = `${pendingPlayMedia.mediaId}@${pendingPlayMedia.issuedAt}`;
    // Always consume: a command that was already routed must never linger in
    // the store slot and re-trigger the load path later.
    useSyncplayStore.getState().consumePendingPlayMedia();
    if (lastRoutedCommandKey === key) {
      return; // already routed — do not navigate twice for the same frame
    }
    lastRoutedCommandKey = key;
    options.navigateToPlayer(pendingPlayMedia.mediaId);
  };
  unsubscribeSyncplay = useSyncplayStore.subscribe((state, prev) => {
    if (state.pendingPlayMedia !== prev.pendingPlayMedia) {
      routePending();
    }
  });

  // ── 3. OS lifecycle (MW-122) ──────────────────────────────────────────────
  // The `started` guard is not theater: a stale handler can still be reached
  // after remove() by anyone holding the reference (test 2 of the AppState
  // describe proves the law by calling it), and the post-stop world must not
  // revive a deliberately closed lane.
  unsubscribeAppState = AppState.addEventListener('change', (status) => {
    if (!started) {
      return;
    }
    if (status === 'background') {
      handleHubRelayBackground();
    } else if (status === 'active') {
      // S-data-08 (finding phlix-mobile-data-004): the foreground re-arm heal
      // trigger. A device that slept past `expiresAt` wakes with a lapsed
      // stamp; heal it so the resumed dial lands on a revived pair. The dial
      // itself stays immediate — its first rung on the stale JWT nulls the
      // mint, the heal re-binds the socket through the store subscription
      // when it lands. The `started` guard above already screens post-stop
      // revival; a null session (signed out) reads not-lapsed, no wire spent.
      if (hubSessionAccessLapsed()) {
        // eslint-disable-next-line no-void -- fire-and-forget; the refresh owns its outcome
        void healLapsedHubSession();
      }
      handleHubRelayForeground();
    }
    // 'inactive' / 'unknown': deliberately unrouted (docblock item 3).
  });
}

/**
 * Close the hub-relay pending-command consumer: tear down both subscriptions
 * and close the relay socket.
 */
export function stopHubRelayConsumer(): void {
  unsubscribeAppState?.remove();
  unsubscribeAppState = null;
  unsubscribeHub?.();
  unsubscribeHub = null;
  unsubscribeSyncplay?.();
  unsubscribeSyncplay = null;
  closeHubRelayConnection();
  lastRoutedCommandKey = null;
  started = false;
}