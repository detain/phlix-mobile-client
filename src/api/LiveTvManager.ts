/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/LiveTvManager.ts
import axios from 'axios';
import apiClient, {
  getApiBaseUrl,
  buildRequestHeaders,
  absolutizeApiPath,
  refreshAccessToken,
} from './client';
import { useConnectionSecurityStore } from '../stores/useConnectionSecurityStore';
import type {
  Channel,
  Program,
  Recording,
  SeriesRule,
  CreateRecordingInput,
  UpdateChannelInput,
  GuideQuery,
} from '../types/livetv';

/**
 * Live TV / EPG / DVR API surface (slice E8).
 *
 * EVERY route here is admin-gated on the server (AdminMiddleware,
 * `users.is_admin=1`) AND the route group is a REACH feature wrapped in
 * try/catch ("LiveTV admin not configured — silent ignore") — most servers have
 * NO tuner. Callers MUST gate on `useAuthStore.user.is_admin`, and the store
 * treats 404 from these routes as "not configured" (see
 * `isNotConfiguredError`) rather than a hard error; a 500 is a genuine
 * server fault and surfaces as a retryable error (S-mdata-034).
 *
 * The apiClient baseURL already adds `/api/v1`, so paths start `/admin/livetv`.
 *
 * Envelopes are BARE `{ success, <key> }` (verified against AdminLiveTvController):
 *   - channels    → { success, channels } / { success, channel }
 *   - guide        → { success, programs } / { success, program }
 *   - recordings   → { success, recordings } / { success, recording }
 *   - series-rules → { success, rules }
 *
 * Field names are the server payload verbatim (snake_case); do NOT camelCase.
 */

/** A raw `{ success, location }` shape is NOT used — stream resolve is manual fetch. */

/** How long the manual-redirect stream probe may take before failing honestly. */
const STREAM_PROBE_TIMEOUT_MS = 15_000;

/**
 * What a manual-redirect probe reported: the HTTP status and the raw
 * `location` header value (null when absent — RN's opaque redirect surfaces
 * an empty header set, so a 3xx with no readable Location is the norm there).
 */
interface StreamProbeReply {
  status: number;
  location: string | null;
}

/**
 * Issue ONE raw `redirect: 'manual'` probe of the stream endpoint and report
 * its status + Location header WITHOUT resolving or following it. Throws only
 * on transport failure (never reached a server) or the stall-abort — the
 * caller owns the honest-failure mapping of every other outcome.
 *
 * S-mdata-036 (finding mobile-data-016): whether RN's native fetch — the
 * whatwg polyfill over OkHttp (Android) / NSURLSession (iOS) — honors a
 * PER-REQUEST `redirect: 'manual'` at all is a PLATFORM fact this file cannot
 * certify: the Jest suite replaces global.fetch with a mock that answers 302 +
 * Location on request, so it proves this lane's handling of the reply, never
 * the reply's provenance. Where the engine auto-follows, the probe lands on
 * the honest 'no readable redirect' throw and Live TV is DEAD on that
 * platform, not degraded. The owed hardware arms ride in
 * docs/device-verification.md (DV-001); the durable cure is the server-side
 * JSON stream-url route named in getChannelStreamUrl's CAVEAT (owner
 * decision, upstream). Until a device run closes DV-001, the fail-safe below
 * (raw endpoint NEVER handed to the player) is the shipped posture.
 */
const probeStreamEndpoint = async (
  endpointUrl: string,
  headers: Record<string, string>,
): Promise<StreamProbeReply> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), STREAM_PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(endpointUrl, {
      method: 'GET',
      redirect: 'manual',
      headers,
      signal: controller.signal,
    });
    const location =
      response.headers.get('location') ?? response.headers.get('Location');
    return { status: response.status, location: location ?? null };
  } finally {
    clearTimeout(timer);
  }
};

