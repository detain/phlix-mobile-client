/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/theme/__tests__/serverTheme.test.ts
//
// S-mobile-once-38 (finding phlix-mobile-once-038): pins the mobile theme
// engine — built-in id tripwire vs @phlix/tokens, the slot map, extends-chain
// layering, the renderability gate, the disclosure law for server-missing
// ids, the dark flag, and the picker option order. Pure functions; no RN.

import { resolveTheme, THEMES } from '@phlix/tokens';
import { colors } from '../tokens';
import {
  BUILT_IN_THEME_IDS,
  BUILT_IN_THEME_LABELS,
  builtInPalette,
  isBuiltInThemeId,
  isRenderableColor,
  layeredPalette,
  resolveMobileTheme,
  themeDisplayName,
  themePickerOptions,
  type ServerTheme,
} from '../serverTheme';

function galleryEntry(overrides: Partial<ServerTheme> & { id: string }): ServerTheme {
  return {
    name: overrides.id,
    dark: true,
    extends: null,
    tokens: {},
    source: 'plugin',
    builtIn: false,
    ...overrides,
  };
}

describe('built-in id tripwire (per-client copy law)', () => {
  it('matches the @phlix/tokens THEMES export exactly', () => {
    expect([...BUILT_IN_THEME_IDS].sort()).toEqual([...THEMES].sort());
  });

  it('isBuiltInThemeId gates membership', () => {
    expect(isBuiltInThemeId('nocturne')).toBe(true);
    expect(isBuiltInThemeId('acme-night')).toBe(false);
  });
});

describe('resolveMobileTheme — the no-choice leg', () => {
  it('empty / null / undefined keep the boot-default palette SILENTLY', () => {
    for (const id of ['', null, undefined]) {
      const resolved = resolveMobileTheme(id, []);
      expect(resolved.palette).toBe(colors);
      expect(resolved.note).toBeNull();
      expect(resolved.dark).toBe(true);
    }
  });
});

describe('resolveMobileTheme — built-ins map through the package', () => {
  it('nocturne palette is the package map, slot by slot', () => {
    const nocturne = resolveTheme('nocturne');
    const resolved = resolveMobileTheme('nocturne', []);
    expect(resolved.note).toBeNull();
    expect(resolved.dark).toBe(true);
    expect(resolved.palette.appBackground).toBe(nocturne['--bg']);
    expect(resolved.palette.sheetBackground).toBe(nocturne['--surface']);
    expect(resolved.palette.cardSurface).toBe(nocturne['--surface-2']);
    expect(resolved.palette.inputBackground).toBe(nocturne['--surface-2']);
    expect(resolved.palette.textPrimary).toBe(nocturne['--text']);
    expect(resolved.palette.textSecondary).toBe(nocturne['--text-muted']);
    expect(resolved.palette.textMuted).toBe(nocturne['--text-faint']);
    expect(resolved.palette.placeholderText).toBe(nocturne['--text-subtle']);
    expect(resolved.palette.link).toBe(nocturne['--accent']);
    expect(resolved.palette.danger).toBe(nocturne['--error']);
    expect(resolved.palette.dangerText).toBe(nocturne['--error']);
    // black is theme-invariant (unmapped slot keeps the literal).
    expect(resolved.palette.black).toBe(colors.black);
  });

  it('daylight flips the dark flag off and maps its own ink', () => {
    const daylight = resolveTheme('daylight');
    const resolved = resolveMobileTheme('daylight', []);
    expect(resolved.dark).toBe(false);
    expect(resolved.palette.textPrimary).toBe(daylight['--text']);
    expect(resolved.palette.appBackground).toBe(daylight['--bg']);
  });

  it('midnight stays dark', () => {
    expect(resolveMobileTheme('midnight', []).dark).toBe(true);
  });

  it('every built-in palette is COMPLETE and all-renderable', () => {
    for (const id of BUILT_IN_THEME_IDS) {
      const palette = builtInPalette(id);
      for (const value of Object.values(palette)) {
        expect(value).toEqual(expect.any(String));
        expect(isRenderableColor(value)).toBe(true);
      }
    }
  });
});

describe('resolveMobileTheme — the disclosure law', () => {
  it('an id the server does not serve falls back to Nocturne WITH a note', () => {
    const resolved = resolveMobileTheme('ghost-theme', []);
    expect(resolved.palette).toEqual(builtInPalette('nocturne'));
    expect(resolved.note).not.toBeNull();
    expect(resolved.note).toContain('ghost-theme');
    expect(resolved.dark).toBe(true);
  });

  it('the note names the stored id verbatim (never falsifies the choice)', () => {
    expect(resolveMobileTheme('AcMe-MiXeD', []).note).toContain('AcMe-MiXeD');
  });
});

