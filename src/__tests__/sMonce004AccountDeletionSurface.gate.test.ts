/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. The laws below are route-triangle membership, source-shape
// honesty of destructive copy, the ABSENCE of a member-scope account DELETE
// from the vendored manifest, and catalog pinning — none of it is observable
// in a mock render tree (the sweep's runtime behavior is owned by
// src/utils/__tests__/accountErasure.test.ts, which drives the real module).
// Not a behavior proxy.

/**
 * S-monce-004 (finding mobile-once-003) — the account-deletion surface.
 *
 * THE DEFECT: the app offered signup and no surface offered account deletion;
 * the vendored server manifest showed the server exposes no self-delete
 * endpoint either. Apple 5.1.1(v) makes the first store submission
 * rejectable on that, Play's account-deletion policy delists for it.
 *
 * THE CURE LANDED (client half — the seat's estate half is disclosed below):
 *   - Settings → Account → "Delete account" opens DeleteAccountScreen:
 *     consequences first, typed-username confirmation before the button
 *     arms, the member-scope erasure sweep (src/utils/accountErasure.ts)
 *     over every per-account data list the CURRENT manifest serves, per-leg
 *     results, and an explicit sign-out door.
 *   - The copy is honest about what it cannot do: the account RECORD is
 *     deleted by the server's administrator, because no member-scope DELETE
 *     exists on the wire yet. These pins keep that honesty machine-checked:
 *     (F) asserts the manifest still carries no self-delete route AND the
 *     client never dials one — if the estate ships the endpoint, the
 *     manifest leg flips RED and forces this file, the sweep and the copy
 *     to be re-read together, never silently inherited.
 *
 * Legs:
 *   (A) the route triangle: declared, registered, lazily required.
 *   (B) the Settings row: present, session-gated, navigates to the route.
 *   (C) the confirm law in source: typed username gates the button, the
 *       consequences render above the control, the Alert rides destructive.
 *   (D) the sweep wiring: the screen mints zero URL literals and wires the
 *       managers through runAccountErasure; the current-session skip is code.
 *   (E) the estate disclosure: the seat's server/hub endpoint is absent
 *       from disk and named as an upstream dependency in the screen copy,
 *       docs/PRIVACY.md and the CHANGELOG entry.
 *   (F) the manifest census: no member-scope account DELETE is vendored and
 *       none is called from src/ (the anti-theater tripwire).
 *   (G) i18n: the screen is born converted — pinned, catalog-keyed, no raw
 *       display prose.
 */

import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '..', '..');
const read = (...parts: string[]): string =>
  fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

const MANIFEST = JSON.parse(
  read('src', 'api', 'test', 'server-route-manifest.json'),
) as { routes: [string, string][] };

const screen = () => read('src', 'screens', 'DeleteAccountScreen.tsx');
const sweep = () => read('src', 'utils', 'accountErasure.ts');
const settings = () => read('src', 'screens', 'SettingsScreen.tsx');
const nav = () => read('src', 'navigation', 'RootNavigator.tsx');
const types = () => read('src', 'types', 'navigation.ts');

/** Same whole-segment matching the S280 gate uses, re-implemented locally:
 *  this file must not import the other gate's internals. */
function isParamSegment(segment: string): boolean {
  return /^\{[^{}]*\}$/.test(segment);
}
function templateMatches(serverTemplate: string, clientPath: string): boolean {
  const a = serverTemplate.split('/');
  const b = clientPath.split('/');
  if (a.length !== b.length) return false;
  return a.every((seg, i) => isParamSegment(seg) || (!isParamSegment(b[i]) && seg === b[i]));
}
function served(method: string, clientPath: string): boolean {
  return MANIFEST.routes.some(([m, r]) => m === method && templateMatches(r, clientPath));
}

/** Every src/ file, the S280 scanner's walk (tests excluded). */
function walkTs(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '__tests__' || entry.name === 'test') {
        continue;
      }
      walkTs(full, out);
      continue;
    }
    if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

// ── (A) the route triangle ───────────────────────────────────────────────────

