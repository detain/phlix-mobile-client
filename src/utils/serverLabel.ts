/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/serverLabel.ts
import { hostOf } from './serverHost';
import { t } from '../i18n';

/**
 * MOB-16: the host the app dials when no server address is saved (client.ts
 * tier 3 default). One constant shared by the login help copy and the
 * Settings server card so the two cannot drift.
 *
 * S-monce-035 provenance: `api.phlix.app` is the OWNER-DESIGNATED hosted
 * demo / reviewer server — the store-review answer to Apple Review
 * guideline 2.1 for this login-gated app (reviewers need a server they can
 * sign in to; the blank Server field lands here). The designation is owner
 * infra per the ruling of 2026-12-27 (go, build-out); standing the host up
 * with a seeded library and recording reviewer credentials is host
 * operations, EXTERNAL to this repo, and it is gated at every release by
 * the "Hosted demo" row of the docs/signing.md Release Checklist. The full
 * story lives in README §Reviewer access, and the fallback is disclosed in
 * the policy text (docs/PRIVACY.md, Q7) rather than silently trusted.
 * Honest state when this note landed (2026-12-28): the domain does not
 * resolve yet — nothing in this repo may claim the demo host is live until
 * that checklist row is ticked with a proven clean-install login.
 */
export const DEFAULT_SERVER_HOST = 'api.phlix.app';

/**
 * phlix-mobile-ui-036: one canonical user-facing term for the relay
 * connection mode. The ServerSwitcher mode rail once showed the longer
 * phrase while the Settings connection toggle showed a shorter variant of
 * it for the same state — the literal now exists ONCE, right here; both
 * surfaces render this constant so the two cannot drift again.
 * S-ui-04b: the bytes moved into the grow-only catalog — key
 * `labels.relay_mode` in src/i18n/lang/en.json holds the exact shipped
 * value; this expression still exists ONCE, and the catalog owns it now.
 */
export const RELAY_MODE_LABEL = t('labels.relay_mode');

/** Label for the Settings server card: the server's name, else its host. */
export function serverCardLabel(serverName: string, serverUrl: string): string {
  const name = serverName.trim();
  if (name) return name;
  return serverUrl ? hostOf(serverUrl) : DEFAULT_SERVER_HOST;
}

/**
 * MOB-14: Live TV row visibility from the admin settings bag. Hidden only
 * when the server states the flag explicitly false; unknown/absent keeps the
 * row (older servers carry no flag).
 *
 * MOB-S12: phlix-server's admin settings schema declares NO Live TV flag today
 * (verified: no livetv/live_tv enabled key in src/ or config/), so the row never
 * hides against a current server — it fails open, which is the safe direction.
 * The guessed alias list is narrowed to the one key that follows the settings
 * bag's snake_case convention; if the server ever publishes a different key,
 * change it here and in the test together.
 */
export function isLiveTvEnabled(settings: Record<string, unknown> | null | undefined): boolean {
  if (!settings) return true;
  const v = settings.livetv_enabled;
  return !(v === false || v === 0 || v === '0' || v === 'false');
}
