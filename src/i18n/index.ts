/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/i18n/index.ts
//
// The i18n foundation, ported from the console client's grow-only catalog
// pattern (resources/lang/*.php + scripts/check-i18n-catalogs.php + the
// pinned-file list in scripts/check-i18n-hardcoded.php). Rationale for the
// port, and the posture it inherits, is phlix-mobile-ui-004: this app shipped
// ~535 inline English literals across 51 files behind a deliberately
// English-only doctrine (see the `LANGUAGE:` header in
// src/syncplay/syncplayErrors.ts — "shipping a half-wired translation layer
// would be dishonest").
//
// WHAT THIS LAYER IS: one keyed message table (`src/i18n/lang/<locale>.json`,
// `en` is the source of truth) behind ONE resolver (`t`), plus a grow-only
// pinned-file list that scripts/check-i18n-catalogs.mjs enforces. Call sites
// address sentences by key; the catalog owns the bytes. The ratchet law is the
// console's: converted files join the pinned list and can never re-acquire raw
// display prose — new files join by converting, never by being born raw (same
// discipline this repo already applies to colors in `.eslintrc.js` MW-123, and
// which src/theme/tokens.ts:26 names as estate precedent).
//
// WHAT THIS LAYER IS NOT: a locale switcher, a language detector, or a
// translation pipeline. `en` is the only catalog and the only active locale;
// UI language does not change at runtime. Shipping a picker over one catalog
// would be the half-wired layer the finding warns against — a second locale
// lands by adding its catalog file (the checker then enforces key-set and
// placeholder parity against `en` on every CI run) and registering it here.
//
// Interpolation mirrors the console's placeholder syntax: `{token}` braces,
// `[a-z_]+` token names, replaced from the params object; an unbraced token
// mismatch is a checker failure, not a silent render.

import en from './lang/en.json';

/** The catalog shape: every key maps to a display string. */
type Catalog = Readonly<Record<string, string>>;

/**
 * Locale registry. Swap the value type for the real per-locale maps when a
 * second catalog lands — every call site keeps working unchanged, which is
 * the whole point of the single-resolver design (syncplayErrors doctrine).
 */
const catalogs: Record<'en', Catalog> = { en };

/** The one shipped locale. Deliberately not user-selectable (see header). */
const ACTIVE_LOCALE: 'en' = 'en';

/**
 * Every message key this app can render, derived from the source-of-truth
 * catalog. Adding a key to `src/i18n/lang/en.json` grows this union; a call
 * site using a key that does not exist is a compile error AND a
 * `npm run check:i18n` failure (the checker scans `t()` arguments).
 */
export type MessageKey = keyof typeof en;

/** Interpolation parameters: token name (without braces) → display value. */
export type MessageParams = Readonly<Record<string, string | number>>;

/**
 * Resolve a message key to its display string, substituting `{token}`
 * placeholders from `params`.
 *
 * Fallback ladder (console semantics, kept per-key so a partial future locale
 * degrades per sentence, never wholesale): active-locale entry, then `en`,
 * then the raw key itself — a raw key on screen is loud and greppable, which
 * is honest; a silently empty label is not.
 */
export const t = (key: MessageKey, params?: MessageParams): string => {
  const localized: string | undefined = catalogs[ACTIVE_LOCALE][key];
  const template = localized ?? catalogs.en[key] ?? key;
  if (params === undefined) {
    return template;
  }
  return template.replace(/\{([a-z_]+)\}/g, (token: string, name: string): string =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : token,
  );
};
