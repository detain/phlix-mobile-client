/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/PlaybackProgressReporter.ts
//
// The cross-device resume WRITE path (review mobile__gameux C-1). Before this
// existed the phone opened `PlaybackManager`'s sessions API nowhere, so
// Continue Watching / Watch History / Resume were blind to phone playback.
// This mirrors the ratified web shell's `useResumeReporter` (phlix-ui):
// lazy session per stable device id (idempotent server-side), throttled tick
// reports, forced reports on play/pause transitions, a retained snapshot
// flushed on unmount, and the explicit `/complete` signal on the natural end.
// Every POST is serialized behind the one in flight (mobile-native-025): a
// forced transition or the teardown flush APPENDS after a slow leg — force
// bypasses only the time throttle, never the wire order — so the freshest
// position always reaches the server, and always last.
//
// Best-effort by law: every failure (offline, 401, 5xx) is swallowed — a
// missed checkpoint is covered by the next tick, the local rails, or another
// device. Nothing here may ever crash or block the player.

import { Platform } from 'react-native';
import { playbackManager } from '../api/PlaybackManager';
import { getCachedDeviceId, getDeviceName } from '../api/deviceIdentity';
import { useAuthStore } from '../stores/useAuthStore';
import { useHubStore } from '../store/hubStore';
import { secondsToTicks } from '../utils/resumePositions';

/**
 * Resume floor: below this many watched seconds the app never opens a server
 * session — an accidental two-second tap must not pollute Continue Watching.
 * Mirrors the web player's RESUME_MIN_SECONDS. This is a CLIENT-side gate:
 * the server has no 30s floor — its rail filter only drops rows with
 * position_ticks <= 0 or at/over 0.95 × duration and keeps status
 * playing/paused (SessionController).
 */
export const RESUME_MIN_SECONDS = 30;

/** Minimum gap between progress POSTs. The server wants a periodic
 *  checkpoint, not every native tick; 15s matches the ratified web cadence. */
const REPORT_THROTTLE_MS = 15_000;

/** One playback measurement, in PLAYER units (seconds, paused flag). */
export interface ProgressSnapshot {
  mediaItemId: string;
  positionSeconds: number;
  durationSeconds: number;
  paused: boolean;
}

/** The progress POST body: seconds → ticks at the wire boundary. */
const progressBody = (snapshot: ProgressSnapshot) => ({
  mediaItemId: snapshot.mediaItemId,
  positionTicks: secondsToTicks(snapshot.positionSeconds),
  durationTicks: secondsToTicks(snapshot.durationSeconds),
  isPaused: snapshot.paused,
});

class PlaybackProgressReporter {
  private sessionId: string | null = null;
  /**
   * The account `sessionId` (or an in-flight creation) belongs to, stamped
   * from the auth store the moment it is opened. The server 403s every
   * progress/complete write whose session user_id does not match the caller,
   * and a logout from Settings happens with the player already unmounted —
   * no report ever fires in the gap — so every entry point compares this
   * stamp against the CURRENT user id and drops the session on drift.
   */
  private sessionOwner: string | null = null;
  /**
   * The hub server generation stamped WITH `sessionOwner` the moment the
   * session was opened (M-MOBILE-18, review mobile__gameux M-G). The session
   * row, its media ids and every later progress write belong to THAT server;
   * after an active-server switch the held handle can address nothing on the
   * new server — writing anyway is the cross-server id trap. Same drop law
   * as account drift: compare at every entry point, discard on drift.
   */
  private sessionGeneration = 0;
  /** Single in-flight session creation shared by concurrent callers. */
  private sessionCreation: Promise<string | null> | null = null;
  private lastReportMs = 0;
  /**
   * The send chain (mobile-native-025): a handle on the LAST armed leg —
   * in flight or queued behind the one in flight. Every POST the reporter
   * makes (a throttled tick, a forced play/pause transition, the teardown
   * flush) is serialized behind it instead of racing it or being swallowed
   * by it: force bypasses only the time throttle, never the wire order, so
   * the server sees positions in arm order and the last pre-unmount
   * position can never be clobbered by an older write still on the wire.
   * The chain never rejects — each leg swallows its own failure — so a
   * dead POST cannot jam every leg queued behind it.
   */
  private inFlight: Promise<void> = Promise.resolve();
  /** Legs armed but not yet settled — the "is the wire busy" read. */
  private legsPending = 0;
  /**
   * The freshest in-band progress, retained on EVERY reportable tick AHEAD of
   * the throttle (web S506 lineage): the unmount flush posts this even when
   * the player state has already been torn down.
   */
  private lastSnapshot: ProgressSnapshot | null = null;

