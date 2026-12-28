/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/components/player/SeekBar.test.tsx
//
// Gate category [S-mui-016 / finding mobile-ui-018]: the source-read legs in
// this suite are STRUCTURAL conduit + absence-census pins (wiring and
// attribute laws a mock tree cannot convict); the behavioral laws are driven
// directly by the rest of the file.
//
// M-MOBILE-13 (review mobile__gameux): the seek bar was decorative UI over a
// real control surface — `onSeek` was destructured as `_onSeek` and the bar
// carried no responders, so dragging did NOTHING. These tests pin the cure:
//
//   1. the track captures the RN responder once measurable + seekable,
//   2. a drag PREVIEWS the drag position and seeks ZERO times until release,
//   3. the ticker (currentTime prop) cannot repaint the bar mid-drag,
//   4. release commits EXACTLY ONE seek with the final SECONDS value,
//   5. terminate (system takeover) abandons WITHOUT committing,
//   6. canSeek=false renders a live, non-capturing display (grouped member),
//   7. the touch→seconds mapping is exact and clamped (pure helper),
//   8. S-mui-020 (finding mobile-ui-023): the bar is a SLIDER to assistive
//      tech — accessibilityValue {min,max,now} on every render, adjustable
//      role + increment/decrement actions while locally seekable, and the
//      responder band clears the 44pt floor (the visual track stays thin).
//
// The repo has NO React renderer in test deps (see SkipButton.test.tsx and
// PlayerScreen.test.tsx for the doctrine). SeekBar uses two useState slots, so
// a tiny slot-backed hook host stands in for the dispatcher: re-invoking the
// component reads back the (mutated) slots — the renderer-free re-render.

import * as fs from 'fs';
import * as path from 'path';
import type { ReactElement } from 'react';

// ── slot-backed hook host (useState only — SeekBar uses nothing else) ──────
class SlotHost {
  private slots: Array<{ value: unknown }> = [];
  private cursor = 0;
  sv = 0;
  svSlots: Array<{ value: unknown }> = [];

  useState<T>(init: T | (() => T)): [T, (v: T | ((p: T) => T)) => void] {
    const i = this.cursor++;
    if (this.slots[i] === undefined) {
      const value = typeof init === 'function' ? (init as () => T)() : init;
      this.slots[i] = { value };
    }
    const slot = this.slots[i] as { value: T };
    const setter = (v: T | ((p: T) => T)) => {
      slot.value = typeof v === 'function' ? (v as (p: T) => T)(slot.value) : v;
    };
    return [slot.value, setter];
  }

  render<R>(fn: () => R): R {
    this.cursor = 0;
    this.sv = 0;
    mockHost.current = this;
    try {
      return fn();
    } finally {
      mockHost.current = null;
    }
  }
}

const mockHost: { current: SlotHost | null } = { current: null };

// `mock`-prefixed so the jest.mock factory below may reference it (jest rule).
jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) => mockHost.current!.useState(init as never),
  };
});

// MOB-44: the drag preview is Reanimated shared values. The renderer-free host
// has no dispatcher, so shared values are plain `{ value }` slots owned by the
// host (stable across re-invocations) and useAnimatedStyle runs its worklet
// eagerly — which lets the tests read the UI-thread preview style directly.
jest.mock('react-native-reanimated', () => {
  return {
    __esModule: true,
    default: { View: 'AnimatedView' },
    useSharedValue: (init: unknown) => {
      const h = mockHost.current as unknown as { sv: number; svSlots: Array<{ value: unknown }> };
      const i = h.sv++;
      h.svSlots[i] = h.svSlots[i] ?? { value: init };
      return h.svSlots[i];
    },
    useAnimatedStyle: (fn: () => unknown) => fn(),
  };
});

// Import AFTER the hook mock is registered (jest hoists the mock call).
import { SeekBar, scrubSecondsFromLocation } from '../../../components/player/SeekBar';

// ── element-tree helpers (renderer-free: props are invoked directly) ───────
type El = ReactElement<Record<string, any>>;

