/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/theme/serverTheme.ts
/**
 * S-mobile-once-38 (finding phlix-mobile-once-038): the theme door.
 *
 * The server advertises GET /api/v1/themes — built-ins (nocturne,
 * daylight, midnight, ids copied from Phlix\WebPortal\Themes\BuiltInThemes::IDS
 * with the tripwire below) plus enabled plugin themes, each carrying its OWN
 * non-flattened token map and an optional `extends` parent. The web client
 * layers the extends chain in CSS; React Native has no cascade, so THIS file
 * is the mobile layering engine: it flattens the chain in TypeScript and
 * maps the server token vocabulary onto the small fixed set of mobile slots
 * that src/theme/tokens.ts names (the MW-123 design-token single source).
 *
 * WHICH PLUGIN THEMES RENDER ON MOBILE (the finding's documentation duty):
 * a gallery-listed plugin theme renders whenever it resolves — the theme is
 * installed and enabled server-side. Missing or non-hex tokens do NOT blank
 * the UI: every slot falls back along the extends chain and finally to the
 * nocturne package base, so a partially-specced theme still paints with the
 * inherited shell; only a theme id the server does not serve at all (deleted,
 * disabled, never installed here) cannot render, and then the client shows
 * Nocturne with a one-line disclosure (console-client precedent,
 * phlix-console-client src/Ui/Theme.php: id on the wire, never name;
 * fallback is recorded, not silent). The `dark` flag drives the status-bar
 * posture: a gallery entry's own boolean wins, else the built-in table,
 * else dark (nocturne-rooted inheritance is dark by construction).
 *
 * The wire law: PUT /users/me/settings accepts ONLY a built-in id or an
 * enabled plugin slug (server UserRepository validates against exactly that
 * union and 400s anything else), and this client's picker only ever offers
 * ids drawn from {built-ins ∪ gallery} — so a pick can never itself be the
 * rejected value. Zero new endpoints, zero new error codes: /themes and
 * /users/me/settings are both existing doors.
 */
import { resolveTheme } from '@phlix/tokens';
import { colors, type ColorToken } from './tokens';

/** Server theme gallery entry (GET /api/v1/themes → themes[] element). */
export interface ServerTheme {
  id: string;
  name: string;
  dark: boolean;
  extends: string | null;
  /** The theme's OWN token map (not flattened) — e.g. { "--bg": "#101010" }. */
  tokens: Record<string, string>;
  source: string | null;
  builtIn: boolean;
}

/**
 * Copy of the server's BuiltInThemes::IDS. The tripwire test
 * (src/theme/__tests__/serverTheme.test.ts) pins this list against the
 * @phlix/tokens package's own THEMES export — the same per-client-copy
 * + tripwire doctrine the console client documents for its preset list.
 */
export const BUILT_IN_THEME_IDS = ['nocturne', 'daylight', 'midnight'] as const;

export type BuiltInThemeId = (typeof BUILT_IN_THEME_IDS)[number];

/** Display labels for the built-ins (the gallery also carries them; these
 * keep the picker honest when the gallery fetch degraded to empty). */
export const BUILT_IN_THEME_LABELS: Record<BuiltInThemeId, string> = {
  nocturne: 'Nocturne',
  daylight: 'Daylight',
  midnight: 'Midnight',
};

/** Display label for a light-mode surface text — the ONLY built-in that is
 * not dark; drives the `dark` flag for package-known ids. */
const LIGHT_BUILT_INS: readonly string[] = ['daylight'];

export function isBuiltInThemeId(id: string): id is BuiltInThemeId {
  return (BUILT_IN_THEME_IDS as readonly string[]).includes(id);
}

/** The mobile color palette — the exact slot shape of src/theme/tokens.ts
 * `colors`, the single color source every converted screen reads. */
export type MobilePalette = Record<ColorToken, string>;

/**
 * Server token key → mobile slot. UNMAPPED slots (black, noticeInk) keep their literal:
 * true-black video underlays are theme-invariant. `danger`/`dangerText`
 * share `--error` because the package vocabulary has no separate
 * destructive-ink key; the slot keeps its own fallback on non-hex values.
 *
 * Exported so src/theme/tokens.contract.test.ts can sweep every slot's
 * literal default against the package — S-tokens-021 (phlix-tokens-035).
 * The mapping lives here exactly once; the test consumes it, never copies it.
 */
