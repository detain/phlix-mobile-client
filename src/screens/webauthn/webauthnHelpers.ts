/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/webauthn/webauthnHelpers.ts
//
// Pure (off-React) helpers for the WebAuthn / passkeys screens (slice E10e).
// No native, no I/O — fully unit-testable.
import { quarantineServerProse } from '../../utils/quarantineProse';
import type { PasskeyCredential } from '../../types/webauthn';

/**
 * Human label for a passkey row. Prefers the credential's `name`; falls back to
 * a short, stable label derived from the id when the name is blank.
 */
export function passkeyLabel(cred: Pick<PasskeyCredential, 'id' | 'name'>): string {
  const name = (cred.name ?? '').trim();
  if (name !== '') {
    return name;
  }
  const id = (cred.id ?? '').trim();
  if (id === '') {
    return 'Passkey';
  }
  // Show a short prefix so distinct unnamed passkeys are distinguishable.
  return `Passkey ${id.slice(0, 8)}`;
}

/**
 * "Last used" subtitle for a passkey row. `null`/empty → "Never used".
 * Returns the raw timestamp otherwise (the screen formats it via the shared
 * formatRelativeTime util — kept out of here so this stays pure/dependency-free).
 */
export function lastUsedLabel(lastUsedAt: string | null | undefined): string {
  if (!lastUsedAt || lastUsedAt.trim() === '') {
    return 'Never used';
  }
  return lastUsedAt;
}

/**
 * Maps a thrown ceremony/HTTP error to a friendly, user-facing message.
 * Covers the common cases: user-cancelled, passkeys unavailable, and an axios
 * error envelope (`error.response.data.message|error`).
 *
 * S-ui-03 (phlix-mobile-ui-031): the unknown arm used to render the raw Error
 * message — or `String(err)` for non-Error junk — straight into a security
 * dialog. Server-sourced envelope text now passes through the same quarantine
 * door every other screen uses (M-MOBILE-34/52 doctrine, reached through the
 * dependency-free `utils/quarantineProse` so this module stays pure), and
 * anything unclassifiable maps to fixed app copy with the machine reason kept
 * in the console log only.
 */
export function webauthnErrorMessage(err: unknown): string {
  if (err == null) {
    return 'Something went wrong. Please try again.';
  }

  // Axios-style error envelope: { response: { data: { message | error } } }.
  // The body is server input — untrusted; render only the quarantined form.
  const maybeAxios = err as {
    response?: { data?: { message?: unknown; error?: unknown } };
    message?: unknown;
    code?: unknown;
  };
  const data = maybeAxios.response?.data;
  const serverText =
    typeof data?.message === 'string' && data.message.trim() !== ''
      ? data.message
      : typeof data?.error === 'string' && data.error.trim() !== ''
        ? data.error
        : undefined;
  if (serverText !== undefined) {
    const quarantined = quarantineServerProse(serverText);
    if (quarantined !== '') {
      return quarantined;
    }
  }

  const thrown =
    typeof maybeAxios.message === 'string' ? maybeAxios.message : String(err);
  const lowered = thrown.toLowerCase();

  if (
    lowered.includes('cancel') ||
    lowered.includes('user_canceled') ||
    lowered.includes('not allowed') ||
    lowered.includes('notallowed') ||
    lowered.includes('aborterror')
  ) {
    return 'Passkey prompt was cancelled.';
  }
  if (lowered.includes('not available') || lowered.includes('unavailable')) {
    return 'Passkeys are not available on this device.';
  }

  // Unclassified failure (phlix-mobile-ui-031): fixed user sentence — raw
  // exception text and String(err) never reach the dialog; the reason stays
  // in the log for diagnosis.
  console.warn('WebAuthn: unclassified ceremony/HTTP failure:', thrown);
  return 'Something went wrong. Please try again.';
}

/**
 * Validates the username for a passwordless login. Trims; non-empty required.
 * Returns the cleaned username, or null when invalid.
 */
export function cleanUsername(username: string): string | null {
  const trimmed = (username ?? '').trim();
  return trimmed === '' ? null : trimmed;
}
