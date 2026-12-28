/**
 * tokens.contract.test — S-tokens-18 drift gate (phlix-tokens-019, phlix-tokens-035),
 * extended by S-tokens-021 (phlix-tokens-035, mobile side).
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
 * S-tokens-021 extends the gate from the one contracted literal to EVERY
 * MOBILE_SLOT_SOURCE_TOKENS default: each literal fallback in tokens.ts is
 * swept against resolveTheme('nocturne') for its mapped key and must either
 * equal the package value or carry an explicit DELIBERATE exclusion entry
 * with a reason (phlix-tokens-035's acceptance law). The sweep consumes the
 * map itself from serverTheme.ts — never a copy — so a new slot cannot join
 * the mapping without passing through this gate.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license MIT
 */

import { resolveTheme } from '@phlix/tokens';
import packageTokensJson from '@phlix/tokens/tokens.json';
import { colors, type ColorToken } from './tokens';
import { MOBILE_SLOT_SOURCE_TOKENS } from './serverTheme';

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

/**
 * S-tokens-021 (phlix-tokens-035): the DELIBERATE exclusion list. Every
 * MOBILE_SLOT_SOURCE_TOKENS literal default that does NOT equal its
 * resolveTheme('nocturne') package value must be named here with a reason.
 * An unmapped divergent slot is RED — that is the whole point: the literals
 * render on the degrade path and for unconverted direct-color imports, so a
 * drift nobody signed off on cannot slide in silently.
 *
 * The listed reasons are the measured law, not vibes: each cites the pin or
 * palette that owns the literal. An entry goes stale LOUDLY — if a slot's
 * literal is aligned to the package, remove its entry (the sweep below
 * fails on an exclusion that no longer diverges).
 */
const DELIBERATE_EXCLUSIONS: Partial<Record<ColorToken, string>> = {
  appBackground:
    'MW-123 app palette (#0f0f1a) mirrored by android/.../colors.xml background_dark; nocturne --bg is #0b0a08',
  sheetBackground:
    'MW-123 app palette (#1a1a2e) mirrored by colors.xml surface_dark; nocturne --surface is #16130f',
  cardSurface:
    'MW-123 app palette (#2d2d44) mirrored by colors.xml card_dark; nocturne --surface-2 is #211c16',
  inputBackground:
    'darker-than-sheet input ground (#1a1a1a) predating the package; its role-contrast pins are the wmin61UiPins grounds',
  textPrimary:
    'pure #fff shell ink; the MW-123 palette and colors.xml text_primary; nocturne --text is #f3ece1',
  textSecondary:
    'MW-104 promoted ink (#888, 4.81 on the sheet / 3.77 on the fill) mirrored by colors.xml text_secondary; nocturne --text-muted is #b8ab98',
  textMuted:
    'borders/disabled ink (#444) quieter than secondary; nocturne --text-faint is #544a3f',
  placeholderText:
    'S-ui-17 (#999): the ONLY value clearing AA 4.5 on all three pinned input grounds (wmin61UiPins.test.ts contrastRatio arms); nocturne --text-subtle #9a8c79 clears #1a1a1a (5.14) but NOT Login sheet #1a1a2e (4.45)',
  danger:
    'destructive ground (#cc3333) of the MW-123 palette; nocturne --error is #ef5e57',
  dangerText:
    'destructive ink (#ff6666) deliberately lighter than danger on dark grounds; nocturne --error is #ef5e57',
  // S-mui-019 (findings mobile-ui-021/022/025): the two status inks the
  // ratchet migration surfaced. Both keep the app-palette value they shipped
  // since before the package (LoginScreen noticeText, the offline pill
  // border); textOnAccent is deliberately NOT listed — its literal equals
  // nocturne --text-on-accent, so the sweep passes it aligned.
  successText:
    'MW-123-era positive notice ink (#28a745, 6.07 on the app shell) predating the package; nocturne --success is #61c073',
  warningInk:
    'iOS system warning amber (#ff9f0a) the offline pill has bordered with since phlix-mobile-ui-060 (6.51 on its card ground); nocturne --warning is #e8a33d',
};

describe('every MOBILE_SLOT_SOURCE_TOKENS literal default vs nocturne (S-tokens-021)', () => {
  const nocturne = resolveTheme('nocturne');

  it.each(
    MOBILE_SLOT_SOURCE_TOKENS.filter(
      (entry): entry is [ColorToken, string] => entry[1] !== null,
    )
  )('slot %s (source %s) is aligned to the package or DELIBERATE-excluded', (slot, source) => {
    const literal = colors[slot];
    const packageValue = nocturne[source];
    const diverges = literal !== packageValue;
    const exclusion = DELIBERATE_EXCLUSIONS[slot];

    if (diverges) {
      expect(exclusion).toBeTruthy();
    } else {
      expect(exclusion).toBeUndefined();
    }
  });

  it('the exclusion list names only real mapped slots', () => {
    const mapped = new Set<string>(
      MOBILE_SLOT_SOURCE_TOKENS.filter(([, source]) => source !== null).map(
        ([slot]) => slot,
      ),
    );
    for (const slot of Object.keys(DELIBERATE_EXCLUSIONS)) {
      expect(mapped.has(slot)).toBe(true);
    }
  });

  it('the two package artifacts agree on every mapped source key (JSON === JS)', () => {
    for (const [, source] of MOBILE_SLOT_SOURCE_TOKENS) {
      if (source === null) {
        continue;
      }
      expect(packageTokens.tokens.nocturne[source]).toBe(nocturne[source]);
    }
  });
});
