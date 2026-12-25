/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/syncplay/hubRelay.ts
/**
 * Hub relay pending-command consumer (S298, mobile half).
 *
 * The ONLY Phlix surface that can receive "Alexa, play X" is the hub's SyncPlay
 * relay WebSocket (`ws://<hub>:8804/syncplay/{server_id}`). Before S298 no
 * client connected there at all: every live socket pointed at the server's
 * `:8097`, spoke a different (`syncplay_`-prefixed) vocabulary, and carried its
 * token in the query string — which the relay refuses by design (S237). The hub
 * half (S93) therefore measured a delivered count of 0 and the Alexa skill spoke
 * its honest "no open app" answer.
 *
 * This module is the mobile consumer. It connects to the REAL relay with the
 * REAL handshake:
 *
 * - **URL** — `ws(s)://<hub-host>:8804/syncplay/<server_id>` (the path the
 *   relay's `onWebSocketConnect()` parses the server id from via
 *   `parseServerId`).
 * - **Token carrier** — the `Sec-WebSocket-Protocol: bearer, <token>`
 *   subprotocol. React Native's WebSocket supports BOTH the protocols array and
 *   custom headers; the subprotocol is chosen because it is the exact carrier
 *   the S298 ui consumer proved against the real hub (S355 echoes the token,
 *   so strict clients complete the handshake) and RN presents it natively.
 *   Query-string tokens are refused by design (S237) — this module never puts
 *   one there.
 * - **Vocabulary** — the relay's own JSON frames (`group_join`, `playback_*`,
 *   `room_state`, `pending_command`, …). ONLY `pending_command` /
 *   `play_media` is consumed here (S93's frame, dispatched by the hub's
 *   `PendingCommandDispatcher`); everything else is ignored. The frame is
 *   parsed at this boundary (parse-don't-validate): a typed command comes out,
 *   garbage yields `null` and is dropped.
 * - **Lifecycle** — the socket opens WHENEVER the app has hub auth, not inside
 *   a SyncPlay room join. The hub's `deliverToUser()` deliberately matches on
 *   (user, server) at connect time and does NOT require room membership — the
 *   primary case is a user with no room. Reconnects re-read the token every
 *   attempt because relay tokens expire (1h default); the ladder is capped and
 *   self-terminating.
 * - **Liveness (MW-122, review mobile__crossfe #3)** — the SyncPlay lane's two
 *   half-cures are mirrored here: an OS-background close (keep the intent,
 *   tear down socket AND armed ladder) with foreground re-dial, and a
 *   ping/pong watchdog so a zombie socket (peer silently dead, readyState
 *   still OPEN) is declared dead and re-dialed instead of letting the hub
 *   count this phone as an open app and burn every `pending_command` into a
 *   dead TCP lane. The probe is the canonical `syncplay_time_ping`, which the
 *   hub answers with `syncplay_time_pong` with NO room guard (its
 *   `handleCanonicalTimePing`); sending it latches this connection's inbound
 *   dialect to canonical, which the hub header states costs the
 *   dialect-agnostic `pending_command` deliveries nothing.
 *
 * The module holds its connection in module-level state so the app boots it
 * once via `startHubRelayConsumer()` (see `HubRelayConsumer.ts`) and the store
 * reacts to delivered commands.
 */

/** The hub relay's SyncPlay WebSocket port (SyncPlayRelayWorker::DEFAULT_PORT). */
export const HUB_SYNC_PLAY_PORT = 8804;

/**
 * The hub relay port: `PHLIX_HUB_RELAY_PORT` (build time, react-native-config)
 * when it parses as a valid TCP port, otherwise `HUB_SYNC_PLAY_PORT` (8804).
 * Mirrors `syncPlayWsPort()` — a malformed value falls back to the default.
 */
export function hubRelayPort(): number {
  const raw = (Config as { PHLIX_HUB_RELAY_PORT?: string | number } | undefined)
    ?.PHLIX_HUB_RELAY_PORT;
  const port = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number.parseInt(raw, 10) : NaN;
  if (Number.isInteger(port) && port > 0 && port <= 65535) {
    return port;
  }
  return HUB_SYNC_PLAY_PORT;
}

/** Connection states surfaced via `onStatusChange`. */
export type HubRelayStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

