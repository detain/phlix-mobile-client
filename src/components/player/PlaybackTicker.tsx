/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// PlaybackTicker — the 1 Hz position island for PlayerScreen (S-ui-07).
//
// The native player reports playback position about once per second. When that
// value lives in PlayerScreen's own state, every tick re-renders the entire
// screen (hundreds of elements, memoized or not) just to move a seek bar thumb
// and two skip buttons. This island inverts ownership: the position lives HERE,
// in a small component that wraps only the position-dependent UI, and the
// parent screen re-renders only when its own state changes.
//
// The bridge is a PlaybackTick — a plain observable (get/set/subscribe) with no
// React state of its own. PlayerScreen publishes positions into it
// synchronously (no setState at the screen level at all); each mounted
// PlaybackTicker subscribes on commit and re-renders itself when the tick
// moves. Set-deduplicated: publishing the same position notifies nobody.
//
// Render-prop children so the island's commit drives `position` into exactly
// the elements that consume it (SkipButton currentTime, SeekBar currentTime) —
// everything else in the tree is unaware the clock is running.
import React, { useEffect, useState } from 'react';

export interface PlaybackTick {
  /** Latest published position in seconds. */
  get(): number;
  /** Publish a position; notifies subscribers only when the value changed. */
  set(position: number): void;
  /** Subscribe to position changes; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

export function createPlaybackTick(initial: number): PlaybackTick {
  let position = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => position,
    set: (next: number) => {
      if (next === position) {
        return;
      }
      position = next;
      listeners.forEach(listener => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

interface PlaybackTickerProps {
  tick: PlaybackTick;
  children: (position: number) => React.ReactNode;
}

export default function PlaybackTicker({ tick, children }: PlaybackTickerProps): React.ReactElement {
  const [position, setPosition] = useState(tick.get());

  useEffect(() => {
    // Re-read on notify rather than trusting the callback arg: the tick object
    // is the single source of truth and multiple publishers exist (native
    // progress, sync-play commands, local seeks).
    return tick.subscribe(() => setPosition(tick.get()));
  }, [tick]);

  return <>{children(position)}</>;
}
