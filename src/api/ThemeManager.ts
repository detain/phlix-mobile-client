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

/**
 * S-mdata-022 (finding phlix-mobile-data-019): the apply generation.
 * applyEffectiveTheme reads across up to two awaits (the settings row, then
 * the gallery for a plugin id); a sign-out→sign-in landing inside that
 * window used to let the abandoned leg commit LAST — painting the previous
 * account's theme over the new one and persisting its stale id into the
 * device-global serverTheme mirror. runSignOutTeardown bumps this counter
 * through the module seam useAuthStore already holds (no new import edge,
 * no store↔api cycle); every apply leg captures it before its first read
 * and drops its commit when the count moved — the same freshness guard
 * hubStore's roster fetch runs on `get().session === hydrated`.
 */
let applyGeneration = 0;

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
   * S-mdata-022 (finding phlix-mobile-data-019): teardown seam. Called by
   * runSignOutTeardown (useAuthStore) so an apply leg still mid-flight when a
   * sign-out lands sees a moved counter at its freshness check and drops its
   * commit instead of painting the abandoned account over the new session.
   * Never throws.
   */
  bumpApplyGeneration(): void {
    applyGeneration += 1;
  }

  /**
   * Apply the effective theme to the live store — the login/boot door
   * (useAuthStore fires this after a verified session). NEVER throws: a
   * failed read (offline, hub, first-run before any PUT) leaves the
   * boot-default palette in place, silent by design. A built-in id needs
   * no gallery; only a plugin id spends the second round-trip, and a
   * failed gallery degrades to [] — an unknown plugin id then lands the
   * documented Nocturne fallback WITH its disclosure note.
   * S-mdata-022: the whole leg is generation-guarded — the token is
   * captured BEFORE the first read and re-checked after the last await, so
   * a sign-out→sign-in landing mid-window leaves the new session's paint
   * standing (fire-and-forget callers stay legal; the door self-guards).
   */
  async applyEffectiveTheme(): Promise<void> {
    const generation = applyGeneration;
    try {
      const themeId = await this.getEffectiveThemeId();
      const gallery =
        themeId !== '' && !isBuiltInThemeId(themeId) ? await this.listThemes() : [];
      // Freshness check (hubStore roster discipline): the world moved
      // during the awaits — this leg belongs to an abandoned session, so
      // drop the setServerThemeState commit and the persisted id mirror
      // with it. No return value: the caller's fire-and-forget law stands.
      if (applyGeneration !== generation) {
        return;
      }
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
