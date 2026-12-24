/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/touchTargets.ts
//
// S-mui-021 (finding mobile-ui-024): pure touch-target geometry behind the
// chip cures in ProfileSelectScreen (rating chips) and MediaFilterControls
// (rating/sort chips, the bare-text Clear, the orderToggle). Pre-cure these
// pressables were ~25–39pt pills (Clear had NO style at all) — under the
// 44pt platform floor, so a thumb mis-tap was structurally available.
//
// The law lives here as data, NOT as a StyleSheet constant inside a screen:
// the screens' StyleSheets spread these very objects, so the mirror test
// (src/screens/__tests__/chipsTouchTargets.test.ts) asserts against the
// source of truth the app renders — same shape as the A–Z rail's
// RAIL_BUTTON_LAYOUT (searchScreenHelpers.ts, S-mui-019). The platform
// floor literal itself stays in the test: raising the constant here can
// never self-satisfy the law.

/** The platform minimum touch target (iOS HIG 44pt). */
export const CHIP_TARGET_MIN_SIZE_PT = 44;

/**
 * Laid-out geometry of one chip / bare-text control — a >=44x44pt touch
 * square from the control's own layout. No hitSlop by construction: chips
 * wrap in rows separated by 8pt margins, so slop would make neighbouring
 * rects claim the same point (the same reasoning the A–Z rail pinned).
 */
export const CHIP_TOUCH_LAYOUT = {
  minHeight: CHIP_TARGET_MIN_SIZE_PT,
  minWidth: CHIP_TARGET_MIN_SIZE_PT,
  alignItems: 'center',
  justifyContent: 'center',
} as const;
