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
import { wireMsToSeconds } from '../syncplay/wireUnits';
import { hashGroupPassword } from '../syncplay/sha256';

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
  playbackState: 'playing' | 'paused' | 'stopped';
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
  const state =
    raw.playback_state === 'playing' || raw.playback_state === 'paused'
      ? raw.playback_state
      : 'stopped';
  return {
    playbackState: state,
    // S441 — the wire carries MILLISECONDS; decoded ONCE here, so every
    // consumer of this DTO sees the app-internal unit (SECONDS).
    position: wireMsToSeconds(raw.playback_position) ?? 0,
    serverTime: raw.last_activity_at ?? Math.floor(Date.now() / 1000),
  };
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
   */
  sendLegacyPlaintextPassword = true;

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
   */
  async createRoom(params: CreateRoomParams): Promise<CreateRoomResponse> {
    const response = await apiClient.post<SyncPlayGroupResponse>('/syncplay/groups', {
      name: params.name,
      is_public: params.isPublic,
      ...this.gateArms(params.password),
    });
    const group = response.group ?? {};
    const roomId = group.group_id ?? group.id ?? '';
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
