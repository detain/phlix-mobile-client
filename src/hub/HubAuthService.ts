/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/hub/HubAuthService.ts
import { Alert } from 'react-native';
import axios, { AxiosInstance } from 'axios';
import { useConnectionSecurityStore } from '../stores/useConnectionSecurityStore';

export interface HubSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  /**
   * S-mdata-006 (finding mobile-data-032): the wall-clock instant (UNIX
   * seconds) the session's TTL window STARTS from — the hub's JWT `iat` when
   * the envelope carries it, otherwise the local clock at issuance. With
   * {@link HubSession.monoIssuedMs} it is the pair that lets
   * {@link hubSessionIsExpired} measure the session's age on a MONOTONIC
   * clock instead of asking `Date.now()` twice and hoping the user's device
   * clock never moves. Optional because a session restored from a pre-this-
   * commit `phlix_hub_session` blob carries neither field; the hubStore
   * hydration path re-anchors both at boot.
   */
  issuedAt?: number;
  /**
   * S-mdata-006: the monotonic reading (ms, Hermes `performance.now()`) taken
   * in the SAME frame as {@link HubSession.issuedAt}. A device that sleeps,
   * or whose owner changes the clock, changes neither the elapsed monotonic
   * span nor the verdict derived from it.
   */
  monoIssuedMs?: number;
  userId: string;
  /**
   * MW-025 (review mobile__casualgamer #4): the hub's friendly identity —
   * `user.username`, falling back to `user.email` — captured at the sign-in
   * boundary so the UI never has to print the raw account UUID. `undefined`
   * when the hub's `user` row carries neither (nothing is invented).
   */
  displayName?: string;
}

/**
 * S-mdata-006 (finding mobile-data-032): the monotonic millisecond reading.
 * Hermes (and every modern runtime this client ships on) exposes
 * `performance.now()` as a clock that only ever moves forward at a fixed
 * rate — immune to the user changing the device clock, to NTP corrections,
 * and to the wall clock standing still while the device sleeps. The
 * `globalThis` lookup (never a bare `performance`) keeps the call safe on a
 * runtime that carries no such global; `Date.now()` is the last-resort
 * fallback there, which degrades to exactly the pre-cure wall-clock law.
 * Tests freeze this anchor through `jest.spyOn(globalThis.performance, 'now')`.
 */
export function monotonicNowMs(): number {
  const perf = (globalThis as { performance?: { now?: () => number } }).performance;
  if (perf && typeof perf.now === 'function') {
    return perf.now();
  }
  return Date.now();
}

/**
 * S-mdata-006 (finding mobile-data-032): the ONE expiry verdict for a hub
 * session. A session carrying the {@link HubSession.issuedAt} /
 * {@link HubSession.monoIssuedMs} anchor pair is judged on ELAPSED MONOTONIC
 * TIME against its TTL (`expiresAt - issuedAt`): a forward wall-clock jump no
 * longer expires a live session early (no forced re-auth, no re-run of the
 * MOB-31 cleartext gate through the revive arm), and a backward jump no
 * longer extends local trust past the session's real server expiry — the
 * elapsed clock simply keeps running while `Date.now()` pretends otherwise.
 * A session WITHOUT the pair (restored from a pre-cure `phlix_hub_session`
 * blob — the shape has no anchor to re-derive) falls back to the old
 * wall-clock comparison, byte-for-byte the pre-cure behavior; every boot
 * path re-anchors before this predicate judges it (hubStore hydration).
 *
 * `monoNowMs` is a parameter (defaulting to {@link monotonicNowMs}) so the
 * expiry boundary has exactly one clock read to freeze in tests.
 */
export function hubSessionIsExpired(
  session: HubSession,
  monoNowMs: number = monotonicNowMs()
): boolean {
  if (typeof session.issuedAt === 'number' && typeof session.monoIssuedMs === 'number') {
    const ttlSeconds = session.expiresAt - session.issuedAt;
    // Clamped at zero: an anchor stamped after the reading (or a monotonic
    // clock that somehow went backwards) must never mint extra trust.
    const elapsedSeconds = Math.max(0, (monoNowMs - session.monoIssuedMs) / 1000);
    return elapsedSeconds >= ttlSeconds;
  }
  return session.expiresAt <= Math.floor(Date.now() / 1000);
}

