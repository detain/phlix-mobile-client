/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/SyncPlayManager.ts
import apiClient, { getApiBaseUrl } from './client';
import { secureStorage } from '../services/SecureStorage';
import { buildDirectSyncPlayWsUrl } from '../syncplay/wsEndpoint';
import { wireMsToSeconds, wirePlaybackState } from '../syncplay/wireUnits';
import { hashGroupPassword } from '../syncplay/sha256';
import type { PlaybackState } from '@phlix/syncplay';

/**
 * SyncPlay Room DTOs matching phlix-server API contract.
 *
 * ⚠ S280 wire correction: the mobile client used to call `/syncplay/rooms`
 * (and a `DELETE …/leave`) — routes phlix-server NEVER registered. The whole
 * HTTP surface is five `/syncplay/groups` rails (verified against
 * `SyncPlayController` + the vendored `server-route-manifest.json`; the same
 * drift S264/S276/S279 caught in the other clients). The responses are the
 * server's snake_case group snapshots — there is no `session` envelope and no
 * camelCase anywhere on this surface — so {@link RawSyncPlayGroup} models the
 * wire honestly and the mappers below adapt it to the modal's existing view
 * models. Estate-wide normalisation of these shapes into @phlix/contracts is
 * an open design question (S279); this mobile-local mapper is deliberately
 * minimal and MUST NOT be cloned a third time.
 */
export interface SyncPlayRoom {
  id: string;
  name: string;
  isPublic: boolean;
  hasPassword: boolean;
  memberCount: number;
  createdAt: string;
  hostId: string;
  hostName: string;
}

export interface CreateRoomParams {
  name: string;
  isPublic: boolean;
  password?: string;
}

export interface CreateRoomResponse {
  roomId: string;
  /**
   * The GROUP id doubles as the joiner's WS sessionId input: the server has no
   * separate session entity (the group IS the session, s280ui/S285) and the
   * WS layer treats the member id as a synthetic per-client value.
   */
  sessionId: string;
  serverUrl: string;
}

export interface JoinRoomResponse {
  sessionId: string;
  members: SyncPlayMember[];
  currentState: SyncPlayPlaybackState;
}

export interface SyncPlayMember {
  id: string;
  name: string;
  isHost: boolean;
  joinedAt: string;
}

export interface SyncPlayPlaybackState {
  /**
   * S-mdata-032 (finding mobile-data-036): this used to be a 3-member local
   * twin that silently erased the library's `buffering` state to `stopped`
   * for every REST-joining member. It is now the canonical SPEC §4 union
   * from @phlix/syncplay — `playing | paused | buffering | stopped` — the
   * same set the WS lane pinned after MW-011 (`PLAYBACK_STATES` in
   * `syncplay/wireUnits.ts`), so both decode legs share one truth.
   */
  playbackState: PlaybackState;
  /** Playhead in SECONDS — the app-internal unit (S441: wire ms decoded once at the mapper). */
  position: number;
  serverTime: number;
}

/**
 * One group as the server actually puts it on the wire — `GroupState` /
 * `SyncPlaySnapshotService` output, snake_case, `members` a dictionary keyed
 * by member id on full states (absent on listing rows). Mirrors the shape
 * s280ui pinned in `phlix-ui/src/api/syncplay.ts`.
 */
interface RawSyncPlayGroup {
  group_id?: string;
  group_name?: string;
  /** Listing rows use the short spelling. */
  id?: string;
  name?: string;
  member_count?: number;
  members?: Record<string, RawSyncPlayMember> | RawSyncPlayMember[];
  host_id?: string | null;
  host_name?: string;
  has_password?: boolean;
  playback_state?: string;
  playback_position?: number;
  last_activity_at?: number;
  created_at?: number;
}

interface RawSyncPlayMember {
  id?: string;
  name?: string;
  is_host?: boolean;
  joined_at?: number;
}

/** `{ success, group }` — the create/join envelope (SyncPlayController). */
interface SyncPlayGroupResponse {
  success?: boolean;
  group?: RawSyncPlayGroup;
}

/** `{ groups: [...] }` — the list envelope. */
interface SyncPlayGroupListResponse {
  groups?: RawSyncPlayGroup[];
}

/**
 * Date's epoch span is ±8.64e15 MILLISECONDS (±100,000,000 days); in the
 * seconds the wire carries, the ceiling is 8.64e12. MW-026 (review
 * mobile__exploiter #7): `Number.isFinite` alone let a hostile/stale epoch
 * like 1e20 through — the Date built, but `toISOString()` threw RangeError
 * and sank the whole mapped result. Mechanism re-told per the w07L2
 * wire-truth pass: the PRODUCTION conviction lane is `members[].joined_at`
 * on the create/join envelope (the server emits it from `time()`); list
 * rows carry no `created_at` at all, so the epoch arm below in `mapRoom`
 * is belt — an unknown key must degrade, never throw. Values outside the
 * buildable span now degrade to `''` exactly like the non-finite lane.
 */
