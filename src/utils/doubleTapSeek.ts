/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/doubleTapSeek.ts
//
// MOB-S25 / MOB-43: double-tap the left/right edge of the player surface to
// seek -/+10s. Pure classifier so the gesture law is unit-testable without a
// renderer. Single-tap disambiguation: a tap in an EDGE zone is deferred by
// DOUBLE_TAP_WINDOW_MS (so a second tap can promote it to a seek instead of
// toggling the chrome); a tap in the CENTRE band toggles immediately. Chrome
// controls (SkipButton pill, ±15 buttons, top bar) are separate touchables
// layered above the surface, so they never reach this classifier.

export const DOUBLE_TAP_WINDOW_MS = 300;
export const DOUBLE_TAP_SEEK_SECONDS = 10;
/** Fraction of the surface width, per side, that counts as an edge zone. */
export const EDGE_ZONE_FRACTION = 0.3;

export type TapZone = 'left' | 'right' | 'center';

export type TapDecision =
  | { kind: 'toggle' }
  | { kind: 'defer' }
  | { kind: 'seek'; delta: number };

export function tapZone(x: number, width: number): TapZone {
  if (!(width > 0)) {
    return 'center';
  }
  const f = x / width;
  if (f <= EDGE_ZONE_FRACTION) {
    return 'left';
  }
  if (f >= 1 - EDGE_ZONE_FRACTION) {
    return 'right';
  }
  return 'center';
}

export interface LastTap {
  zone: TapZone;
  at: number;
}

/**
 * Decide what a tap means given the previous tap. `defer` = edge tap that
 * should become a chrome toggle only if no second tap lands in the window.
 */
export function classifyTap(
  x: number,
  width: number,
  now: number,
  last: LastTap | null,
): TapDecision {
  const zone = tapZone(x, width);
  if (zone === 'center') {
    return { kind: 'toggle' };
  }
  if (last && last.zone === zone && now - last.at <= DOUBLE_TAP_WINDOW_MS) {
    return {
      kind: 'seek',
      delta: zone === 'left' ? -DOUBLE_TAP_SEEK_SECONDS : DOUBLE_TAP_SEEK_SECONDS,
    };
  }
  return { kind: 'defer' };
}

export interface TapControllerDeps {
  /** Surface width at tap time. */
  getWidth: () => number;
  /** Chrome toggle (read lazily so a deferred toggle sees the latest closure). */
  onToggle: () => void;
  /** Relative seek in seconds (negative = back). */
  onSeek: (delta: number) => void;
  /**
   * MOB-S25: live / direct-URL streams have no seekable timeline, so edge
   * double-taps must not seek; every tap toggles the chrome immediately.
   */
  isLive: () => boolean;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface TapController {
  handleTap: (x: number | undefined) => void;
  dispose: () => void;
}

/**
 * The surface-tap state machine (last-tap memory + deferred-toggle timer),
 * factored out of PlayerScreen so the gesture/timer behaviour is testable
 * without a renderer.
 */
export function createTapController(deps: TapControllerDeps): TapController {
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let last: LastTap | null = null;
  let timer: unknown = null;

  const cancelTimer = () => {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  };

  return {
    handleTap(x) {
      const width = deps.getWidth();
      cancelTimer();
      if (deps.isLive()) {
        last = null;
        deps.onToggle();
        return;
      }
      // No coordinates (e.g. programmatic press) = centre tap.
      const px = x ?? width / 2;
      const at = now();
      const decision = classifyTap(px, width, at, last);
      if (decision.kind === 'seek') {
        last = null;
        deps.onSeek(decision.delta);
        return;
      }
      if (decision.kind === 'toggle') {
        last = null;
        deps.onToggle();
        return;
      }
      last = { zone: px < width / 2 ? 'left' : 'right', at };
      timer = setTimer(() => {
        timer = null;
        last = null;
        deps.onToggle();
      }, DOUBLE_TAP_WINDOW_MS);
    },
    dispose() {
      cancelTimer();
      last = null;
    },
  };
}

// ── S-mobile-once-55 (finding phlix-mobile-once-056): vertical edge swipes ──
//
// YouTube-style slide gestures on the player surface: a vertical drag in the
// LEFT half adjusts screen brightness, one in the RIGHT half adjusts volume;
// dragging UP increases, DOWN decreases, and a full-height drag spans the
// full 0..1 range. The gesture family lives with the tap classifier on
// purpose: same surface, same law (the classifier is pure so the behaviour
// is unit-testable without a renderer — PlayerScreen only wires responses).
//
// Coexistence with the double-tap classifier above: a swipe is only CLAIMED
// once the motion is vertical-dominant past VERTICAL_SWIPE_THRESHOLD_PX
// (|dy| must also beat |dx| by SWIPE_AXIS_RATIO). Until then the gesture
// surface does not take the responder, so plain taps and horizontal-dominant
// drags keep their existing meaning (chrome toggle / never a seek fight).

export const VERTICAL_SWIPE_THRESHOLD_PX = 20;
/** |dy| must exceed |dx| × this factor for the drag to count as vertical. */
export const SWIPE_AXIS_RATIO = 1.2;

export type SwipeChannel = 'brightness' | 'volume';

export interface VerticalSwipe {
  channel: SwipeChannel;
  /** Clamped 0..1 level for the channel at the current drag position. */
  value: number;
}

/** Which channel a horizontal position controls: left half brightness, right half volume. */
export function swipeChannel(startX: number, width: number): SwipeChannel {
  return width > 0 && startX < width / 2 ? 'brightness' : 'volume';
}

/**
 * Map a signed vertical delta onto a 0..1 level: dragging UP (negative dy)
 * raises the level; a full-height drag spans the whole range. Quantised to
 * hundredths so a live-prop re-render never churns sub-visible amounts.
 */
export function swipeValueFromDelta(
  startValue: number,
  dy: number,
  height: number,
): number {
  if (!(height > 0)) {
    return startValue;
  }
  const raw = Math.min(1, Math.max(0, startValue + -dy / height));
  return Math.round(raw * 100) / 100;
}

/**
 * Classify a responder drag against the swipe law. Returns null while the
 * motion has not clearly gone vertical — the caller must not claim the
 * responder until it does. `startX`/`startY` are the gesture origin (the
 * first sample of the drag), `pageX`/`pageY` the current touch position,
 * `width`/`height` the surface box, and `startValue` the channel's level at
 * gesture start (0..1).
 */
export function classifyVerticalSwipe(args: {
  startX: number;
  startY: number;
  pageX: number;
  pageY: number;
  width: number;
  height: number;
  startValue: number;
}): VerticalSwipe | null {
  const dx = args.pageX - args.startX;
  const dy = args.pageY - args.startY;
  if (Math.abs(dy) < VERTICAL_SWIPE_THRESHOLD_PX) {
    return null;
  }
  if (Math.abs(dy) <= Math.abs(dx) * SWIPE_AXIS_RATIO) {
    return null;
  }
  if (!(args.width > 0) || !(args.height > 0)) {
    return null;
  }
  return {
    channel: swipeChannel(args.startX, args.width),
    value: swipeValueFromDelta(args.startValue, dy, args.height),
  };
}