/**
 * One delivered `pending_command` / `play_media` frame (S93's shape, emitted by
 * the hub's `PendingCommandDispatcher`). All fields are already coerced and
 * validated at the parse boundary; `issuedAt` is Unix seconds.
 */
export interface PendingPlayMediaCommand {
  type: 'pending_command';
  command: 'play_media';
  /** Hub server id the media id belongs to (the socket is bound to it). */
  serverId: string;
  /** Media item id to start playing. */
  mediaId: string;
  /** Human-readable title ("Alexa, play X" → X). */
  title: string;
  /** Unix seconds — when the hub dispatched the frame. */
  issuedAt: number;
  /** Frame origin, e.g. `alexa`. */
  source: string;
}

export interface HubRelayConfig {
  /** Server the hub relay socket is bound to (the `/syncplay/{server_id}` path
   *  AND the token's server scope). The media ids in delivered commands belong
   *  to this server. */
  serverId: string;
  /**
   * Returns the hub relay token to present on this (re)connect attempt.
   *
   * Re-read on EVERY attempt because relay tokens are short-lived (1h default);
   * a stale module-level token would fail validation the moment it expires.
   * May be async (the mobile token provider mints over HTTP). Returning `null`
   * (or throwing) arms the capped reconnect ladder — each rung re-reads the
   * provider, so a transient mint failure heals on its own (S-data-14).
   */
  tokenProvider: () => string | null | Promise<string | null>;
  /**
   * Hub base origin, e.g. `https://hub.example.com`. The relay listens on port
   * 8804 regardless of this origin's own port.
   */
  hubBaseUrl: string;
  /**
   * S-mdata-027 (finding mobile-data-015): the hub USER this dial is bound
   * to. The socket authenticates with a bearer minted for exactly one hub
   * account, so the rebind guard compares this alongside serverId and
   * hubBaseUrl — a hub-user swap must never keep a socket authenticated with
   * the previous account's bearer. Mirrors the ratified provider-cache key
   * `hubUrl|activeServerId|hubUserId` (wsEndpoint).
   */
  hubUserId: string;
  /** Called once per delivered `pending_command` / `play_media` frame. */
  onPendingCommand: (command: PendingPlayMediaCommand) => void;
  /** Optional lifecycle visibility (e.g. a "connected to hub" indicator). */
  onStatusChange?: (status: HubRelayStatus) => void;
}

// M-MOBILE-51 (review mobile__secnet m3): the one external binding this
// dependency-free consumer carries — the dial seam reports its cleartext
// verdict to the security store (write-gated; see the store's law header).
// MW-122 adds a SECOND, deliberate binding: the canonical message constants
// from @phlix/syncplay (already a pinned dep of this app and the SSOT of the
// very frame types the liveness watchdog speaks). "Dependency-free" here
// always meant *no parse/runtime machinery* — the type constants are the wire
// contract itself, and re-typing them as string literals would fork the SSOT.
import { useConnectionSecurityStore } from '../stores/useConnectionSecurityStore';
// S-mdata-028 (finding mobile-data-044): the delivery-failure rail. The
// import is one-directional at runtime — syncplayStore's dependency on this
// module is `import type` only (erased), so no cycle forms.
import { useSyncplayStore } from '../store/syncplayStore';
import { MAX_INBOUND_FRAME_BYTES } from './frameLimits';
import { isHttpsBase } from '../utils/serverHost';
import Config from 'react-native-config';
import { SYNCPLAY_MESSAGE_TYPES, PROTOCOL_VERSION } from '@phlix/syncplay';

/** Maximum fast-ladder attempts before the low-frequency park re-arm takes
 * over (mirrors the SyncPlay socket — same shape as the hub Federation lane
 * 229d3d1; review mobile__asphp: a dead-end ladder strands a phone whose
 * one outage happened to burn the budget). */
const MAX_RECONNECT_ATTEMPTS = 5;

/** Base delay in ms for the exponential backoff ladder. */
const RECONNECT_BASE_DELAY_MS = 1000;

/** Ceiling for one ladder step (mirrors SyncPlayService). */
const RECONNECT_MAX_DELAY_MS = 30_000;

/** Park cadence after the fast budget is spent (mirrors SyncPlayService). */
const RECONNECT_PARK_DELAY_MS = 60_000;

