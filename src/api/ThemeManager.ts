/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/ThemeManager.ts
/**
 * S-mobile-once-38 (finding phlix-mobile-once-038): the effective-theme door.
 *
 * Owns the two existing wire calls the theme feature needs —
 * GET /api/v1/themes (the gallery) and GET/PUT /api/v1/users/me/settings
 * (the stored choice, via UserManager's whitelisted `theme` key) — and the
 * one place that turns the stored id into live mobile state. No new
 * endpoints, no new wire codes; hub deployments answer /themes with a 404
 * and every read degrades silently to the boot default (phlix-ui v0.99.21
 * precedent: '404/hub silent degrade').
 */
import apiClient from './client';
import { userManager } from './UserManager';
import { useSettingsStore } from '../stores/useSettingsStore';
import {
  isBuiltInThemeId,
  resolveMobileTheme,
  type ServerTheme,
} from '../theme/serverTheme';

export type { ServerTheme };

class ThemeManager {
  /**
   * GET /themes → { themes }. Unwraps the envelope and answers [] on ANY
   * failure (offline, hub 404, pre-themes server) — the picker's degrade
   * door: with no gallery the built-in options still render, exactly the
   * server-side reality a missing plugin theme would disclose.
   */
  async listThemes(): Promise<ServerTheme[]> {
    try {
      const res = await apiClient.get<{ themes?: ServerTheme[] }>('/themes');
      return Array.isArray(res.themes) ? res.themes : [];
    } catch {
      return [];
    }
  }

  /**
   * Read the effective (server-stored) theme id from the settings row.
   * The theme field is optional in UserSettings (fresh accounts, older
   * servers); anything non-string reads as '' — "no theme chosen".
   */
  async getEffectiveThemeId(): Promise<string> {
    const settings = await userManager.getSettings();
    return typeof settings.theme === 'string' ? settings.theme : '';
  }

  /**
   * Persist the choice: PUT /users/me/settings with the single whitelisted
   * `theme` key (byte-ident envelope to every other settings write — the
   * same updateSettings door the language pickers use). Throws to the
   * caller; SettingsScreen owns the revert+Alert on rejection.
   */
  async persistTheme(themeId: string): Promise<void> {
    await userManager.updateSettings({ theme: themeId });
  }

  /**
   * Apply the effective theme to the live store — the login/boot door
   * (useAuthStore fires this after a verified session). NEVER throws: a
   * failed read (offline, hub, first-run before any PUT) leaves the
   * boot-default palette in place, silent by design. A built-in id needs
   * no gallery; only a plugin id spends the second round-trip, and a
   * failed gallery degrades to [] — an unknown plugin id then lands the
   * documented Nocturne fallback WITH its disclosure note.
   */
  async applyEffectiveTheme(): Promise<void> {
    try {
      const themeId = await this.getEffectiveThemeId();
      const gallery =
        themeId !== '' && !isBuiltInThemeId(themeId) ? await this.listThemes() : [];
      const resolved = resolveMobileTheme(themeId, gallery);
      useSettingsStore.getState().setServerThemeState({
        serverTheme: themeId,
        themePalette: resolved.palette,
        serverThemeNote: resolved.note,
        serverThemeDark: resolved.dark,
      });
    } catch {
      // Degrade silent: keep the boot-default palette. The next verified
      // boot/login retries; nothing here may gate the auth path.
    }
  }
}

export const themeManager = new ThemeManager();