function findEl(node: unknown, pred: (el: El) => boolean): El | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findEl(child, pred);
      if (hit) return hit;
    }
    return null;
  }
  if (node && typeof node === 'object' && 'props' in (node as El)) {
    const el = node as El;
    if (pred(el)) return el;
    return findEl(el.props.children, pred);
  }
  return null;
}

const findTrack = (tree: unknown): El | null =>
  findEl(tree, (el) => el.props.testID === 'seek-track');

/** All rendered <Text> string children, in tree order (the two time labels). */
function textLabels(node: unknown, acc: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const child of node) textLabels(child, acc);
    return acc;
  }
  if (node && typeof node === 'object' && 'props' in (node as El)) {
    const el = node as El;
    if (typeof el.props.children === 'string') acc.push(el.props.children);
    textLabels(el.props.children, acc);
  }
  return acc;
}

const responderEvent = (locationX: number) => ({
  nativeEvent: { locationX, locationY: 15 },
});

const layoutEvent = (width: number) => ({
  nativeEvent: { layout: { x: 0, y: 0, width, height: 30 } },
});

describe('SeekBar — M-MOBILE-13 scrub wiring', () => {
  const TRACK = 300; // px
  const DURATION = 600; // s

  type Props = {
    currentTime: number;
    duration: number;
    onSeek: jest.Mock;
    canSeek: boolean;
  };

  function mount(props: Props) {
    const host = new SlotHost();
    const renderTree = () =>
      host.render(() => (SeekBar as unknown as { type: (p: unknown) => unknown }).type(props));
    return { host, renderTree, track: () => findTrack(renderTree())! };
  }

  function mountMeasured(props: Props) {
    const h = mount(props);
    // Drive the first layout pass the way RN does it.
    (h.track().props.onLayout as (e: unknown) => void)(layoutEvent(TRACK));
    h.renderTree();
    return h;
  }

  const call = (el: El, prop: string, ...args: unknown[]): unknown =>
    (el.props[prop] as (...a: unknown[]) => unknown)(...args);

  it('captures the responder once measured and seekable', () => {
    const h = mountMeasured({ currentTime: 0, duration: DURATION, onSeek: jest.fn(), canSeek: true });
    expect(h.track().props.onStartShouldSetResponder()).toBe(true);
  });

  it('does NOT capture while the track is unmeasured or the duration unknown', () => {
    const unmeasured = mount({ currentTime: 0, duration: DURATION, onSeek: jest.fn(), canSeek: true });
    expect(unmeasured.track().props.onStartShouldSetResponder).toBeUndefined();

    const zeroDuration = mountMeasured({ currentTime: 0, duration: 0, onSeek: jest.fn(), canSeek: true });
    expect(zeroDuration.track().props.onStartShouldSetResponder).toBeUndefined();
  });

  it('a drag PREVIEWS the position and seeks zero times until release', () => {
    const onSeek = jest.fn();
    const h = mountMeasured({ currentTime: 60, duration: DURATION, onSeek, canSeek: true });

    call(h.track(), 'onResponderGrant', responderEvent(50));
    call(h.track(), 'onResponderMove', responderEvent(150));
    const tree = h.renderTree();

    // 150/300 of 600 s = 300 s → "5:00" on the left label…
    expect(textLabels(tree)).toContain('5:00');
    // …while ZERO native seeks left the bar (per-move seeking = thrash class).
    expect(onSeek).toHaveBeenCalledTimes(0);
  });

  it('the ticker cannot repaint the bar mid-drag (display paused, not state)', () => {
    const onSeek = jest.fn();
    const h = mountMeasured({ currentTime: 500, duration: DURATION, onSeek, canSeek: true });
    call(h.track(), 'onResponderGrant', responderEvent(150));

    // The native progress stream keeps ticking (currentTime=500 → "8:20")
    // WHILE the finger holds the thumb at 300 s — the bar stays on the drag.
    const during = textLabels(h.renderTree());
    expect(during).toContain('5:00');
    expect(during).not.toContain('8:20');

    call(h.track(), 'onResponderRelease', responderEvent(150));
    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith(300);

    // After the commit the bar is released back to the live ticker.
    expect(textLabels(h.renderTree())).toContain('8:20');
  });

  it('release commits EXACTLY ONE seek with the FINAL SECONDS value', () => {
    const onSeek = jest.fn();
    const h = mountMeasured({ currentTime: 60, duration: DURATION, onSeek, canSeek: true });

    call(h.track(), 'onResponderGrant', responderEvent(100));
    call(h.track(), 'onResponderMove', responderEvent(150));
    call(h.track(), 'onResponderMove', responderEvent(200));
    call(h.track(), 'onResponderRelease', responderEvent(240));

    // 240/300 × 600 s = 480 s — ONE call, final value, seconds (not ms).
    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith(480);
  });

  it('MOB-44: the preview rides shared values (UI thread), not per-move React state', () => {
    const h = mountMeasured({ currentTime: 60, duration: DURATION, onSeek: jest.fn(), canSeek: true });
    call(h.track(), 'onResponderGrant', responderEvent(150));
    call(h.track(), 'onResponderMove', responderEvent(225));

    // Shared values carry the exact (un-floored) fraction: 225/300 = 0.75.
    expect(h.host.svSlots[0].value).toBe(1); // dragActive
    expect(h.host.svSlots[1].value).toBe(0.75); // dragFraction

    // The animated style overrides the JS-painted width/left while dragging.
    const fill = findEl(h.renderTree(), (el) => el.props.style?.some?.((x: any) => x?.width === '75%'));
    expect(fill).not.toBeNull();
    const thumb = findEl(h.renderTree(), (el) => el.props.style?.some?.((x: any) => x?.left === 225));
    expect(thumb).not.toBeNull();

    // Release deactivates the override.
    call(h.track(), 'onResponderRelease', responderEvent(225));
    expect(h.host.svSlots[0].value).toBe(0);
  });

  it('a tap commits one seek at the tapped position', () => {
    const onSeek = jest.fn();
    const h = mountMeasured({ currentTime: 0, duration: DURATION, onSeek, canSeek: true });
    call(h.track(), 'onResponderGrant', responderEvent(150));
    call(h.track(), 'onResponderRelease', responderEvent(150));
    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith(300);
  });

  it('terminate (system takeover) abandons WITHOUT committing', () => {
    const onSeek = jest.fn();
    const h = mountMeasured({ currentTime: 60, duration: DURATION, onSeek, canSeek: true });
    call(h.track(), 'onResponderGrant', responderEvent(150));
    call(h.track(), 'onResponderTerminate');
    expect(onSeek).toHaveBeenCalledTimes(0);
    // The bar returned to the ticker: display follows currentTime again.
    expect(textLabels(h.renderTree())).toContain('1:00');
  });

  it('canSeek=false is a LIVE, non-capturing display (grouped member)', () => {
    const onSeek = jest.fn();
    const h = mountMeasured({ currentTime: 300, duration: DURATION, onSeek, canSeek: false });
    expect(h.track().props.onStartShouldSetResponder).toBeUndefined();
    expect(h.track().props.onResponderGrant).toBeUndefined();
    // Still shows where the GROUP is — the member follows the host clock.
    expect(textLabels(h.renderTree())).toContain('5:00');
    expect(onSeek).toHaveBeenCalledTimes(0);
  });

  it('drags clamp into [0, duration]', () => {
    const onSeek = jest.fn();
    const h = mountMeasured({ currentTime: 60, duration: DURATION, onSeek, canSeek: true });
    call(h.track(), 'onResponderGrant', responderEvent(-80));
    call(h.track(), 'onResponderRelease', responderEvent(-80));
    call(h.track(), 'onResponderGrant', responderEvent(400));
    call(h.track(), 'onResponderRelease', responderEvent(400));
    expect(onSeek).toHaveBeenCalledTimes(2);
    expect(onSeek).toHaveBeenNthCalledWith(1, 0);
    expect(onSeek).toHaveBeenNthCalledWith(2, 600);
  });
});

