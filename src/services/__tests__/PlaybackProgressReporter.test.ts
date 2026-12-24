/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/__tests__/PlaybackProgressReporter.test.ts
//
// The resume WRITE-path engine (review mobile__gameux C-1). PlayerScreen's
// wiring is pinned in the screen harness; everything the reporter OWNS lives
// here: the 30s resume floor, the 15s throttle with forced transitions, the
// lazy session (never created for sub-floor plays, never re-created merely to
// finish), the seconds→ticks conversion at the wire boundary, the retained
// snapshot flushed on teardown, the cross-account session reset on logout
// AND on a silent account switch (no unauthenticated call in between),
// and the best-effort law that no failure path ever throws or jams later
// reports.

import { playbackProgressReporter, RESUME_MIN_SECONDS } from '../PlaybackProgressReporter';
import { playbackManager } from '../../api/PlaybackManager';

jest.mock('../../api/PlaybackManager', () => ({
  playbackManager: {
    createSession: jest.fn(),
    reportProgress: jest.fn(),
    completeSession: jest.fn(),
  },
}));

jest.mock('../../api/deviceIdentity', () => ({
  getCachedDeviceId: jest.fn(() => 'device-uuid-1'),
  getDeviceName: jest.fn(() => 'Phlix Phone'),
}));

// Mutable auth latch — the reporter reads `getState()` per decision, like the
// real zustand store does. The `user.id` stamp is what binds a session to its
// owning account (review C17 r1: logout-from-Settings never fires an
// unauthenticated report, so id drift — not the flag — is the real guard).
const mockAuth = { isAuthenticated: true, user: { id: 'user-a' } };
jest.mock('../../stores/useAuthStore', () => ({
  useAuthStore: { getState: () => mockAuth },
}));

// Mutable hub latch — the reporter reads `getState()` per decision, exactly
// like the real zustand store (same idiom as the auth latch above). Bumping
// `serverGeneration` IS a hub server switch from the reporter's point of
// view (M-MOBILE-18, review mobile__gameux M-G: a session row minted on
// server A addresses NOTHING on server B).
const mockHub = { serverGeneration: 0 };
jest.mock('../../store/hubStore', () => ({
  useHubStore: { getState: () => mockHub },
}));

const mockCreate = playbackManager.createSession as jest.Mock;
const mockReport = playbackManager.reportProgress as jest.Mock;
const mockComplete = playbackManager.completeSession as jest.Mock;

const START = new Date('2026-10-29T12:00:00Z').getTime();

const snapshot = (over: Partial<Parameters<typeof playbackProgressReporter.report>[0]> = {}) => ({
  mediaItemId: 'm-1',
  positionSeconds: 120,
  durationSeconds: 600,
  paused: false,
  ...over,
});