const MAX_EPOCH_SECONDS = 8.64e12;

function isoFromUnixSeconds(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '';
  if (Math.abs(value) > MAX_EPOCH_SECONDS) return '';
  return new Date(value * 1000).toISOString();
}

function rawMembers(raw: RawSyncPlayGroup): RawSyncPlayMember[] {
  const members = raw.members;
  if (!members) return [];
  if (Array.isArray(members)) return members;
  return Object.entries(members).map(([key, value]) => ({ id: key, ...value }));
}

function mapRoom(raw: RawSyncPlayGroup): SyncPlayRoom {
  const id = raw.group_id ?? raw.id ?? '';
  return {
    id,
    name: raw.group_name ?? raw.name ?? '',
    // `has_password` is the only public/private signal the server emits.
    isPublic: raw.has_password !== true,
    hasPassword: raw.has_password === true,
    memberCount: raw.member_count ?? rawMembers(raw).length,
    createdAt: isoFromUnixSeconds(raw.created_at),
    hostId: raw.host_id ?? '',
    hostName: raw.host_name ?? raw.host_id ?? 'Unknown',
  };
}

function mapMembers(raw: RawSyncPlayGroup): SyncPlayMember[] {
  return rawMembers(raw).map((m) => ({
    id: m.id ?? '',
    name: m.name ?? 'Unknown',
    isHost: m.is_host === true,
    joinedAt: isoFromUnixSeconds(m.joined_at),
  }));
}

function mapPlaybackState(raw: RawSyncPlayGroup): SyncPlayPlaybackState {
  return {
    // S-mdata-032: the boundary parser IS the service lane's MW-011 whitelist
    // — `buffering` survives the REST decode, and a rogue value still falls
    // back to 'stopped' (review M-MOBILE-26/54 law, one implementation).
    playbackState: wirePlaybackState(raw.playback_state),
    // S441 — the wire carries MILLISECONDS; decoded ONCE here, so every
    // consumer of this DTO sees the app-internal unit (SECONDS).
    // S-mdata-032: floored at the decode like every service-side leg
    // (M-MOBILE-27) — a negative wire position never reaches a player.
    position: Math.max(0, wireMsToSeconds(raw.playback_position) ?? 0),
    serverTime: raw.last_activity_at ?? Math.floor(Date.now() / 1000),
  };
}

/**
 * LEGACY_PLAINTEXT_PASSWORD_EXIT — the dated, greppable exit path for the
 * plaintext group-password arm (audit mobile-data-040). The compat flag
 * below already NARRATED an exit criterion; nothing measured it, so the debt
 * could only grow quieter. This constant is the measurement, with a review
 * date welded to it. Census token: `LEGACY_PLAINTEXT_PASSWORD_EXIT`.
 *
 * MEASURABLE EXIT CRITERION — `criterionMet` flips to true exactly when this
 * holds, and the plaintext arm then leaves the wire for good: the MINIMUM
 * DEPLOYED phlix-server parses SPEC §4 `password_hash` on the REST rails
 * `POST /api/v1/syncplay/groups` and `POST /api/v1/syncplay/groups/{id}/join`,
 * i.e. `SyncPlayController::createGroup`/`joinGroup` stop reading
 * `$body['password']` exclusively.
 *
 * MEASURED UNMET at pinning time (2026-12-24, phlix-server `7f1be665`): both
 * REST rails still do `is_string($body['password'] ?? null)` and the string
 * `password_hash` appears ZERO times in that controller — a hash-only body
 * today creates a PASSWORDLESS group and refuses every gated join. Cheapest
 * re-probe: send a hash-only create/join against the OLDEST server still in
 * the fleet; a gated join that succeeds proves the criterion, a refusal
 * proves it still holds.
 *
 * SERVER PRECEDENT: phlix-server `9d8664a2` (2026-09-29, "close HIGH-1 gate
 * split-brain") is the model for the leg that is still missing — it taught
 * the WS lane to prefer `password_hash` (64-hex validated, lower-cased,
 * compared VERBATIM via `GroupState::verifyPasswordHash`) while its own
 * commit message records "REST rail unchanged".
 *
 * FOLLOW-UP (needs server-side cooperation; out of this step's scope):
 * replace this manual flip with a negotiated capability signal riding the
 * create/join envelope. No such field exists today — the envelope is
 * `{success, group}` and `has_password` is the only gate-related key the
 * group row carries — so the flag cannot derive from a handshake yet.
 */