describe('scrubSecondsFromLocation — touch→seconds math (pure)', () => {
  it('maps linearly and EXACTLY: half of a 600 s track is 300 s', () => {
    expect(scrubSecondsFromLocation(150, 300, 600)).toBe(300);
    expect(scrubSecondsFromLocation(240, 300, 600)).toBe(480);
  });

  it('clamps both ends into [0, duration]', () => {
    expect(scrubSecondsFromLocation(-10, 300, 600)).toBe(0);
    expect(scrubSecondsFromLocation(301, 300, 600)).toBe(600);
  });

  it('an unmeasured track or unknown duration yields 0, never NaN', () => {
    expect(scrubSecondsFromLocation(100, 0, 600)).toBe(0);
    expect(scrubSecondsFromLocation(100, 300, 0)).toBe(0);
  });
});

// ── S-mui-020 (finding mobile-ui-023): slider semantics + 44pt band ────────
//
// The announce law mirrors the searchRailTouchTargets idiom: the platform
// floor is a LITERAL here (44), never the component's own constant, so
// raising/lowering the style cannot self-satisfy the test. Props are read
// off the rendered element through the same slot-backed host as above.

/** The responder band is the sliderContainer (the scrub surface is absolute
 *  top:0/bottom:0 over it) — pinned from source, like w12L10TouchTargets. */