/**
 * S-data-22 (finding phlix-mobile-data-008): turn a server-sent redirect
 * target into a URL the NATIVE player can actually dial. The old lane
 * returned the raw header verbatim — a bearer-gated endpoint the player
 * cannot fetch, a scheme-less string it cannot join, or (worst) a
 * `file://`/`content://` value that hands the player an arbitrary fetch
 * primitive. Policy:
 *   - absolute http(s) → pass through VERBATIM, cross-host INCLUDED: phlix-
 *     server legitimately 302s to tuner URLs on OTHER LAN hosts
 *     (AdminLiveTvController redirect → LiveTVManager stream_url, often
 *     `device.getBaseUrl()/watch?channel=…`).
 *   - protocol-relative `//host/…` → join the server's own scheme.
 *   - root-/path-relative (RFC 9110 allows both in Location) → join through
 *     `absolutizeApiPath`, the repo's single server-root choke point.
 *   - ANY other scheme → honest THROW. (The subtitle lane's S407-m4 demotes
 *     foreign schemes to a same-root 404 path; that is acceptable theater
 *     there because a missed caption is invisible, but a stream lane that
 *     quietly plays a junk URL is a lie — refuse loudly instead.)
 */
const toPlayableStreamUrl = (location: string): string => {
  const value = location.trim();
  if (value.startsWith('//')) {
    const scheme = getApiBaseUrl().startsWith('http://') ? 'http:' : 'https:';
    return scheme + value;
  }
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    return absolutizeApiPath(value);
  }
  if (!/^https?:\/\//i.test(value)) {
    throw new Error(
      'Live TV stream resolve failed: the server redirected to a refused ' +
        `scheme '${value.slice(0, 40)}' — only http(s) tuner URLs are playable.`,
    );
  }
  return value;
};

/**
 * True when an error from a Live TV route means "Live TV is not configured on
 * this server" (no tuner / the route group silently no-ops) rather than a real
 * failure. The server returns 404 (route not mounted) when Live TV is absent.
 * S-mdata-034 (finding mobile-data-031): 500 LEAVES this family — a manager
 * throw on a missing tuner is indistinguishable from a genuine server fault,
 * and hiding the latter behind "not configured" cost us real failures. A 500
 * now surfaces as a retryable error like any other. Network errors are NOT
 * treated as not-configured.
 */
export const isNotConfiguredError = (error: unknown): boolean => {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    return status === 404;
  }
  return false;
};

/**
 * S-mdata-034 (finding mobile-data-014): typed refusal for a Live TV REST
 * envelope this client cannot read — a missing list key, a `success:false`
 * body that arrived as HTTP 200, or outright junk. Same refusal shape as
 * AuthEnvelopeError (S-mdata-016) — UI + logs name the law that fired
 * instead of guessing from prose, and the caller never meets the downstream
 * `.map` TypeError the blind unwrap used to produce.
 */
export class LiveTvEnvelopeError extends Error {
  readonly refusalCode: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'LiveTvEnvelopeError';
    this.refusalCode = code;
  }
}

/**
 * S-mdata-034 (finding mobile-data-031): honest per-status reading of a
 * probe answer that carried no Location. Before this, EVERY header-less
 * answer blamed the redirect plumbing, so a 403 (not permitted), a 429
 * (tuner busy) and a 5xx (tuner/server fault) all masqueraded as a redirect
 * defect — the one thing they were not.
 */
const probeFailureForStatus = (status: number): string => {
  if (status === 403) {
    return 'the signed-in user is not permitted to watch this channel (403).';
  }
  if (status === 429) {
    return 'the tuner is busy (429 rate limit) — try again shortly.';
  }
  if (status >= 500) {
    return `the tuner/server reported a fault (${status}) — retry shortly.`;
  }
  return (
    'the server answer carried no readable redirect — the native player ' +
    'cannot follow the admin-gated endpoint itself.'
  );
};

class LiveTvManager {
  // ── Channels ──────────────────────────────────────────────────────────────

  // GET /api/v1/admin/livetv/channels → { success, channels }
  async getChannels(): Promise<Channel[]> {
    const res = await apiClient.get<{ success: boolean; channels: Channel[] }>(
      '/admin/livetv/channels'
    );
    // S-mdata-034 (finding mobile-data-014): the blind `return res.channels`
    // shipped undefined to the store on a missing key, a success:false body
    // or 200-junk, where it died in a `.map` TypeError far from its cause.
    // Refuse at the boundary instead — typed, with the law in its name.
    const channels: unknown = res?.channels;
    if (res?.success !== true || !Array.isArray(channels)) {
      throw new LiveTvEnvelopeError(
        'invalid_channels_envelope',
        'The server returned a Live TV channels envelope this client cannot read.',
      );
    }
    return channels;
  }

