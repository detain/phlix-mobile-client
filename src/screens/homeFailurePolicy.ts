/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/homeFailurePolicy.ts
//
// M-MOBILE-02 (review mobile__casualgamer #2, majors): every home rail used
// to swallow its own failure (`.catch(() => [])`), so when the SERVER went
// unreachable — the classic router-reboot IP change — Home rendered a
// cheerful empty shelf-world with "Hello, User" and the screen's own
// ErrorView branch was unreachable code. This is the pure blackout decision;
// the screen mounts `ErrorView` (message + retry) when it says so.
//
// Partial failure stays GRACEFUL on purpose: one broken rail must not block
// the rest of home. Only the all-hands case — every request the screen
// actually issued failed — means "you cannot reach the server", because no
// data path survived to contradict it. The signed-out guest asks for fewer
// rails, and the decision counts only the attempted ones.
import { SERVER_UNREACHABLE_STEM } from '../utils/serverUnreachableCopy';
import { t } from '../i18n';

export interface HomeRailFailures {
  /** `getRecentlyAdded` rejected. */
  recentlyAdded: boolean;
  /** `getContinueWatching` rejected (ignored when not attempted). */
  continueWatching: boolean;
  /** `getLibraries` rejected. */
  libraries: boolean;
}

/**
 * The blackout copy — app-owned, actionable, and honest about the recovery
 * path (the Settings server card is display-only; re-pointing means signing
 * out and signing in at the new address, one clean flow since the M-10
 * vault teardown). The stem is single-sourced (MOB-35) in
 * `utils/serverUnreachableCopy.ts`; only this remedy tail is lane-owned
 * (S-ui-04b: the tail is catalog-backed as
 * `errors.home_server_blackout_tail`, byte-ident to the shipped sentence).
 */
export const HOME_SERVER_BLACKOUT_MESSAGE =
  `${SERVER_UNREACHABLE_STEM} ` +
  t('errors.home_server_blackout_tail');

/** True when every rail Home attempted actually failed — server blackout. */
export function homeServerBlackout(failures: HomeRailFailures, signedIn: boolean): boolean {
  const attempted = signedIn
    ? [failures.recentlyAdded, failures.continueWatching, failures.libraries]
    : [failures.recentlyAdded, failures.libraries];
  return attempted.every((failed) => failed);
}