/**
 * MW-122: ping cadence of the liveness watchdog — same two numbers as the
 * SyncPlay lane (SYNC_INTERVAL_MS / PONG_TIMEOUT_MS there): probe every 30s,
 * declare dead anything unanswered past 10s (a tick is 30s apart, so the
 * verdict lands on the NEXT tick: worst case ~40s of silence).
 */
export const RELAY_PING_INTERVAL_MS = 30_000;

/** MW-122: pong answer window before the socket is declared a zombie. */
export const RELAY_PONG_TIMEOUT_MS = 10_000;

/**
 * Replay window for a delivered `pending_command`, in seconds
 * (M-MOBILE-55, review mobile__secnet m7 clause b).
 *
 * The live producer stamps `issued_at = time()` at dispatch and pushes to a
 * user's OPEN app (hub `PendingCommandDispatcher` docblock; SPEC.md §2's
 * footnote pins the UNIX-SECONDS scale and names this lane as a consumer) —
 * legitimate delivery is seconds-fresh. A frame older than this ceiling is
 * a replay (or a hopelessly skewed clock) and must never launch
 * navigation/playback. 900s is a deliberately generous ceiling: normal
 * delivery is seconds, so this only ever discards stale/replayed frames,
 * while a phone whose clock is hours wrong degrades to "no relay launch"
 * instead of launching anything. The small future tolerance absorbs honest
 * phone/hub clock drift in the other direction. The socket is authenticated
 * to the user's OWN hub, so this is defense-in-depth against a
 * compromised/misbehaving hub or replayed frames — the server still
 * enforces playback permissions.
 */
export const PENDING_COMMAND_MAX_AGE_SECONDS = 900;

/** Future-skew tolerance for `issued_at`, in seconds (see the age window). */
export const PENDING_COMMAND_MAX_FUTURE_SKEW_SECONDS = 60;

/**
 * S-mdata-028 (finding mobile-data-044): the user-visible rail text set when a
 * delivered `pending_command`'s consumer throws. The catch below keeps the
 * socket alive (the hub-side law: a throwing handler must not kill the message
 * handler), but route-once dedupe means the swallowed command is GONE — so
 * silence would be loss. The casting user learns the command died.
 */
export const PENDING_COMMAND_DELIVERY_ERROR = 'the play command could not be delivered';

/**
 * Coerce one raw relay frame into a typed play-media command.
 *
 * The parse boundary: the hub's `PendingCommandDispatcher` emits
 * `{type:'pending_command', command:'play_media', server_id, media_id, title,
 * issued_at, source}` — this validates that shape, applies the replay
 * window, and coerces numbers at the edge; anything else (unknown frame
 * types, malformed bodies, stale stamps) returns `null` and is dropped.
 * Exported for tests and for consumers that want to parse a frame without
 * opening a socket.
 *
 * `nowSeconds` is an injection seam (default: the phone's clock): tests pin
 * the window deterministically without waiting on wall time, and the
 * production call site stays a plain `parsePendingCommandFrame(raw)`.
 */
export function parsePendingCommandFrame(
  raw: unknown,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): PendingPlayMediaCommand | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const frame = raw as Record<string, unknown>;
  if (frame.type !== 'pending_command' || frame.command !== 'play_media') {
    return null;
  }
  if (typeof frame.server_id !== 'string' || frame.server_id === '') {
    return null;
  }
  if (typeof frame.media_id !== 'string' || frame.media_id === '') {
    return null;
  }
  if (typeof frame.title !== 'string' || frame.title === '') {
    return null;
  }
  // Strict issued_at (M-MOBILE-55 clause b): a missing/non-finite stamp is
  // MALFORMED — the live producer always stamps `issued_at = time()`. The
  // old fallback minted the phone's own clock, which gave every replay of a
  // stamp-less frame a fresh dedupe key (`mediaId@issuedAt` in the
  // consumer), so the replay window the review asked for never existed.
  if (typeof frame.issued_at !== 'number' || !Number.isFinite(frame.issued_at)) {
    return null;
  }
  // Replay window (see PENDING_COMMAND_MAX_AGE_SECONDS for the law).
  if (
    nowSeconds - frame.issued_at > PENDING_COMMAND_MAX_AGE_SECONDS ||
    frame.issued_at - nowSeconds > PENDING_COMMAND_MAX_FUTURE_SKEW_SECONDS
  ) {
    return null;
  }
  return {
    type: 'pending_command',
    command: 'play_media',
    serverId: frame.server_id,
    mediaId: frame.media_id,
    title: frame.title,
    issuedAt: frame.issued_at,
    source: typeof frame.source === 'string' ? frame.source : 'unknown',
  };
}