  /**
   * Report a playback position. No-op when logged out, when the media length
   * is unknown (live streams report duration 0), or below the resume floor.
   * Throttled unless `force` (a pause/resume transition never waits on the
   * throttle — but it keeps its place in the wire order, queueing behind
   * the leg in flight rather than being dropped by it, mobile-native-025).
   */
  async report(snapshot: ProgressSnapshot, force = false): Promise<void> {
    const state = useAuthStore.getState();
    if (!state.isAuthenticated) {
      // A session belongs to an authenticated user — never aim a later
      // report at the previous account's session after a logout.
      this.forgetSession();
      return;
    }
    // Account or server moved WITHOUT any unauthenticated call in between
    // (the real Settings logout never reports before flipping users, and a
    // hub server switch never touches the auth store): a held session owned
    // by a different user id can only ever 403, and one opened on a server
    // we have since left can only mis-aim — drop it either way and open a
    // fresh one for the current account on the current server.
    const userId = state.user?.id ?? null;
    this.forgetSessionIfStale(userId);
    if (!(snapshot.durationSeconds > 0) || !(snapshot.positionSeconds > RESUME_MIN_SECONDS)) {
      return;
    }
    // Retain before any early return below: the freshest position must
    // survive even a tick that the throttle swallows.
    this.lastSnapshot = snapshot;
    const now = Date.now();
    if (!force && now - this.lastReportMs < REPORT_THROTTLE_MS) {
      return;
    }
    if (!force && this.legsPending > 0) {
      // A plain tick does NOT queue behind a slow POST — one checkpoint on
      // the wire is enough; the fresher position is retained above and the
      // next window carries it. Only force and the teardown flush append.
      return;
    }
    this.lastReportMs = now;
    const generation = useHubStore.getState().serverGeneration;
    // mobile-native-025: the forced arm APPENDS behind the leg in flight
    // instead of being dropped by it — the pause transition IS the resume
    // point and must reach the server, just never ahead of an older write.
    return this.enqueue(() => this.sendProgress(snapshot, userId, generation));
  }

  /**
   * Flush the final position on teardown (player unmount / quit): refresh the
   * retained snapshot from the LIVE position when it is still meaningful,
   * then force one report. Never creates a session just for the tail — a
   * title that never crossed the floor has nothing on the server to flush.
   */
  async flush(live?: ProgressSnapshot): Promise<void> {
    const state = useAuthStore.getState();
    if (!state.isAuthenticated) {
      return;
    }
    // Same account/server-switch law as report(): a tail for the previous
    // account is worthless (the server owns the session out) — drop it,
    // flush nothing. Same for a tail aimed at a server we have left.
    this.forgetSessionIfStale(state.user?.id ?? null);
    if (
      live !== undefined &&
      live.durationSeconds > 0 &&
      live.positionSeconds > RESUME_MIN_SECONDS
    ) {
      this.lastSnapshot = live;
    }
    if (this.sessionId === null || this.lastSnapshot === null) {
      return;
    }
    const snapshot = this.lastSnapshot;
    const sessionId = this.sessionId;
    const userId = state.user?.id ?? null;
    const generation = useHubStore.getState().serverGeneration;
    // mobile-native-025: the tail APPENDS behind the leg in flight. It used
    // to POST concurrently, so an older position still on the wire could
    // land AFTER the flush and leave the server resumed behind the point
    // the viewer actually stopped at.
    return this.enqueue(async () => {
      if (this.sessionId !== sessionId || this.staleDrift(userId, generation)) {
        // The account or server moved (or the user logged out) while this
        // tail waited behind the leg in flight — a stale tail is dropped.
        return;
      }
      try {
        await playbackManager.reportProgress(sessionId, progressBody(snapshot));
      } catch {
        // best-effort — a lost tail costs at most one throttle window of
        // progress; the last server checkpoint still resumes the title.
      }
    });
  }

  /**
   * Signal the natural end of playback → `/complete` with `reached_end: true`,
   * which marks the item watched, drops it from Continue Watching, and
   * finalizes watch-time stats. A safe no-op without a session (playback
   * never crossed the floor) — it never creates one just to finish.
   */
  async complete(mediaItemId: string): Promise<void> {
    const state = useAuthStore.getState();
    if (!state.isAuthenticated) {
      return;
    }
    // Never finalize on the previous account's session — see flush(). Same
    // for a session the server switch left behind.
    this.forgetSessionIfStale(state.user?.id ?? null);
    if (this.sessionId === null) {
      return;
    }
    try {
      await playbackManager.completeSession(this.sessionId, mediaItemId, true);
    } catch {
      // best-effort — the item just stays in Continue Watching; a later
      // report or another device reconciles. Must never crash the player.
    }
  }

