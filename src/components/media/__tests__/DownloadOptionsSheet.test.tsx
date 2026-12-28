/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/media/__tests__/DownloadOptionsSheet.test.tsx
//
// S-mobile-once-17 (finding phlix-mobile-once-030, medium): downloads had no
// creation-time say — this suite pins the sheet that provides it:
//   * the quality builders lead with 'Original' and dedupe a ladder's own
//     original rung; missing ladders yield Original alone (never invented);
//   * the subtitle builders lead with 'None'; rows label by `label`,
//     falling back to `language` then id;
//   * confirming carries BOTH selections in one DownloadOptions payload
//     (the acceptance wording: "create-sheet carries quality/subtitle
//     selections");
//   * a re-open resets to Original + None — a cancelled pick can never leak.
//
// Venue: no React renderer exists in this repo (see
// AddToCollectionSheet.test.tsx's rationale) — the component is driven
// through the controlled hook host and assertions walk the returned element
// tree.

// ── controlled hook host (ported from AddToCollectionSheet.test.tsx) ──────
interface EffectSlot {
  deps?: unknown[];
  cleanup?: void | (() => void);
}

class HookHost {
  private slots: unknown[] = [];
  private cursor = 0;
  private pending: Array<() => void> = [];
  private renderFn: (() => unknown) | null = null;
  tree: unknown = null;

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

  useCallback<F>(fn: F, deps?: unknown[]): F {
    const i = this.cursor++;
    const prev = this.slots[i] as { fn: F; deps?: unknown[] } | undefined;
    const same =
      !!prev &&
      !!deps &&
      !!prev.deps &&
      deps.length === prev.deps.length &&
      deps.every((d, j) => Object.is(d, (prev.deps as unknown[])[j]));
    if (same) return prev!.fn;
    this.slots[i] = { fn, deps };
    return fn;
  }

  useEffect(fn: () => void | (() => void), deps?: unknown[]): void {
    const i = this.cursor++;
    const prev = this.slots[i] as EffectSlot | undefined;
    const changed =
      !prev ||
      !deps ||
      !prev.deps ||
      deps.length !== prev.deps.length ||
      deps.some((d, j) => !Object.is(d, (prev.deps as unknown[])[j]));
    if (!prev) this.slots[i] = { deps, cleanup: undefined };
    else prev.deps = deps;
    if (changed) {
      const slot = this.slots[i] as EffectSlot;
      this.pending.push(() => {
        if (typeof slot.cleanup === 'function') slot.cleanup();
        const c = fn();
        slot.cleanup = typeof c === 'function' ? c : undefined;
      });
    }
  }

  render(fn: () => unknown): unknown {
    this.renderFn = fn;
    return this.commit();
  }

  rerender(): unknown {
    return this.commit();
  }

  private commit(): unknown {
    this.cursor = 0;
    this.pending = [];
    mockHost.current = this;
    try {
      this.tree = this.renderFn!();
    } finally {
      mockHost.current = null;
    }
    const effects = this.pending;
    this.pending = [];
    for (const run of effects) run();
    return this.tree;
  }
}

// `mock`-prefixed so the jest.mock factory below may reference it (jest rule).
const mockHost: { current: HookHost | null } = { current: null };

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) => mockHost.current!.useState(init as never),
    useCallback: (fn: unknown, deps?: unknown[]) =>
      mockHost.current!.useCallback(fn, deps),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

// S-mobile-once-22: the sheet now reads the stored default subtitle language
// from the settings store (see the header docblock — the deliberate
// exception to data-in). Same zustand-hook fake as PlayerScreen.test.tsx: a
// selector-applied hook over a MUTABLE state the tests flip per case. Blank
// default = never chosen, so every pre-existing leg keeps asserting the
// Original + None open it always did.
jest.mock('../../../stores/useSettingsStore', () => {
  const state = { defaultSubtitleLanguage: '' };
  const hook = Object.assign((sel: (s: unknown) => unknown) => sel(state), {
    getState: () => state,
  });
  return { __state: state, useSettingsStore: hook };
});