export const LEGACY_PLAINTEXT_PASSWORD_EXIT = {
  /** Date this pin was written and the criterion last measured. */
  opened: '2026-12-24',
  /** Re-measure the criterion by this date even if nothing looks like it changed. */
  reviewBy: '2027-06-30',
  /** The exit criterion above: false = the plaintext arm still has to ship. */
  criterionMet: false,
} as const;

/**
 * S-mdata-016 (finding mobile-data-045): typed client-side refusal for a
 * 2xx create whose envelope carries no usable group id. Same refusal shape
 * as AuthManager's QuickConnectCodeError/AuthEnvelopeError — the caller (and
 * the log) names the law that fired instead of guessing from prose. The old
 * body returned `roomId: ''` on this envelope and the modal had to re-detect
 * it downstream; refusing HERE means no caller can ever proceed to join a
 * nameless group.
 */
export class SyncPlayCreateError extends Error {
  readonly refusalCode: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'SyncPlayCreateError';
    this.refusalCode = code;
  }
}

class SyncPlayManager {
  /**
   * S-data-19 — REST legacy-plaintext compat flag (SPEC §4 wire debt).
   *
   * phlix-syncplay SPEC §4/§8.2 defines `password_hash` (unsalted SHA-256
   * hex, canonical lowercase) as the group-gate credential; the WS lane has
   * always spoken it (see `syncplay/SyncPlayService.ts`). The server's REST
   * create/join controllers still read ONLY the legacy plaintext `password`
   * (phlix-server `SyncPlayController::createGroup`/`joinGroup` — the body
   * never reaches `SyncPlayManager`'s `passwordHash` parameter), so a
   * hash-only REST body today would create a PASSWORDLESS group and refuse
   * every gated join. With this flag true (the default) the body carries the
   * spec digest `password_hash` AND the plaintext arm, so the client is
   * correct against a spec-complete server and functional against the
   * current one. Flip it false only once the server-side REST leg lands and
   * the minimum deployed server version parses `password_hash` on these
   * routes — with the flag false, no plaintext password ever leaves the
   * device. The plaintext arm is NEVER sent without the hash.
   *
   * mobile-data-040 (S-mdata-033): the default is no longer a bare literal —
   * it DERIVES from {@link LEGACY_PLAINTEXT_PASSWORD_EXIT}, the dated
   * tracking constant whose docblock carries the measurable exit criterion
   * (minimum deployed server parsing `password_hash` on the REST rails —
   * server precedent `9d8664a2` cited there) and the review date. Retiring
   * the arm for good means flipping that constant's `criterionMet` once the
   * criterion measures TRUE, not silently editing this line.
   */
  sendLegacyPlaintextPassword = !LEGACY_PLAINTEXT_PASSWORD_EXIT.criterionMet;

  /**
   * Normalize the group gate for the wire. SPEC §4 gate semantics: absent or
   * empty means "no gate" — mirrors the WS lane's
   * `password !== undefined && password !== ''` guard (`SyncPlayService`),
   * and keeps `hashGroupPassword`'s fail-loud empty-string throw off the
   * happy path.
   */
  private gateOrNull(password: string | undefined): string | null {
    return password === undefined || password === '' ? null : password;
  }

  /**
   * Build the gate arms for one create/join body: always the SPEC §4
   * `password_hash` digest, plus the legacy plaintext `password` only while
   * {@link sendLegacyPlaintextPassword} is on. `null` gate → no arms.
   *
   * Census token for the plaintext leg: LEGACY_PLAINTEXT_PASSWORD_EXIT —
   * {@link LEGACY_PLAINTEXT_PASSWORD_EXIT} is its dated exit path.
   */
  private gateArms(password: string | undefined): Record<string, string> {
    const gate = this.gateOrNull(password);
    if (gate === null) return {};
    return {
      password_hash: hashGroupPassword(gate),
      ...(this.sendLegacyPlaintextPassword && { password: gate }),
    };
  }

  /**
   * List all SyncPlay groups.
   * GET /api/v1/syncplay/groups → { groups: [...] }
   */
  async getPublicRooms(): Promise<SyncPlayRoom[]> {
    const response = await apiClient.get<SyncPlayGroupListResponse>('/syncplay/groups');
    return (response.groups ?? []).map(mapRoom);
  }

