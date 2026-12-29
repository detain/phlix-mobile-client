/**
 * Key-drift and hardcoded-prose guard for the mobile i18n catalogs.
 *
 * Port of the console client's pair — resources/lang + scripts/check-i18n-
 * catalogs.php (locale parity) + scripts/check-i18n-hardcoded.php (the
 * grow-only pinned-file list) — into the repo's own dialect. Like the
 * console's token-based rewrite, this never guesses at literals with a raw
 * regex over source text: every scanned string comes from the TypeScript
 * AST (the repo's own `typescript` devDependency), so comments, type text,
 * and code punctuation can never be misread as display prose.
 *
 * Laws enforced:
 *  1. en.json is the source of truth: flat dot-joined keys
 *     (/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/), unique, non-empty string values,
 *     well-formed `{placeholder}` tokens ([a-z_]+ names only).
 *  2. Every other locale catalog in src/i18n/lang/ must carry the EXACT key
 *     set of en, no empty values, and per key the identical ordered
 *     placeholder list. Drift would show that locale English (per-key
 *     fallback) or a raw key — CI fails on it instead.
 *  3. The key-list pin src/i18n/keys.json must match the en catalog exactly
 *     (sorted). Re-growing it is a deliberate act:
 *     `node scripts/check-i18n-catalogs.mjs --write-keys`.
 *  4. The pinned-file list below is the pin (grow-only, console doctrine:
 *     files join by converting, never by being born raw) and must match its
 *     checked-in artifact src/i18n/pinned-files.json exactly — the same law
 *     rule 3 enforces for the key list, so monotone growth is machine-
 *     enforced: dropping an entry reddens CI until the artifact is re-grown
 *     by a deliberate act (`--write-pinned`) instead of silently
 *     de-protecting a converted module.
 *     Pinned files may
 *     not contain raw display prose — string literals, template spans, or
 *     JSX text with letters and a space — except: t() call keys, module
 *     specifiers (imports/exports/require), and known-technical values.
 *     Every t('key') used anywhere under src/ must exist in the en catalog.
 *
 * Usage:
 *   node scripts/check-i18n-catalogs.mjs                 # check everything
 *   node scripts/check-i18n-catalogs.mjs --write-keys    # rewrite the key pin
 *   node scripts/check-i18n-catalogs.mjs --write-pinned  # rewrite the file pin
 *   node scripts/check-i18n-catalogs.mjs --self-test     # prove the teeth
 *
 * Exits 0 when clean, 1 on any drift or hardcoded prose.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LANG_DIR = path.join(ROOT, 'src', 'i18n', 'lang');
const KEYS_PIN = path.join(ROOT, 'src', 'i18n', 'keys.json');
const PINNED_PIN = path.join(ROOT, 'src', 'i18n', 'pinned-files.json');
const CATALOG_FILE_RE = /^([a-z0-9-]+)\.json$/;

// The pinned files (fully catalog-backed modules). Console precedent: this
// list IS the pin — new files join by converting, never by being born raw —
// and, like keys.json for the catalog, it is machine-checked against its
// checked-in artifact src/i18n/pinned-files.json so a dropped entry reddens
// CI instead of silently de-protecting a converted module.
// [S-ui-04] seeded the list with the two sentence-template modules that
// S-ui-05/S-ui-26 settled into whole-sentence copy first.
// [S-ui-04b] grew it with the next two fully catalog-backed modules: the
// Settings/Home copy leaflets whose every display string is now keyed.
// [S-mui-011] first screen batch: the duplicated-copy families (admin gate
// pair, Live TV not-configured pair, all-fields refusal) moved behind catalog
// keys and these files converted whole — join by converting, never by being
// born raw.
const PINNED_FILES = [
  'src/screens/syncplayNoticeCopy.ts',
  'src/screens/homeFailurePolicy.ts',
  'src/utils/serverLabel.ts',
  'src/utils/serverUnreachableCopy.ts',
  'src/screens/admin/AdminFsBrowseScreen.tsx',
  'src/screens/admin/AdminLogsScreen.tsx',
  'src/screens/admin/AdminServerSettingsScreen.tsx',
  'src/screens/admin/AdminAuthProvidersScreen.tsx',
  'src/screens/LiveTvScreen.tsx',
  'src/screens/LiveTvRecordingsScreen.tsx',
  'src/components/settings/HubSignInModal.tsx',
  // S-monce-004 (finding mobile-once-003): the account-deletion confirm
  // surface — born converted, every display sentence rides the catalog.
  'src/screens/DeleteAccountScreen.tsx',
];

// Known technical values inside pinned files: never display prose.
const KNOWN_TECHNICAL = new Set(['item', 'en', 'utf-8']);

// CSS color notations are style values, not sentences — they carry letters
// and (in the spaced rgba() form) whitespace, so the two-letters-plus-space
// heuristic would convict them. Screens joining the pin (S-mui-011) put them
// in StyleSheet blocks; exempt the shapes, never a prose sentence.
const TECHNICAL_VALUE_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))$/;

const KEY_RE = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/;
const PLACEHOLDER_RE = /\{[a-z_]+\}/g;

/** Ordered placeholder token list for a catalog value. */
const placeholders = (value) => (value.match(PLACEHOLDER_RE) ?? []).join(',');

