/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/screens/adminRowA11yCensus.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT —
// legitimate. The attribute IS the law (label presence, role declaration,
// per-file count equality) and the row renderers are module-private
// closures driven by store state; no gesture or layout claim is made, so
// there is no behavioral twin to owe. Not a behavior proxy.
//
// Source census for phlix-mobile-ui-058 (phlix-mobile-client__ui::S-mui-043),
// the admin row-action accessibility-label step. Sibling law:
// decorativeGlyphSourcePins.test.ts / a11yAnnounceAndHeaderPins.test.ts —
// read the file, match the sites, assert the attribute.
//
// The acceptance law has two halves:
//
//  1. CONTEXT: every destructive row action (a pressable rendering a
//     danger-styled Text) carries an accessibilityLabel that names the row it
//     acts on. A screen-reader user hearing a bare "Delete" cannot tell WHICH
//     backup/user/plugin the confirmation will destroy.
//  2. ROLE: every labelled pressable declares accessibilityRole="button", so
//     TalkBack/VoiceOver announce it as an action, not anonymous text.
//
// The census is the anti-rot half (the decorative-glyph lesson): per file,
// the accessibilityLabel count must never fall below the destructive-action
// count, and — strictly — every danger Text site must sit inside a pressable
// that carries its own label. A new unlabeled destructive button in these
// files reddens this gate; so does deleting the danger copy the label counts.
//
// Why source pins instead of a render tree: the row renderers are closures
// inside module-private component bodies (renderBackup / renderPlugin /
// renderUser) driven by store state; the repo's renderer-free law (longPress-
// Laws' hook host aside) is the established venue for attribute censuses, and
// the attribute IS the law here — no gesture or layout claim is being made.
//
// Scope: every .tsx under src/screens/admin/ plus src/screens/AdminUsers-
// Screen.tsx — the seat names the Users screen under admin/, but on disk it
// predates the folder at the screens root (CLAUDE.md's "3 root-level Admin*-
// Screen.tsx"); the census follows the seat's INTENT (all three row surfaces)
// wherever the files live.

import fs from 'fs';
import path from 'path';

const SRC = path.resolve(__dirname, '..', '..');

/** Danger-styled Text tags: the destructive-action sites. Text opening tags
 *  carry no JSX expressions with '>' in them, so [^>]* is safe here. */
const DANGER_TEXT_RE = /<Text\b[^>]*styles\.[A-Za-z]*Danger[A-Za-z]*\b[^>]*>/;

/** A pressable opening tag (`<TouchableOpacity` / `<Pressable`), brace-aware:
 *  the tag ends at the first '>' at brace depth 0 — onPress arrow functions
 *  (`() => …`) put '>' inside the tag and would truncate a naive [^>]* scan. */
function pressableOpenTags(src: string): Array<{ tag: string; end: number }> {
  const out: Array<{ tag: string; end: number }> = [];
  const openRe = /<(?:TouchableOpacity|Pressable)\b/g;
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(src)) !== null) {
    let depth = 0;
    for (let i = m.index + m[0].length; i < src.length; i++) {
      const ch = src[i];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      else if (ch === '>' && depth === 0) {
        out.push({ tag: src.slice(m.index, i + 1), end: i });
        openRe.lastIndex = i + 1;
        break;
      }
    }
  }
  return out;
}

/** The raw value text of an accessibilityLabel prop inside an opening tag
 *  ("…", {`…`}, {'…'} or a {ternary} — balanced braces), or null. */
function labelValue(tag: string): string | null {
  const at = tag.indexOf('accessibilityLabel=');
  if (at === -1) return null;
  let i = at + 'accessibilityLabel='.length;
  if (tag[i] === '"') {
    const close = tag.indexOf('"', i + 1);
    return tag.slice(i + 1, close);
  }
  if (tag[i] === '{') {
    let depth = 0;
    for (let j = i; j < tag.length; j++) {
      if (tag[j] === '{') depth++;
      else if (tag[j] === '}') {
        depth--;
        if (depth === 0) return tag.slice(i + 1, j);
      }
    }
  }
  return '';
}

/** Every .tsx under a directory, non-recursive past __tests__. */
function adminScreenFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.tsx'))
    .map((e) => path.join(dir, e.name));
}

const CENSUS_FILES = [
  ...adminScreenFiles(path.join(SRC, 'screens', 'admin')),
  path.join(SRC, 'screens', 'AdminUsersScreen.tsx'),
].sort();

/** For a source: the enclosing pressable of each danger Text site (the
 *  pressable opening tag that ends nearest before the site). */
function destructiveSites(src: string): Array<{ site: string; pressable: string | null }> {
  const pressables = pressableOpenTags(src);
  const sites: Array<{ site: string; pressable: string | null }> = [];
  let m: RegExpExecArray | null;
  const re = new RegExp(DANGER_TEXT_RE.source, 'g');
  while ((m = re.exec(src)) !== null) {
    let enclosing: string | null = null;
    for (const p of pressables) {
      if (p.end <= m.index) enclosing = p.tag;
      else break;
    }
    sites.push({ site: m[0], pressable: enclosing });
  }
  return sites;
}