export interface HubServer {
  /**
   * MW-022 (review mobile__exploiter #5): the hub answers
   * `GET /api/v1/me/servers` with `{servers: ServerInfoDto::toPayload()[]}` —
   * camelCase identity keys (phlix-hub ServerListController.php:46-61 at
   * 30012378; the payload body is vendor/detain/phlix-shared
   * src/Hub/ServerInfoDto.php:139-153). The address field on that wire is
   * `hostnameCandidates`: a list of FULL `scheme://host:port` URLs the media
   * server itself mints (phlix-server HubClient::getHostnameCandidates); the
   * hub's own best-direct law picks the FIRST non-empty one
   * (ServerManageController::bestDirectUrl), and {@link parseHubServer}
   * mirrors it here into `hostname`. There is no `relay_hostname` and no
   * `capabilities` on this wire — the fields the old snake_case mapping read
   * were fiction (against a real hub every one resolved `undefined`); the
   * relay lane's URL is built client-side from `serverId` by
   * `hubStore.resolveEffectiveUrl` (estate pin), never supplied by roster.
   */
  serverId: string;
  serverName: string;
  version: string;
  status: 'online' | 'offline';
  /** First usable hostnameCandidate URL; '' when the row carries none. */
  hostname: string;
}

/**
 * S-mobile-once-10 (phlix-mobile-once-008): one `incoming` row of the hub's
 * `GET /api/v1/me/shares` — a library another hub member granted to this
 * account. Mirrors phlix-hub SharedLibraryDto::toPayload() (snake_case wire,
 * camelCase here). The identity fields are the parse's fail-loud half; the
 * labels degraded per row (MW-022/w05L3 law, same shape as {@link HubServer}).
 */
export interface HubSharedLibrary {
  shareId: string;
  serverId: string;
  /**
   * tunnel-033 wire note: `''` is the hub's ALL-LIBRARIES sentinel — a
   * wildcard grant, never an identifier. The screen renders the wildcard
   * copy for it and must not re-validate it as a UUID.
   */
  libraryId: string;
  /** '' when the hub row carries no owner display name (nothing invented). */
  ownerName: string;
  /** Falls back to the row's serverId when the hub names none. */
  serverName: string;
  /** '' when the hub row carries no library label (see {@link HubSharedLibrary.libraryId}). */
  libraryName: string;
  /** Hub convention string ('read' default); the client renders, never gates. */
  permissionLevel: string;
  /**
   * Wire mirror of `library_item_count` — parsed, and deliberately NEVER
   * rendered. The hub's incoming projection counts nothing:
   * phlix-hub/src/Hub/LibrarySharingHandler.php:685 passes the literal
   * `libraryItemCount: 0` for every row it builds in getSharedWithMe(), so on
   * real data this field is always 0 and printing it would state a fabricated
   * fact about someone else's library. The estate already legislated the same
   * field — phlix-hub/web-ui/src/utils/shareLiveness.ts:46-47: "Hardcoded to 0
   * by the hub — NOT displayed, rendering it would state a falsehood" — and
   * SharedWithMeScreen honors it. `null` means the row carried no numeric
   * count at all (a foreign/absent value), not "zero items".
   */
  itemCount: number | null;
  /** UNIX seconds; null = never expires. */
  expiresAt: number | null;
  /**
   * The hub's OWN liveness vocabulary for this field:
   * `ShareServerLiveness::REACHABLE | UNREACHABLE | UNKNOWN` — the literal
   * strings `reachable` / `unreachable` / `unknown`
   * (phlix-hub/src/Hub/ShareServerLiveness.php:58/64/71; the wire contract is
   * stated at phlix-hub/src/Hub/SharedLibraryDto.php:41-43 and
   * LibrarySharingHandler.php:670-675 is the only writer). Anything else —
   * including an absent key from a pre-liveness hub — reads `unknown`, which
   * the hub defines as neutral: never false-live, never doom
   * (ShareServerLiveness.php:66-71).
   *
   * This is NOT {@link HubServer.status}: `online` is the servers-roster
   * vocabulary and is a foreign word HERE, where it must floor to `unknown`.
   * Accepting it was the MW-022 conflation this file's own header convicts
   * (:38-42) — see src/__tests__/hub/hubMemberSurfaces.test.ts for the pin.
   */
  serverLiveness: 'reachable' | 'unreachable' | 'unknown';
}

/**
 * S-mobile-once-10: the share row a successful invite redeem answers
 * (`LibraryShare::toPayload()` — the 201 body of
 * `POST /api/v1/me/invite-links/{token}/redeem`).
 */
export interface HubRedeemedShare {
  shareId: string;
  serverId: string;
  /** '' = the all-libraries sentinel (tunnel-033), never an identifier. */
  libraryId: string;
  libraryName: string;
  permissionLevel: string;
}

/**
 * S-mobile-once-10: one row of the hub's media-request queue
 * (`RequestManager::hydrateRequest` shape, the `requests[]` body of
 * `GET /api/v1/admin/requests`).
 */
export interface HubMediaRequest {
  id: string;
  /** '' when the hub row carries no title (label degradation, not an error). */
  title: string;
  /** 'movie' | 'series' on the hub wire; anything else passes through ''. */
  type: string;
  /** The hub's own hydration defaults a missing status to 'pending'. */
  status: string;
  season: number | null;
  episode: number | null;
}

