import {
  classifyTap,
  classifyVerticalSwipe,
  createTapController,
  swipeChannel,
  swipeValueFromDelta,
  tapZone,
  DOUBLE_TAP_WINDOW_MS,
} from '../doubleTapSeek';

describe('doubleTapSeek', () => {
  it('zones the surface', () => {
    expect(tapZone(10, 1000)).toBe('left');
    expect(tapZone(500, 1000)).toBe('center');
    expect(tapZone(950, 1000)).toBe('right');
    expect(tapZone(5, 0)).toBe('center');
  });

  it('centre tap toggles immediately', () => {
    expect(classifyTap(500, 1000, 0, null)).toEqual({ kind: 'toggle' });
  });

  it('first edge tap defers', () => {
    expect(classifyTap(50, 1000, 0, null)).toEqual({ kind: 'defer' });
  });

  it('double tap on edges seeks -/+10', () => {
    expect(classifyTap(50, 1000, 200, { zone: 'left', at: 0 })).toEqual({ kind: 'seek', delta: -10 });
    expect(classifyTap(950, 1000, 200, { zone: 'right', at: 0 })).toEqual({ kind: 'seek', delta: 10 });
  });

  it('slow second tap or opposite edge does not seek', () => {
    expect(classifyTap(50, 1000, DOUBLE_TAP_WINDOW_MS + 1, { zone: 'left', at: 0 })).toEqual({ kind: 'defer' });
    expect(classifyTap(950, 1000, 100, { zone: 'left', at: 0 })).toEqual({ kind: 'defer' });
  });
});

describe('createTapController (MOB-S25 gesture/timer behaviour)', () => {
  function harness(isLive = false) {
    let t = 0;
    let timerFn: (() => void) | null = null;
    let timerHandle = 0;
    const calls = { toggle: 0, seeks: [] as number[], cleared: 0 };
    const c = createTapController({
      getWidth: () => 1000,
      onToggle: () => { calls.toggle++; },
      onSeek: (d: number) => { calls.seeks.push(d); },
      isLive: () => isLive,
      now: () => t,
      setTimer: (fn: () => void) => { timerFn = fn; return ++timerHandle; },
      clearTimer: () => { calls.cleared++; timerFn = null; },
    });
    return { c, calls, advance: (ms: number) => { t += ms; }, fire: () => timerFn?.(), pending: () => timerFn !== null };
  }

  it('centre tap toggles at once with no timer', () => {
    const h = harness();
    h.c.handleTap(500);
    expect(h.calls.toggle).toBe(1);
    expect(h.pending()).toBe(false);
  });

  it('a lone edge tap defers, then toggles when the window elapses', () => {
    const h = harness();
    h.c.handleTap(50);
    expect(h.calls.toggle).toBe(0);
    expect(h.pending()).toBe(true);
    h.fire();
    expect(h.calls.toggle).toBe(1);
  });

  it('a second edge tap in-window seeks and cancels the pending toggle', () => {
    const h = harness();
    h.c.handleTap(50);
    h.advance(100);
    h.c.handleTap(60);
    expect(h.calls.seeks).toEqual([-10]);
    expect(h.pending()).toBe(false);
    h.fire();
    expect(h.calls.toggle).toBe(0);
  });

  it('opposite edges and late second taps never seek', () => {
    const h = harness();
    h.c.handleTap(50);
    h.advance(100);
    h.c.handleTap(950);
    expect(h.calls.seeks).toEqual([]);
    h.advance(DOUBLE_TAP_WINDOW_MS + 1);
    h.c.handleTap(950);
    expect(h.calls.seeks).toEqual([]);
  });

  it('a centre tap during the window cancels the deferred toggle (no double toggle)', () => {
    const h = harness();
    h.c.handleTap(50);
    h.c.handleTap(500);
    expect(h.calls.toggle).toBe(1);
    h.fire();
    expect(h.calls.toggle).toBe(1);
  });

  it('dispose cancels a pending deferred toggle', () => {
    const h = harness();
    h.c.handleTap(50);
    h.c.dispose();
    h.fire();
    expect(h.calls.toggle).toBe(0);
  });

  it('live streams: edge double-tap never seeks, every tap toggles immediately', () => {
    const h = harness(true);
    h.c.handleTap(50);
    h.c.handleTap(50);
    expect(h.calls.seeks).toEqual([]);
    expect(h.calls.toggle).toBe(2);
    expect(h.pending()).toBe(false);
  });
});