/**
 * Build the relay URL: `ws(s)://<host>:8804/syncplay/<server_id>`.
 *
 * The scheme follows `hubBaseUrl` (`https:` → `wss:`); the port is the relay's
 * own 8804, never the origin's. The host comes from the `URL` global (typed in
 * RN's globals, IPv6-correct); a malformed base falls back to the raw
 * authority string rather than throwing. Exported for tests.
 */
export function buildHubRelayUrl(hubBaseUrl: string, serverId: string): string {
  // M-MOBILE-50: the predicate is the shared strict one (utils/serverHost) —
  // this lane was the STRICT sibling of wsEndpoint's loose `startsWith('https')`,
  // both now read the same helper so the pair cannot drift again.
  const scheme = isHttpsBase(hubBaseUrl) ? 'wss:' : 'ws:';
  let host: string;
  try {
    host = new URL(hubBaseUrl).hostname;
  } catch {
    host = hubBaseUrl.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
  }
  return `${scheme}//${host}:${hubRelayPort()}/syncplay/${encodeURIComponent(serverId)}`;
}

// ── module-level connection state (mirrors src/syncplay/SyncPlayService.ts) ──

let hubWs: WebSocket | null = null;
let hubConfig: HubRelayConfig | null = null;
let hubReconnectAttempts = 0;
let hubReconnectTimer: ReturnType<typeof setTimeout> | null = null;
// MW-122 watchdog state (mirrors SyncPlayService's pongPendingAt): the ping
// leg timestamp awaiting a pong, and the interval driving the cadence.
let hubPingTimer: ReturnType<typeof setInterval> | null = null;
let hubPongPendingAt: number | null = null;
// MW-122: the dial/cancel generation. Background/close/re-bind each bump it;
// a connect leg parked on the token mint compares its snapshot after the
// await — config identity alone cannot see a background that KEPT the intent
// (the MW-010 lesson, relay edition).
let hubConnectGeneration = 0;

function setStatus(status: HubRelayStatus): void {
  hubConfig?.onStatusChange?.(status);
}

/** Stop the ping cadence (idempotent — every teardown path calls it). */
function stopHubPingLoop(): void {
  if (hubPingTimer !== null) {
    clearInterval(hubPingTimer);
    hubPingTimer = null;
  }
  hubPongPendingAt = null;
}

/**
 * Send one canonical liveness probe. The hub answers `syncplay_time_ping`
 * with `syncplay_time_pong` from `handleCanonicalTimePing` with NO room
 * guard — clock/liveness outlives rooms on the relay exactly as on :8097.
 */
function requestHubPing(): void {
  if (hubWs === null || hubWs.readyState !== WebSocket.OPEN) {
    return;
  }
  const now = Date.now();
  try {
    hubWs.send(
      JSON.stringify({
        type: SYNCPLAY_MESSAGE_TYPES.TIME_PING,
        protocol_version: PROTOCOL_VERSION,
        client_time: now,
      })
    );
  } catch {
    // A send failure on an OPEN-looking socket is the zombie symptom itself;
    // stamping the pending time lets the next tick reach the verdict.
  }
  hubPongPendingAt = now;
}

/**
 * Arm the cadence for a freshly-opened socket: probe NOW (the service lane
 * fires its first sync immediately on open — a silent peer that dies at the
 * handshake must not buy a full interval), then every RELAY_PING_INTERVAL_MS.
 */
function startHubPingLoop(): void {
  stopHubPingLoop();
  requestHubPing();
  hubPingTimer = setInterval(() => {
    if (hubPongPendingAt !== null && Date.now() - hubPongPendingAt > RELAY_PONG_TIMEOUT_MS) {
      killZombieHubSocket();
      return;
    }
    requestHubPing();
  }, RELAY_PING_INTERVAL_MS);
}

/**
 * MW-122: declare the socket dead on OUR terms — detach every handler FIRST
 * so the close cannot double-drive the ladder through onclose, then let the
 * existing ladder re-dial. Without this, a hub whose process died (or a
 * silently-dropped route) leaves the phone in a fake "connected" state: the
 * hub keeps counting an open app for a while longer, and every Alexa command
 * is delivered into a dead TCP lane and lost.
 */