const seekBarSource = fs.readFileSync(
  path.resolve(__dirname, '../../../../src/components/player/SeekBar.tsx'),
  'utf8',
);

describe('SeekBar — S-mui-020 slider semantics (mobile-ui-023)', () => {
  const DURATION = 600; // s

  type Props = {
    currentTime: number;
    duration: number;
    onSeek: jest.Mock;
    canSeek: boolean;
  };

  function mount(props: Props) {
    const host = new SlotHost();
    const renderTree = () =>
      host.render(() =>
        (SeekBar as unknown as { type: (p: unknown) => unknown }).type(props),
      );
    return { host, renderTree, track: () => findTrack(renderTree())! };
  }

  const action = (el: El, actionName: string) =>
    (
      el.props.onAccessibilityAction as (e: unknown) => void
    )({ nativeEvent: { actionName } });

  it('announces the value {min:0, max:duration, now:currentTime} when seekable', () => {
    const h = mount({ currentTime: 125, duration: DURATION, onSeek: jest.fn(), canSeek: true });
    expect(h.track().props.accessibilityValue).toEqual({ min: 0, max: 600, now: 125 });
  });

  it('carries the value for a GROUPED MEMBER too (display-only, but hearable)', () => {
    const h = mount({ currentTime: 300, duration: DURATION, onSeek: jest.fn(), canSeek: false });
    expect(h.track().props.accessibilityValue).toEqual({ min: 0, max: 600, now: 300 });
    // Display-only law holds: no role, no actions, no responder capture.
    expect(h.track().props.accessibilityRole).toBeUndefined();
    expect(h.track().props.accessibilityActions).toBeUndefined();
    expect(h.track().props.onStartShouldSetResponder).toBeUndefined();
  });

  it('the value follows the DRAG preview, not the ticker, mid-scrub', () => {
    const h = mount({ currentTime: 60, duration: DURATION, onSeek: jest.fn(), canSeek: true });
    (h.track().props.onLayout as (e: unknown) => void)(layoutEvent(300));
    (
      h.track().props.onResponderGrant as (e: unknown) => void
    )(responderEvent(150)); // 150/300 of 600 s = 300 s
    h.renderTree();
    const announced = findTrack(h.renderTree())!.props.accessibilityValue as {
      min: number;
      max: number;
      now: number;
    };
    expect(announced).toEqual({ min: 0, max: 600, now: 300 });
  });

  it('role=adjustable + named increment/decrement actions while locally seekable', () => {
    const h = mount({ currentTime: 0, duration: DURATION, onSeek: jest.fn(), canSeek: true });
    expect(h.track().props.accessibilityRole).toBe('adjustable');
    expect(h.track().props.accessibilityActions).toEqual([
      { name: 'increment', label: 'Skip forward' },
      { name: 'decrement', label: 'Skip backward' },
    ]);
    expect(typeof h.track().props.onAccessibilityAction).toBe('function');
  });

  it('the adjustable semantics do NOT wait for onLayout (time math, no track)', () => {
    // mount() above never fires onLayout — trackWidth is still 0 here.
    const onSeek = jest.fn();
    const h = mount({ currentTime: 100, duration: DURATION, onSeek, canSeek: true });
    action(h.track(), 'increment');
    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith(110); // +DOUBLE_TAP_SEEK_SECONDS
  });

  it('increment/decrement step ±10 s through the shared clamp', () => {
    const spy = jest.fn();
    const mid = mount({ currentTime: 100, duration: DURATION, onSeek: spy, canSeek: true });
    action(mid.track(), 'decrement');
    expect(spy).toHaveBeenNthCalledWith(1, 90);
    action(mid.track(), 'increment');
    expect(spy).toHaveBeenNthCalledWith(2, 110);

    // Backward floors at 0; forward caps AT the duration (stepSeekSeconds).
    const atStart = mount({ currentTime: 5, duration: DURATION, onSeek: spy, canSeek: true });
    action(atStart.track(), 'decrement');
    expect(spy).toHaveBeenNthCalledWith(3, 0);
    const atEnd = mount({ currentTime: 595, duration: DURATION, onSeek: spy, canSeek: true });
    action(atEnd.track(), 'increment');
    expect(spy).toHaveBeenNthCalledWith(4, 600);
  });

  it('an unknown action is ignored (no seek)', () => {
    const onSeek = jest.fn();
    const h = mount({ currentTime: 100, duration: DURATION, onSeek, canSeek: true });
    action(h.track(), 'magicTap');
    expect(onSeek).toHaveBeenCalledTimes(0);
  });

  it('the name stays on the surface in both modes', () => {
    const member = mount({ currentTime: 0, duration: DURATION, onSeek: jest.fn(), canSeek: false });
    expect(member.track().props.accessibilityLabel).toBe('Seek');
    const host = mount({ currentTime: 0, duration: DURATION, onSeek: jest.fn(), canSeek: true });
    expect(host.track().props.accessibilityLabel).toBe('Seek');
  });
});

