/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/TranscodeManager.ts
/* eslint-disable no-void -- `void` marks intentional fire-and-forget polling promises */
import { AppState } from 'react-native';
import apiClient from './client';
import { isTranscodeStatusValue } from '../types/playback';
import type {
  Rendition,
  TranscodeJob,
  TranscodeStatus,
  TranscodeStatusValue,
  TranscodeSubtitle,
} from '../types/playback';

export interface PrepareOptions {
  /** Optional transcode profile override (`?profile=`). */
  profile?: string;
  /** Progress callback (0-100) called on each poll while encoding. */
  onProgress?: (progress: number) => void;
  /** Overall bound on prepare polling. Default ~120s. */
  maxWaitMs?: number;
  /** Poll interval. Default 1500ms. */
  pollIntervalMs?: number;
}

export interface PrepareResult {
  /** ABSOLUTE signed HLS master URL — play directly (bypasses axios baseURL). */
  masterUrl: string;
  /** Signed VTT subtitle tracks discovered during transcode. */
  subtitles: TranscodeSubtitle[];
  /**
   * The playable ABR quality ladder (server A7 `variants[]`), highest-first.
   * Empty `[]` when the server is legacy/pre-ABR (client falls back to Auto-only
   * native ABR on `masterUrl`). Feeds the mobile `QualityMenu` (G3).
   */
  variants: Rendition[];
}

/** A cancellable, polling prepare handle. */
export interface PrepareHandle {
  /** Resolves with the ready HLS master URL + subtitles; rejects on failure/timeout/cancel. */
  promise: Promise<PrepareResult>;
  /**
   * Stop polling (e.g. on screen unmount).
   *
   * mobile-data-041 contract note: cancel() REJECTS a still-pending promise
   * by contract (`Transcode preparation cancelled`) — it does not silently
   * settle it. The CALLER owns the catch: await `handle.promise` inside a
   * try/catch (or attach a `.catch()` before calling `cancel()`) and treat
   * that rejection as the expected unmount outcome, never an error to
   * surface. A fire-and-forget `void handle.promise` at a call site is an
   * unhandled-rejection bug AT THE CALL SITE, not in the manager.
   */
  cancel: () => void;
  /**
   * S-mdata-038 (finding mobile-data-034): the master re-mint seam.
   *
   * The signed master/variant URLs inside a resolved `PrepareResult` are
   * one-shot artifacts: when the HLS master itself 404/403s mid-play (the
   * playlist signature outliving its TTL), the caller re-stamps fresh bytes
   * through this method instead of remounting the player. It runs the SAME
   * prepare ladder for the SAME item with the SAME options and returns a
   * NEW handle — the server reuses the finished job, so the ladder normally
   * short-circuits on the start response (one POST, no re-encode); if the
   * job has since been evicted, the new ladder re-encodes and polls exactly
   * like a first prepare. The old handle is untouched: a settled promise
   * stays settled.
   *
   * The returned handle is a full prepare handle, and the SAME ownership
   * laws apply: the CALLER adopts it for its lifecycle (cancel on unmount,
   * own the catch per the cancel() note above). Sequence-guarding is the
   * CALLER's rail law, not this primitive's: rePrepare() is stateless and
   * repeatable; "at most one re-mint per expiry episode" is enforced where
   * the errors arrive (PlayerScreen's error rail).
   */
  rePrepare: () => PrepareHandle;
}

const DEFAULT_POLL_INTERVAL_MS = 1500;
const DEFAULT_MAX_WAIT_MS = 120_000;