/** Any brace-run in a value must be a well-formed placeholder. */
const malformedPlaceholders = (value) =>
  (value.match(/\{[^{}]*\}/g) ?? []).filter((run) => !/^\{[a-z_]+\}$/.test(run));

/** Parse a source file (TS or JSON text) into a TS AST. */
const parseSource = (abs) => {
  const text = fs.readFileSync(abs, 'utf8');
  const kind = abs.endsWith('.json') ? ts.ScriptKind.JSON : abs.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true, kind);
};

/**
 * Is this string (literal, template span, or JSX text) raw display prose?
 * Conservative mirror of the console's single-quote heuristic: at least two
 * letters AND a space between word bodies. Keys, paths, style values, and
 * single identifiers never match.
 */
const looksLikeDisplayProse = (text) => {
  const trimmed = text.trim();
  return trimmed !== '' && /[A-Za-z]{2,}/.test(trimmed) && /\s/.test(trimmed);
};

/** Text of a template span minus its ${...} arms and backtick furniture. */
const templateSpanText = (node) =>
  node.text.replace(/\$\{[^}]*\}?/g, ' ').replace(/[{}$]/g, ' ');

/** Is this node a module specifier (import/export source or require arg)? */
const isModuleSpecifier = (node) => {
  const parent = node.parent;
  if (parent === undefined) {
    return false;
  }
  if ((ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) && parent.moduleSpecifier === node) {
    return true;
  }
  if (ts.isCallExpression(parent) && ts.isIdentifier(parent.expression) && parent.expression.text === 'require') {
    return true;
  }
  return false;
};

/** Is this node the literal key argument of a t() call? */
const isTranslationKey = (node) => {
  const parent = node.parent;
  return (
    parent !== undefined &&
    ts.isCallExpression(parent) &&
    ts.isIdentifier(parent.expression) &&
    parent.expression.text === 't' &&
    parent.arguments[0] === node
  );
};

