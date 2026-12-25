/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/syncplay/syncplayErrors.ts
//
// The SyncPlay error-code → user-facing message catalog (error-code-first
// doctrine). The stable machine code on the wire decides what the viewer
// reads; the server's English `message` field is a debug fallback, never the
// rendering target. See the `phlix-contracts` errors.ts header ("servers
// speak codes, clients speak languages") and the `phlix-syncplay` SPEC:
// clients read `error_code` first, then `code`.
//
// LANGUAGE: this catalog is ENGLISH-ONLY, deliberately, and that posture is
// unchanged since this block was written. What HAS changed (S-ui-04/S-ui-04b):
// the repo now carries an i18n foundation — one grow-only English catalog
// (`src/i18n/lang/en.json`) behind ONE resolver (`t`), policed by
// scripts/check-i18n-catalogs.mjs and the machine-checked
// src/i18n/pinned-files.json list, with screens migrating to it tranche by
// tranche. This file is NOT converted by that wave: these strings are
// error-code wire copy with their own parity contract against the contracts
// registry (syncplayErrors.test.ts), so the catalog stays a keyed
// code→message table behind ONE resolver (`describeSyncPlayError`).
// Shipping a half-wired translation layer would be dishonest — so a future
// locale wave here swaps the value type for a locale map (or routes the
// values through `t`) in one deliberate act, and every call site keeps
// working. The app's `@phlix/ui` non-dependency is likewise unchanged.
//
// COVERAGE: every member of the contracts `SyncPlayErrorCode` union —
// the 12 legacy SCREAMING_SNAKE codes of the server's `error_code` wire
// history (verified at phlix-server 8dc17418: SyncPlayManager::sendError +
// MessageHandler via Messages::error) and the 8 dotted `syncplay.*` twins —
// re-verified at this file's pin (#v0.5.7: the registry has stood at 205 codes,
// md5 5d1783a71a3c4e128b2021327cad3717, since the v0.5.5 wave minted
// `common.not_found`; the v0.5.6→v0.5.7 delta is the docs-currency + wire-truth
// DTO rewrite — the emitted error-codes.json is BYTE-IDENTICAL across the tag
// pair (measured at this re-pin), so the twin set stands at 8) — RE-STAMPED at
// the current pin #v0.5.9: the registry is BYTE-HELD across the v0.5.8→v0.5.9 tag
// pair (same 205 codes, same md5 5d1783a71a3c4e128b2021327cad3717, MEASURED at
// this re-pin on the installed v0.5.9 tree): the delta is the NodeNext d.ts
// specifier rewrite + SERVER_ROUTE_MANIFEST un-annotated-literal restore +
// media wire-parity typing — type/build surfaces, not the registry —
// so the union stands UNMOVED at 12 legacy + 8 twins = 20 (zero catalog rows
// rotated, zero TS2741) — all 8 LIVE on the
// current server (srv #798 flipped the
// `_failed` trio; `syncplay.queue_limit_exceeded` went LIVE at srv 7baa398a,
// closing the RESERVED state it had at the v0.5.3 pin, where this file's queue
// copy was already shipping so the server's emit-switch needed no client
// release), and PROTOCOL_VERSION_MISMATCH inside the legacy set.
// `Record<SyncPlayErrorCode, string>` makes omission a COMPILE error, and
// syncplayErrors.test.ts pins the catalog against `SYNCPLAY_ERROR_CODES` so a
// registry bump without a catalog entry turns red — exactly how the 19→20
// union growth arrived with the v0.5.3 pin (TS2741, measured).

import type { SyncPlayErrorCode } from '@phlix/contracts';
import { quarantineServerProse } from '../utils/quarantineProse';

/** Last-resort copy when neither the code nor the server text can help. */
const GENERIC_ROOM_ERROR = 'Something went wrong in the SyncPlay room.';

/**
 * User-facing English sentences per wire code. Keyed by the exact wire value
 * so the lookup is a plain property read — no normalization layer to drift.
 */