export const MOBILE_SLOT_SOURCE_TOKENS: ReadonlyArray<
  [slot: ColorToken, source: string | null]
> = [
  ['appBackground', '--bg'],
  ['sheetBackground', '--surface'],
  ['cardSurface', '--surface-2'],
  ['inputBackground', '--surface-2'],
  ['textPrimary', '--text'],
  ['textSecondary', '--text-muted'],
  ['textMuted', '--text-faint'],
  ['placeholderText', '--text-subtle'],
  ['link', '--accent'],
  // S-mui-019 r1 (verdict major): the accent has TWO package roles and mobile
  // needs both. `--accent` is the FILL (paired with --text-on-accent);
  // `--accent-text` is the accent-as-INK role, and on Daylight it is a
  // different color (#924d10, 6.28 on the sheet) precisely because the fill
  // amber is unreadable as text on a light ground (2.01). `--accent-soft` is
  // the accent's wash (the focused-tab pill) — an rgba() composite the
  // renderability gate admits, and a package role, not an invented alpha.
  ['accentText', '--accent-text'],
  ['accentSoft', '--accent-soft'],
  // S-mui-019: the on-accent ink travels with the accent (every built-in
  // ships the same #2a1804); the status inks follow their package roles.
  ['textOnAccent', '--text-on-accent'],
  ['danger', '--error'],
  ['dangerText', '--error'],
  ['successText', '--success'],
  ['warningInk', '--warning'],
  ['noticeInk', null],
  ['black', null],
];

/** React Native accepts hex (3/4/6/8-digit) and rgb()/rgba() functional
 * colors. The package resolves every var() reference to a literal, but
 * rgba(...) composites remain rgba strings for some slots — those ARE valid
 * RN colors, so the gate admits hex and rgb/rgba literals and rejects
 * everything else (nested var(), empty, garbage, template leftovers). */
const HEX_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGB_RE = /^rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(?:,\s*[\d.]+\s*)?\)$/;

export function isRenderableColor(value: unknown): value is string {
  return typeof value === 'string' && (HEX_RE.test(value) || RGB_RE.test(value));
}

/**
 * Flatten a built-in's package token map to the mobile palette. Slots whose
 * package value is not renderable (or whose source key is absent) keep the
 * tokens.ts literal default, so the palette is always complete.
 */
export function builtInPalette(id: BuiltInThemeId): MobilePalette {
  return paletteFromTokenMap(resolveTheme(id));
}

function paletteFromTokenMap(map: Record<string, string>): MobilePalette {
  const palette = { ...colors } as Record<ColorToken, string>;
  for (const [slot, source] of MOBILE_SLOT_SOURCE_TOKENS) {
    if (source === null) {
      continue;
    }
    const value = map[source];
    if (isRenderableColor(value)) {
      palette[slot] = value;
    }
  }
  return palette as MobilePalette;
}

/**
 * Layer the extends chain for `id` and flatten it to a mobile palette.
 * Walk from the theme up through its parents, collecting each theme's OWN
 * token map; the first built-in reached (or nocturne, when the chain dangles
 * or a theme declares no parent) is the package base; overrides apply
 * root→leaf so the leaf theme wins per-token. A non-renderable override
 * value loses the slot to the next-fallback (the base), never to garbage.
 * Returns null when `id` is neither built-in nor present in the gallery.
 */