  // GET /api/v1/admin/livetv/channels/{id} → { success, channel }
  async getChannel(id: string): Promise<Channel> {
    const res = await apiClient.get<{ success: boolean; channel: Channel }>(
      `/admin/livetv/channels/${encodeURIComponent(id)}`
    );
    return res.channel;
  }

  // PUT /api/v1/admin/livetv/channels/{id} → { success, channel }
  async updateChannel(id: string, input: UpdateChannelInput): Promise<Channel> {
    const res = await apiClient.put<{ success: boolean; channel: Channel }>(
      `/admin/livetv/channels/${encodeURIComponent(id)}`,
      input
    );
    return res.channel;
  }

  /**
   * Resolve the playable stream URL for a channel.
   *
   * `GET /admin/livetv/channels/{id}/stream` is admin-Bearer-gated and
   * 302-redirects to the tuner's HLS URL (NOT JSON). The native `<video>` player
   * can't carry a Bearer, and axios silently follows redirects, so we issue a
   * RAW `fetch` with `redirect: 'manual'`, read the `location` header, and hand
   * the player ONLY a sanitized absolute http(s) URL (`toPlayableStreamUrl`).
   *
   * S-data-22 (finding phlix-mobile-data-008): three silent failure modes were
   * replaced with honest ones —
   *   - the raw Location is sanitized, never relayed verbatim (a relative or
   *     foreign-scheme redirect used to ship straight to the player);
   *   - a 401 (lapsed access token) now routes through the SAME refresh door
   *     the axios interceptor uses (`refreshAccessToken` — single-flight,
   *     per-origin vault law, cleartext gate included) and the probe is re-
   *     issued once with fresh headers; a second 401 throws;
   *   - "no readable redirect" (RN's opaque 3xx, network stall, any
   *     transport failure) no longer masquerades as "playable": it THROWS.
   *     The old fallback returned the admin-gated endpoint itself — a URL
   *     the native player can never fetch with a Bearer, which merely
   *     converted a failed probe into a failed playback with no error shown.
   *
   * The sanitized player URL is marked on the `liveTv` connection-security
   * lane (M-MOBILE-51 visibility law): a cleartext tuner on the LAN becomes
   * the visible fact it is, exactly like the REST/WS/hub lanes.
   *
   * CAVEAT (flagged upstream): the resolved tuner URL must be directly playable.
   * If it still requires auth, that is an upstream gap — the server should
   * expose a `GET .../stream-url` JSON route or a signed-livetv-url.
   *
   * S-mdata-036 (finding mobile-data-016) widens WHY this route is the real
   * cure: a JSON body needs no redirect plumbing at all, so it also retires
   * the unverified platform bet documented at probeStreamEndpoint — whether
   * OkHttp/NSURLSession honor per-request `redirect: 'manual'` is OWED
   * hardware evidence (docs/device-verification.md, row DV-001; where the
   * probe cannot see the 302 the feature is DEAD on that platform, not
   * degraded). Creating that phlix-server route is an OWNER DECISION, so this
   * docblock — the client's standing request for it — stays until the route
   * ships, and deleting the probe with it is the follow-up half of the row.
   */
  async getChannelStreamUrl(id: string): Promise<string> {
    const endpointUrl = `${getApiBaseUrl()}/admin/livetv/channels/${encodeURIComponent(id)}/stream`;
    // Raw-lane per-origin pin (finding phlix-mobile-data-013): the vault token
    // rides ONLY to the host that minted it — buildRequestHeaders enforces it,
    // targeted at THIS endpoint URL (same law the axios interceptor applies
    // to every apiClient call).
    const issue = async () =>
      probeStreamEndpoint(endpointUrl, await buildRequestHeaders(endpointUrl));

    let reply: StreamProbeReply;
    try {
      reply = await issue();
    } catch {
      throw new Error(
        'Live TV stream resolve failed: the stream endpoint could not be ' +
          'reached (network or stall).',
      );
    }

    if (reply.status === 401) {
      // The probe bypasses the axios interceptor BY DESIGN (it must be raw to
      // keep the redirect manual) — so the refresh leg has to be taken here
      // explicitly instead of silently handing the player a URL it cannot
      // authenticate against.
      try {
        await refreshAccessToken();
      } catch {
        throw new Error(
          'Live TV stream resolve failed: the sign-in expired and refreshing ' +
            'it failed.',
        );
      }
      let retry: StreamProbeReply;
      try {
        retry = await issue();
      } catch {
        throw new Error(
          'Live TV stream resolve failed: the stream endpoint could not be ' +
            'reached after refreshing the sign-in.',
        );
      }
      if (retry.status === 401) {
        throw new Error(
          'Live TV stream resolve failed: the server still rejected the ' +
            'refreshed sign-in (401).',
        );
      }
      reply = retry;
    }

    if (reply.location === null || reply.location.trim() === '') {
      // S-mdata-034 (finding mobile-data-031): branch on the status the probe
      // actually saw — permission and rate-limit faults stop masquerading as
      // a redirect defect.
      throw new Error(
        `Live TV stream resolve failed: ${probeFailureForStatus(reply.status)}`,
      );
    }
    const streamUrl = toPlayableStreamUrl(reply.location);
    useConnectionSecurityStore.getState().mark('liveTv', streamUrl);
    return streamUrl;
  }