// ── wire fixtures (contracts playback.d.ts shapes, all required fields) ───
import type { Rendition, SubtitleTrack } from '../../../types/playback';
// S-monce-021: the estimated-bytes readout renders through the app-wide
// formatter; the test pins the exact rendered string.
import { formatFileSize } from '../../../utils/formatters';

const baseRendition = (over: Partial<Rendition>): Rendition => ({
  id: '1080p',
  label: '1080p HD',
  width: 1920,
  height: 1080,
  bitrate: 8_000_000,
  codecs: 'avc1.640028,mp4a.40.2',
  url: null,
  is_original: false,
  is_copy: false,
  video_bitrate: 7_600_000,
  ...over,
});

const baseSubtitleTrack = (over: Partial<SubtitleTrack>): SubtitleTrack => ({
  id: 's-1',
  index: 0,
  stream_index: 3,
  language: 'eng',
  label: 'English (CC)',
  codec: 'webvtt',
  source: 'embedded',
  delivery: 'external',
  hearing_impaired: true,
  url: null,
  ...over,
});

import DownloadOptionsSheet, {
  buildQualityChoices,
  buildSubtitleChoices,
  seedSubtitleChoiceForLanguage,
  defaultDownloadOptions,
  estimateRungBytes,
  ORIGINAL_QUALITY,
  NO_SUBTITLE,
  SERVER_SUPPORT_NOTE,
} from '../DownloadOptionsSheet';

const mockSettings = (jest.requireMock('../../../stores/useSettingsStore') as any)
  .__state as { defaultSubtitleLanguage: string };

// ── tree walkers (AddToCollectionSheet.test.tsx vocabulary) ───────────────
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findAll(node: unknown, pred: (el: El) => boolean): El[] {
  const out: El[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) {
      n.forEach(walk);
      return;
    }
    if (isEl(n)) {
      if (pred(n)) out.push(n);
      walk(n.props.children);
    }
  };
  walk(node);
  return out;
}

const findOne = (node: unknown, pred: (el: El) => boolean): El | undefined =>
  findAll(node, pred)[0];

const rowFor = (tree: unknown, section: 'quality' | 'subtitle', id: string | null): El | undefined =>
  findOne(tree, (el) => el.props.testID === `download-option-${section}-${id ?? 'none'}`);

const confirmButton = (tree: unknown): El | undefined =>
  findOne(tree, (el) => el.props.testID === 'download-options-confirm');

const cancelButton = (tree: unknown): El | undefined =>
  findOne(tree, (el) => el.props.testID === 'download-options-cancel');

const isRowSelected = (el: El | undefined): boolean =>
  !!el &&
  Array.isArray(el.props.style) &&
  (el.props.style as unknown[]).some(
    (s) => !!s && typeof s === 'object' && (s as Record<string, unknown>).backgroundColor === 'rgba(255, 255, 255, 0.08)'
  );

const press = (el: El | undefined) => {
  const handler = el?.props.onPress as ((...a: unknown[]) => unknown) | undefined;
  return handler ? handler() : Promise.resolve();
};

const renderSheet = (
  host: HookHost,
  props: {
    itemName: string;
    ladder?: readonly Rendition[] | null;
    subtitleTracks?: readonly SubtitleTrack[] | null;
    durationSeconds?: number | null;
    onCancel: jest.Mock;
    onConfirm: jest.Mock;
  },
  visible = true
) =>
  host.render(() =>
    (DownloadOptionsSheet as unknown as (p: unknown) => unknown)({
      visible,
      itemName: props.itemName,
      ladder: props.ladder,
      subtitleTracks: props.subtitleTracks,
      durationSeconds: props.durationSeconds,
      onCancel: props.onCancel,
      onConfirm: props.onConfirm,
    })
  );