  /**
   * Create a new SyncPlay group.
   * POST /api/v1/syncplay/groups → { success, group }
   *
   * `is_public` is forwarded, but the server's `createGroup()` reads only
   * `name`, `password`, `memberId` and `memberName` — `has_password` is the
   * public/private signal it keeps (same note s280ui carries).
   *
   * S-data-19: the group gate goes out as SPEC §4 `password_hash` (unsalted
   * SHA-256 hex) — parity with the WS `syncplay_group_create` frame — plus
   * the legacy plaintext `password` only behind
   * {@link sendLegacyPlaintextPassword} (the current REST controller reads
   * only that arm; see the flag's docblock).
   *
   * S-mdata-016 (finding mobile-data-045): a 2xx create whose envelope
   * carries no group id is a contract violation, not a room. The old body
   * returned `roomId: ''` and every caller had to re-detect it (the modal's
   * MW-026 gate) before it could dial a nameless group; now createRoom
   * fail-louds with the typed {@link SyncPlayCreateError} and the empty
   * string never leaves this method.
   */
  async createRoom(params: CreateRoomParams): Promise<CreateRoomResponse> {
    const response = await apiClient.post<SyncPlayGroupResponse>('/syncplay/groups', {
      name: params.name,
      is_public: params.isPublic,
      ...this.gateArms(params.password),
    });
    const group = response.group ?? {};
    const roomId = group.group_id ?? group.id;
    if (typeof roomId !== 'string' || roomId === '') {
      throw new SyncPlayCreateError(
        'missing_group_id',
        "We couldn't open your watch group. Please try again."
      );
    }
    return { roomId, sessionId: roomId, serverUrl: '' };
  }

  /**
   * Join an existing SyncPlay group.
   * POST /api/v1/syncplay/groups/{id}/join → { success, group }
   *
   * S-data-19: the gate rides as SPEC §4 `password_hash` (parity with the WS
   * `syncplay_group_join` frame) plus the legacy plaintext arm only behind
   * {@link sendLegacyPlaintextPassword}. An empty-string password is treated
   * as "no gate" (the modal passes `password || undefined`, and the server
   * gate for an empty string is meaningless) — matching the WS lane's guard,
   * which omits the field entirely.
   */
  async joinRoom(roomId: string, password?: string): Promise<JoinRoomResponse> {
    const response = await apiClient.post<SyncPlayGroupResponse>(
      `/syncplay/groups/${encodeURIComponent(roomId)}/join`,
      this.gateArms(password)
    );
    const group = response.group ?? {};
    const sessionId = group.group_id ?? group.id ?? roomId;
    return {
      sessionId,
      members: mapMembers(group),
      currentState: mapPlaybackState(group),
    };
  }

  /**
   * Get the WebSocket LOCATION for real-time SyncPlay connections.
   * WS ws(s)://{serverHost}:8097/api/v1/syncplay/ws — credential-free by law.
   *
   * ⚠ Transport law (audit H1, carrier flip phlix-server 424c14d0): the
   * SyncPlay upgrade is served by the dedicated `:8097` socket listener, NOT
   * the HTTP API port — a URL built on the API base never reaches it, and the
   * handshake is rejected pre-101 without a JWT (WebSocketServer.php +
   * SyncPlayAuthMiddleware). The JWT travels in the
   * `Sec-WebSocket-Protocol: bearer, <jwt>` subprotocol (TARGET carrier; the
   * legacy `?token=` query lane is retiring and this client no longer emits
   * it — estate policy WEBSOCKET_URL_QUERY_REFUSED). This accessor therefore
   * returns only the location; a usable dial needs the second constructor
   * value — get it via `syncplay/wsEndpoint.resolveSyncPlayWsEndpoint` (which
   * returns `{url, protocols}`) and `new WebSocket(url, protocols)`.
   * The single location builder is `syncplay/wsEndpoint.buildDirectSyncPlayWsUrl`,
   * so host + port + path law lives in exactly one place.
   *
   * ⚠ Transport note (S280): the WebSocket upgrade is served by the SyncPlay
   * socket server, NOT the HTTP router whose routes `server-route-manifest.json`
   * pins — this URL is deliberately outside the route gate, alongside the
   * `SyncPlayService` endpoint and hub-relay `:8804` shapes.
   */
  async getWebSocketUrl(_roomId: string): Promise<string> {
    const token = await secureStorage.getAccessToken();
    if (!token) {
      return ''; // no credential → no usable lane, whatever the location is
    }
    // buildDirectSyncPlayWsUrl keeps only the HOST of this base — the SyncPlay
    // listener answers on its own port, never the API root's.
    return buildDirectSyncPlayWsUrl(getApiBaseUrl());
  }
}

export const syncPlayManager = new SyncPlayManager();
export default syncPlayManager;