const SYNCPLAY_USER_MESSAGES: Record<SyncPlayErrorCode, string> = {
  // ── Legacy SCREAMING codes — live wire traffic today (error_code field) ──
  UNKNOWN_MESSAGE: 'That message was not recognized in the SyncPlay room.',
  HANDLER_ERROR: 'The SyncPlay room hit an internal error. Please try again.',
  NOT_AUTHENTICATED: 'Please sign in to use SyncPlay.',
  NOT_IN_GROUP: 'You are no longer in a SyncPlay room.',
  NOT_HOST: 'Only the room host can do that.',
  INVALID_NEW_HOST: 'That member cannot take over the room.',
  MEMBER_NOT_FOUND: 'That member is no longer in the room.',
  SAME_HOST: 'That member is already the host.',
  CREATE_FAILED: 'Could not create the SyncPlay room. Please try again.',
  JOIN_FAILED: 'Could not join the SyncPlay room. Please try again.',
  LEAVE_FAILED: 'Could not leave the SyncPlay room cleanly. Please try again.',
  PROTOCOL_VERSION_MISMATCH:
    'Please update the Phlix app — this server speaks a newer SyncPlay protocol.',

  // ── Dotted `syncplay.*` twins — 7 LIVE since srv #798, 1 RESERVED ──────
  'syncplay.create_failed': 'Could not create the SyncPlay room. Please try again.',
  'syncplay.group_limit_reached':
    'This server has reached its SyncPlay room limit. Try again later.',
  'syncplay.join_failed': 'Could not join the SyncPlay room. Please try again.',
  'syncplay.group_not_found': 'That SyncPlay room no longer exists.',
  'syncplay.invalid_password': 'That password is not correct for this SyncPlay room.',
  'syncplay.group_full': 'That SyncPlay room is full.',
  'syncplay.leave_failed': 'Could not leave the SyncPlay room cleanly. Please try again.',
  'syncplay.queue_limit_exceeded':
    "This SyncPlay room's playback queue is full. Try again once it catches up.",
};

/** True when `code` is a wire value this catalog renders a sentence for. */
export function isMappedSyncPlayCode(code: string): code is SyncPlayErrorCode {
  return Object.prototype.hasOwnProperty.call(SYNCPLAY_USER_MESSAGES, code);
}

// ── Local refusal codes — direct-lane minted-host pin (review mobile__exploiter M2) ──
//
// These NEVER go on the wire. The contracts error registry is frozen by
// contract law (adding a wire code is a registry release, not a client's
// pen), so the pin's refusals ride the same CLIENT-LOCAL channel the service's
// `SEND_FAILED` precedent already uses: `events.onError(code, sentence)` →
// the PlayerScreen Alert rail. `describeSyncPlayError` maps wire codes only,
// so for these two the passed sentence IS the rendering target — which is why
// the copy is owned here, next to every other SyncPlay sentence the viewer
// can see, instead of being inlined at the throw site.

/** Stable local code: hub-suggested host ≠ the host that minted the vault JWT. */
export const SYNCPLAY_HOST_MISMATCH_CODE = 'SYNCPLAY_HOST_MISMATCH';
/** Stable local code: vault pair with no recorded minting host (pre-pin era). */
export const SYNCPLAY_HOST_UNPINNED_CODE = 'SYNCPLAY_HOST_UNPINNED';

export const SYNCPLAY_HOST_MISMATCH_MESSAGE =
  'Your hub pointed at a different media server than the one you signed in to, so Phlix will not send your sign-in token there. Use relay mode, or sign in to that server first.';

export const SYNCPLAY_HOST_UNPINNED_MESSAGE =
  'Phlix cannot tell which server your sign-in token was minted for, so it will not risk sending it anywhere. Sign out and back in, then try SyncPlay again.';