describe('SeekBar — S-mui-020 responder band clears the 44pt floor', () => {
  const PLATFORM_MIN_TOUCH_PT = 44;

  const styleHeight = (styleName: string): number => {
    const m = seekBarSource.match(
      new RegExp(`${styleName}: \\{[^}]*height: ([0-9]+),`, 's'),
    );
    expect(m).not.toBeNull();
    return Number(m![1]);
  };

  it('the responder band (sliderContainer, spanned by the absolute surface) is >=44pt', () => {
    expect(styleHeight('sliderContainer')).toBeGreaterThanOrEqual(PLATFORM_MIN_TOUCH_PT);
    // The band claim is only real because the scrub surface stretches over
    // the full container: pin the absolute top/bottom 0 geometry.
    expect(seekBarSource).toMatch(/scrubSurface: \{[^}]*position: 'absolute',[^}]*top: 0,[^}]*bottom: 0,/s);
  });

  it('the visual track stays thin inside the band (the 4px line is not the target)', () => {
    expect(styleHeight('sliderTrack')).toBeLessThan(10);
  });
});

// ── S-monce-030 (finding mobile-once-031): the trickplay drag band ─────────
//
// The tile math + URL construction are pure and pinned in
// src/utils/__tests__/trickplay.test.ts; the screen-level feed is pinned in
// PlayerScreen.test.tsx. What THIS block convicts is the bar's own render law:
// the sprite band exists ONLY while a drag is in flight AND a preview was
// supplied — so the degradation (no rail / no drag) is the ABSENCE of a node,
// never a broken-image box, and the pre-existing time-only surface is
// untouched when the feature is off.

