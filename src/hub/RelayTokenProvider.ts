/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/hub/RelayTokenProvider.ts
/**
 * Client relay token provider for the hub-relay pending-command consumer
 * (S298, mobile half).
 *
 * The hub's SyncPlay relay (`:8804`) authenticates a socket with a **client
 * relay token** — NOT the hub session JWT. Tokens are minted per (user, server)
 * via `POST /api/v1/me/servers/{id}/relay-token` (S2a, owner-gated) and expire
 * (default TTL 1h). The provider mints on demand, caches the plaintext with its
 * `expires_at`, and re-mints shortly before expiry — so a long-lived open
 * socket always re-presents a token that is still valid. Concurrent mints
 * coalesce into a single in-flight POST (S-data-13): N consumers racing
 * past the expiry stamp the hub exactly once.
 *
 * Every failure returns `null` rather than throwing: the consumer treats a
 * missing token as "keep the socket closed" and the reconnect ladder re-reads
 * the provider on its next attempt. A token that failed to mint must never be
 * presented as a credential; `null` is the safe side of that line.
 */

import { secureStorage } from '../services/SecureStorage';
import { hostOf } from '../utils/serverHost';
import { useConnectionSecurityStore } from '../stores/useConnectionSecurityStore';
import { confirmCleartextCredentialTarget } from './HubAuthService';

interface MintResponse {
  token: string;
  expires_at: number;
}

/**
 * Review mobile__asphp M12: RN's fetch has NO default timeout and the mint is
 * awaited BEFORE any relay socket exists — a stalled hub (captive portal,
 * dead LAN box) left the token promise hanging forever: no socket, no
 * reconnect ladder, no status change; total silent limbo of the relay lane.
 * An unanswered mint is now aborted inside this window and treated exactly
 * like any other mint failure (`null` → ladder re-reads later).
 */
const MINT_TIMEOUT_MS = 15_000;

interface RelayTokenProviderOptions {
  /** Hub base origin, e.g. `https://hub.example.com` (no trailing slash). */
  hubUrl: string;
  /** Returns the hub session access JWT to authorize the mint (or null). */
  getAccessToken: () => string | null;
  /** The server the token must be scoped to. */
  serverId: string;
  /**
   * S-data-12 (finding phlix-mobile-data-002): LIVE reader for the hub user id
   * the cache is bound to. When supplied, a null identity FAILS CLOSED (no
   * cached token is served, no mint attempted) and a CHANGED identity drops
   * the cache before re-minting — a token minted for user A can never be
   * served to user B. Omitted preserves today's identity-oblivious behavior
   * for the per-sync pending-command consumer, which builds a fresh provider
   * on every connection and holds no cross-identity cache.
   */
  getUserId?: () => string | null;
  /**
   * The hub host the vault's hub pair was minted for (MOB-8). Defaults to the
   * vault pin; the mint FAILS CLOSED (null) unless it equals `hostOf(hubUrl)`.
   */
  getIssuedHubHost?: () => Promise<string | null>;
  /** Fetch implementation (injectable for tests; defaults to global fetch). */
  fetchImpl?: typeof fetch;
  /** Clock for the expiry decision (injectable for tests). */
  now?: () => number;
}

/**
 * Create a cached relay-token provider for one (user, server).
 *
 * The returned function is safe to call on EVERY reconnect attempt: it returns
 * the cached token while it is still fresh and only mints over HTTP when the
 * cache is empty or within {@link RE_MINT_LEAD_SECONDS} of expiry.
 *
 * When {@link RelayTokenProviderOptions.getUserId} is supplied the cache is
 * additionally bound to the hub identity that minted it: an absent or changed
 * identity clears the cache instead of serving the previous account's token
 * (S-data-12).
 */