function killZombieHubSocket(): void {
  console.warn(
    `HubRelay: zombie socket declared dead — syncplay_time_ping unanswered past ${RELAY_PONG_TIMEOUT_MS}ms`
  );
  stopHubPingLoop();
  if (hubWs !== null) {
    hubWs.onopen = null;
    hubWs.onmessage = null;
    hubWs.onclose = null;
    hubWs.onerror = null;
    try {
      hubWs.close();
    } catch {
      // close() on a dead socket throwing is the zombie being literal; nothing to do.
    }
    hubWs = null;
  }
  scheduleHubReconnect();
}

/**
 * Open the hub relay socket (or return the open one).
 *
 * The "open-whenever" lifecycle: this is NOT gated on a SyncPlay room join —
 * the hub delivers `pending_command` to an authenticated (user, server) socket
 * regardless of room membership, and the primary "Alexa, play X" case has no
 * room at all. Call once when hub auth is available (see `HubRelayConsumer`);
 * the socket stays open with a capped reconnect ladder until
 * {@link closeHubRelayConnection}.
 *
 * If the token provider yields nothing, the null-token arm joins the same
 * capped reconnect ladder as a failed dial (S-data-14): each rung re-reads the
 * provider, so a transient hub-API blip heals without a caller re-invoke. A
 * real close (sign-out) cancels the intent and stops the ladder.
 */
export function openHubRelayConnection(config: HubRelayConfig): void {
  // m6 (review mobile__secnet): identity is the PAIR the socket is bound to.
  // Keying only on serverId let a same-serverId re-bind (hub re-login on a
  // different hub URL — or a hubUrl edit pointing the same server id
  // somewhere else) return the stale socket dialed at the OLD hub: frames
  // would keep flowing to the retired endpoint and the new one would never
  // be dialed.
  // S-mdata-027 (finding mobile-data-015): the pair was still not the whole
  // identity — the bearer on this socket authenticates ONE hub user. A
  // hub-user swap on the same (serverId, hubBaseUrl) used to early-return
  // the old socket, so the new account's commands streamed into a lane
  // authenticated with the previous account's token. Identity is the TRIPLE
  // (serverId, hubBaseUrl, hubUserId) — the ratified shape of wsEndpoint's
  // `hubUrl|activeServerId|hubUserId` provider-cache key.
  if (
    hubWs &&
    hubConfig?.serverId === config.serverId &&
    hubConfig?.hubBaseUrl === config.hubBaseUrl &&
    hubConfig?.hubUserId === config.hubUserId
  ) {
    return;
  }
  // A DIFFERENT server id means the app re-pointed at another server (the hub
  // store's active server switch). The old socket is bound to the old server
  // and its onmessage closure reads the module-level hubConfig — leaving it
  // open would deliver the new config's frames to the old socket and leak it.
  if (hubWs) {
    stopHubPingLoop(); // the superseded socket's watchdog dies with it
    // S-data-16 (phlix-mobile-data-017): the full four-handler detach that
    // handleHubRelayBackground already practises. Nulling only onclose left
    // onmessage alive — its closure reads the MODULE-level hubConfig, which
    // is reassigned below, so a late frame from the retired endpoint sailed
    // through both the null-guard and the cross-server check against the NEW
    // config and delivered to the new consumer. A late onopen likewise reset
    // the ladder counter and armed a ping cadence driving the current socket.
    hubWs.onopen = null;
    hubWs.onmessage = null;
    hubWs.onclose = null;
    hubWs.onerror = null;
    hubWs.close();
    hubWs = null;
  }
  hubConfig = config;
  // MW-122: every NEW dial intent advances the generation — a connect leg
  // already parked on the token mint belongs to a superseded intent.
  hubConnectGeneration++;
  if (hubReconnectTimer !== null) {
    clearTimeout(hubReconnectTimer);
    hubReconnectTimer = null;
  }
  // eslint-disable-next-line no-void -- fire-and-forget; the connect owns its errors
  void connectHubRelaySocket();
}

/**
 * Connect (or reconnect) the hub relay socket with the current token.
 *
 * Deliberately NOT the caller-initiated entry point — the reconnect timer must
 * not reset the backoff budget it is computed from (S283 lesson, same module
 * pattern as `connectSyncPlaySocket`).
 */