/** Collect { prose: [line, text], keys: [t() keys] } from one parsed file. */
const scanSource = (source) => {
  const prose = [];
  const keys = [];
  const lineOf = (pos) => source.getLineAndCharacterOfPosition(pos).line + 1;
  const visit = (node) => {
    if (ts.isStringLiteral(node) && isTranslationKey(node)) {
      keys.push(node.text);
    }
    let text = null;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      text = node.text;
    } else if (node.kind === ts.SyntaxKind.JsxText) {
      text = node.getFullText();
    } else if (
      node.kind === ts.SyntaxKind.TemplateHead ||
      node.kind === ts.SyntaxKind.TemplateMiddle ||
      node.kind === ts.SyntaxKind.TemplateTail
    ) {
      text = templateSpanText(node);
    }
    if (
      text !== null &&
      looksLikeDisplayProse(text) &&
      !isModuleSpecifier(node) &&
      !isTranslationKey(node) &&
      !KEY_RE.test(text) &&
      !KNOWN_TECHNICAL.has(text) &&
      !TECHNICAL_VALUE_RE.test(text.trim())
    ) {
      prose.push([lineOf(node.getStart(source)), text]);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  return { prose, keys };
};

/** Parse a catalog JSON into ordered [key, value] entries + per-file errors. */
const readCatalog = (file) => {
  const source = parseSource(file);
  const entries = [];
  const visit = (node) => {
    if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.initializer)) {
      const key = ts.isStringLiteral(node.name) ? node.name.text : node.name.getText(source);
      entries.push([key, node.initializer.text]);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  const rel = path.relative(ROOT, file);
  const errors = [];
  const map = new Map();
  for (const [key, value] of entries) {
    if (map.has(key)) {
      errors.push(`${rel}: duplicate key '${key}'`);
    }
    map.set(key, value);
    if (!KEY_RE.test(key)) {
      errors.push(`${rel}: invalid key '${key}'`);
    }
    if (value.trim() === '') {
      errors.push(`${rel}: empty value for '${key}'`);
      continue;
    }
    for (const bad of malformedPlaceholders(value)) {
      errors.push(`${rel}: malformed placeholder ${bad} for '${key}'`);
    }
  }
  return { map, errors };
};

/** Run every law; returns human-readable error lines (empty = clean). */
const runChecks = () => {
  const errors = [];
  const localeFiles = fs
    .readdirSync(LANG_DIR)
    .filter((name) => CATALOG_FILE_RE.test(name));
  if (!localeFiles.includes('en.json')) {
    return ['src/i18n/lang/en.json missing — en is the source of truth'];
  }

  const en = readCatalog(path.join(LANG_DIR, 'en.json'));
  errors.push(...en.errors);

  for (const file of localeFiles) {
    if (file === 'en.json') {
      continue;
    }
    const catalog = readCatalog(path.join(LANG_DIR, file));
    errors.push(...catalog.errors);
    const where = `src/i18n/lang/${file}`;
    for (const [key, value] of en.map) {
      if (!catalog.map.has(key)) {
        errors.push(`${where}: missing key '${key}'`);
        continue;
      }
      const locValue = catalog.map.get(key);
      if (locValue.trim() === '') {
        errors.push(`${where}: empty value for '${key}'`);
        continue;
      }
      if (placeholders(value) !== placeholders(locValue)) {
        errors.push(`${where}: placeholders for '${key}' differ: en=[${placeholders(value)}] locale=[${placeholders(locValue)}]`);
      }
    }
    for (const key of catalog.map.keys()) {
      if (!en.map.has(key)) {
        errors.push(`${where}: extra key '${key}' not present in en.json`);
      }
    }
  }

  const expectedKeys = [...en.map.keys()].sort();
  if (!fs.existsSync(KEYS_PIN)) {
    errors.push('src/i18n/keys.json pin missing — run: node scripts/check-i18n-catalogs.mjs --write-keys');
  } else {
    let pinnedKeys = null;
    try {
      pinnedKeys = JSON.parse(fs.readFileSync(KEYS_PIN, 'utf8'));
    } catch (error) {
      errors.push(`src/i18n/keys.json unreadable: ${error.message}`);
    }
    if (Array.isArray(pinnedKeys) && pinnedKeys.join('\n') !== expectedKeys.join('\n')) {
      errors.push('src/i18n/keys.json does not match the en catalog — run --write-keys and review the diff');
    }
  }

  const expectedPinned = [...PINNED_FILES].sort();
  if (!fs.existsSync(PINNED_PIN)) {
    errors.push('src/i18n/pinned-files.json pin missing — run: node scripts/check-i18n-catalogs.mjs --write-pinned');
  } else {
    let pinnedList = null;
    try {
      pinnedList = JSON.parse(fs.readFileSync(PINNED_PIN, 'utf8'));
    } catch (error) {
      errors.push(`src/i18n/pinned-files.json unreadable: ${error.message}`);
    }
    if (Array.isArray(pinnedList) && [...pinnedList].sort().join('\n') !== expectedPinned.join('\n')) {
      errors.push('src/i18n/pinned-files.json does not match the checker PINNED_FILES list — grow the list deliberately (edit the script, then --write-pinned and review the diff)');
    }
  }

  const usedKeys = new Set();
  for (const rel of PINNED_FILES) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) {
      errors.push(`${rel}: pinned file does not exist`);
      continue;
    }
    const scanned = scanSource(parseSource(abs));
    for (const [line, text] of scanned.prose) {
      errors.push(`${rel}:${line}: raw display prose bypasses the catalog: ${JSON.stringify(text)}`);
    }
    scanned.keys.forEach((key) => usedKeys.add(key));
  }

  const walkDir = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') {
          walkDir(abs);
        }
        continue;
      }
      if (!/\.tsx?$/.test(entry.name)) {
        continue;
      }
      scanSource(parseSource(abs)).keys.forEach((key) => usedKeys.add(key));
    }
  };
  walkDir(path.join(ROOT, 'src'));

  for (const key of usedKeys) {
    if (!en.map.has(key)) {
      errors.push(`t('${key}') used under src/ but the key is not in src/i18n/lang/en.json`);
    }
  }

  return errors;
};