describe('S-mui-043 / mobile-ui-058 — destructive admin actions are labelled in context', () => {
  it('the census is non-vacuous: admin surfaces carry destructive actions', () => {
    const total = CENSUS_FILES.reduce(
      (n, f) => n + destructiveSites(fs.readFileSync(f, 'utf8')).length,
      0
    );
    // Delete backup, Uninstall plugin, Remove source, Reject user, Delete user.
    expect(total).toBe(5);
  });

  it('every danger-styled row action sits in a pressable carrying accessibilityLabel', () => {
    for (const file of CENSUS_FILES) {
      const unlabeled = destructiveSites(fs.readFileSync(file, 'utf8')).filter(
        ({ pressable }) => pressable === null || labelValue(pressable) === null
      );
      expect({ file: path.basename(file), unlabeled }).toEqual({
        file: path.basename(file),
        unlabeled: [],
      });
    }
  });

  it('per-file count law: accessibilityLabel count never falls below the destructive count', () => {
    for (const file of CENSUS_FILES) {
      const src = fs.readFileSync(file, 'utf8');
      const labels = (src.match(/\baccessibilityLabel=/g) ?? []).length;
      const destructive = destructiveSites(src).length;
      expect(labels).toBeGreaterThanOrEqual(destructive);
    }
  });
});

describe('S-mui-043 / mobile-ui-058 — row-action labels name the row and declare the role', () => {
  it('every styles.actionButton pressable carries a contextual label + button role', () => {
    // The three seat files must HAVE row buttons; the other admin surfaces
    // carry none today, so the law there is conditional (a future row action
    // added there must be labelled, but its absence is not a failure).
    const SEAT_FILES = [
      'admin/AdminBackupScreen.tsx',
      'admin/AdminPluginsScreen.tsx',
      '../AdminUsersScreen.tsx',
    ];
    for (const file of CENSUS_FILES) {
      const rowButtons = pressableOpenTags(fs.readFileSync(file, 'utf8')).filter(
        ({ tag }) => /style=\{styles\.actionButton\}/.test(tag)
      );
      if (SEAT_FILES.some((s) => file.endsWith(s))) {
        expect(rowButtons.length).toBeGreaterThan(0);
      }
      for (const { tag } of rowButtons) {
        expect(tag).toMatch(/\baccessibilityLabel=\{/);
        expect(tag).toMatch(/\baccessibilityRole="button"/);
      }
    }
  });

  it('the row-action labels interpolate the row identity (context, not a bare verb)', () => {
    const contextPins: Array<[string, RegExp[]]> = [
      [
        'admin/AdminBackupScreen.tsx',
        [
          /accessibilityLabel=\{`Restore backup \$\{item\.label \|\| item\.id\}`\}/,
          /accessibilityLabel=\{`Upload backup \$\{item\.label \|\| item\.id\} to S3`\}/,
          /accessibilityLabel=\{`Delete backup \$\{item\.label \|\| item\.id\}`\}/,
        ],
      ],
      [
        'admin/AdminPluginsScreen.tsx',
        [
          /accessibilityLabel=\{`Settings for plugin \$\{item\.name\}`\}/,
          /accessibilityLabel=\{`Uninstall plugin \$\{item\.name\}`\}/,
          /accessibilityLabel=\{`Remove catalog source \$\{src\}`\}/,
          /accessibilityLabel=\{`Install plugin \$\{cp\.name\}`\}/,
        ],
      ],
      [
        'AdminUsersScreen.tsx',
        [
          /accessibilityLabel=\{`Approve user \$\{item\.username\}`\}/,
          /accessibilityLabel=\{`Reject user \$\{item\.username\}`\}/,
          /accessibilityLabel=\{`Disable user \$\{item\.username\}`\}/,
          /accessibilityLabel=\{`Delete user \$\{item\.username\}`\}/,
          /accessibilityLabel=\{`Edit user \$\{item\.username\}`\}/,
          /accessibilityLabel=\{`Reset password for user \$\{item\.username\}`\}/,
        ],
      ],
    ];
    for (const [rel, pins] of contextPins) {
      const src = fs.readFileSync(path.join(SRC, 'screens', rel), 'utf8');
      for (const pin of pins) {
        expect({ file: rel, missing: pin.source }).toEqual({
          file: rel,
          missing: src.match(pin) ? pin.source : null,
        });
      }
    }
  });

  it('labels are unique per file: no two pressables share one accessibilityLabel', () => {
    for (const file of CENSUS_FILES) {
      const values = pressableOpenTags(fs.readFileSync(file, 'utf8'))
        .map(({ tag }) => labelValue(tag))
        .filter((v): v is string => v !== null && v !== '');
      expect(new Set(values).size).toBe(values.length);
    }
  });

  it('every labelled pressable declares accessibilityRole="button"', () => {
    for (const file of CENSUS_FILES) {
      const unroled = pressableOpenTags(fs.readFileSync(file, 'utf8')).filter(
        ({ tag }) =>
          /\baccessibilityLabel=/.test(tag) &&
          !/\baccessibilityRole="button"/.test(tag)
      );
      expect({ file: path.basename(file), unroled: unroled.length }).toEqual({
        file: path.basename(file),
        unroled: 0,
      });
    }
  });
});