  // ── Guide / EPG ─────────────────────────────────────────────────────────────

  // GET /api/v1/admin/livetv/guide?channel_id=&from=&to= → { success, programs }
  async getGuide(query: GuideQuery = {}): Promise<Program[]> {
    const params: Record<string, string | number> = {};
    if (query.channelId !== undefined) {
      params.channel_id = query.channelId;
    }
    if (query.from !== undefined) {
      params.from = query.from;
    }
    if (query.to !== undefined) {
      params.to = query.to;
    }
    const res = await apiClient.get<{ success: boolean; programs: Program[] }>(
      '/admin/livetv/guide',
      params
    );
    return res.programs;
  }

  // GET /api/v1/admin/livetv/guide/programs/{id} → { success, program }
  async getProgram(id: string): Promise<Program> {
    const res = await apiClient.get<{ success: boolean; program: Program }>(
      `/admin/livetv/guide/programs/${encodeURIComponent(id)}`
    );
    return res.program;
  }

  // POST /api/v1/admin/livetv/guide/refresh → { success, ... }
  async refreshGuide(): Promise<void> {
    await apiClient.post<{ success: boolean }>('/admin/livetv/guide/refresh');
  }

  // ── Recordings (DVR) ─────────────────────────────────────────────────────────

  // GET /api/v1/admin/livetv/recordings?status= → { success, recordings }
  async getRecordings(status?: string): Promise<Recording[]> {
    const res = await apiClient.get<{ success: boolean; recordings: Recording[] }>(
      '/admin/livetv/recordings',
      status ? { status } : undefined
    );
    return res.recordings;
  }

  // GET /api/v1/admin/livetv/recordings/upcoming → { success, recordings }
  async getUpcomingRecordings(): Promise<Recording[]> {
    const res = await apiClient.get<{ success: boolean; recordings: Recording[] }>(
      '/admin/livetv/recordings/upcoming'
    );
    return res.recordings;
  }

  // GET /api/v1/admin/livetv/recordings/{id} → { success, recording }
  async getRecording(id: string): Promise<Recording> {
    const res = await apiClient.get<{ success: boolean; recording: Recording }>(
      `/admin/livetv/recordings/${encodeURIComponent(id)}`
    );
    return res.recording;
  }

  // POST /api/v1/admin/livetv/recordings → { success, recording }
  async createRecording(input: CreateRecordingInput): Promise<Recording> {
    const res = await apiClient.post<{ success: boolean; recording: Recording }>(
      '/admin/livetv/recordings',
      input
    );
    return res.recording;
  }

  // DELETE /api/v1/admin/livetv/recordings/{id} → { success }
  async deleteRecording(id: string): Promise<void> {
    await apiClient.delete<{ success: boolean; message?: string }>(
      `/admin/livetv/recordings/${encodeURIComponent(id)}`
    );
  }

  // ── Series Rules ─────────────────────────────────────────────────────────────

  // GET /api/v1/admin/livetv/series-rules → { success, rules }
  async getSeriesRules(): Promise<SeriesRule[]> {
    const res = await apiClient.get<{ success: boolean; rules: SeriesRule[] }>(
      '/admin/livetv/series-rules'
    );
    return res.rules;
  }
}

export const liveTvManager = new LiveTvManager();
export default liveTvManager;
