/**
 * tokens.contract.test — S-tokens-18 drift gate (phlix-tokens-019, phlix-tokens-035).
 *
 * WHAT IT PINS: the hand-copied `colors.link` literal in src/theme/tokens.ts
 * equals the live @phlix/tokens package value in BOTH artifact shapes —
 * dist/tokens.json (the JSON map the package ships for exactly this RN
 * adoption; the d.ts header reads "the JS/JSON maps exist for exactly that")
 * and the resolveTheme() JS export. This makes both published artifacts
 * load-bearing for mobile: a package-side change to the daylight accent that
 * mobile never re-syncs goes RED here instead of drifting silently — the
 * failure mode phlix-tokens-019 (retired #0066cc living on in the client)
 * and phlix-tokens-035 (JS/JSON artifacts nothing consumes) both describe.
 *
 * The package defines no separate --link key (estate-wide grep, zero hits);
 * colors.link's docblock role — "Interactive accent: links, buttons, active
 * toggles" — IS the daylight accent role, so link := tokens.daylight['--accent'].
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license MIT
 */

import { resolveTheme } from '@phlix/tokens';
import packageTokensJson from '@phlix/tokens/tokens.json';
import { colors } from './tokens';

/** Shape of dist/tokens.json as consumed here (CSS-custom-property maps). */
interface PackageTokens {
  tokens: Record<string, Record<string, string>>;
}

const packageTokens = packageTokensJson as unknown as PackageTokens;

/** The retired CON-23 hex the cure must never regress to (S-tokens-18). */
const RETIRED_LINK_HEX = '#0066cc';

describe('colors.link contract vs @phlix/tokens package truth', () => {
  it('matches the JSON artifact (dist/tokens.json daylight --accent)', () => {
    expect(colors.link).toBe(packageTokens.tokens.daylight['--accent']);
  });

  it('matches the JS artifact (resolveTheme("daylight")["--accent"])', () => {
    expect(colors.link).toBe(resolveTheme('daylight')['--accent']);
  });

  it('keeps the two package artifacts self-consistent (JSON === JS)', () => {
    expect(packageTokens.tokens.daylight['--accent']).toBe(
      resolveTheme('daylight')['--accent'],
    );
  });

  it('never regresses to the retired #0066cc link hex', () => {
    expect(colors.link).not.toBe(RETIRED_LINK_HEX);
  });
});