// ── S-mobile-once-55: vertical edge-swipe law (pure) ───────────────────────
// The same philosophy as the tap classifier above: the LEVEL decision is a
// pure function so the behaviour is pinned without a renderer; PlayerScreen
// only wires responder responses to it.
describe('S-mobile-once-55 vertical swipe law', () => {
  it('zones the width: left half brightness, right half volume', () => {
    expect(swipeChannel(10, 400)).toBe('brightness');
    expect(swipeChannel(199, 400)).toBe('brightness');
    expect(swipeChannel(200, 400)).toBe('volume'); // exact midline is volume
    expect(swipeChannel(390, 400)).toBe('volume');
    expect(swipeChannel(100, 0)).toBe('volume'); // degenerate box: never brightness
  });

  it('claims only a vertical-dominant drag past the threshold', () => {
    const base = { startX: 300, startY: 700, width: 400, height: 800, startValue: 1 };
    expect(classifyVerticalSwipe({ ...base, pageX: 300, pageY: 719 })).toBeNull(); // dy < 20
    expect(classifyVerticalSwipe({ ...base, pageX: 300, pageY: 720 })).toEqual({
      channel: 'volume',
      value: 0.98, // 1 − 20/800 = 0.975 → quantised
    });
    expect(classifyVerticalSwipe({ ...base, pageX: 340, pageY: 740 })).toBeNull(); // 40 ≤ 40×1.2
    expect(classifyVerticalSwipe({ ...base, pageX: 301, pageY: 740 })).not.toBeNull(); // vertical
    expect(classifyVerticalSwipe({ ...base, pageX: 300, pageY: 640 })).toEqual({
      channel: 'volume',
      value: 1, // dragging UP raises; clamp caps it
    });
    // Left half of the same box rides the brightness channel:
    expect(classifyVerticalSwipe({ ...base, startX: 100, pageX: 100, pageY: 760 })).toEqual({
      channel: 'brightness',
      value: 0.93, // startValue 1 (the arg, not the session baseline here)
    });
  });

  it('never claims without a real layout box (zero width/height)', () => {
    expect(
      classifyVerticalSwipe({
        startX: 0, startY: 0, pageX: 0, pageY: -60, width: 0, height: 800, startValue: 0.5,
      }),
    ).toBeNull();
    expect(
      classifyVerticalSwipe({
        startX: 0, startY: 0, pageX: 0, pageY: -60, width: 400, height: 0, startValue: 0.5,
      }),
    ).toBeNull();
  });

  it('up raises, down lowers, clamps to 0..1, quantises to hundredths', () => {
    expect(swipeValueFromDelta(0.5, -400, 800)).toBe(1); // half-height up maxes out
    expect(swipeValueFromDelta(0.5, 400, 800)).toBe(0); // half-height down bottoms out
    expect(swipeValueFromDelta(0.9, -400, 800)).toBe(1); // clamp top
    expect(swipeValueFromDelta(0.1, 400, 800)).toBe(0); // clamp bottom
    expect(swipeValueFromDelta(0.5, -33, 800)).toBe(0.54); // 0.54125 → hundredths
    expect(swipeValueFromDelta(0.25, 0, 800)).toBe(0.25); // no motion: held
    expect(swipeValueFromDelta(0.4, 10, 0)).toBe(0.4); // degenerate height: held
  });
});