async function connectHubRelaySocket(): Promise<void> {
  if (!hubConfig) {
    return;
  }
  // Snapshot the config BEFORE the await: the token provider may mint over
  // HTTP, and while it runs the consumer may close (sign-out) or re-bind
  // (server switch) — the resumed code must not read a nulled/rebound global.
  const config = hubConfig;
  // MW-122: the generation alongside the config snapshot. Backgrounding KEEPS
  // the config (the intent survives), so identity alone cannot cancel a leg
  // that raced the OS lifecycle — the generation catches what identity misses.
  const generation = hubConnectGeneration;
  let token: string | null;
  try {
    const maybeToken = config.tokenProvider();
    // Sync fast-path: a provider that returns a plain token must not defer
    // the connect by a microtask (test determinism + no surprise gap).
    token = maybeToken instanceof Promise ? await maybeToken : maybeToken;
  } catch {
    token = null;
  }
  if (hubConfig !== config || generation !== hubConnectGeneration) {
    return; // closed, re-bound, or backgrounded while the token was being minted
  }
  if (!token) {
    // S-data-14 (phlix-mobile-data-014): a failed mint is a transient hub-API
    // blip (network, lapsed JWT, mint timeout) — join the same capped ladder
    // the failed dial below joins, instead of dying silently at `closed`.
    // Every rung re-reads the provider; a real close nulls the config and the
    // ladder's own guard then refuses to arm against a dead session.
    scheduleHubReconnect();
    return;
  }
  const url = buildHubRelayUrl(config.hubBaseUrl, config.serverId);
  // M-MOBILE-51: report the resolved scheme BEFORE dialing — this bearer
  // token socket over `ws://` is exactly the lane the banner must cover.
  useConnectionSecurityStore.getState().mark('hubRelay', url);
  setStatus(hubReconnectAttempts > 0 ? 'reconnecting' : 'connecting');

  let socket: WebSocket;
  try {
    // The token travels in the `bearer, <token>` SUBPROTOCOL — the carrier the
    // S298 ui consumer proved against the real hub (S237: query-string refused
    // by design; S355 echoes the token so strict clients complete the
    // handshake). RN's WebSocket supports the protocols array natively.
    socket = new WebSocket(url, ['bearer', token]);
  } catch {
    scheduleHubReconnect();
    return;
  }
  hubWs = socket;

  socket.onopen = () => {
    hubReconnectAttempts = 0;
    setStatus('open');
    // MW-122: liveness cadence starts the moment the pipe is open.
    startHubPingLoop();
  };

  socket.onmessage = (event) => {
    if (!hubConfig) {
      return;
    }
    // M-MOBILE-28: admission is size-capped BEFORE the parse — JSON.parse is
    // the resource the cap protects (drop-loud; the socket keeps running).
    const text = typeof event.data === 'string' ? event.data : String(event.data ?? '');
    if (text.length > MAX_INBOUND_FRAME_BYTES) {
      console.error(
        `HubRelay: dropping oversize frame (${text.length} chars > ${MAX_INBOUND_FRAME_BYTES} cap)`
      );
      return;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return; // malformed frame — ignore
    }
    // MW-122: the pong is consumed by the watchdog itself, BEFORE the pending
    // command parse — it is liveness traffic, not a delivery, and must never
    // reach the navigation seam.
    if (
      typeof raw === 'object' &&
      raw !== null &&
      (raw as { type?: unknown }).type === SYNCPLAY_MESSAGE_TYPES.TIME_PONG
    ) {
      hubPongPendingAt = null;
      return;
    }
    const command = parsePendingCommandFrame(raw);
    if (!command) {
      return;
    }
    // M-MOBILE-29 — the socket is dialed for ONE server (path
    // `/syncplay/<server_id>`); a hub (or a frame injected on a cleartext leg)
    // that answers with a DIFFERENT server_id must never drive this device's
    // navigation. Drop cross-server frames loud.
    if (command.serverId !== hubConfig.serverId) {
      console.warn(
        `HubRelay: dropping pending_command bound to server '${command.serverId}' ` +
          `— socket is bound to '${hubConfig.serverId}'`
      );
      return;
    }
    try {
      hubConfig.onPendingCommand(command);
    } catch (err) {
      // A throwing consumer must not kill the socket's message handler; the
      // hub keeps the connection either way. S-mdata-028 (finding
      // mobile-data-044): the swallow must not ALSO swallow the failure —
      // the dedupe key is already spent (route-once), so the command cannot
      // silently die; report it loud AND put it on the user-visible error
      // rail before keeping the socket.
      console.error(
        `HubRelay: pending_command consumer threw for media '${command.mediaId}' — ${String(err)}`
      );
      useSyncplayStore.getState().setError(PENDING_COMMAND_DELIVERY_ERROR);
    }
  };

  socket.onclose = () => {
    // MW-122: the watchdog dies with the pipe — a reconnect's fresh socket
    // arms its own cadence in onopen, and a parked ladder must not ping
    // through a stale timer.
    stopHubPingLoop();
    hubWs = null;
    scheduleHubReconnect();
  };

  socket.onerror = () => {
    // `onclose` follows `onerror` for a failed socket; the ladder lives there.
  };
}