export function layeredPalette(
  id: string,
  gallery: readonly ServerTheme[]
): MobilePalette | null {
  if (isBuiltInThemeId(id)) {
    return builtInPalette(id);
  }
  const entry = gallery.find((theme) => theme.id === id);
  if (entry === undefined) {
    return null;
  }
  const overrides: Array<Record<string, string>> = [entry.tokens ?? {}];
  const seen = new Set<string>([id]);
  let base: Record<string, string> | null = null;
  let parent = typeof entry.extends === 'string' && entry.extends !== '' ? entry.extends : null;
  while (parent !== null) {
    if (seen.has(parent)) {
      // Cycle guard: a malformed extends loop must not spin the boot path.
      break;
    }
    seen.add(parent);
    if (isBuiltInThemeId(parent)) {
      base = resolveTheme(parent);
      break;
    }
    const parentEntry = gallery.find((theme) => theme.id === parent);
    if (parentEntry === undefined) {
      break; // dangling parent — nocturne root below
    }
    overrides.push(parentEntry.tokens ?? {});
    parent =
      typeof parentEntry.extends === 'string' && parentEntry.extends !== ''
        ? parentEntry.extends
        : null;
  }
  if (base === null) {
    base = resolveTheme('nocturne');
  }
  const merged: Record<string, string> = { ...base };
  for (let i = overrides.length - 1; i >= 0; i -= 1) {
    for (const [key, value] of Object.entries(overrides[i])) {
      // Renderability is gated AT THE MERGE, not after it: a non-renderable
      // leaf override (a var()/CSS-math value React Native cannot paint)
      // must never clobber the renderable value it inherited from its
      // chain base — the slot falls to the BASE, never past it to garbage.
      if (isRenderableColor(value)) {
        merged[key] = value;
      }
    }
  }
  return paletteFromTokenMap(merged);
}

export interface MobileThemeResolution {
  /** The palette the mobile surfaces should paint with. */
  palette: MobilePalette;
  /** One-line disclosure for a theme that cannot render; null = none. */
  note: string | null;
  /** Dark-posture flag (status-bar / future chrome gates). */
  dark: boolean;
}

/**
 * Resolve a stored server theme id (the /users/me/settings `theme` value)
 * to a mobile palette + disclosure. Empty/null id (fresh account, older
 * server, hub session) keeps the boot-default palette SILENTLY — there is
 * nothing to disclose about "no theme chosen". An id the gallery does not
 * contain falls back to Nocturne WITH a note (console precedent: never
 * silently rewrite the user's stored choice).
 */
export function resolveMobileTheme(
  themeId: string | null | undefined,
  gallery: readonly ServerTheme[]
): MobileThemeResolution {
  if (themeId === null || themeId === undefined || themeId === '') {
    return { palette: colors, note: null, dark: true };
  }
  if (isBuiltInThemeId(themeId)) {
    return {
      palette: builtInPalette(themeId),
      note: null,
      dark: !LIGHT_BUILT_INS.includes(themeId),
    };
  }
  const entry = gallery.find((theme) => theme.id === themeId);
  if (entry === undefined) {
    return {
      palette: builtInPalette('nocturne'),
      note: `Theme “${themeId}” is not installed on this server — showing Nocturne.`,
      dark: true,
    };
  }
  return {
    palette: layeredPalette(themeId, gallery) ?? builtInPalette('nocturne'),
    note: null,
    dark: typeof entry.dark === 'boolean' ? entry.dark : true,
  };
}

/** Display label for the row/picker: gallery name wins (plugin themes carry
 * their curated title), built-ins use the local label table, and an unknown
 * id displays verbatim (cross-device honesty — never falsify a stored value). */
export function themeDisplayName(
  themeId: string | null | undefined,
  gallery: readonly ServerTheme[]
): string {
  if (themeId === null || themeId === undefined || themeId === '') {
    return BUILT_IN_THEME_LABELS.nocturne;
  }
  const entry = gallery.find((theme) => theme.id === themeId);
  if (entry !== undefined) {
    return entry.name;
  }
  return isBuiltInThemeId(themeId) ? BUILT_IN_THEME_LABELS[themeId] : themeId;
}

/**
 * Picker options: built-ins ∪ gallery (plugin themes only — the built-ins are
 * already present, and the server's gallery repeats them), deduped by id.
 * Order is stable (nocturne, daylight, midnight, then gallery order) so the
 * sheet never re-shuffles between opens.
 */
export function themePickerOptions(
  gallery: readonly ServerTheme[]
): ReadonlyArray<{ id: string; label: string }> {
  const options: Array<{ id: string; label: string }> = BUILT_IN_THEME_IDS.map((id) => ({
    id,
    label: BUILT_IN_THEME_LABELS[id],
  }));
  const byId = new Set(options.map((option) => option.id));
  for (const theme of gallery) {
    if (!byId.has(theme.id)) {
      byId.add(theme.id);
      options.push({ id: theme.id, label: theme.name });
    }
  }
  return options;
}