/**
 * S-mdata-008 (finding mobile-data-023): stable LOCAL code for a cleartext
 * WS dial the user never confirmed. Same client-local channel as the host-pin
 * pair above (never a wire value); carried by the typed
 * `SyncPlayCleartextError` the resolver throws before any ws:// URL is
 * returned.
 */
export const SYNCPLAY_CLEARNTEXT_REFUSED_CODE = 'SYNCPLAY_CLEARNTEXT_REFUSED';

export const SYNCPLAY_CLEARNTEXT_REFUSED_MESSAGE =
  'This server is only reachable over an unencrypted connection, so Phlix will not send your sign-in token there. Sign in over that connection once to allow it, or use HTTPS.';

/**
 * Resolve the sentence the viewer should see for a `syncplay_error` frame.
 *
 * Precedence (doctrine): catalog hit for the code → server's English message
 * (honest last signal for codes newer than this app) → generic fallback.
 *
 * The server-message arm is QUARANTINED (review mobile__exploiter M7): the
 * text is untrusted server input rendered inside an app-branded Alert, so it
 * passes through the same sanitizer the REST lane uses (`apiErrorMessage`,
 * M-MOBILE-34/52) — URL masking, control/zero-width stripping, one-line
 * collapse, 140-char cap — instead of reaching the modal verbatim. Well-behaved
 * prose is unchanged by the pass; hostile or wall-of-text prose is not.
 *
 * @param code           wire code, already parsed by the SPEC read order
 *                       (`error_code` ?? `code`); the service's 'UNKNOWN'
 *                       sentinel intentionally degrades like an unknown code.
 * @param serverMessage  the frame's `message` field, used only as fallback.
 */
export function describeSyncPlayError(code: string | undefined, serverMessage?: string): string {
  if (code !== undefined && isMappedSyncPlayCode(code)) {
    return SYNCPLAY_USER_MESSAGES[code];
  }
  if (serverMessage !== undefined && serverMessage.trim() !== '') {
    const quarantined = quarantineServerProse(serverMessage);
    if (quarantined !== '') {
      return quarantined;
    }
  }
  return GENERIC_ROOM_ERROR;
}

/** First candidate that is actually a string, else undefined (boundary read). */
function firstString(...candidates: unknown[]): string | undefined {
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      return candidate;
    }
  }
  return undefined;
}

/** Shape of the server's REST error envelope (`SyncPlayController` and the
 * shared router error path): English text under `error`, machine code under
 * `error_code` ?? `code` when one is minted. All fields `unknown` on purpose —
 * this is the boundary; every read is type-guarded below. */
interface SyncPlayRestErrorBody {
  error_code?: unknown;
  code?: unknown;
  error?: unknown;
  message?: unknown;
}

/**
 * Render a THROWN syncplay REST failure (create/join/leave/list on the
 * `/syncplay/groups` rails) through the same code-first doctrine as the WS
 * frames.
 *
 * `err.message` on an axios failure is transport prose ('Request failed with
 * status code 400') — rendering it was the R15-10 defect: the viewer saw
 * HTTP theater while the real reason sat parsed-to-nothing in the response
 * body. This parser reads the envelope at the boundary —
 * SPEC code order (`error_code` ?? `code`), server text (`error` ??
 * `message`) — and hands both to `describeSyncPlayError`, so precedence is
 * catalog hit > server text > generic fallback, identical to the WS lane.
 * Anything without a usable body (network error, non-Error throw, malformed
 * JSON) degrades to the generic sentence; the raw error never surfaces.
 */
export function describeSyncPlayRestError(err: unknown): string {
  const body = (err as { response?: { data?: SyncPlayRestErrorBody } } | null)?.response?.data;
  if (body === undefined || body === null || typeof body !== 'object') {
    return describeSyncPlayError(undefined);
  }
  const code = firstString(body.error_code, body.code);
  const serverMessage = firstString(body.error, body.message);
  return describeSyncPlayError(code, serverMessage);
}