import { measureTrickplaySheet, TRICKPLAY_PREVIEW_WIDTH } from '../../../utils/trickplay';

describe('SeekBar — S-monce-030 trickplay drag band', () => {
  const TRACK = 300;
  const DURATION = 600;

  // A 6-column server-shaped sheet (see the utils suite for the geometry law).
  const sheet = measureTrickplaySheet(
    Array.from({ length: 60 }, (_, i) => ({
      time: (i + 0.5) * 10,
      x: 2 + (i % 6) * 161,
      y: 2 + Math.floor(i / 6) * 91,
    })),
  )!;
  const preview = { spriteUrl: 'https://srv.test/trickplay/m1/sprite.jpg?exp=1&sig=a', sheet };

  type Props = {
    currentTime: number;
    duration: number;
    onSeek: jest.Mock;
    canSeek: boolean;
    trickplay?: typeof preview | null;
  };

  function mountMeasured(props: Props) {
    const host = new SlotHost();
    const renderTree = () =>
      host.render(() => (SeekBar as unknown as { type: (p: unknown) => unknown }).type(props));
    const track = () => findTrack(renderTree())!;
    (track().props.onLayout as (e: unknown) => void)(layoutEvent(TRACK));
    renderTree();
    const call = (prop: string, ...args: unknown[]) =>
      (track().props[prop] as (...a: unknown[]) => unknown)(...args);
    return { host, renderTree, track, call };
  }

  const findBand = (tree: unknown): El | null =>
    findEl(tree, (el) => el.props.testID === 'seek-trickplay');

  it('renders the band while a drag is in flight, with the sprite tile', () => {
    const h = mountMeasured({ currentTime: 0, duration: DURATION, onSeek: jest.fn(), canSeek: true, trickplay: preview });
    expect(findBand(h.renderTree())).toBeNull(); // at rest: no band
    h.call('onResponderGrant', responderEvent(150)); // 150/300 of 600 = 300s
    const band = findBand(h.renderTree());
    expect(band).not.toBeNull();
    // The band is a non-capturing preview (it must never steal the responder).
    expect(band!.props.pointerEvents).toBe('none');
    // The <Image> dials the minted URL verbatim — no re-write, no re-join.
    const image = findEl(band!, (el) => typeof el.props.source?.uri === 'string');
    expect(image!.props.source.uri).toBe(preview.spriteUrl);
    // The clipped window is the pure layout's width (tile math proven in utils).
    const window = findEl(band!, (el) =>
      Array.isArray(el.props.style) &&
      el.props.style.some((s: any) => s?.width === TRICKPLAY_PREVIEW_WIDTH),
    );
    expect(window).not.toBeNull();
  });

  it('drops the band the instant the drag ends', () => {
    const h = mountMeasured({ currentTime: 0, duration: DURATION, onSeek: jest.fn(), canSeek: true, trickplay: preview });
    h.call('onResponderGrant', responderEvent(150));
    expect(findBand(h.renderTree())).not.toBeNull();
    h.call('onResponderRelease', responderEvent(150));
    expect(findBand(h.renderTree())).toBeNull();
  });

  it('renders NO band when there is no preview (the time-only degradation)', () => {
    for (const trickplay of [undefined, null]) {
      const h = mountMeasured({ currentTime: 0, duration: DURATION, onSeek: jest.fn(), canSeek: true, trickplay });
      h.call('onResponderGrant', responderEvent(150));
      expect(findBand(h.renderTree())).toBeNull();
    }
  });

  it('the band is hidden from screen readers (decorative over the value on the track)', () => {
    const h = mountMeasured({ currentTime: 0, duration: DURATION, onSeek: jest.fn(), canSeek: true, trickplay: preview });
    h.call('onResponderGrant', responderEvent(150));
    expect(findBand(h.renderTree())!.props.accessibilityElementsHidden).toBe(true);
  });
});