  /** Drop all local state (logout, account switch, server switch, tests). Idempotent. */
  forgetSession(): void {
    this.sessionId = null;
    this.sessionOwner = null;
    this.sessionGeneration = 0;
    this.sessionCreation = null;
    this.lastSnapshot = null;
    this.lastReportMs = 0;
    // The send chain (mobile-native-025) deliberately survives a forget:
    // legs still queued drop THEMSELVES at the wire (the session-identity
    // and staleDrift checks), and breaking the chain here would let the
    // next arm race a leg still in flight.
  }

  /**
   * Forget the held/in-flight session when it belongs to a different account
   * than `userId` OR was opened on a different hub-server generation than
   * the app speaks now (M-MOBILE-18: its row and media ids do not exist on
   * the new server — committing or writing them would cross the streams).
   * A fresh session is then opened lazily by the next reportable tick (never
   * created merely to finish a stale flush/complete).
   */
  private forgetSessionIfStale(userId: string | null): void {
    const holdsSessionState = this.sessionId !== null || this.sessionCreation !== null;
    if (!holdsSessionState) {
      return;
    }
    if (
      userId !== this.sessionOwner ||
      useHubStore.getState().serverGeneration !== this.sessionGeneration
    ) {
      this.forgetSession();
    }
  }

  /**
   * Arm one serialized leg (mobile-native-025). With the wire idle the leg
   * starts synchronously NOW (the pre-existing timing, kept for the
   * session-mint guards); otherwise it appends behind the chain tail. The
   * chain promise never rejects — a failed leg must not jam every leg
   * queued behind it (best-effort by law).
   */
  private enqueue(send: () => Promise<void>): Promise<void> {
    this.legsPending += 1;
    const leg = (this.legsPending === 1 ? send() : this.inFlight.then(send))
      .catch(() => {
        // best-effort — the next checkpoint (or another device) covers a
        // lost leg; the chain stays armed for the ones behind it.
      })
      .finally(() => {
        this.legsPending -= 1;
      });
    this.inFlight = leg;
    return leg;
  }

  /**
   * True when the live account/server no longer match the stamps taken
   * when a leg was armed. A leg that queued behind a slow POST must not
   * deliver after a logout, an account switch or a hub-server switch — the
   * same drop law as the entry points, re-applied at the wire.
   */
  private staleDrift(userId: string | null, generation: number): boolean {
    const state = useAuthStore.getState();
    return (
      !state.isAuthenticated ||
      (state.user?.id ?? null) !== userId ||
      useHubStore.getState().serverGeneration !== generation
    );
  }

  /** One progress leg on the wire (throttled tick or forced transition). */
  private async sendProgress(
    snapshot: ProgressSnapshot,
    userId: string | null,
    generation: number,
  ): Promise<void> {
    if (this.staleDrift(userId, generation)) {
      return;
    }
    try {
      const sessionId = await this.ensureSession(userId);
      if (sessionId === null) {
        return;
      }
      await playbackManager.reportProgress(sessionId, progressBody(snapshot));
    } catch {
      // best-effort — the next checkpoint (or another device) covers it.
    }
  }

  private async ensureSession(userId: string | null): Promise<string | null> {
    if (this.sessionId !== null) {
      return this.sessionId;
    }
    if (this.sessionCreation === null) {
      this.sessionOwner = userId;
      this.sessionGeneration = useHubStore.getState().serverGeneration;
      const creation = this.createSession().finally(() => {
        // Only clear OUR slot — a forget (logout/switch) plus a newer
        // creation may already own it by the time this settles.
        if (this.sessionCreation === creation) {
          this.sessionCreation = null;
        }
      });
      this.sessionCreation = creation;
    }
    return this.sessionCreation;
  }

  private async createSession(): Promise<string | null> {
    const owner = this.sessionOwner;
    const generation = this.sessionGeneration;
    let sessionId: string | null;
    try {
      sessionId = await playbackManager.createSession({
        // Stable per-install id → the server reuses ONE session row for this
        // device (idempotent per `device_id`), same contract the web shell
        // and Roku use.
        deviceId: getCachedDeviceId(),
        deviceName: getDeviceName(),
        deviceType: Platform.OS === 'ios' ? 'ios' : 'android',
      });
    } catch {
      // A failed creation must not poison later plays: the next reportable
      // tick retries (throttle-gated), and no session means every other
      // method stays a no-op.
      return null;
    }
    if (
      this.sessionOwner !== owner ||
      useHubStore.getState().serverGeneration !== generation
    ) {
      // The account or the active server moved while this creation was in
      // flight — the freshly minted session belongs to the previous user, or
      // was opened against the server we have since left; committing it would
      // reintroduce exactly the stale-403 / cross-server trap these guards
      // exist to prevent. The hub read is LIVE on purpose: `this.sessionGeneration`
      // still holds the pre-switch stamp here (that is what made the capture
      // comparable), so only the live number can see the drift.
      return null;
    }
    this.sessionId = sessionId;
    return this.sessionId;
  }
}

export const playbackProgressReporter = new PlaybackProgressReporter();
