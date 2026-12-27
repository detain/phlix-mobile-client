/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/photoViewer.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Decode/window prop census (resizeMethod, windowSize,
// initialNumToRender, getItemLayout): these are mount-and-decode contracts
// with no observable runtime in jest - no layout engine exists to see a
// bitmap budget. The prop is the law. Not a behavior proxy.
//
// MOB-S5 (fix-plan MOB-6, Major) — the M-MOBILE-75 downscale law reaches the
// full-screen photo pager. fs-gate precedent: loginScreen.gate.test.ts.
//
// PhotoViewerScreen pages through `full_url` — the ORIGINAL photo, not a
// thumbnail. Before this step the pager's <Image> carried no resizeMethod
// (Android "auto" may full-decode a 24MP JPEG to ~96MB of ARGB before
// scaling) and its FlatList ran on defaults (windowSize 21 / 10 initial /
// 10 per batch), so a quick swipe kept up to ~21 full-screen bitmaps live.
// The law: decode at the on-screen size, and cap the mounted window to the
// focused page plus one neighbour either side (windowSize 3–5), mounting a
// single page up front (initialNumToRender 1).

import fs from 'fs';
import path from 'path';

// S-ui-44 (phlix-mobile-ui-068): source-gate scanners shared to
// src/__tests__/fixtures/sourceScan; the full-resolution field name is
// anchored to the Photo wire type via fixtures/screens (keyof Photo), so a
// rename of Photo.full_url reddens tsc instead of silently vacating the gate.
import {
  elementSource,
  numericProp,
} from '../../__tests__/fixtures/sourceScan';
import { PHOTO_FULL_URL_FIELD } from '../../__tests__/fixtures/screens';

const viewer = fs.readFileSync(
  path.resolve(__dirname, '../PhotoViewerScreen.tsx'),
  'utf8'
);

describe('PhotoViewerScreen downscale law (M-MOBILE-75 / MOB-S5)', () => {
  it('every pager <Image> decodes at size (resizeMethod="resize")', () => {
    const images = elementSource(viewer, 'Image');
    expect(images.length).toBeGreaterThan(0);
    for (const img of images) {
      expect(img).toMatch(/\bresizeMethod="resize"/);
    }
  });

  it('the full-resolution source is the one being downscaled', () => {
    const fullImg = elementSource(viewer, 'Image').find((el) =>
      el.includes(`item.${PHOTO_FULL_URL_FIELD}`)
    );
    expect(fullImg).toBeDefined();
    expect(fullImg).toMatch(/\bresizeMethod="resize"/);
  });
});

describe('PhotoViewerScreen pager window caps (M-MOBILE-75 / MOB-S5)', () => {
  const pagers = elementSource(viewer, 'FlatList');

  it('there is exactly one horizontal paging FlatList', () => {
    expect(pagers).toHaveLength(1);
    expect(pagers[0]).toMatch(/\bhorizontal\b/);
    expect(pagers[0]).toMatch(/\bpagingEnabled\b/);
  });

  it('windowSize is capped to 3–5 (focused page ± one or two)', () => {
    const ws = numericProp(pagers[0], 'windowSize');
    expect(ws).not.toBeNull();
    expect(ws).toBeGreaterThanOrEqual(3);
    expect(ws).toBeLessThanOrEqual(5);
  });

  it('mounts a single page up front (initialNumToRender 1)', () => {
    expect(numericProp(pagers[0], 'initialNumToRender')).toBe(1);
  });

  it('batches stay page-sized (maxToRenderPerBatch ≤ 2)', () => {
    const batch = numericProp(pagers[0], 'maxToRenderPerBatch');
    expect(batch).not.toBeNull();
    expect(batch).toBeLessThanOrEqual(2);
  });

  it('keeps getItemLayout so initialScrollIndex lands without a measure pass', () => {
    expect(pagers[0]).toMatch(/\bgetItemLayout=\{getItemLayout\}/);
    expect(pagers[0]).toMatch(/\binitialScrollIndex=/);
  });
});

// ---------------------------------------------------------------------------
// S-ui-02 — the three PhotoViewer review legs, pinned in the same fs-gate
// idiom (renderer-free doctrine):
//   ui-002 (critical): fullScreenModal + no header = an inescapable trap on
//     iOS (no edge-swipe, no control). The escape hatch is the repo's
//     canonical dismiss — a CloseGlyph wired to navigation.goBack().
//   ui-024 (medium): the async slideshow toggle read `slideshowOn` from the
//     closure; two quick ON taps both passed the gate and the first interval
//     id was overwritten without a clear — a stop-immune timer leak.
//   ui-047 (low): onScrollToIndexFailed retried the mount-era route index
//     instead of the failed one, snapping a mid-album swipe back to photo 1.
// ---------------------------------------------------------------------------

const rootNav = fs.readFileSync(
  path.resolve(__dirname, '../../navigation/RootNavigator.tsx'),
  'utf8'
);

describe('PhotoViewerScreen escape control (phlix-mobile-ui-002)', () => {
  it('the screen takes its navigation handle from the typed root stack', () => {
    expect(viewer).toContain('useNavigation');
    expect(viewer).toContain('NativeStackNavigationProp<RootStackParamList>');
  });

  it('the canonical CloseGlyph is present exactly once', () => {
    expect(viewer).toContain('import CloseGlyph from');
    const glyphs = elementSource(viewer, 'CloseGlyph');
    expect(glyphs).toHaveLength(1);
  });

  it('the close control carries its accessible name and routes to goBack', () => {
    const glyph = elementSource(viewer, 'CloseGlyph')[0];
    expect(glyph).toContain('accessibilityLabel="Close photo viewer"');
    expect(glyph).toContain('navigation.goBack()');
  });

  it('no hand-rolled close glyph survives in the screen (MW-103 law)', () => {
    expect(viewer).not.toContain('✕');
  });

  it('RootNavigator keeps fullScreenModal but records the goBack escape law', () => {
    const block = rootNav.slice(rootNav.indexOf('name="PhotoViewer"'));
    const screenBlock = block.slice(0, block.indexOf('/>') + 2);
    expect(screenBlock).toContain('fullScreenModal');
    expect(screenBlock).toContain('ui-002');
    expect(screenBlock).toContain('goBack');
  });
});

describe('PhotoViewerScreen slideshow start guard (phlix-mobile-ui-024)', () => {
  const handlerStart = viewer.indexOf('const handleToggleSlideshow');
  const handler = viewer.slice(
    handlerStart,
    viewer.indexOf(']);', handlerStart) + 3
  );

  it('gates the toggle on the ref, never the stale state closure', () => {
    expect(handler).toContain('slideshowArmed.current');
    expect(handler).not.toMatch(/if \(slideshowOn\)/);
  });

  it('arms synchronously BEFORE the settings await (no double-starter window)', () => {
    const arm = handler.indexOf('slideshowArmed.current = true');
    const awaitAt = handler.indexOf('await photoManager.getSlideshow');
    expect(arm).toBeGreaterThan(-1);
    expect(awaitAt).toBeGreaterThan(arm);
  });

  it('re-checks the arm and mount AFTER the await before arming the slideshow', () => {
    // S-ui-41 (phlix-mobile-ui-072): arming is pure state now — flipping
    // slideshowOn on drives the shared hook — so this pin is re-aimed at the
    // STATE FLIP instead of a timer assignment. The law is unchanged: no arm
    // decision may read a pre-await value.
    const awaitAt = handler.indexOf('await photoManager.getSlideshow');
    const recheck = handler.indexOf('!slideshowArmed.current', awaitAt);
    const assign = handler.indexOf('setSlideshowOn(true)', awaitAt);
    expect(recheck).toBeGreaterThan(awaitAt);
    expect(recheck).toBeLessThan(assign);
    expect(handler).toContain('!mountedRef.current');
  });

  it('holds NO interval id in the screen — the overwrite-leak window is closed by construction', () => {
    // S-ui-41: the ui-024 leak was an overwritten slideTimer id; the clear-
    // before-assign pin defended that window. The screen no longer owns a
    // timer at all (the shared AppState-aware hook does), so the law is now
    // structural: zero setInterval/clearInterval/slideTimer survive here.
    expect(viewer).not.toContain('setInterval');
    expect(viewer).not.toContain('clearInterval');
    expect(viewer).not.toContain('slideTimer');
    expect(viewer).toContain('useAppActiveInterval');
  });

  it('the stop path disarms ref and state; unmount clears the arm (the hook owns timer teardown)', () => {
    // S-ui-41: an interval can no longer leak past unmount because the hook's
    // own cleanup disarms it (pinned in
    // src/__tests__/utils/useAppActiveInterval.test.ts); what remains
    // screen-side is the arm-ref reset.
    const stopStart = viewer.indexOf('const stopSlideshow');
    const stop = viewer.slice(stopStart, viewer.indexOf('}, []', stopStart));
    expect(stop).toContain('slideshowArmed.current = false');
    expect(stop).toContain('setSlideshowOn(false)');
    const unmountStart = viewer.indexOf('mountedRef.current = false');
    expect(unmountStart).toBeGreaterThan(-1);
    const unmountLeg = viewer.slice(
      unmountStart,
      viewer.indexOf('};', unmountStart)
    );
    expect(unmountLeg).toContain('slideshowArmed.current = false');
  });
});

describe('PhotoViewerScreen scroll-retry index (phlix-mobile-ui-047)', () => {
  const m = viewer.match(/onScrollToIndexFailed=\{([\s\S]*?)\}\}\n/);

  it('the failed-handler exists and retries info.index, not the route param', () => {
    expect(m).not.toBeNull();
    const handler = (m as RegExpMatchArray)[1];
    expect(handler).toContain('info.index');
    expect(handler).not.toContain('startIndex');
    const retryArg = handler.match(
      /scrollToIndex\(\{\s*index: clampIndex\((\w+)/
    );
    expect(retryArg).not.toBeNull();
    expect((retryArg as RegExpMatchArray)[1]).toBe('failedIndex');
  });

  it('initialScrollIndex still honors the mount startIndex (unchanged leg)', () => {
    const pagers = elementSource(viewer, 'FlatList');
    expect(pagers[0]).toMatch(
      /initialScrollIndex=\{clampIndex\(startIndex \?\? 0/
    );
  });
});