// ── S-monce-045 (finding mobile-once-062): chapter ticks + skip arrows ─────
//
// The nav math is pure and convicted directly; the render law is the same
// degradation doctrine as the trickplay band above — no chapters (the wire
// rail is empty on a no-marker title) renders EXACTLY the previous surface,
// so the pre-existing scrub laws cannot be disturbed by this feature. Ticks
// are paint (non-capturing, screen-reader-hidden, visible to members too);
// the arrows are SEEKS (gated on canSeek like the track) and commit through
// onSeek — the screen's single choke point.

import {
  chapterTickFractions,
  nextChapterStart,
  prevChapterStart,
  CHAPTER_PREV_HOLD_SECONDS,
} from '../../../components/player/SeekBar';
import type { Chapter } from '../../../types/playback';

const chapter = (start: number, end: number, title: string): Chapter => ({
  start_seconds: start,
  end_seconds: end,
  title,
});

describe('chapterTickFractions — pure tick geometry', () => {
  const RAIL = [chapter(0, 120, 'A'), chapter(120, 300, 'B'), chapter(300, 600, 'C')];

  it('marks starts STRICTLY inside (0, duration) as 0..1 fractions', () => {
    expect(chapterTickFractions(RAIL, 600)).toEqual([0.2, 0.5]);
  });

  it('sorts ascending regardless of the rail order', () => {
    expect(chapterTickFractions([RAIL[2], RAIL[1], RAIL[0]], 600)).toEqual([0.2, 0.5]);
  });

  it('an empty rail or unknown duration yields NO ticks', () => {
    expect(chapterTickFractions([], 600)).toEqual([]);
    expect(chapterTickFractions(RAIL, 0)).toEqual([]);
  });
});

describe('nextChapterStart / prevChapterStart — pure skip law', () => {
  const RAIL = [chapter(0, 120, 'A'), chapter(120, 300, 'B'), chapter(300, 600, 'C')];

  it('NEXT is the first start strictly after the playhead', () => {
    expect(nextChapterStart(RAIL, 60)).toBe(120);
    // Sitting exactly ON a start advances PAST it (the law, made explicit).
    expect(nextChapterStart(RAIL, 120)).toBe(300);
    expect(nextChapterStart(RAIL, 301)).toBe(null); // last chapter: nothing to skip to
    expect(nextChapterStart([], 10)).toBe(null);
  });

  it('PREV restarts the current chapter deeper in', () => {
    expect(prevChapterStart(RAIL, 200)).toBe(120);
    expect(prevChapterStart(RAIL, 599)).toBe(300);
  });

  it(`PREV within ${CHAPTER_PREV_HOLD_SECONDS}s of a start falls back to the PREVIOUS chapter (podcast law)`, () => {
    expect(prevChapterStart(RAIL, 121)).toBe(0); // just inside B → back to A
    expect(prevChapterStart(RAIL, 124)).toBe(120); // 4s in → restart B
    // The very first chapter has no previous: it restarts at 0.
    expect(prevChapterStart(RAIL, 2)).toBe(0);
  });

  it('PREV before the first start is null (no chapter to restart)', () => {
    expect(prevChapterStart([chapter(100, 200, 'X')], 50)).toBe(null);
    expect(prevChapterStart([], 50)).toBe(null);
  });
});