describe('layeredPalette — the extends engine', () => {
  it('null for an id neither built-in nor in the gallery', () => {
    expect(layeredPalette('ghost', [])).toBeNull();
  });

  it('a plugin over nocturne layers its own tokens, inherits the rest', () => {
    const gallery = [
      galleryEntry({ id: 'acme', extends: 'nocturne', tokens: { '--bg': '#101010' } }),
    ];
    const nocturne = resolveTheme('nocturne');
    const palette = layeredPalette('acme', gallery)!;
    expect(palette.appBackground).toBe('#101010');
    expect(palette.sheetBackground).toBe(nocturne['--surface']);
    expect(palette.textPrimary).toBe(nocturne['--text']);
  });

  it('plugin→plugin→built-in chains merge root→leaf (leaf wins per token)', () => {
    const gallery = [
      galleryEntry({ id: 'leaf', extends: 'mid', tokens: { '--bg': '#010101' } }),
      galleryEntry({ id: 'mid', extends: 'nocturne', tokens: { '--bg': '#020202', '--text': '#eeeeee' } }),
    ];
    const palette = layeredPalette('leaf', gallery)!;
    expect(palette.appBackground).toBe('#010101'); // leaf beats parent
    expect(palette.textPrimary).toBe('#eeeeee'); // parent beats root
    expect(palette.link).toBe(resolveTheme('nocturne')['--accent']); // root fills
  });

  it('a theme with no declared parent roots at nocturne', () => {
    const gallery = [galleryEntry({ id: 'orphan', tokens: { '--accent': '#abcdef' } })];
    const palette = layeredPalette('orphan', gallery)!;
    expect(palette.appBackground).toBe(resolveTheme('nocturne')['--bg']);
    expect(palette.link).toBe('#abcdef');
  });

  it('a dangling parent falls back to the nocturne base', () => {
    const gallery = [galleryEntry({ id: 'x', extends: 'never-installed', tokens: { '--text': '#123456' } })];
    const palette = layeredPalette('x', gallery)!;
    expect(palette.textPrimary).toBe('#123456');
    expect(palette.sheetBackground).toBe(resolveTheme('nocturne')['--surface']);
  });

  it('an extends CYCLE terminates instead of spinning', () => {
    const gallery = [
      galleryEntry({ id: 'a', extends: 'b', tokens: { '--bg': '#aaaaaaaa' } }),
      galleryEntry({ id: 'b', extends: 'a', tokens: { '--text': '#bbbbbb' } }),
    ];
    const palette = layeredPalette('a', gallery);
    expect(palette).not.toBeNull();
    expect(palette!.appBackground).toBe('#aaaaaaaa'); // leaf still wins
  });
});

describe('the renderability gate', () => {
  it('admits hex (3/4/6/8) and rgb/rgba literals', () => {
    for (const good of ['#fff', '#ffff', '#ffffff', '#ffffffff', 'rgb(1,2,3)', 'rgba(1, 2, 3, 0.5)']) {
      expect(isRenderableColor(good)).toBe(true);
    }
  });

  it('rejects garbage, nested var(), and empties', () => {
    for (const bad of ['notacolor', 'var(--bg)', '', '  ', 'red', 'hsl(0,0%,0%)', 42, null]) {
      expect(isRenderableColor(bad as unknown)).toBe(false);
    }
  });

  it('a non-renderable override loses the slot to the base, never to garbage', () => {
    const gallery = [
      galleryEntry({ id: 'trash', extends: 'nocturne', tokens: { '--bg': 'var(--oops)', '--text': 'red' } }),
    ];
    const palette = layeredPalette('trash', gallery)!;
    const nocturne = resolveTheme('nocturne');
    expect(palette.appBackground).toBe(nocturne['--bg']);
    expect(palette.textPrimary).toBe(nocturne['--text']);
  });

  it('an rgba composite IS admitted (RN accepts it)', () => {
    const gallery = [
      galleryEntry({ id: 'glass', tokens: { '--surface': 'rgba(20, 20, 20, 0.8)' } }),
    ];
    expect(layeredPalette('glass', gallery)!.sheetBackground).toBe('rgba(20, 20, 20, 0.8)');
  });
});

describe('the dark flag law', () => {
  it('a gallery entry boolean wins', () => {
    const light = resolveMobileTheme('mylight', [
      galleryEntry({ id: 'mylight', dark: false as ServerTheme['dark'] }),
    ]);
    expect(light.dark).toBe(false);
  });

  it('a non-boolean dark (null from a foreign producer) defaults dark', () => {
    const resolved = resolveMobileTheme('weird', [
      { ...galleryEntry({ id: 'weird' }), dark: null } as unknown as ServerTheme,
    ]);
    expect(resolved.dark).toBe(true);
  });

  it('gallery-listed themes resolve with no disclosure note', () => {
    const resolved = resolveMobileTheme('listed', [galleryEntry({ id: 'listed' })]);
    expect(resolved.note).toBeNull();
    expect(resolved.palette).toEqual(layeredPalette('listed', [galleryEntry({ id: 'listed' })])!);
  });
});

describe('labels + picker options', () => {
  it('themeDisplayName: empty → Nocturne; gallery name beats all; unknown verbatim', () => {
    expect(themeDisplayName('', [])).toBe('Nocturne');
    expect(themeDisplayName('daylight', [])).toBe(BUILT_IN_THEME_LABELS.daylight);
    const gallery = [galleryEntry({ id: 'acme', name: 'Acme Night' })];
    expect(themeDisplayName('acme', gallery)).toBe('Acme Night');
    expect(themeDisplayName('ghost', [])).toBe('ghost');
  });

  it('themePickerOptions: built-ins first (stable), gallery appended, deduped by id', () => {
    const gallery = [
      galleryEntry({ id: 'acme', name: 'Acme Night' }),
      galleryEntry({ id: 'nocturne', name: 'Server Nocturne', builtIn: true, source: null }),
    ];
    const options = themePickerOptions(gallery);
    expect(options.map((o) => o.id)).toEqual(['nocturne', 'daylight', 'midnight', 'acme']);
    expect(options[0].label).toBe('Nocturne'); // dedup keeps the built-in label
    expect(options[3].label).toBe('Acme Night');
    expect(themePickerOptions([]).map((o) => o.id)).toEqual([...BUILT_IN_THEME_IDS]);
  });
});