describe('s-monce-004 (A) — the DeleteAccount route is declared AND registered', () => {
  it('types/navigation.ts declares it param-free', () => {
    expect(types()).toMatch(/^ {2}DeleteAccount: undefined;$/m);
  });

  it('RootNavigator registers it on the root Stack with a lazy require', () => {
    expect(nav()).toMatch(/<Stack\.Screen\s+name="DeleteAccount"/);
    expect(nav()).toContain("require('../screens/DeleteAccountScreen').default");
  });

  it('the deep-link table does NOT map it — a link must never pre-arm a deletion', () => {
    // registeredRoutesGuard owns the linking triangle; this pin owns the
    // ONE deliberate exception: the route is reachable only from Settings
    // while a session exists.
    const linking = read('src', 'navigation', 'linking.ts');
    expect(linking).not.toMatch(/DeleteAccount/);
  });
});

// ── (B) the Settings row ─────────────────────────────────────────────────────

describe('s-monce-004 (B) — Settings offers Delete account, session-gated', () => {
  it('the Account section carries the row and navigates to the route', () => {
    const s = settings();
    expect(s).toMatch(/accessibilityLabel="delete-account"/);
    expect(s).toContain("navigation.navigate('DeleteAccount')");
    expect(s).toMatch(/>\s*Delete account\s*</);
  });

  it('the row is gated on `user` like the sessions row above it', () => {
    const s = settings();
    const at = s.indexOf('accessibilityLabel="delete-account"');
    expect(at).toBeGreaterThan(-1);
    // The gate must sit between the sessions row and the delete row —
    // i.e. the `{user && (` door directly opens this row's JSX.
    const head = s.slice(s.lastIndexOf('{user && (', at), at);
    expect(head).toContain('{user && (');
  });
});

// ── (C) the confirm law ──────────────────────────────────────────────────────

describe('s-monce-004 (C) — consequences first, typed confirmation arms the button', () => {
  it('the button arms ONLY on an exact typed username match', () => {
    expect(screen()).toMatch(/typedName === user\.username/);
    expect(screen()).toMatch(/disabled=\{!armed\}/);
  });

  it('the consequences list renders above the confirm control', () => {
    const s = screen();
    const consequences = s.indexOf("t('delete_account.section_what')");
    const confirm = s.indexOf("t('delete_account.section_confirm')");
    expect(consequences).toBeGreaterThan(-1);
    expect(confirm).toBeGreaterThan(consequences);
  });

  it('the final tap is an explicit destructive Alert, and the ordinary logout door finishes the session', () => {
    const s = screen();
    expect(s).toMatch(/style: 'destructive'/);
    expect(s).toContain('await logout()');
  });
});

// ── (D) the sweep wiring ─────────────────────────────────────────────────────