interface SignInResponse {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  /**
   * The hub's `createAuthResponse()` returns the identity as a nested
   * `user: { id, username, email, ... }` object — NOT a top-level `user_id`.
   * The old code destructured a `user_id` that was never on the wire, so
   * `HubSession.userId` was always `undefined` (audit M4) and SettingsScreen
   * rendered "Signed in as {undefined}". `user` is optional only for
   * type-safety against older hubs; {@link resolveUserId} fails loud when a
   * sign-in truly yields no identity.
   */
  user?: { id?: string } & Record<string, unknown>;
  claims?: { sub?: string } & Record<string, unknown>;
  /** Legacy spelling some early hub builds carried; read only as a fallback. */
  user_id?: string;
}

/** First candidate that is a usable non-empty string, else undefined (boundary read). */
function firstUsableString(...candidates: unknown[]): string | undefined {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate !== '') {
      return candidate;
    }
  }
  return undefined;
}

/** `ServerInfoDto::toPayload()` row, before the boundary parse. */
type HubServerPayload = Record<string, unknown>;

/**
 * Fail-loud wire-string parse for IDENTITY and session fields (MW-022). A
 * missing/non-string/empty value is a CONTRACT violation at this seam — the
 * hub cannot name a server it does not identify, and a session without
 * tokens is unusable — so it halts with the offending field named instead
 * of letting `undefined` ride into the vault or the roster (the exact
 * poisoning class the review convicted). LABEL fields (serverName/version)
 * deliberately do NOT run through here: the hub wire makes `''` reachable
 * for both, see {@link degradeLabelString}.
 */
function requireWireString(value: unknown, fieldName: string, context: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new Error(`${context} carried no usable \`${fieldName}\``);
  }
  return value;
}

/**
 * Per-row degradation for roster LABEL fields (w05L3 minor: the boundary
 * must not be stricter than the wire). The hub's read projection coerces
 * NULL/non-string server_name/version columns to `''` BEFORE constructing
 * the DTO (phlix-hub src/Hub/ServerInfoHandler.php:203,205 @8913ae11; the
 * shared ServerInfoDto ctor gates nothing), so an empty label is a legal
 * row, not an error — one such row may never sink the user's whole roster.
 * Non-string junk degrades on the same lane as the hub does.
 */
function degradeLabelString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value !== '' ? value : fallback;
}

function requireFiniteNumber(value: unknown, fieldName: string, context: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${context} carried no usable \`${fieldName}\``);
  }
  return value;
}

/**
 * S-mdata-006: optional UNIX-seconds read for the server-issued expiry pair
 * (`claims.exp` / `claims.iat`). Deliberately NOT a `requireFiniteNumber`:
 * the hub's `createAuthResponse` ships both (phlix-hub AuthController
 * tokenResponse → shared `JwtClaims::toPayload()`, which always carries
 * `iat`/`exp`), but an older hub or a trimmed envelope must degrade to the
 * local-anchor arm, never sink a valid sign-in.
 */