beforeEach(() => {
  jest.useFakeTimers({ now: START });
  jest.clearAllMocks();
  mockAuth.isAuthenticated = true;
  mockAuth.user = { id: 'user-a' };
  mockHub.serverGeneration = 0;
  mockCreate.mockResolvedValue('sess-1');
  mockReport.mockResolvedValue(undefined);
  mockComplete.mockResolvedValue(undefined);
  playbackProgressReporter.forgetSession();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('PlaybackProgressReporter', () => {
  it('stays completely silent below the resume floor — no session, no POST', async () => {
    await playbackProgressReporter.report(snapshot({ positionSeconds: RESUME_MIN_SECONDS }));

    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockReport).not.toHaveBeenCalled();
  });

  it('the first reportable tick opens a device session and POSTs TICKS', async () => {
    await playbackProgressReporter.report(snapshot({ positionSeconds: 120.4 }));

    expect(mockCreate).toHaveBeenCalledWith({
      deviceId: 'device-uuid-1',
      deviceName: 'Phlix Phone',
      deviceType: 'ios',
    });
    expect(mockReport).toHaveBeenCalledWith('sess-1', {
      mediaItemId: 'm-1',
      positionTicks: 1_204_000_000, // 120.4s × 10^7, floored
      durationTicks: 6_000_000_000,
      isPaused: false,
    });
  });

  it('ticks inside the 15s window are throttled; the next window POSTs again', async () => {
    await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));
    expect(mockReport).toHaveBeenCalledTimes(1);

    await playbackProgressReporter.report(snapshot({ positionSeconds: 125 }));
    expect(mockReport).toHaveBeenCalledTimes(1);

    jest.setSystemTime(START + 15_000);
    await playbackProgressReporter.report(snapshot({ positionSeconds: 135 }));
    expect(mockReport).toHaveBeenCalledTimes(2);
    expect(mockReport).toHaveBeenLastCalledWith('sess-1', {
      mediaItemId: 'm-1',
      positionTicks: 1_350_000_000,
      durationTicks: 6_000_000_000,
      isPaused: false,
    });
  });

  it('forced reports (play/pause transitions) bypass the throttle', async () => {
    await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));
    await playbackProgressReporter.report(
      snapshot({ positionSeconds: 121, paused: true }),
      true,
    );

    expect(mockReport).toHaveBeenCalledTimes(2);
    expect(mockReport).toHaveBeenLastCalledWith('sess-1', {
      mediaItemId: 'm-1',
      positionTicks: 1_210_000_000,
      durationTicks: 6_000_000_000,
      isPaused: true,
    });
  });

  it('reuses ONE session across many reports (idempotent per device id)', async () => {
    await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));
    jest.setSystemTime(START + 16_000);
    await playbackProgressReporter.report(snapshot({ positionSeconds: 136 }));
    jest.setSystemTime(START + 32_000);
    await playbackProgressReporter.report(snapshot({ positionSeconds: 152 }));

    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockReport).toHaveBeenCalledTimes(3);
  });

  it('complete() finalizes on the SAME session and never creates one just to finish', async () => {
    // Sub-floor play → nothing to finalize.
    await playbackProgressReporter.complete('m-1');
    expect(mockComplete).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();

    // After a reportable tick → the explicit /complete signal (reached_end).
    await playbackProgressReporter.report(snapshot());
    await playbackProgressReporter.complete('m-1');
    expect(mockComplete).toHaveBeenCalledWith('sess-1', 'm-1', true);
    expect(mockCreate).toHaveBeenCalledTimes(1); // complete did NOT re-create
  });

  it('flush() forces the retained (or live) snapshot past the throttle', async () => {
    await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));
    expect(mockReport).toHaveBeenCalledTimes(1);

    // The quit happens 3s later — inside the throttle window; flush still lands.
    jest.setSystemTime(START + 3_000);
    await playbackProgressReporter.flush(snapshot({ positionSeconds: 123 }));
    expect(mockReport).toHaveBeenCalledTimes(2);
    expect(mockReport).toHaveBeenLastCalledWith('sess-1', {
      mediaItemId: 'm-1',
      positionTicks: 1_230_000_000,
      durationTicks: 6_000_000_000,
      isPaused: false,
    });
  });

  it('flush() falls back to the LAST RETAINED snapshot when the live read is stale', async () => {
    await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));
    // Teardown hands over a meaningless live read (live stream never does —
    // guard kept honest): retained 120s wins.
    await playbackProgressReporter.flush(snapshot({ positionSeconds: 5, durationSeconds: 0 }));

    expect(mockReport).toHaveBeenLastCalledWith('sess-1', {
      mediaItemId: 'm-1',
      positionTicks: 1_200_000_000,
      durationTicks: 6_000_000_000,
      isPaused: false,
    });
  });

  it('flush()/complete() without a session are no-ops (sub-floor plays)', async () => {
    await playbackProgressReporter.report(snapshot({ positionSeconds: 10 }));
    await playbackProgressReporter.flush(snapshot({ positionSeconds: 300 }));
    await playbackProgressReporter.complete('m-1');

    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockReport).not.toHaveBeenCalled();
    expect(mockComplete).not.toHaveBeenCalled();
  });

  it('logout drops the session handle — the next account never aims at it', async () => {
    await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));
    expect(mockCreate).toHaveBeenCalledTimes(1);

    mockAuth.isAuthenticated = false;
    await playbackProgressReporter.report(snapshot({ positionSeconds: 240 }));
    expect(mockReport).toHaveBeenCalledTimes(1); // no stray cross-account POST

    mockAuth.isAuthenticated = true;
    jest.setSystemTime(START + 16_000);
    await playbackProgressReporter.report(snapshot({ positionSeconds: 250 }));
    expect(mockCreate).toHaveBeenCalledTimes(2); // fresh session for the new login
    expect(mockReport).toHaveBeenCalledTimes(2);
  });

  it('account switch WITHOUT an unauthenticated call never aims at the previous session', async () => {
    mockCreate.mockResolvedValueOnce('sess-a').mockResolvedValueOnce('sess-b');

    // Account A plays past the floor: session S_A opens and receives the report.
    await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockReport).toHaveBeenLastCalledWith('sess-a', expect.anything());

    // The REAL logout flow (review C17 r1 issue 1): Settings logs out with the
    // player already unmounted — no report ever fires in the gap — and B signs
    // in inside the same JS process. The reporter never sees an
    // unauthenticated call; the only signal is a different stamped user id.
    mockAuth.user = { id: 'user-b' };

    await playbackProgressReporter.report(snapshot({ positionSeconds: 300 }));

    expect(mockCreate).toHaveBeenCalledTimes(2); // a FRESH session for B
    const aimedAt = mockReport.mock.calls.map((call) => call[0]);
    // Zero POSTs aimed at S_A after the switch: the stale handle is forgotten
    // (the server 403s every cross-account write, so aiming there is a
    // permanently-dead resume, silently swallowed).
    expect(aimedAt).toEqual(['sess-a', 'sess-b']);
  });

  it('flush()/complete() after a silent account switch aim nowhere', async () => {
    await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));
    expect(mockReport).toHaveBeenCalledTimes(1);

    mockAuth.user = { id: 'user-b' };

    await playbackProgressReporter.flush(snapshot({ positionSeconds: 590 }));
    await playbackProgressReporter.complete('m-1');

    expect(mockReport).toHaveBeenCalledTimes(1); // stale tail dropped
    expect(mockComplete).not.toHaveBeenCalled(); // stale completion dropped
    expect(mockCreate).toHaveBeenCalledTimes(1); // flush/complete still never create one
  });

  it('a failed session creation is swallowed and retried on a later window', async () => {
    mockCreate.mockRejectedValueOnce(new Error('offline'));

    await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));
    expect(mockReport).not.toHaveBeenCalled();

    jest.setSystemTime(START + 16_000);
    await playbackProgressReporter.report(snapshot({ positionSeconds: 136 }));
    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(mockReport).toHaveBeenCalledTimes(1);
  });

  it('a failed progress POST is swallowed and never jams later reports', async () => {
    mockReport.mockRejectedValueOnce(new Error('500'));

    await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));
    jest.setSystemTime(START + 16_000);
    await playbackProgressReporter.report(snapshot({ positionSeconds: 136 }));

    expect(mockReport).toHaveBeenCalledTimes(2);
  });

  it('unknown duration (live) is never reported', async () => {
    await playbackProgressReporter.report(snapshot({ positionSeconds: 300, durationSeconds: 0 }));

    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockReport).not.toHaveBeenCalled();
  });

  // ── mobile-native-025: the send chain — nothing overtakes, nothing is ──
  // ── swallowed by the leg in flight. Force bypasses only the throttle.  ──
  describe('serialization behind the in-flight leg (mobile-native-025)', () => {
    /** Stall the NEXT reportProgress POST; returns its release handle. */
    const stallNextPost = () => {
      let release: () => void = () => undefined;
      mockReport.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      );
      return () => release();
    };

    /** Let armed microtasks run (the stalled POST actually hitting the wire). */
    const settle = () => jest.advanceTimersByTimeAsync(0);

    /** The positions posted, in CALL order — the wire's own receipt log. */
    const postedTicks = () =>
      mockReport.mock.calls.map((call) => call[1].positionTicks as number);

    it('the last pre-unmount position is transmitted despite a slow in-flight POST, and lands LAST', async () => {
      await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));

      // Second window: the tick POST goes out and stalls on the wire.
      const release = stallNextPost();
      jest.setSystemTime(START + 16_000);
      const slowLeg = playbackProgressReporter.report(snapshot({ positionSeconds: 136 }));
      await settle();
      expect(mockReport).toHaveBeenCalledTimes(2);

      // The viewer quits while that POST is still stalled. The old code
      // posted this tail CONCURRENTLY — an HTTP/2-less server could apply
      // it first and leave resume behind 590s; the flush must instead park
      // behind the in-flight leg.
      let tailSettled = false;
      const tail = playbackProgressReporter
        .flush(snapshot({ positionSeconds: 590 }))
        .then(() => {
          tailSettled = true;
        });
      await settle();
      expect(tailSettled).toBe(false); // parked behind the slow leg…
      expect(mockReport).toHaveBeenCalledTimes(2); // …and never raced past it

      release();
      await slowLeg;
      await tail;

      expect(mockReport).toHaveBeenCalledTimes(3);
      // Monotonic: the freshest (pre-unmount) position is transmitted last.
      expect(postedTicks()).toEqual([1_200_000_000, 1_360_000_000, 5_900_000_000]);
    });

    it('a forced transition appends behind the leg in flight instead of being dropped by it', async () => {
      await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));

      const release = stallNextPost();
      jest.setSystemTime(START + 16_000);
      const slowLeg = playbackProgressReporter.report(snapshot({ positionSeconds: 136 }));
      await settle();
      expect(mockReport).toHaveBeenCalledTimes(2);

      // Pause mid-stall: the old `inFlight` boolean swallowed this arm —
      // the resume point never reached the server. Force bypasses the
      // throttle, not the wire order: it queues, it does not race.
      const forced = playbackProgressReporter.report(
        snapshot({ positionSeconds: 140, paused: true }),
        true,
      );
      await settle();
      expect(mockReport).toHaveBeenCalledTimes(2); // queued behind the slow leg

      release();
      await slowLeg;
      await forced;

      expect(mockReport).toHaveBeenCalledTimes(3);
      expect(postedTicks()).toEqual([1_200_000_000, 1_360_000_000, 1_400_000_000]);
      expect(mockReport.mock.calls[2][1].isPaused).toBe(true);
    });

    it('a tail parked behind a slow POST is dropped if the account moves while it waits', async () => {
      await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));

      const release = stallNextPost();
      jest.setSystemTime(START + 16_000);
      const slowLeg = playbackProgressReporter.report(snapshot({ positionSeconds: 136 }));
      await settle();
      const tail = playbackProgressReporter.flush(snapshot({ positionSeconds: 590 }));

      // Silent account switch WHILE the tail is queued — the drop law is
      // re-checked at the wire, not only at the arm.
      mockAuth.user = { id: 'user-b' };

      release();
      await slowLeg;
      await tail;

      expect(mockReport).toHaveBeenCalledTimes(2); // stale tail never posted
      expect(postedTicks()).toEqual([1_200_000_000, 1_360_000_000]);
    });

    it('a failed leg never jams the legs queued behind it (best-effort chain)', async () => {
      await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));

      // The stalled leg now fails outright; the flush queued behind it must
      // still run — a dead POST cannot poison the whole chain.
      mockReport.mockImplementationOnce(() => Promise.reject(new Error('500')));
      jest.setSystemTime(START + 16_000);
      const slowLeg = playbackProgressReporter.report(snapshot({ positionSeconds: 136 }));
      const tail = playbackProgressReporter.flush(snapshot({ positionSeconds: 590 }));

      await slowLeg;
      await tail;

      expect(mockReport).toHaveBeenCalledTimes(3);
      expect(postedTicks()[2]).toBe(5_900_000_000); // tail ran after the dead leg
    });

    it('plain ticks do not pile up behind a slow POST — one checkpoint is enough', async () => {
      await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));

      const release = stallNextPost();
      jest.setSystemTime(START + 16_000);
      const slowLeg = playbackProgressReporter.report(snapshot({ positionSeconds: 136 }));
      await settle();

      // Later windows while the wire is busy: unforced arms are dropped
      // (the freshest position stays RETAINED for the flush), so a slow
      // server can never grow the queue without bound.
      jest.setSystemTime(START + 32_000);
      await playbackProgressReporter.report(snapshot({ positionSeconds: 152 }));
      jest.setSystemTime(START + 48_000);
      await playbackProgressReporter.report(snapshot({ positionSeconds: 168 }));
      expect(mockReport).toHaveBeenCalledTimes(2);

      release();
      await slowLeg;

      // And the retained freshest still wins the teardown tail.
      await playbackProgressReporter.flush();
      expect(postedTicks()).toEqual([1_200_000_000, 1_360_000_000, 1_680_000_000]);
    });
  });

  // ── M-MOBILE-18 (review mobile__gameux M-G): the cross-server write trap ──
  // Same drift law as the account switch above, one axis later: the session
  // handle, its media ids and every queued progress write belong to the
  // hub server generation that MINTED them. After a switch, aiming any of
  // them at the new server is a 404 at best and an unrelated same-id
  // title's history at worst — the reporter must drop, never deliver.
  describe('hub server switch (M-MOBILE-18)', () => {
    it('a switch mid-playback drops the held session — the next tick opens a FRESH one', async () => {
      mockCreate.mockResolvedValueOnce('sess-a').mockResolvedValueOnce('sess-b');

      await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));
      expect(mockReport).toHaveBeenLastCalledWith('sess-a', expect.anything());

      // The user switches servers while the video keeps playing.
      mockHub.serverGeneration = 1;

      jest.setSystemTime(START + 16_000);
      await playbackProgressReporter.report(snapshot({ positionSeconds: 300 }));

      expect(mockCreate).toHaveBeenCalledTimes(2); // fresh session on the NEW server
      const aimedAt = mockReport.mock.calls.map((call) => call[0]);
      expect(aimedAt).toEqual(['sess-a', 'sess-b']); // zero writes to the orphan
    });

    it('flush()/complete() after a switch aim nowhere (stale tails dropped, never resurrected)', async () => {
      await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));
      expect(mockReport).toHaveBeenCalledTimes(1);

      // Player unmounts AFTER the switch: the teardown flush and the
      // completion tail belong to a session the new server never hosted.
      mockHub.serverGeneration = 1;
      await playbackProgressReporter.flush(snapshot({ positionSeconds: 590 }));
      await playbackProgressReporter.complete('m-1');

      expect(mockReport).toHaveBeenCalledTimes(1); // stale tail dropped
      expect(mockComplete).not.toHaveBeenCalled(); // stale completion dropped
      expect(mockCreate).toHaveBeenCalledTimes(1); // tails never create one
    });

    it('a session mint whose create POST crosses a switch is never committed', async () => {
      let resolveCreate: (id: string) => void = () => undefined;
      mockCreate.mockImplementationOnce(
        () => new Promise<string>((resolve) => (resolveCreate = resolve)),
      );

      const firstReport = playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));
      // The switch lands WHILE the POST /sessions is in flight:
      mockHub.serverGeneration = 7;
      resolveCreate('sess-ghost');
      await firstReport; // the commit guard must discard the ghost handle…

      jest.setSystemTime(START + 16_000);
      await playbackProgressReporter.report(snapshot({ positionSeconds: 136 }));

      const aimedAt = mockReport.mock.calls.map((call) => call[0]);
      expect(aimedAt).not.toContain('sess-ghost'); // …and nothing writes to it, EVER
      expect(mockCreate).toHaveBeenCalledTimes(2); // a clean session on the new server
    });

    it('a constant generation across many reports reuses ONE session (no over-clearing)', async () => {
      await playbackProgressReporter.report(snapshot({ positionSeconds: 120 }));
      jest.setSystemTime(START + 16_000);
      await playbackProgressReporter.report(snapshot({ positionSeconds: 136 }));

      expect(mockCreate).toHaveBeenCalledTimes(1);
      expect(mockReport).toHaveBeenCalledTimes(2);
    });
  });
});