export function createHubRelayTokenProvider(
  options: RelayTokenProviderOptions
): () => Promise<string | null> {
  const {
    hubUrl,
    getAccessToken,
    serverId,
    getUserId,
    fetchImpl = fetch,
    getIssuedHubHost = () => secureStorage.getHubIssuedHost(),
    now = () => Math.floor(Date.now() / 1000),
  } = options;

  let cachedToken: string | null = null;
  let cachedExpiresAt = 0;
  // S-data-12: the hub identity cachedToken was minted for; only consulted
  // when the provider is identity-scoped via options.getUserId.
  let cachedForUserId: string | null = null;

  /** Drop every cached fact — the one place the reset can never miss a field. */
  const invalidate = (): void => {
    cachedToken = null;
    cachedExpiresAt = 0;
    cachedForUserId = null;
  };

  // S-data-13 (finding phlix-mobile-data-025): single-flight guard on the mint,
  // mirroring the `refreshPromise` precedent in src/api/client.ts. The mint
  // awaits (hub-pin read, then fetch) long before the cache is refilled, so N
  // concurrent consumers past cache expiry — the reconnect ladder and the
  // per-sync pending-command lane reading the same provider — each passed the
  // fresh-cache check in the same tick and stamped the hub with N mint POSTs.
  // While a mint is open, later consumers JOIN its promise instead of dialling.
  // The memo is keyed on the mint's identity: with getUserId supplied, a
  // consumer whose id differs from the in-flight mint's starts its own — the
  // S-data-12 law (a token minted for A is never served to B) outranks sharing.
  let inFlightMint: Promise<string | null> | null = null;
  let inFlightForUserId: string | null = null;

  /** One mint attempt; every failure path returns null, never throws. */
  const mint = async (
    accessToken: string,
    mintedFor: string | null
  ): Promise<string | null> => {
    const nowSec = now();
    try {
      // MOB-8: the hub JWT may ride ONLY to the hub that minted it.
      const pinnedHub = await getIssuedHubHost();
      if (pinnedHub === null || pinnedHub === '' || pinnedHub !== hostOf(hubUrl)) {
        invalidate();
        return null;
      }
      // S-mdata-001 (finding mobile-data-001): the mint carries the hub
      // session JWT as bearer — a credential-bearing POST, and the ONE hub
      // leg that rides a raw fetch BEYOND the axios lanes (review
      // mobile__exploiter M6 made an http:// hubUrl merely VISIBLE through
      // the banner; it never stopped the dial). Run the same shared MOB-31
      // gate before dispatching. It sits AFTER the MOB-8 pin refusal above
      // (a mismatched host is a hard security reject — it must never reach a
      // prompt) and rides this try's existing failure arm: a declined
      // prompt or a missing confirmer throws with ZERO fetch dispatches and
      // resolves null — the provider's never-throws law, the consumer keeps
      // the socket closed, and the reconnect ladder re-reads later. The gate
      // honors the process-wide accept memo, so a hub the user already
      // cleared at sign-in mints without a second prompt; https:// returns
      // from the gate untouched.
      await confirmCleartextCredentialTarget(hubUrl, 'Relay token mint', 'hub');
      // Review mobile__asphp M12: bound the mint — see MINT_TIMEOUT_MS.
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), MINT_TIMEOUT_MS);
      let response: Awaited<ReturnType<typeof fetchImpl>>;
      try {
        response = await fetchImpl(`${hubUrl}/api/v1/me/servers/${encodeURIComponent(serverId)}/relay-token`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      if (!response.ok) {
        invalidate();
        return null;
      }
      const body = (await response.json()) as MintResponse;
      if (typeof body.token !== 'string' || body.token === '') {
        invalidate();
        return null;
      }
      // S-mdata-007 (finding phlix-mobile-data-007): the hub-supplied
      // `expires_at` is a claim, not a fact. A far-future stamp (misconfigured
      // or hostile hub) parked a revocable token in this cache for years —
      // outliving any revocation the hub might issue — while 0/negative/absent
      // values made the fresh-cache check fail on EVERY resolve, spinning a
      // mint POST per reconnect attempt on the hot path. Accept the claim only
      // when it is finite AND outlives the re-mint lead, clamped to
      // MAX_TTL_SECONDS so a revoked-capable token can never be presented
      // longer than one hub default lifetime past its mint. Anything else
      // takes the short fallback instead of the old silent 3600s default:
      // long enough that the cache absorbs the reconnect ladder, short enough
      // that an unstated true lifetime is re-probed within minutes.
      const claimedExpiresAt = body.expires_at;
      cachedToken = body.token;
      cachedExpiresAt =
        Number.isFinite(claimedExpiresAt) &&
        claimedExpiresAt > nowSec + RE_MINT_LEAD_SECONDS
          ? Math.min(claimedExpiresAt, nowSec + MAX_TTL_SECONDS)
          : nowSec + FALLBACK_TTL_SECONDS;
      cachedForUserId = mintedFor;
      return cachedToken;
    } catch {
      invalidate();
      return null;
    }
  };

  // Review mobile__exploiter M6: the mint is a raw fetch BEYOND the three
  // bannered seams and carries `Authorization: Bearer <hub JWT>`. Report the
  // hub origin once at provider construction — the fourth ('hubApi') lane.
  useConnectionSecurityStore.getState().mark('hubApi', hubUrl);

  return async (): Promise<string | null> => {
    const nowSec = now();

    // The session check comes BEFORE the cache: a signed-out user must not
    // keep presenting a relay token minted under the old hub session. Sign-out
    // (getAccessToken → null) clears the cache immediately.
    const accessToken = getAccessToken();
    if (!accessToken) {
      invalidate();
      return null;
    }

    // S-data-12 (finding phlix-mobile-data-002): identity binding, read beside
    // the session check and BEFORE the cache. A scoped provider that cannot
    // name its hub user fails closed (same shape as sign-out); a CHANGED id
    // means the cached token belongs to the account we just left — evict it
    // and fall through to a fresh mint under the new identity.
    const mintedFor = getUserId ? getUserId() : null;
    if (getUserId && mintedFor === null) {
      invalidate();
      return null;
    }
    if (getUserId && cachedToken !== null && mintedFor !== cachedForUserId) {
      invalidate();
    }

    if (cachedToken !== null && nowSec < cachedExpiresAt - RE_MINT_LEAD_SECONDS) {
      return cachedToken;
    }

    // S-data-13: a mint for this identity is already open — ride it.
    if (inFlightMint !== null && inFlightForUserId === mintedFor) {
      return inFlightMint;
    }

    const started = mint(accessToken, mintedFor);
    inFlightMint = started;
    inFlightForUserId = mintedFor;
    try {
      return await started;
    } finally {
      // Release the memo so a failed mint is never cached and a later
      // consumer can start a fresh one. The identity-swap leg may have
      // replaced the memo meanwhile — only clear our own flight.
      if (inFlightMint === started) {
        inFlightMint = null;
        inFlightForUserId = null;
      }
    }
  };
}

/** Re-mint this many seconds before the cached token's `expires_at`. */
const RE_MINT_LEAD_SECONDS = 60;

/**
 * S-mdata-007: ceiling on any hub-claimed token lifetime. Matches the hub's
 * `ClientRelayTokenService::DEFAULT_TTL_SECONDS` — the longest lifetime the
 * honest hub hands out today — so a claimed stamp can never park a
 * revocable token in this cache past one default lifetime from its mint.
 */
const MAX_TTL_SECONDS = 3600;

/**
 * S-mdata-007: short-TTL fallback when the mint response carries no usable
 * `expires_at` (missing, 0, negative, non-finite, or inside the re-mint
 * lead). Long enough that the cache still absorbs a reconnect-ladder burst
 * (the S-data-13 hot path) yet short enough that an unstated true lifetime
 * is re-probed in minutes instead of the old silent hour.
 */
const FALLBACK_TTL_SECONDS = 300;