/** Rewrite the key pin from the current en catalog (deliberate re-pin act). */
const writeKeys = () => {
  const en = readCatalog(path.join(LANG_DIR, 'en.json'));
  const keys = [...en.map.keys()].sort();
  fs.writeFileSync(KEYS_PIN, `${JSON.stringify(keys, null, 2)}\n`, 'utf8');
  process.stdout.write(`wrote src/i18n/keys.json (${keys.length} keys)\n`);
};

/** Deliberate regrow of the pinned-file artifact after growing PINNED_FILES above. */
const writePinned = () => {
  const files = [...PINNED_FILES].sort();
  fs.writeFileSync(PINNED_PIN, `${JSON.stringify(files, null, 2)}\n`, 'utf8');
  process.stdout.write(`wrote src/i18n/pinned-files.json (${files.length} files)\n`);
};

/**
 * Convict planted raw prose and pass planted clean code through the same
 * scan path CI runs. A detector that only ever sees clean fixtures proves
 * nothing — this is the teeth-proof, run from the CI mirror test.
 */
const selfTest = () => {
  const dir = fs.mkdtempSync('/tmp/i18n-selftest-');
  const bad = path.join(dir, 'Bad.ts');
  const good = path.join(dir, 'Good.ts');
  fs.writeFileSync(
    bad,
    "export const label = 'Please sign in to continue.';\nexport const notice = (name) => `Queue updated for the room — ${name}`;\n",
    'utf8',
  );
  fs.writeFileSync(
    good,
    "import { t } from '../i18n';\nexport const label = () => t('syncplay.notice.joined', { member: 'Ada' });\nexport const noun = 'item';\nexport const addr = 'http://192.168.1.100:8096';\n",
    'utf8',
  );
  const badHits = scanSource(parseSource(bad)).prose;
  const goodHits = scanSource(parseSource(good)).prose;
  fs.rmSync(dir, { recursive: true, force: true });
  const failures = [];
  if (badHits.length !== 2) {
    failures.push(`self-test: planted prose convicted ${badHits.length}/2 — the guard has no teeth`);
  }
  if (goodHits.length !== 0) {
    failures.push(`self-test: clean fixture convicted anyway: ${JSON.stringify(goodHits)}`);
  }
  if (failures.length > 0) {
    for (const line of failures) {
      process.stdout.write(`${line}\n`);
    }
    process.exitCode = 1;
  } else {
    process.stdout.write('i18n catalog checker self-test OK (teeth proven on planted prose)\n');
    process.exitCode = 0;
  }
};

const args = process.argv.slice(2);
if (args.includes('--write-keys')) {
  writeKeys();
} else if (args.includes('--write-pinned')) {
  writePinned();
} else if (args.includes('--self-test')) {
  selfTest();
} else {
  const errors = runChecks();
  if (errors.length > 0) {
    process.stdout.write('i18n catalog check FAILED:\n');
    for (const line of errors) {
      process.stdout.write(`  ${line}\n`);
    }
    process.exitCode = 1;
  } else {
    const en = readCatalog(path.join(LANG_DIR, 'en.json'));
    process.stdout.write(`i18n catalog check OK (${en.map.size} keys, ${PINNED_FILES.length} pinned files)\n`);
    process.exitCode = 0;
  }
}