function wireTimestamp(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * Parse one roster row from the hub's actual camelCase payload into a
 * trusted `HubServer`. Identity fields fail loud; the two-state `status`
 * collapses every non-`online` hub convention — offline/claiming/disabled,
 * documented "conventions NOT gates" in ServerInfoDto — to `offline` rather
 * than lying about an unchecked cast; the label fields (`serverName`/
 * `version`) and the candidate list degrade PER ROW (empty name falls back
 * to the row's serverId, version and a missing/foreign-shaped candidate
 * list to `''`, which `resolveEffectiveUrl` already owns as "no direct
 * lane") — the wire permits all of those, so the parse mirrors the hub's
 * own degradation instead of holding a cosmetic row hostage (w05L3 minor).
 */
function parseHubServer(row: unknown): HubServer {
  if (typeof row !== 'object' || row === null) {
    throw new Error('Hub server-list row is not an object — cannot parse a server from junk');
  }
  const record = row as HubServerPayload;
  const serverId = requireWireString(record.serverId, 'serverId', 'Hub server-list row');
  const candidates = Array.isArray(record.hostnameCandidates) ? record.hostnameCandidates : [];
  const firstCandidate = candidates.find(
    (candidate): candidate is string => typeof candidate === 'string' && candidate !== ''
  );
  return {
    serverId,
    serverName: degradeLabelString(record.serverName, serverId),
    version: degradeLabelString(record.version, ''),
    status: record.status === 'online' ? 'online' : 'offline',
    hostname: firstCandidate ?? '',
  };
}

/** Nullable integer read — mirrors the hub's RowMap::nullableIntFromNumeric. */
function nullableWireInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function requireWireObject(row: unknown, context: string): Record<string, unknown> {
  if (typeof row !== 'object' || row === null) {
    throw new Error(`${context} is not an object — cannot parse a row from junk`);
  }
  return row as Record<string, unknown>;
}

/**
 * S-mobile-once-10: parse one `incoming` row of `GET /api/v1/me/shares`
 * (SharedLibraryDto::toPayload()). Identity (share_id, server_id) fails loud;
 * labels degrade per row. `library_id` is NOT an identity field here: the
 * hub's own wire note makes `''` a legal wildcard grant (tunnel-033), so a
 * stricter client parse would sink every all-libraries row.
 */
function parseSharedLibrary(row: unknown): HubSharedLibrary {
  const record = requireWireObject(row, 'Hub shared-library row');
  const shareId = requireWireString(record.share_id, 'share_id', 'Hub shared-library row');
  const serverId = requireWireString(record.server_id, 'server_id', 'Hub shared-library row');
  const livenessRaw = record.server_liveness;
  return {
    shareId,
    serverId,
    libraryId: typeof record.library_id === 'string' ? record.library_id : '',
    ownerName: degradeLabelString(record.owner_name, ''),
    serverName: degradeLabelString(record.server_name, serverId),
    libraryName: degradeLabelString(record.library_name, ''),
    permissionLevel: degradeLabelString(record.permission_level, 'read'),
    itemCount: nullableWireInt(record.library_item_count),
    expiresAt: nullableWireInt(record.expires_at),
    // The hub's words for THIS field are reachable/unreachable/unknown
    // (ShareServerLiveness.php:58/64/71). 'online'/'offline' belong to the
    // servers-roster `status` vocabulary and are FOREIGN here: they floor to
    // 'unknown' like any other unrecognized value, never false-live.
    serverLiveness:
      livenessRaw === 'reachable' || livenessRaw === 'unreachable' ? livenessRaw : 'unknown',
  };
}

/**
 * S-mobile-once-10: parse the 201 body of a redeem (LibraryShare::toPayload()).
 * Same boundary law as {@link parseSharedLibrary}.
 */
function parseRedeemedShare(data: unknown): HubRedeemedShare {
  const record = requireWireObject(data, 'Hub invite-redeem response');
  const shareId = requireWireString(record.id, 'id', 'Hub invite-redeem response');
  const serverId = requireWireString(record.server_id, 'server_id', 'Hub invite-redeem response');
  return {
    shareId,
    serverId,
    libraryId: typeof record.library_id === 'string' ? record.library_id : '',
    libraryName: degradeLabelString(record.library_name, ''),
    permissionLevel: degradeLabelString(record.permission_level, 'read'),
  };
}

/**
 * S-mobile-once-10: parse one request-queue row (RequestManager hydrate
 * shape). Identity (id) fails loud; everything the queue renders is a label
 * and degrades per row.
 */
function parseMediaRequest(row: unknown): HubMediaRequest {
  const record = requireWireObject(row, 'Hub request-queue row');
  const id = requireWireString(record.id, 'id', 'Hub request-queue row');
  return {
    id,
    title: degradeLabelString(record.title, ''),
    type: typeof record.type === 'string' ? record.type : '',
    status: degradeLabelString(record.status, 'pending'),
    season: nullableWireInt(record.season),
    episode: nullableWireInt(record.episode),
  };
}

/**
 * MOB-31: the first credential POST to an http:// target puts the password on
 * the wire in cleartext — the banner alone only INFORMS after the fact. This
 * confirm gate runs BEFORE that POST; declining throws, nothing is sent. A
 * target the user accepted stays accepted for the process. Injectable so tests
 * and the UI can supply their own modal.
 *
 * S-data-25 (finding phlix-mobile-data-019) extracted the gate body from the
 * hub lane's `signIn` into {@link confirmCleartextCredentialTarget} so the
 * DIRECT lane (src/api/AuthManager.ts) runs the same law: the repo must not
 * refuse hub credentials over cleartext while silently shipping direct-server
 * credentials to the same class of http:// target.
 */
export type CleartextConfirmer = (url: string) => Promise<boolean>;

const defaultCleartextConfirmer: CleartextConfirmer = (url) =>
  new Promise<boolean>((resolve) => {
    Alert.alert(
      'Unencrypted connection',
      `${url} does not use HTTPS. Your password will be sent unencrypted and can be read by anyone on the network. Continue?`,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Send anyway', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });

/**
 * `null` means NO prompt is installed — the gate then FAILS CLOSED (S-data-25):
 * a missing confirmation UI must never degrade into a silent cleartext send.
 */
let cleartextConfirmer: CleartextConfirmer | null = defaultCleartextConfirmer;
const confirmedCleartextTargets = new Set<string>();

export function setCleartextConfirmer(confirmer: CleartextConfirmer | null): void {
  cleartextConfirmer = confirmer;
}

export function __resetCleartextConfirmForTests(): void {
  cleartextConfirmer = defaultCleartextConfirmer;
  confirmedCleartextTargets.clear();
}

/**
 * Read-only peek at the per-process cleartext acceptance set (S-mdata-008,
 * finding mobile-data-023): true when `target` is a cleartext root the user
 * confirmed through {@link confirmCleartextCredentialTarget} earlier in this
 * process. The SyncPlay WS resolver consults this before returning any ws://
 * URL — the socket lane REFUSES unconfirmed cleartext rather than prompting
 * (a reconnect ladder must never spam modals), so the set is the only thing
 * it shares with the POST legs. Exact-key membership, no normalization: the
 * set stores the string each lane passed to the gate.
 */
export function hasConfirmedCleartextTarget(target: string): boolean {
  return confirmedCleartextTargets.has(target);
}

/**
 * The shared MOB-31 gate body, one law for both lanes (S-data-25).
 * `target` is the normalized URL the credential leg is about to dial;
 * `subject` names the operation in the error ('Sign-in', 'Token refresh', …)
 * and `lane` names the surface ('hub', 'server'). https:// returns without
 * touching the confirmer; an already-accepted target returns once per process;
 * a declined prompt throws, and with no confirmer installed the call FAILS
 * CLOSED by throwing before anything is put on the wire.
 */
export async function confirmCleartextCredentialTarget(
  target: string,
  subject: string,
  lane: string
): Promise<void> {
  if (!target.startsWith('http://')) {
    return;
  }
  if (confirmedCleartextTargets.has(target)) {
    return;
  }
  const confirmer = cleartextConfirmer;
  if (confirmer === null) {
    throw new Error(
      `${subject} refused: the ${lane} connection is not encrypted and no cleartext confirmation prompt is installed.`
    );
  }
  if (!(await confirmer(target))) {
    throw new Error(`${subject} cancelled: the ${lane} connection is not encrypted.`);
  }
  confirmedCleartextTargets.add(target);
}

/**
 * S-mdata-005 (findings mobile-data-018 + mobile-data-046): the hub-origin
 * parser, exported so the STORE boundary can run the same belt the wire legs
 * do — before this, normalization lived only inside the class, so
 * `hubStore` persisted whatever raw string the user typed and a scheme-less
 * input came back next boot as a malformed baseURL.
 *
 * The belt: strip trailing slashes; an explicit `http(s)://` prefix is
 * recognized CASE-INSENSITIVELY and lower-cased (pre-cure the compare was
 * case-sensitive, so `HTTP://host` failed both prefix checks and was
 * rewritten to the garbage `https://HTTP://host` — and a lower-cased scheme
 * is also what makes the M-MOBILE-51 ledger see a cleartext hub, since
 * `isCleartextUrl` only ever matches lowercase `http://`); anything else is
 * scheme-less and defaults to `https://`.
 */
export function normalizeHubUrl(hubUrl: string): string {
  const stripped = hubUrl.replace(/\/+$/, '');
  const schemeMatch = stripped.match(/^(https?):\/\//i);
  if (schemeMatch !== null) {
    return `${schemeMatch[1].toLowerCase()}://${stripped.slice(schemeMatch[0].length)}`;
  }
  return `https://${stripped}`;
}

export class HubAuthService {
  private client: AxiosInstance;

  constructor() {
    this.client = axios.create({
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }

  /**
   * Pull the caller's identity out of a hub auth response at the boundary.
   *
   * The current hub (`AuthController::loginJson`/`refreshJson` →
   * `createAuthResponse`) nests it as `user.id`; `claims.sub` (the JWT subject)
   * is the equivalent authority, and `user_id` is a legacy top-level spelling.
   * Parse in that order and fail loud when none is present: a session with no
   * id silently renders "Signed in as {undefined}" downstream (audit M4),
   * which is worse than an explicit error at sign-in.
   */
  private resolveUserId(data: SignInResponse): string {
    const userId =
      (typeof data.user?.id === 'string' && data.user.id !== '' ? data.user.id : undefined) ??
      (typeof data.claims?.sub === 'string' && data.claims.sub !== '' ? data.claims.sub : undefined) ??
      (typeof data.user_id === 'string' && data.user_id !== '' ? data.user_id : undefined);
    if (userId === undefined) {
      throw new Error('Hub sign-in response carried no user identity');
    }
    return userId;
  }

  /**
   * The friendly half of the identity (MW-025, review mobile__casualgamer #4):
   * `createAuthResponse` ships the full current-user row minus the password
   * hash, so `username`/`email` are on this wire — read them at the boundary
   * (username first) so Settings can stop printing the 36-char account UUID.
   * OPTIONAL by design: a hub row carrying neither yields `undefined`, and
   * the UI falls back to a plain label. `claims.sub` is deliberately NOT a
   * candidate — it is the same UUID as `user.id`, not a friendly name.
   */
  private resolveDisplayName(data: SignInResponse): string | undefined {
    return firstUsableString(data.user?.username, data.user?.email);
  }

  /**
   * Parse a hub auth envelope (`loginJson`/`refreshJson` →
   * `createAuthResponse`: `{access_token, refresh_token, token_type,
   * expires_in, user, claims}`) into the session the store persists.
   * MW-022 (review mobile__exploiter #6): every leg used to destructure
   * unchecked — a malformed 200 stored `accessToken: undefined` and the
   * device spent its life sending `Bearer undefined`. Same boundary law as
   * {@link resolveUserId}, extended to the tokens and the TTL.
   */
  private parseSession(data: SignInResponse, context: string): HubSession {
    const accessToken = requireWireString(data?.access_token, 'access_token', context);
    const refreshToken = requireWireString(data?.refresh_token, 'refresh_token', context);
    const expiresInSeconds = requireFiniteNumber(data?.expires_in, 'expires_in', context);

    // S-mdata-006 (finding mobile-data-032): the old `Date.now()/1000 +
    // expires_in` made local trust a pure function of the DEVICE clock — a
    // forward jump expired a live session early (forced re-auth; the boot
    // revive arm re-ran the cleartext gate), a backward jump rode a dead
    // bearer until the 401 heal caught it. The session now carries its own
    // anchor pair ({@link HubSession.issuedAt} + {@link HubSession.monoIssuedMs})
    // and every verdict runs through {@link hubSessionIsExpired}, which
    // measures elapsed time on the monotonic clock. The pair prefers the
    // hub's SERVER-issued window (`claims.iat`/`claims.exp`, minted by the
    // shared `JwtClaims::toPayload()`): one clock's two numbers, so their
    // difference — the TTL this client actually enforces — is immune to
    // client/server clock skew. The arm is all-or-nothing on purpose: a lone
    // `exp` or lone `iat` would put the deadline and its start on DIFFERENT
    // clocks, and that mixed difference is exactly the skew hazard the cure
    // exists to remove, so a half-window is refused and both fields anchor to
    // the local wall clock instead (the pre-cure one-shot read, with the
    // elapsed-monotonic law still applying afterwards).
    const wallNowSeconds = Math.floor(Date.now() / 1000);
    const serverIssuedAt = wireTimestamp(data?.claims?.iat);
    const serverExpiresAt = wireTimestamp(data?.claims?.exp);
    const serverWindow =
      serverIssuedAt !== undefined &&
      serverExpiresAt !== undefined &&
      serverExpiresAt > serverIssuedAt
        ? { issuedAt: serverIssuedAt, expiresAt: serverExpiresAt }
        : null;

    return {
      accessToken,
      refreshToken,
      expiresAt: serverWindow?.expiresAt ?? wallNowSeconds + expiresInSeconds,
      issuedAt: serverWindow?.issuedAt ?? wallNowSeconds,
      monoIssuedMs: monotonicNowMs(),
      userId: this.resolveUserId(data),
      displayName: this.resolveDisplayName(data),
    };
  }

  /**
   * Sign in to the hub with username/password.
   * Returns a HubSession with access/refresh tokens.
   */
  async signIn(
    hubUrl: string,
    username: string,
    password: string
  ): Promise<HubSession> {
    const normalizedUrl = this.normalizeHubUrl(hubUrl);

    // MOB-31 gate body extracted to confirmCleartextCredentialTarget (shared
    // with the direct lane per S-data-25); behavior and error text unchanged.
    await confirmCleartextCredentialTarget(normalizedUrl, 'Sign-in', 'hub');

    const response = await this.client.post<SignInResponse>(
      `${normalizedUrl}/api/v1/auth/login`,
      {
        username,
        password,
      }
    );

    return this.parseSession(response.data, 'Hub sign-in response');
  }

  /**
   * Refresh the hub JWT using the refresh token.
   */
  async refresh(hubUrl: string, refreshToken: string): Promise<HubSession> {
    const normalizedUrl = this.normalizeHubUrl(hubUrl);

    // S-mdata-001 (finding mobile-data-001): this leg POSTs the hub refresh
    // token — a credential — and used to dial an explicit http:// hubUrl with
    // zero prompt, the exact class the direct lane closed at
    // src/api/client.ts's 'Token refresh' gate (S-data-25). Run the SAME
    // shared MOB-31 gate before the dispatch: a declined prompt (or no
    // confirmer installed) throws with ZERO POSTs, and both hubStore callers
    // — the cold-boot revive arm and the expired-envelope heal — already route
    // a shapeless local throw through hubRefreshProvesDeath's fail-closed arm,
    // so a refusal is prompt-or-die: the pair is disposed, never shipped
    // cleartext. https:// returns from the gate untouched.
    await confirmCleartextCredentialTarget(normalizedUrl, 'Token refresh', 'hub');

    const response = await this.client.post<SignInResponse>(
      `${normalizedUrl}/api/v1/auth/refresh`,
      {
        refresh_token: refreshToken,
      }
    );

    return this.parseSession(response.data, 'Hub refresh response');
  }

  /**
   * Get the list of servers claimed by the user.
   *
   * The roster is HUB-PROVIDED data, so it is parsed here and nowhere
   * downstream: a body without a `servers` array, or a row whose identity
   * fields violate the DTO contract, fails loud at this boundary (MW-022)
   * instead of shipping `undefined` into the store, the vault, or a
   * `.map is not a function` TypeError.
   */
  async listServers(hubUrl: string, session: HubSession): Promise<HubServer[]> {
    const normalizedUrl = this.normalizeHubUrl(hubUrl);

    const response = await this.client.get<{ servers?: unknown }>(
      `${normalizedUrl}/api/v1/me/servers`,
      {
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
        },
      }
    );

    const servers = response.data?.servers;
    if (!Array.isArray(servers)) {
      throw new Error('Hub server-list response carried no `servers` array');
    }

    return servers.map(parseHubServer);
  }

  // ── S-mobile-once-10 (phlix-mobile-once-008): hub member surfaces ────────
  //
  // The rails below speak the HUB's own /api/v1 surface with the hub session
  // bearer — the same law as {@link listServers}: the shares roster
  // (`/api/v1/me/shares`, phlix-hub Application.php LibraryShare group), the
  // invite redeem leg (`/api/v1/me/invite-links/{token}/redeem`) and the
  // media-request queue (`/api/v1/admin/requests`, whose approve/deny arms
  // are admin-gated hub-side). They are deliberately NOT media-server
  // routes: src/api/test/routeManifest.gate.test.ts excludes this file as
  // hub-addressed. Honest scope note (review S-monce-010 r1, info): that
  // gate's triple-check scans this file with WRAPPER_RE/ABS_RE only, and
  // neither regex matches the shape used here (`this.client.<verb>(`${base
  // + path}/…`)`), so the gate is SILENT on these literals, not protective
  // of them. Their hub-only status was verified against phlix-hub
  // src/Application.php by hand; the vendored server manifest carries zero
  // shares/invite/requests tuples as of this commit.
  //
  // Boundary law (MW-022, the parseHubServer shape): identity fields fail
  // loud, label fields degrade PER ROW — one cosmetic anomaly must never
  // sink the member's whole list.

  /**
   * `GET /api/v1/me/shares` → the `incoming` arm: libraries other hub
   * members have granted to this account. Mirrors the hub's
   * SharedLibraryDto::toPayload() (snake_case wire, camelCase here).
   */
  async listSharedWithMe(hubUrl: string, session: HubSession): Promise<HubSharedLibrary[]> {
    const normalizedUrl = this.normalizeHubUrl(hubUrl);

    const response = await this.client.get<{ incoming?: unknown }>(
      `${normalizedUrl}/api/v1/me/shares`,
      {
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
        },
      }
    );

    const incoming = response.data?.incoming;
    if (!Array.isArray(incoming)) {
      throw new Error('Hub shares response carried no `incoming` array');
    }

    return incoming.map(parseSharedLibrary);
  }

  /**
   * `POST /api/v1/me/invite-links/{token}/redeem` — accept an invite minted
   * elsewhere (the windows client's `phlix://accept-invite/{token}` link
   * lands here). THE TOKEN IS A ONE-TIME SECRET: it rides the path (encoded
   * exactly like the relay-token mint encodes its server id) and is never
   * logged, stored, or re-minted by this client. A successful redeem answers
   * 201 with the created LibraryShare row; every refusal (expired,
   * exhausted, already-shared, quota) rides the hub's `{error, code}`
   * member-error frame and surfaces through `apiErrorMessage` upstream.
   */
  async redeemInviteLink(
    hubUrl: string,
    session: HubSession,
    token: string
  ): Promise<HubRedeemedShare> {
    const normalizedUrl = this.normalizeHubUrl(hubUrl);

    const response = await this.client.post<unknown>(
      `${normalizedUrl}/api/v1/me/invite-links/${encodeURIComponent(token)}/redeem`,
      {},
      {
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
        },
      }
    );

    return parseRedeemedShare(response.data);
  }

  /**
   * `GET /api/v1/admin/requests?status=pending` — the hub's media-request
   * queue. The approve/deny legs this screen exists to offer are
   * admin-surface-only hub-side (RequestController), so the LIST is the
   * matching admin arm; a member who is not a hub admin receives the hub's
   * honest 403 frame (the client never invents a local permission claim —
   * the hub session envelope carries no is_admin field to check).
   */
  async listPendingRequests(hubUrl: string, session: HubSession): Promise<HubMediaRequest[]> {
    const normalizedUrl = this.normalizeHubUrl(hubUrl);

    const response = await this.client.get<{ requests?: unknown }>(
      `${normalizedUrl}/api/v1/admin/requests?status=pending`,
      {
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
        },
      }
    );

    const requests = response.data?.requests;
    if (!Array.isArray(requests)) {
      throw new Error('Hub request-queue response carried no `requests` array');
    }

    return requests.map(parseMediaRequest);
  }

  /** `POST /api/v1/admin/requests/{id}/approve` — approve one request. */
  async approveRequest(hubUrl: string, session: HubSession, requestId: string): Promise<void> {
    const normalizedUrl = this.normalizeHubUrl(hubUrl);

    await this.client.post(
      `${normalizedUrl}/api/v1/admin/requests/${encodeURIComponent(requestId)}/approve`,
      {},
      {
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
        },
      }
    );
  }

  /**
   * `POST /api/v1/admin/requests/{id}/deny` — deny one request. The hub
   * reads `reason` from the body and defaults it to `''` (an optional
   * sentence, never a required field), so an omitted argument sends ''.
   */
  async denyRequest(
    hubUrl: string,
    session: HubSession,
    requestId: string,
    reason = ''
  ): Promise<void> {
    const normalizedUrl = this.normalizeHubUrl(hubUrl);

    await this.client.post(
      `${normalizedUrl}/api/v1/admin/requests/${encodeURIComponent(requestId)}/deny`,
      { reason },
      {
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
        },
      }
    );
  }

  /**
   * Sign out: best-effort HUB-SIDE revocation (review M-MOBILE-53d — this was
   * a literal no-op, so the spec's "invalidates the refresh token" promise was
   * theater; only local state was ever cleared). The hub's
   * `POST /api/v1/auth/logout` answers 204 and cuts the presented refresh
   * token's jti lineage; an access token is not required to call it.
   *
   * Every failure is swallowed on purpose: an offline device or an old hub
   * must never strand the caller signed-in locally — the vault wipe in
   * {@link hubStore.signOutOfHub} always proceeds.
   */
  async signOut(hubUrl: string, session: HubSession): Promise<void> {
    const normalizedUrl = this.normalizeHubUrl(hubUrl);
    try {
      // S-mdata-001 (finding mobile-data-001): the revoke leg carries the
      // refresh token in its body and the access JWT as bearer — a
      // credential-bearing POST like refresh(). Gate it with the same law.
      // INSIDE the try on purpose: a declined prompt throws before the
      // dispatch (zero POSTs — the point of the gate) and is swallowed like
      // every other revoke-leg failure, so the caller's vault wipe still
      // proceeds; only the wire leg is skipped.
      await confirmCleartextCredentialTarget(normalizedUrl, 'Sign-out', 'hub');
      await this.client.post(
        `${normalizedUrl}/api/v1/auth/logout`,
        { refresh_token: session.refreshToken },
        { headers: { Authorization: `Bearer ${session.accessToken}` } }
      );
    } catch {
      // Best-effort by design — see docblock.
    }
  }

  /**
   * Normalize hub URL - strip trailing slashes, ensure https.
   *
   * Review mobile__exploiter M6: scheme-less input defaults to https, but an
   * EXPLICIT `http://hub…` passed the gate and carried username/password
   * sign-in, refresh, /me/servers and relay-token mints in cleartext with
   * zero UI signal — the M-MOBILE-51 banner only listened to three lanes.
   * This resolver is the FOURTH seam ('hubApi'): every hub HTTP leg in the
   * repo passes through it, so it reports the resolved URL to the shared
   * cleartext ledger and the banner now fires for a WAN hub on http too.
   * (Posture unchanged — LAN http stays accepted-but-VISIBLE.)
   *
   * S-mdata-005 (findings mobile-data-018 + mobile-data-046): the belt moved
   * to the module-level export (shared with the store boundary) and the
   * prefix compare became case-insensitive — pre-cure `HTTP://host` fell
   * through both `startsWith` checks and came back as the garbage
   * `https://HTTP://host`, whose upper-case scheme also hid it from the
   * ledger's lowercase `isCleartextUrl` match.
   */
  private normalizeHubUrl(hubUrl: string): string {
    const url = normalizeHubUrl(hubUrl);
    useConnectionSecurityStore.getState().mark('hubApi', url);
    return url;
  }
}

export const hubAuthService = new HubAuthService();
export default hubAuthService;