describe('DownloadOptionsSheet (phlix-mobile-once-030)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // S-mobile-once-22: clearAllMocks never resets a plain field — a leaked
    // language would silently seed every sibling leg's open/reset.
    mockSettings.defaultSubtitleLanguage = '';
  });

  describe('buildQualityChoices', () => {
    it('leads with Original and never invents rungs without a ladder', () => {
      expect(buildQualityChoices(null)).toEqual([{ id: 'original', label: 'Original' }]);
      expect(buildQualityChoices(undefined)).toEqual([{ id: ORIGINAL_QUALITY, label: 'Original' }]);
    });

    it('appends ladder rungs in order, dedupes the ladder original rung by id, honors label → height → id fallbacks', () => {
      const ladder = [
        baseRendition({ id: '1080p', label: '1080p HD' }),
        baseRendition({ id: 'original', label: 'Original quality', height: 0, width: 0 }),
        baseRendition({ id: '720p', label: '', height: 720, width: 1280 }),
        baseRendition({ id: '480p', label: '', height: 0, width: 0 }),
      ];
      // S-monce-021: the rung rows now carry gated:true (the single-URL
      // bridge cannot honor them). No duration passed ⇒ no estimates. The
      // leading Original row is NOT gated (it is the lane that ships).
      expect(buildQualityChoices(ladder)).toEqual([
        { id: 'original', label: 'Original' },
        { id: '1080p', label: '1080p HD', gated: true },
        { id: '720p', label: '720p', gated: true },
        { id: '480p', label: '480p', gated: true },
      ]);
    });

    it('S-monce-021: with a duration, every rung with a bitrate carries estimatedBytes (rung bandwidth × duration)', () => {
      const ladder = [
        // 8 Mbps over 3600s = 8_000_000/8 * 3600 = 3_600_000_000 bytes.
        baseRendition({ id: '1080p', label: '1080p HD', bitrate: 8_000_000 }),
        baseRendition({ id: '480p', label: '480p', bitrate: 2_000_000, height: 480, width: 854 }),
      ];
      const choices = buildQualityChoices(ladder, 3600);
      expect(choices[1]).toEqual({
        id: '1080p',
        label: '1080p HD',
        gated: true,
        estimatedBytes: 3_600_000_000,
      });
      expect(choices[2].estimatedBytes).toBe(900_000_000);
    });

    it('estimateRungBytes is honest: zero/absent/garbage inputs yield no size', () => {
      expect(estimateRungBytes(8_000_000, 3600)).toBe(3_600_000_000);
      expect(estimateRungBytes(8_000_000, 0)).toBeUndefined();
      expect(estimateRungBytes(8_000_000, null)).toBeUndefined();
      expect(estimateRungBytes(0, 3600)).toBeUndefined();
      expect(estimateRungBytes(undefined, 3600)).toBeUndefined();
      expect(estimateRungBytes(NaN, 3600)).toBeUndefined();
    });
  });

  describe('buildSubtitleChoices', () => {
    it('leads with None and never invents tracks', () => {
      expect(buildSubtitleChoices(null)).toEqual([{ id: null, label: 'None' }]);
    });

    it('labels by `label`, falling back to `language` then id', () => {
      const tracks = [
        baseSubtitleTrack({ id: 's-1', label: 'English (CC)', language: 'eng' }),
        baseSubtitleTrack({ id: 's-2', label: '', language: 'spa' }),
        baseSubtitleTrack({ id: 's-3', label: '', language: '' }),
      ];
      // S-monce-021: every track row is gated (no sidecar delivery today);
      // 'None' leads ungated as the only selectable pick.
      expect(buildSubtitleChoices(tracks)).toEqual([
        { id: NO_SUBTITLE, label: 'None' },
        { id: 's-1', label: 'English (CC)', gated: true },
        { id: 's-2', label: 'spa', gated: true },
        { id: 's-3', label: 's-3', gated: true },
      ]);
    });
  });

  it('defaultDownloadOptions is Original + None', () => {
    expect(defaultDownloadOptions()).toEqual({ quality: 'original', subtitleTrackId: null });
  });

  // ── S-mobile-once-22 (finding phlix-mobile-once-023): the stored default
  // subtitle language seeds this sheet, with the SAME matcher the player
  // rails use (the wire rows are 639-2 'eng'/'spa'; the picker writes 639-1
  // 'en'/'es' — a raw compare would keep the setting theater). ────────────
  describe('language seeding (S-mobile-once-22)', () => {
    const seedRows = [
      baseSubtitleTrack({ id: 's-1', label: 'English (CC)', language: 'eng' }),
      baseSubtitleTrack({ id: 's-2', label: 'Español', language: 'spa' }),
      baseSubtitleTrack({ id: 's-3', label: 'Japanese', language: 'jpn' }),
    ];

    it('seedSubtitleChoiceForLanguage picks the first matching row, folding 639-2 aliases', () => {
      expect(seedSubtitleChoiceForLanguage(seedRows, 'es')).toBe('s-2');
      expect(seedSubtitleChoiceForLanguage(seedRows, 'ja')).toBe('s-3');
      expect(seedSubtitleChoiceForLanguage(seedRows, 'en')).toBe('s-1');
    });

    it('no match / blank preference / missing rails fall back to None', () => {
      expect(seedSubtitleChoiceForLanguage(seedRows, 'zzz')).toBe(NO_SUBTITLE);
      expect(seedSubtitleChoiceForLanguage(seedRows, '')).toBe(NO_SUBTITLE);
      expect(seedSubtitleChoiceForLanguage(seedRows, null)).toBe(NO_SUBTITLE);
      expect(seedSubtitleChoiceForLanguage(null, 'en')).toBe(NO_SUBTITLE);
    });

    it('buildSubtitleChoices promotes matching rows under the leading None, preserving wire order', () => {
      const choices = buildSubtitleChoices(seedRows, 'en');
      expect(choices.map((c) => c.id)).toEqual([null, 's-1', 's-2', 's-3']);
      // 'spa' matches s-2 only — it leads the track block after None.
      expect(buildSubtitleChoices(seedRows, 'es').map((c) => c.id)).toEqual([
        null,
        's-2',
        's-1',
        's-3',
      ]);
      // A preference matching nothing leaves the order untouched.
      expect(buildSubtitleChoices(seedRows, 'zzz').map((c) => c.id)).toEqual([
        null,
        's-1',
        's-2',
        's-3',
      ]);
    });

    it('defaultDownloadOptions carries the seeded pick when rails and preference match', () => {
      expect(defaultDownloadOptions(seedRows, 'es')).toEqual({
        quality: ORIGINAL_QUALITY,
        subtitleTrackId: 's-2',
      });
      expect(defaultDownloadOptions(seedRows, 'zzz').subtitleTrackId).toBeNull();
    });

    it('the sheet OPENS on the seeded row (store read), not on None', () => {
      mockSettings.defaultSubtitleLanguage = 'es';
      const host = new HookHost();
      renderSheet(host, {
        itemName: 'Cowboy Bebop',
        ladder: [],
        subtitleTracks: seedRows,
        onCancel: jest.fn(),
        onConfirm: jest.fn(),
      });
      // The open effect's seed write lands on the next commit — same
      // re-render-after-effect law the re-open test above uses.
      const tree = host.rerender();
      expect(isRowSelected(rowFor(tree, 'subtitle', 's-2'))).toBe(true);
      expect(isRowSelected(rowFor(tree, 'subtitle', null))).toBe(false);
      // Confirm without a touch carries the SEEDED pick — the setting is
      // actually applied, the cure the finding demanded.
      const onConfirm = jest.fn();
      const h2 = new HookHost();
      renderSheet(h2, {
        itemName: 'Cowboy Bebop',
        ladder: [],
        subtitleTracks: seedRows,
        onCancel: jest.fn(),
        onConfirm,
      });
      const t2 = h2.rerender();
      press(confirmButton(t2));
      expect(onConfirm).toHaveBeenCalledWith({ quality: 'original', subtitleTrackId: 's-2' });
    });

    it('a user override inside the sheet stands (None included) and a re-open re-seeds', () => {
      mockSettings.defaultSubtitleLanguage = 'es';
      const host = new HookHost();
      let tree = renderSheet(host, {
        itemName: 'Item',
        ladder: [],
        subtitleTracks: seedRows,
        onCancel: jest.fn(),
        onConfirm: jest.fn(),
      });
      // Override the seed with the explicit None row.
      press(rowFor(tree, 'subtitle', null));
      tree = host.rerender();
      expect(isRowSelected(rowFor(tree, 'subtitle', null))).toBe(true);
      expect(isRowSelected(rowFor(tree, 'subtitle', 's-2'))).toBe(false);
      // Re-open: fresh session, re-seeded from the stored default.
      renderSheet(host, {
        itemName: 'Item',
        ladder: [],
        subtitleTracks: seedRows,
        onCancel: jest.fn(),
        onConfirm: jest.fn(),
      }, false);
      tree = renderSheet(host, {
        itemName: 'Item',
        ladder: [],
        subtitleTracks: seedRows,
        onCancel: jest.fn(),
        onConfirm: jest.fn(),
      }, true);
      tree = host.rerender();
      expect(isRowSelected(rowFor(tree, 'subtitle', 's-2'))).toBe(true);
    });
  });

  describe('sheet flow (hook host)', () => {
    const ladder = [
      baseRendition({ id: '1080p', label: '1080p HD' }),
      baseRendition({ id: '720p', label: '720p', height: 720, width: 1280 }),
    ];
    const tracks = [
      baseSubtitleTrack({ id: 's-1', label: 'English (CC)' }),
      baseSubtitleTrack({ id: 's-2', label: 'Español', language: 'spa' }),
    ];

    it('opens on Original + None with ladder and subtitle rows present', () => {
      const host = new HookHost();
      const tree = renderSheet(host, {
        itemName: 'Hellsing OVA',
        ladder,
        subtitleTracks: tracks,
        onCancel: jest.fn(),
        onConfirm: jest.fn(),
      });
      expect(isRowSelected(rowFor(tree, 'quality', 'original'))).toBe(true);
      expect(isRowSelected(rowFor(tree, 'subtitle', null))).toBe(true);
      expect(rowFor(tree, 'quality', '1080p')).toBeDefined();
      expect(rowFor(tree, 'subtitle', 's-1')).toBeDefined();
    });

    it('S-monce-021: gated picks are visible but NOT selectable — confirm carries Original + None', () => {
      const host = new HookHost();
      const onConfirm = jest.fn();
      let tree = renderSheet(host, {
        itemName: 'Hellsing OVA',
        ladder,
        subtitleTracks: tracks,
        onCancel: jest.fn(),
        onConfirm,
      });
      // Tapping a gated rung / track must not move the pick the bridge
      // cannot honor: the rows render but their press is a no-op.
      press(rowFor(tree, 'quality', '1080p'));
      press(rowFor(tree, 'subtitle', 's-2'));
      tree = host.rerender();
      expect(isRowSelected(rowFor(tree, 'quality', '1080p'))).toBe(false);
      expect(isRowSelected(rowFor(tree, 'quality', 'original'))).toBe(true);
      expect(isRowSelected(rowFor(tree, 'subtitle', 's-2'))).toBe(false);
      expect(isRowSelected(rowFor(tree, 'subtitle', null))).toBe(true);
      // The gated rows carry the visible 'server support needed' note and
      // the disabled flag; Original + None stay selectable.
      expect(rowFor(tree, 'quality', '1080p')?.props.disabled).toBe(true);
      const qNote = findOne(
        tree,
        (el) => el.props.testID === 'download-option-note-quality-1080p'
      );
      expect(qNote).toBeDefined();
      expect(qNote!.props.children).toBe(SERVER_SUPPORT_NOTE);
      const sNote = findOne(
        tree,
        (el) => el.props.testID === 'download-option-note-subtitle-s-2'
      );
      expect(sNote).toBeDefined();
      expect(sNote!.props.children).toBe(SERVER_SUPPORT_NOTE);
      expect(rowFor(tree, 'quality', 'original')?.props.disabled).toBeFalsy();
      expect(rowFor(tree, 'subtitle', null)?.props.disabled).toBeFalsy();
      press(confirmButton(tree));
      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(onConfirm).toHaveBeenCalledWith({ quality: 'original', subtitleTrackId: null });
    });

    it('S-monce-021: with a duration, quality rows show an estimated-bytes readout', () => {
      const host = new HookHost();
      const sizedLadder = [
        // 8 Mbps over 3600s = 3.6e9 bytes ≈ 3.36 GB.
        baseRendition({ id: '1080p', label: '1080p HD', bitrate: 8_000_000 }),
      ];
      const tree = renderSheet(
        host,
        {
          itemName: 'Item',
          ladder: sizedLadder,
          subtitleTracks: [],
          onCancel: jest.fn(),
          onConfirm: jest.fn(),
          durationSeconds: 3600,
        },
        true
      );
      const estimate = findOne(
        tree,
        (el) => el.props.testID === 'download-option-estimate-quality-1080p'
      );
      expect(estimate).toBeDefined();
      expect(estimate!.props.children).toBe(`~${formatFileSize(3_600_000_000)}`);
      // No duration ⇒ no estimate is rendered (never an invented size).
      const host2 = new HookHost();
      const tree2 = renderSheet(
        host2,
        {
          itemName: 'Item',
          ladder: sizedLadder,
          subtitleTracks: [],
          onCancel: jest.fn(),
          onConfirm: jest.fn(),
        },
        true
      );
      expect(
        findOne(tree2, (el) => el.props.testID === 'download-option-estimate-quality-1080p')
      ).toBeUndefined();
    });

    it('confirming without a touch sends Original + None', () => {
      const host = new HookHost();
      const onConfirm = jest.fn();
      const tree = renderSheet(host, {
        itemName: 'Item',
        ladder,
        subtitleTracks: tracks,
        onCancel: jest.fn(),
        onConfirm,
      });
      press(confirmButton(tree));
      expect(onConfirm).toHaveBeenCalledWith({ quality: 'original', subtitleTrackId: null });
    });

    it('a re-open resets the selection — cancelled picks never leak', () => {
      const host = new HookHost();
      const onConfirm = jest.fn();
      const props = {
        itemName: 'Item',
        ladder,
        subtitleTracks: tracks,
        onCancel: jest.fn(),
        onConfirm,
      };
      let tree = renderSheet(host, props, true);
      press(rowFor(tree, 'quality', '720p'));
      press(rowFor(tree, 'subtitle', 's-1'));
      tree = host.rerender();
      // Dismiss, then open again for the next item. The reset lives in the
      // open effect, so re-render once after the effect commits (React would
      // re-render on the state write it performs).
      tree = renderSheet(host, props, false);
      tree = renderSheet(host, props, true);
      tree = host.rerender();
      expect(isRowSelected(rowFor(tree, 'quality', 'original'))).toBe(true);
      expect(isRowSelected(rowFor(tree, 'subtitle', null))).toBe(true);
      press(confirmButton(tree));
      expect(onConfirm).toHaveBeenCalledWith({ quality: 'original', subtitleTrackId: null });
    });

    it('cancel fires onCancel from both the button and the Modal back path', () => {
      const host = new HookHost();
      const onCancel = jest.fn();
      const tree = renderSheet(host, { itemName: 'Item', onCancel, onConfirm: jest.fn() });
      press(cancelButton(tree));
      expect(onCancel).toHaveBeenCalledTimes(1);
      // The Modal's onRequestClose is the hardware-back dismissal path.
      const modal = findOne(tree, (el) => typeof el.props.onRequestClose === 'function');
      expect(modal).toBeDefined();
      (modal!.props.onRequestClose as () => void)();
      expect(onCancel).toHaveBeenCalledTimes(2);
    });
  });
});