describe('s-monce-004 (D) — the screen drives the shared sweep and mints no URLs', () => {
  /** Comment-stripped the way the S280 scanner strips it: the screen's own
   *  narration names `/api/v1` routes it deliberately does NOT dial, and
   *  prose must never satisfy (or break) a code-shape pin. */
  const code = () =>
    screen()
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');

  it('DeleteAccountScreen contains ZERO request-issuing literals', () => {
    const s = code();
    expect(s).not.toMatch(/apiClient\.(get|post|put|patch|delete)/);
    expect(s).not.toMatch(/axios\.(get|post|put|patch|delete)/);
    expect(s).not.toMatch(/\/api\/v1/);
  });

  it('the sweep wires the real managers into runAccountErasure', () => {
    const s = screen();
    expect(s).toContain('runAccountErasure({');
    for (const door of [
      'userManager.clearHistory()',
      'userManager.deleteAvatar()',
      'favoritesManager.removeFavorite(',
      'webAuthnManager.deleteCredential(',
      'profileManager.deleteProfile(',
      'collectionManager.deleteCollection(',
      'userManager.revokeAuthSession(',
    ]) {
      expect(s).toContain(door);
    }
  });

  it('the calling session survives the sweep — the current-flag skip is CODE', () => {
    const s = sweep();
    expect(s).toMatch(/if \(row\.current === true\) \{\s*\n\s*continue;/);
  });

  it('a leg failure never aborts the sweep — every runner catches per call', () => {
    // The mutation this pins: a single un-caught throw mid-sweep leaves the
    // remaining data silently alive. runAccountErasure must catch around
    // every call site, so each leg reports its own outcome.
    const s = sweep();
    expect(s.match(/catch \{/g)?.length).toBeGreaterThanOrEqual(7);
  });

  it('the favorites leg collects the full roster before deleting a row', () => {
    const s = sweep();
    const at = s.indexOf('async function runFavoritesLeg');
    const body = s.slice(at, s.indexOf('/** The sessions leg', at));
    // The delete loop must appear AFTER the paging loop closed.
    expect(body.indexOf('for (const item of rows)')).toBeGreaterThan(
      body.indexOf('for (let page = 0'),
    );
  });
});

// ── (E) the estate disclosure ────────────────────────────────────────────────

describe('s-monce-004 (E) — the missing server endpoint is disclosed, never hidden', () => {
  it('the screen copy names the admin path and the reason it is the only path', () => {
    const en = JSON.parse(read('src', 'i18n', 'lang', 'en.json')) as Record<string, string>;
    const note = en['delete_account.residue_note'];
    expect(note).toMatch(/administrator/);
    expect(note).toMatch(/no self-delete endpoint/);
    expect(note).toMatch(/when one ships, this screen gains that final step/);
  });

  it('docs/PRIVACY.md carries the deletion-surface truth', () => {
    const p = read('docs', 'PRIVACY.md');
    expect(p).toMatch(/Delete account/);
    expect(p).toMatch(/no member-scope DELETE/);
  });

  it('the CHANGELOG entry names the estate half as still open', () => {
    const c = read('CHANGELOG.md');
    expect(c).toMatch(/S-monce-004/);
    expect(c).toMatch(/member-scope account DELETE/);
  });
});

// ── (F) the manifest census — the anti-theater tripwire ──────────────────────

describe('s-monce-004 (F) — no member-scope account DELETE exists or is called', () => {
  it('the vendored manifest serves NO self-delete of the account record', () => {
    // The candidate spellings, checked the way the S280 gate checks: whole
    // segments, never substring. The ONLY user-delete the server registers
    // is admin-gated /api/v1/admin/users/{id}.
    for (const p of [
      '/api/v1/users/me',
      '/api/v1/account',
      '/api/v1/users/me/account',
      '/api/v1/me/account',
    ]) {
      expect(served('DELETE', p)).toBe(false);
    }
    expect(MANIFEST.routes.filter(([m, r]) => m === 'DELETE' && /\/users\/me$/.test(r))).toEqual([]);
  });

  it('no file under src/ dials one either (the copy stays true)', () => {
    const offenders: string[] = [];
    for (const file of walkTs(path.join(ROOT, 'src'))) {
      const code = fs
        .readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      if (/apiClient\.delete\b\s*(<[^>]*>)?\s*\(\s*[`'"]\/(users\/me|account)([`'"]|\?)/.test(code)) {
        offenders.push(path.relative(ROOT, file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the tripwire has teeth: the legs the sweep DOES call are all served', () => {
    // If the census above ever passes vacuously (scanner blind), this leg
    // still proves the manifest knows the routes the sweep dials.
    for (const p of [
      '/api/v1/users/me/history',
      '/api/v1/users/me/avatar',
      '/api/v1/me/webauthn/credentials/{id}',
      '/api/v1/profiles/{profileId}',
      '/api/v1/collections/{id}',
      '/api/v1/auth/sessions/{id}',
    ]) {
      expect(served('DELETE', p)).toBe(true);
    }
  });
});

// ── (G) i18n birth ───────────────────────────────────────────────────────────

describe('s-monce-004 (G) — the screen is born converted', () => {
  it('it is in the checker PINNED_FILES list and its artifact', () => {
    const checker = read('scripts', 'check-i18n-catalogs.mjs');
    expect(checker).toMatch(/'src\/screens\/DeleteAccountScreen\.tsx',/);
    const pinned = JSON.parse(read('src', 'i18n', 'pinned-files.json')) as string[];
    expect(pinned).toContain('src/screens/DeleteAccountScreen.tsx');
  });

  it('every t() key it uses exists in the en catalog', () => {
    const en = JSON.parse(read('src', 'i18n', 'lang', 'en.json')) as Record<string, string>;
    const s = screen();
    const keys = [...s.matchAll(/\bt\('([a-z0-9_.]+)'/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(15);
    // The catalog is FLAT with dotted keys, and toHaveProperty would read
    // the dots as a nesting path — check the literal key set instead.
    const flat = new Set(Object.keys(en));
    for (const key of keys) {
      expect(flat.has(key)).toBe(true);
    }
  });
});