class TranscodeManager {
  /**
   * Start (or reuse) a transcode job → POST /api/v1/media/{id}/transcode.
   * NO body — the server picks the profile from the X-Phlix-Device-Type header
   * (sent globally by client.ts). `?profile=` is appended only when provided.
   * `master_url`/`hls_url` come back ABSOLUTE + signed. `dash_url` is always
   * present as `string | null` — server S59 restored it (signed
   * `/dash/{job}/manifest.mpd` when the job published a manifest, null for an
   * mpegts job; see `TranscodeJob`). A server may also report the optional
   * `playlist_ready` here (data-041); `prepare()` uses it to skip the first
   * poll when present, and treats its absence as "not ready yet".
   */
  async startTranscode(itemId: string, profile?: string): Promise<TranscodeJob> {
    const params = profile ? { profile } : undefined;
    return apiClient.post<TranscodeJob>(
      `/media/${encodeURIComponent(itemId)}/transcode`,
      undefined,
      params ? { params } : undefined,
    );
  }

  /** Poll a job → GET /api/v1/transcode/{jobId}/status. */
  async getStatus(jobId: string): Promise<TranscodeStatus> {
    return apiClient.get<TranscodeStatus>(`/transcode/${encodeURIComponent(jobId)}/status`);
  }

  /**
   * Start a transcode and poll its status until the HLS playlist is ready,
   * returning the signed master URL + subtitle tracks. Throws on a failed job
   * or timeout. The returned handle exposes `cancel()` so a screen can stop
   * polling on unmount.
   */
  prepare(itemId: string, opts: PrepareOptions = {}): PrepareHandle {
    const pollIntervalMs = opts.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    const maxWaitMs = opts.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;

    let cancelled = false;
    let jobId = '';
    let timer: ReturnType<typeof setTimeout> | null = null;
    let rejectOuter: ((reason: Error) => void) | null = null;
    // mobile-data-041: the AppState 'change' subscription the ladder keeps for
    // the lifetime of the promise; removed on every settle path below.
    let unsubscribeResume: (() => void) | null = null;
    // The ladder can arrive on the start response and/or any status poll; keep
    // the most recent non-empty list so the resolved result always carries it.
    let lastVariants: Rendition[] = [];

    const clearTimer = (): void => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const isReady = (status: string, playlistReady: boolean): boolean =>
      status === 'ready' || playlistReady;

    const promise = new Promise<PrepareResult>((resolve, reject) => {
      rejectOuter = reject;
      // Wall-clock bound on FOREGROUND waiting only — see the AppState
      // rebasing below (mobile-data-041).
      let deadline = Date.now() + maxWaitMs;
      // The most recent master URL seen (start response or any poll); the
      // resume leg needs it outside the recursion, so it lives at this scope.
      let lastMasterUrl = '';

      const settle = (): void => {
        clearTimer();
        if (unsubscribeResume) {
          unsubscribeResume();
          unsubscribeResume = null;
        }
      };

      // mobile-data-033: the wire is untrusted at RUNTIME — the narrowed
      // `TranscodeStatusValue` union types known statuses, this gate rejects
      // at the FIRST unrecognized one, naming it, instead of letting the
      // ladder poll a renamed or garbage status silently to the deadline.
      // The verbatim string is copied onto `status_raw` (a separate field, so
      // the union never re-widens to `| string`) before the value is narrowed.
      const gateStatus = <T extends { status: unknown; status_raw?: string }>(
        reply: T,
      ): T & { status: TranscodeStatusValue; status_raw: string } => {
        const raw = typeof reply.status === 'string' ? reply.status : String(reply.status);
        if (!isTranscodeStatusValue(raw)) {
          throw new Error(
            `Unrecognized transcode status from server: '${raw}'`,
          );
        }
        return { ...reply, status: raw, status_raw: raw };
      };

      const finishReady = (
        masterUrl: string,
        subtitles: TranscodeSubtitle[],
      ): void => {
        settle();
        if (!masterUrl) {
          reject(new Error('Transcode ready but no master URL was returned'));
          return;
        }
        resolve({ masterUrl, subtitles: subtitles ?? [], variants: lastVariants });
      };

      // Remember the ladder off any response that carries one (start or poll).
      const rememberVariants = (variants?: Rendition[] | null): void => {
        if (Array.isArray(variants) && variants.length > 0) {
          lastVariants = variants;
        }
      };

      const poll = async (): Promise<void> => {
        if (cancelled) {
          return;
        }
        try {
          const status = gateStatus(await this.getStatus(jobId));
          if (cancelled) {
            return;
          }
          rememberVariants(status.variants);
          opts.onProgress?.(status.progress);

          if (status.status === 'failed') {
            settle();
            reject(new Error('Transcode failed'));
            return;
          }
          if (isReady(status.status, status.playlist_ready)) {
            finishReady(status.master_url || lastMasterUrl, status.subtitles);
            return;
          }
          if (Date.now() >= deadline) {
            settle();
            reject(new Error('Transcode timed out while preparing playback'));
            return;
          }
          timer = setTimeout(() => {
            void poll();
          }, pollIntervalMs);
        } catch (err) {
          settle();
          reject(err instanceof Error ? err : new Error('Transcode status check failed'));
        }
      };

      // mobile-data-041: a backgrounded iOS app freezes the JS context — the
      // setTimeout chain stops while the wall clock keeps running, so a job
      // the server finished while we slept used to hit `Date.now() >=
      // deadline` on the first post-resume check and time out a COMPLETED
      // transcode. The ladder therefore subscribes to AppState: 'background'
      // disarms the tick and marks the suspension; 'active' rebases the
      // deadline by the suspended span (only foreground time counts against
      // maxWaitMs) and takes ONE immediate status leg before any further
      // deadline math runs — the ready job short-circuits on that leg.
      // 'inactive' is deliberately NOT a trigger (App.tsx's heartbeat law,
      // same as useAppActiveInterval).
      let suspendedAt: number | null = null;
      const resumeSub = AppState.addEventListener('change', (state) => {
        if (cancelled) {
          return;
        }
        if (state === 'background') {
          if (suspendedAt === null) {
            suspendedAt = Date.now();
          }
          clearTimer();
        } else if (state === 'active' && suspendedAt !== null) {
          deadline += Date.now() - suspendedAt;
          suspendedAt = null;
          // Immediate leg, replacing any timer the in-flight poll re-armed.
          clearTimer();
          if (jobId !== '') {
            void poll();
          }
        }
      });
      unsubscribeResume = resumeSub.remove;

      // Kick off: start the job, then poll. A reused/already-ready job
      // short-circuits, and so does one whose start response already reports
      // `playlist_ready: true` (data-041) — no forced first poll. An absent
      // field keeps the poll path (current servers never send it at start).
      void (async () => {
        try {
          const job = gateStatus(await this.startTranscode(itemId, opts.profile));
          if (cancelled) {
            return;
          }
          jobId = job.job_id;
          lastMasterUrl = job.master_url;
          rememberVariants(job.variants);
          if (job.status === 'failed') {
            settle();
            reject(new Error('Transcode failed'));
            return;
          }
          if (isReady(job.status, job.playlist_ready === true)) {
            finishReady(job.master_url, job.subtitles);
            return;
          }
          void poll();
        } catch (err) {
          settle();
          reject(err instanceof Error ? err : new Error('Failed to start transcode'));
        }
      })();
    });

    return {
      promise,
      cancel: () => {
        cancelled = true;
        clearTimer();
        if (unsubscribeResume) {
          unsubscribeResume();
          unsubscribeResume = null;
        }
        rejectOuter?.(new Error('Transcode preparation cancelled'));
      },
      // S-mdata-038 (finding mobile-data-034): the master re-mint seam is a
      // fresh prepare of the SAME item with the SAME options — the ladder is
      // stateless by design, so the caller (which owns the sequence guard)
      // simply adopts the new handle. `this.prepare` is called dynamically
      // so a manager subclass/test double stays in the loop.
      rePrepare: () => this.prepare(itemId, opts),
    };
  }
}

export const transcodeManager = new TranscodeManager();
export default transcodeManager;