describe('SeekBar — S-monce-045 chapter render + skip law', () => {
  const TRACK = 300;
  const DURATION = 600;
  const RAIL = [chapter(0, 120, 'A'), chapter(120, 300, 'B'), chapter(300, 600, 'C')];

  type Props = {
    currentTime: number;
    duration: number;
    onSeek: jest.Mock;
    canSeek: boolean;
    chapters?: Chapter[];
  };

  function mountMeasured(props: Props) {
    const host = new SlotHost();
    const renderTree = () =>
      host.render(() => (SeekBar as unknown as { type: (p: unknown) => unknown }).type(props));
    const track = () => findTrack(renderTree())!;
    (track().props.onLayout as (e: unknown) => void)(layoutEvent(TRACK));
    renderTree();
    return { host, renderTree, track };
  }

  const findTicksLayer = (tree: unknown): El | null =>
    findEl(tree, (el) => el.props.testID === 'seek-chapter-ticks');
  const findTickNodes = (tree: unknown): El[] => {
    const acc: El[] = [];
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) {
        for (const child of node) walk(child);
        return;
      }
      if (node && typeof node === 'object' && 'props' in (node as El)) {
        const el = node as El;
        if (el.props.testID === 'seek-chapter-tick') acc.push(el);
        walk(el.props.children);
      }
    };
    walk(tree);
    return acc;
  };
  const press = (tree: unknown, testID: string): void => {
    const el = findEl(tree, (n) => n.props.testID === testID);
    expect(el).not.toBeNull();
    (el!.props.onPress as () => void)();
  };

  it('ticks mark every interior chapter start, as a non-capturing layer', () => {
    const h = mountMeasured({ currentTime: 0, duration: DURATION, onSeek: jest.fn(), canSeek: true, chapters: RAIL });
    const layer = findTicksLayer(h.renderTree());
    expect(layer).not.toBeNull();
    expect(layer!.props.pointerEvents).toBe('none');
    expect(layer!.props.accessibilityElementsHidden).toBe(true);
    // 120s and 300s of 600s → 20% and 50%; the 0s start draws nothing.
    const ticks = findTickNodes(h.renderTree());
    expect(ticks.map((t) => (Array.isArray(t.props.style) ? t.props.style[1] : t.props.style).left)).toEqual([
      '20%',
      '50%',
    ]);
  });

  it('arrows render beside a chaptered, seekable bar and skip through onSeek', () => {
    const onSeek = jest.fn();
    const h = mountMeasured({ currentTime: 200, duration: DURATION, onSeek, canSeek: true, chapters: RAIL });
    expect(findEl(h.renderTree(), (el) => el.props.testID === 'seek-chapter-nav')).not.toBeNull();
    press(h.renderTree(), 'seek-chapter-next');
    expect(onSeek).toHaveBeenLastCalledWith(300); // NEXT from inside B
    press(h.renderTree(), 'seek-chapter-prev');
    expect(onSeek).toHaveBeenLastCalledWith(120); // PREV restarts B (deep in)
    expect(onSeek).toHaveBeenCalledTimes(2);
  });

  it('a skip with nowhere to go is a silent no-op (never a bogus seek)', () => {
    const onSeek = jest.fn();
    const h = mountMeasured({ currentTime: 400, duration: DURATION, onSeek, canSeek: true, chapters: RAIL });
    press(h.renderTree(), 'seek-chapter-next'); // inside the LAST chapter
    expect(onSeek).toHaveBeenCalledTimes(0);
  });

  it('no chapters → EXACTLY the previous surface (no layer, no arrows)', () => {
    for (const chapters of [undefined, []]) {
      const h = mountMeasured({ currentTime: 0, duration: DURATION, onSeek: jest.fn(), canSeek: true, chapters });
      expect(findTicksLayer(h.renderTree())).toBeNull();
      expect(findEl(h.renderTree(), (el) => el.props.testID === 'seek-chapter-nav')).toBeNull();
    }
  });

  it('a grouped member sees the ticks but grows NO arrows (canSeek law)', () => {
    const onSeek = jest.fn();
    const h = mountMeasured({ currentTime: 200, duration: DURATION, onSeek, canSeek: false, chapters: RAIL });
    expect(findTicksLayer(h.renderTree())).not.toBeNull(); // paint is universal
    expect(findEl(h.renderTree(), (el) => el.props.testID === 'seek-chapter-nav')).toBeNull();
    expect(onSeek).toHaveBeenCalledTimes(0);
  });
});
