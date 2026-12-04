/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/theme/useTheme.ts
//
// S-mobile-once-38b (finding phlix-mobile-once-038, part 2/2): the theme
// CONSUMERS. Part 1 (S-mobile-once-38) resolved the server's effective theme
// into the live store slots (themePalette / serverThemeDark / serverThemeNote)
// and its bank row disclosed the consumer wiring, "starting with the status
// bar", as landing here.
//
// Why doors and not an imperative set: React Native's StatusBar keeps a
// DECLARATIVE props stack (each mounted <StatusBar> pushes on mount, pops on
// unmount; the merge lets the latest non-null value win), and its own docs
// state that imperative set* calls "will be overridden whenever a StatusBar
// component is mounted or unmounted". The app's whole normal chrome therefore
// flows through its two declared doors — App.tsx (root) and SafeContainer.tsx
// (per-screen) — which consume this module. PlayerScreen keeps its own
// <StatusBar hidden /> entry untouched: that is fullscreen intent, not chrome
// theming.
//
// Adoption law (documented in docs/themes.md): OS chrome consumes the live
// theme NOW through these doors; app surfaces adopt useThemePalette()
// incrementally file-by-file (the MW-123 hex ratchet drives the conversion).
// Until a surface converts it paints the boot theme colors exactly as before.
//
// Why the doors declare barStyle only: React Native 0.88 removed the
// Android-only `backgroundColor`/`translucent` StatusBar props entirely — the
// props stack tracks just barStyle and hidden (types_generated
// StatusBar.d.ts). The themed shell therefore reaches the pixels through the
// mounted View (SafeContainer paints it and every status-bar inset rides
// inside it), while the OS bar keeps the platform background with the theme's
// contrast rule applied on top.

import { useSettingsStore } from '../stores/useSettingsStore';
import type { MobilePalette } from './serverTheme';

export type StatusBarBarStyle = 'light-content' | 'dark-content';

/**
 * The contrast rule as a pure mapping (tested as such): a dark shell (the
 * Nocturne boot, Midnight, and every plugin theme by default) gets
 * light-content icons; Daylight gets dark-content. The boot flag is true, so
 * this byte-reproduces the static `barStyle="light-content"` posture every
 * pre-38b build shipped.
 */
export function barStyleForShell(dark: boolean): StatusBarBarStyle {
  return dark ? 'light-content' : 'dark-content';
}

/** The live barStyle for the two chrome doors (primitive selector, so
 *  zustand's default equality keeps re-renders to actual theme changes). */
export function useStatusBarBarStyle(): StatusBarBarStyle {
  return barStyleForShell(useSettingsStore((state) => state.serverThemeDark));
}

/** The live shell color — SafeContainer's default background and the door
 *  future surface conversions read instead of the static colors token. */
export function useThemeShellColor(): string {
  return useSettingsStore((state) => state.themePalette.appBackground);
}

/**
 * The live palette for surfaces being converted — the door MW-123 conversions
 * should read instead of importing the static `colors` token object.
 */
export function useThemePalette(): MobilePalette {
  return useSettingsStore((state) => state.themePalette);
}
