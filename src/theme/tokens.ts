/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/theme/tokens.ts
/**
 * Design tokens — the single color source (MW-123, review mobile__gameux #8).
 *
 * The audit counted 47 distinct raw hex values hand-copied 865 times across
 * 66 files (measured at this lane's parent 9a599d7, `src/` minus
 * `__tests__`), including two near-identical darks used interchangeably:
 * `#0f0f1a` (the app-wide shell ground) and `#1a1a2e` (the bottom-sheet /
 * nav-chrome ground). A reader could not tell a shell from a sheet by its
 * color literal, and a designer could not retint either one without a
 * 66-file hunt. This file names the family; the names say what the surface
 * IS, so the two darks can never be confused again — the cure is naming,
 * not merging: both values stay, each finally carries its role.
 *
 * The ratchet law: the ESLint rule in `.eslintrc.js` (MW-123) forbids raw
 * hex literals inside StyleSheet.create blocks in the files converted here,
 * and the converted files list is the pin — new files join by converting,
 * never by being born raw. Estate precedent: the console client's
 * check-i18n-hardcoded pinned-file-list (same grow-only discipline), since
 * S-ui-04 mirrored in-repo by scripts/check-i18n-catalogs.mjs and its
 * machine-checked artifact src/i18n/pinned-files.json.
 *
 * Scope note: rgba() alpha composites (scrims, pressed states) are NOT yet
 * tokenized — they are shades of these colors, and inventing an alpha
 * family without a design-tool consumer would be a second source in
 * disguise. When one is needed it gets its own named slot here. One now
 * qualifies: `accentSoft` below is not an invented alpha, it is the
 * @phlix/tokens package's own `--accent-soft` role, which is a design-tool
 * consumer by construction and maps like every other package slot.
 */