/**
 * Hub-side reconnect ladder — same shape as the SyncPlay socket (m10/M11,
 * review mobile__secnet + asphp): capped exponential with equal jitter (no
 * thundering-herd synchronization when a hub restart clears 50 phones at
 * once), and a low-frequency PARK after the fast budget instead of the old
 * silent dead-end that left the relay deaf until an app restart.
 */
function scheduleHubReconnect(): void {
  if (!hubConfig || hubWs !== null) {
    return;
  }
  if (hubReconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    console.warn(
      `HubRelay: fast reconnect budget (${MAX_RECONNECT_ATTEMPTS} attempts) spent — parking at one retry per ${RECONNECT_PARK_DELAY_MS / 1000}s`
    );
    setStatus('closed');
    hubReconnectAttempts = 0; // the parked dial restarts the fast ladder
    hubReconnectTimer = setTimeout(() => {
      hubReconnectTimer = null;
      // eslint-disable-next-line no-void -- fire-and-forget; the connect owns its errors
      void connectHubRelaySocket();
    }, RECONNECT_PARK_DELAY_MS);
    return;
  }
  const ceiling = Math.min(
    RECONNECT_BASE_DELAY_MS * 2 ** hubReconnectAttempts,
    RECONNECT_MAX_DELAY_MS
  );
  const delay = Math.round(ceiling / 2 + Math.random() * (ceiling / 2));
  hubReconnectAttempts++;
  setStatus('reconnecting');
  hubReconnectTimer = setTimeout(() => {
    hubReconnectTimer = null;
    // eslint-disable-next-line no-void -- fire-and-forget; the connect owns its errors
    void connectHubRelaySocket();
  }, delay);
}

/**
 * Close the hub relay socket and stop the reconnect ladder.
 */
export function closeHubRelayConnection(): void {
  // MW-122: a real close CANCELS the intent (contrast the background below,
  // which keeps it) — the generation bump strands any in-flight mint leg and
  // makes a later foreground re-dial a no-op.
  hubConnectGeneration++;
  stopHubPingLoop();
  if (hubReconnectTimer !== null) {
    clearTimeout(hubReconnectTimer);
    hubReconnectTimer = null;
  }
  if (hubWs) {
    // S-data-16 (phlix-mobile-data-017): full detach, mirroring the
    // background/rebind teardown. A frame or handshake event that races the
    // close must mutate nothing: with only onclose nulled, a late onopen on
    // the retired pipe still reset the attempt counter and armed the ping
    // cadence on a lane whose intent this call has just cancelled.
    hubWs.onopen = null;
    hubWs.onmessage = null;
    hubWs.onclose = null;
    hubWs.onerror = null;
    hubWs.close();
    hubWs = null;
  }
  hubReconnectAttempts = 0;
  hubConfig = null;
  setStatus('closed');
}

/**
 * S-mdata-027 (finding mobile-data-015): the live-socket half of a hub-identity
 * sweep. `wsEndpoint.setHubRelayIdentity` evicts the provider CACHE on every
 * identity move; this retires the SOCKET that cache fed — a bearer minted for
 * user A must not stay live across A→B. It cancels the dial intent exactly the
 * way a sign-out does (the generation bump strands any leg parked mid
 * token-mint; the full four-handler detach means the retired pipe can mutate
 * nothing); the consumer re-opens with the new identity's config.
 *
 * `boundUserId` is the identity the lane is MOVING TO. hubStore binds the
 * store first — which re-dials this socket through the consumer — and pushes
 * the identity here second, so a lane already carrying the new user's config
 * must be left alone: closing it would silence a correct socket that nothing
 * re-opens. A dark lane is a no-op, so the sweep rides every identity call
 * site (sign-out, sign-in, refresh, cold-start hydration) without a
 * same-user token rotation churning a healthy socket.
 */
