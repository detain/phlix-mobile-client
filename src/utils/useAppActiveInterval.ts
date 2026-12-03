/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/useAppActiveInterval.ts
//
// S-ui-41 (phlix-mobile-ui-072): every screen-level poll in this app (cast
// status, library scan status, slideshow advance, sleep-timer countdown, the
// session pill's liveness read) ran on a bare setInterval. iOS suspends JS
// timers only when the app is fully backgrounded, but between "user left" and
// "OS froze us" — and throughout the background-refresh windows — those ticks
// keep issuing network requests against stale intent: a cast screen nobody is
// looking at polls every 2.5 s, a slideshow keeps scrolling an invisible
// FlatList. App.tsx already owns the AppState discipline for the SyncPlay
// heartbeat (teardown on 'background', resume on 'active', 'inactive'
// deliberately NOT a trigger because it also fires for transient
// interruptions — notification shade, incoming call, control centre); this
// hook generalises that exact idiom so each poll site stops re-implementing
// (and each site's re-implementation stops drifting from) it.
//
// Contract:
//   - enabled=false  → never armed (the caller's own gate: active device,
//                      visible pill, running timer…); flips to true → arm.
//   - AppState 'background' → the interval is torn down; work is SKIPPED.
//   - AppState 'active'    → re-armed; work RESUMES on the next tick.
//   - AppState 'inactive'  → neither: App.tsx's documented law.
//   - The callback is read through a latest-ref slot, so re-renders never
//     re-arm the timer and a stale closure can never capture old props.
//
// Tests pin the fake-AppState law in
// src/__tests__/utils/useAppActiveInterval.test.ts; real backgrounding
// behavior is device-only by nature (same class as App.tsx's heartbeat test).

import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

/**
 * Runs `callback` on an interval only while `enabled` AND the app is not
 * backgrounded. Teardown happens on the AppState 'background' event and on
 * any dependency change/unmount; resume happens on 'active'.
 *
 * @param callback   the work to perform on each tick (latest-ref read)
 * @param intervalMs tick period; a change re-arms the interval at the new rate
 * @param enabled    caller-side gate — false means fully disarmed
 */
export function useAppActiveInterval(
  callback: () => void,
  intervalMs: number,
  enabled: boolean
): void {
  // Latest-callback ref: the arm effect must NOT depend on callback identity,
  // or every parent re-render would restart the tick clock.
  const callbackRef = useRef(callback);
  useEffect(() => {
    callbackRef.current = callback;
  });

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let timer: ReturnType<typeof setInterval> | null = null;

    const arm = () => {
      if (timer !== null) {
        return;
      }
      timer = setInterval(() => {
        callbackRef.current();
      }, intervalMs);
    };
    const disarm = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };

    // Mount-time gate: an interval must never fire its first tick into a
    // background app (e.g. a screen mounted while headless/deferred).
    if (AppState.currentState !== 'background') {
      arm();
    }

    // App.tsx's law verbatim: 'background' tears down, 'active' resumes,
    // 'inactive' is deliberately NOT a trigger (transient interruptions are
    // not abandonment — pausing on them would churn the polls the app most
    // needs live, e.g. a returning user's status badge).
    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'background') {
        disarm();
      } else if (status === 'active') {
        arm();
      }
    });

    return () => {
      subscription.remove();
      disarm();
    };
  }, [enabled, intervalMs]);
}

export default useAppActiveInterval;