export const colors = {
  /** The app-wide shell ground (StatusBar, Home, tab screens). */
  appBackground: '#0f0f1a',
  /** Bottom-sheet content ground — also what RootNavigator's header/tab
   * chrome uses (one value, two roles; the census says so, the name says
   * the primary one). This is NOT the shell ground; see appBackground. */
  sheetBackground: '#1a1a2e',
  /** Cards, list dividers, switch "off" track. */
  cardSurface: '#2d2d44',
  /** Text-input ground (darker than the sheet it sits on). */
  inputBackground: '#1a1a1a',

  /** Highest-emphasis text on any dark ground. */
  textPrimary: '#fff',
  /** Labels, timestamps, helper text — the MW-104 PROMOTED ink: the only
   * grays measured to clear both contrast floors on their real grounds
   * (4.81 on the sheet, 3.77 on the fill). Retired values deliberately do
   * NOT get token homes: naming a convicted color would launder it back
   * into every converted file (the census pin in
   * `__tests__/utils/textScalePolicy.test.ts` enforces the law). */
  textSecondary: '#888',
  /** Borders/disabled states — quieter than secondary. */
  textMuted: '#444',
  /** Placeholder ink for text inputs — S-ui-17 (phlix-mobile-ui-054). The
   * MW-104 promotion stopped one shade short: #888 carries a field's hint
   * at 3.77 on the #2d2d44 input fill (PC modal-sheet inputs/tagInput —
   * clears only the 3.5 advisory floor). #999 lifts the SAME role to 4.69
   * on that #2d2d44 ground and 5.99 on Login's #1a1a2e input fill (its
   * styles.input backgroundColor) — WCAG AA 4.5 outright on both, pinned
   * against contrastRatio() in __tests__/screens/wmin61UiPins.test.ts (plus
   * a defensive #1a1a1a inputBackground arm at 6.11). The sub-AA CURE is
   * the #2d2d44-sheet sites; on Login's real #1a1a2e ground the retired
   * #888 already measured 4.81 (AA), so the token move there is
   * unification, not a rescue. #999 is not
   * a convicted value (nothing in the census owns it) and it already has
   * app precedent (ProfileSelectScreen's copy grays). Meta copy stays on
   * textSecondary; this token's duty is placeholders ONLY. */
  placeholderText: '#999',

  /** Interactive accent: links, buttons, active toggles.
   * S-tokens-18 (phlix-tokens-019): the retired CON-23 hex #0066cc is cured
   * to the @phlix/tokens package daylight accent — dist/tokens.json
   * tokens.daylight['--accent'], pinned here via github:detain/phlix-tokens#v0.2.4
   * (value unchanged at v0.2.4 from v0.2.3 and package HEAD 9311dff; the package defines
   * no separate --link key, and this token's docblock role IS the daylight
   * accent role). src/theme/tokens.contract.test.ts pins this literal against
   * both package artifacts; never hand-edit without a package move. */
  link: '#f5a524',
  /** The accent's TEXT role: accent-colored INK (tab tint, links, badges)
   * rather than an accent-colored FILL. S-mui-019 r1 (verdict major): the
   * FILL accent is a light amber that measures 8.36 on this app's dark sheet
   * but only 2.01 on Daylight's `--surface` #fffdf8 (1.82 on its app bg, 1.68
   * on its card) — i.e. WORSE than the convicted #0066cc (3.06) on the one
   * light built-in. The package already separates the roles: `--accent-text`
   * is #f5a524 on the three dark built-ins and #924d10 on Daylight, which
   * measures 6.28 on the Daylight sheet (5.68 / 5.25 on its other two
   * grounds). Read this slot wherever the accent is INK; keep `link` for
   * FILLS, whose paired ink is `textOnAccent`. */
  accentText: '#f5a524',
  /** The accent's soft WASH role: the tinted pill behind a focused tab glyph
   * (S-mui-019 r1, verdict minor — the pill kept the retired CON-23
   * `rgba(0,102,204,0.22)` under an amber glyph, the brand drift
   * phlix-mobile-ui-021 names). Not an invented alpha: this is the package's
   * own `--accent-soft` role, so it maps like every other slot (the scope
   * note above only bars alphas with no design-tool consumer). */
  accentSoft: 'rgba(245, 165, 36, 0.14)',
  /** Ink that sits ON a link-filled surface (primary buttons, avatar tiles,
   * the in-flight spinner). S-mui-019 (findings mobile-ui-021/022/025): the
   * cured accent is a light amber, so the old white-on-fill label measures
   * 2.1:1 on it — every surface that moves its FILL to colors.link must
   * pair it with this dark on-accent ink instead (8.36 measured). Mirrors
   * the package --text-on-accent, which is the same #2a1804 in all three
   * built-ins (contract sweep: aligned, no exclusion). */
  textOnAccent: '#2a1804',
  /** Destructive action ground (leave group, delete). */
  danger: '#cc3333',
  /** Destructive TEXT on dark grounds (error lines) — lighter than danger. */
  dangerText: '#ff6666',
  /** Positive notice TEXT on dark grounds (signup confirmations) — the
   * MW-123-era #28a745 promoted to a slot when S-mui-019 brought
   * LoginScreen into the raw-hex ratchet (6.07 on the app shell). */
  successText: '#28a745',
  /** Warning amber for the offline pill's border ring (S-mui-019): the iOS
   * system warning value the pill shipped since phlix-mobile-ui-060, now a
   * named slot (6.51 on its card ground — clears the 3:1 non-text floor).
   * Deliberately divergent from nocturne --warning (contract exclusion). */
  warningInk: '#ff9f0a',
  /** Transient-notice ink (the deep-link replay sentence) — refreshNotice's
   * #ccc (8.33 on its card ground). UNMAPPED: the package vocabulary has no
   * notice-ink key, so this literal survives every theme, like black. */
  noticeInk: '#ccc',
  /** True black underlays (player letterbox, video surface). */
  black: '#000',
} as const;

export type ColorToken = keyof typeof colors;