export function sweepHubRelayIdentity(boundUserId: string | null): void {
  if (hubConfig !== null && hubConfig.hubUserId === boundUserId) {
    return; // already re-bound to the incoming identity — not the leaving one's socket
  }
  if (hubWs === null && hubConfig === null && hubReconnectTimer === null) {
    return; // lane never opened (or already swept) — nothing to retire
  }
  closeHubRelayConnection();
}

/**
 * MW-122 (review mobile__crossfe #3): OS background on the relay lane.
 *
 * Mirrors `SyncPlayService.handleAppBackground`: iOS/Android kill silent
 * sockets on their own schedule, and a phone dozing with a "live" relay
 * socket is the hub's most misleading failure mode — it counts the app as
 * open, dispatches pending_commands into the dead lane, and the honest Alexa
 * answer ("no open app") never gets spoken. Closing on OUR terms while the
 * process is certainly foregrounded is the only deterministic goodbye.
 *
 * The INTENT survives: the config stays (only `closeHubRelayConnection`
 * cancels it), so the next background cannot starve, and the armed ladder —
 * which would keep re-dialing the relay from the background (battery + hub
 * load while the OS is asking us to be quiet) — is torn down. The generation
 * bump strands a leg parked mid token-mint: no socket may materialise into a
 * backgrounded process (the MW-010 lesson on this lane).
 */
export function handleHubRelayBackground(): void {
  if (hubConfig === null && hubWs === null && hubReconnectTimer === null) {
    return; // lane never opened — nothing to suspend
  }
  hubConnectGeneration++;
  if (hubReconnectTimer !== null) {
    clearTimeout(hubReconnectTimer);
    hubReconnectTimer = null;
  }
  stopHubPingLoop();
  if (hubWs !== null) {
    // Detach FIRST: the close is OUR decision, the ladder must not read it
    // as an unexpected drop and re-arm in the background.
    hubWs.onopen = null;
    hubWs.onmessage = null;
    hubWs.onclose = null;
    hubWs.onerror = null;
    try {
      hubWs.close();
    } catch {
      // Already-dead pipe: the goodbye we wanted anyway.
    }
    hubWs = null;
  }
  hubReconnectAttempts = 0; // the background gap is not the socket's fault
  setStatus('closed'); // config kept — the owner of the intent still hears
}

/**
 * MW-122: OS foreground on the relay lane.
 *
 * Mirrors `SyncPlayService.handleAppForeground`: if nothing is connected or
 * dialing and an intent is still held, restart the FAST ladder immediately —
 * the phone is back in the user's hand and "Alexa, play X" should land in
 * seconds, not on the parked 60s cadence.
 */
export function handleHubRelayForeground(): void {
  // MW-122 (rec b): validate before trusting. An OS that killed the pipe
  // WITHOUT delivering a background event (Android aggressive doze) leaves a
  // buried socket whose readyState says CLOSED while hubWs is non-null —
  // without this check the early return below would keep reporting a dead
  // lane as alive until the watchdog's next ping verdict (~40s). A socket
  // still CONNECTING is NOT buried — a dial in flight is left alone.
  if (
    hubWs !== null &&
    hubWs.readyState !== WebSocket.OPEN &&
    hubWs.readyState !== WebSocket.CONNECTING
  ) {
    stopHubPingLoop();
    hubWs.onopen = null;
    hubWs.onmessage = null;
    hubWs.onclose = null;
    hubWs.onerror = null;
    try {
      hubWs.close();
    } catch {
      // Buried pipes throw on close; that is the verdict, not a problem.
    }
    hubWs = null;
  }
  if (hubWs !== null || hubReconnectTimer !== null) {
    return; // already connected or already re-dialing
  }
  if (hubConfig === null) {
    return; // closeHubRelayConnection cancelled the intent — stay silent
  }
  hubReconnectAttempts = 0;
  // eslint-disable-next-line no-void -- fire-and-forget; the connect owns its errors
  void connectHubRelaySocket();
}

/** The open socket, or null. Exported for tests / status UI. */
export function getHubRelaySocket(): WebSocket | null {
  return hubWs;
}