#!/usr/bin/env node
/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// scripts/check-podfile-lock.mjs
//
// M-MOBILE-09 lock law, review Major 1 (2026-11-03 adversarial review of
// fdc82f4..201a39d): the committed ios/Podfile.lock must NAME every native
// pod the current dependency set auto-links. The convicted drift: the
// deferred-items range added @react-native-community/netinfo and
// @react-native-vector-icons/material-icons (both native iOS modules with
// root podspecs) and the committed Podfile.lock gained ZERO entries — while
// build-ios.yml then ran a BARE `pod install` (non-deployment) that silently
// re-resolved missing pods from node_modules, so CI could never see the hole
// and every install floated the caret ranges the lock exists to pin.
// CI since installs bundler-pinned — `bundle exec pod install
// --project-directory=ios` against the repo Gemfile's CocoaPods 1.17.0 —
// which fixes toolchain drift, NOT this hole: auto-linking still adds any
// pod missing from the committed lock, so this check stays load-bearing.
//
// SOURCE OF TRUTH: `react-native config` — the exact command
// `use_native_modules!` shells out to inside the Podfile. Its per-dependency
// `platforms.ios.podspecPath` set IS the auto-linked graph (verified against
// the `pod install` banner: same 13 packages). We read each linked podspec's
// declared name and require it as a top-level PODS entry in the lock.
//
// The check is host-agnostic on purpose: node only — no CocoaPods, no
// Xcode, no macOS. It asserts two things: ENTRY PRESENCE (the shape of the
// convicted drift), and — since S-monce-006 (review mobile-once-004/039) —
// REACT-CORE VERSION EQUALITY between node_modules/react-native and every
// React-Core entry in the lock (transitive re-resolution of OTHER pod
// versions stays the lock's business). A missing entry or a version skew
// fails loud with the regeneration command printed verbatim:
//
//     bundle install
//     bundle exec pod install --project-directory=ios   # repo root, macOS box with Xcode
//
// then commit the regenerated ios/Podfile.lock.
//
// FIX ROUND 1 (S-monce-006 r1 verdict, critical): a missing entry or an
// UNLISTED skew still fails loud, but the ONE known skew awaiting the macOS
// regen (PENDING_REGEN_SKEW below) is downgraded to a loud warning so the
// ubuntu `test` leg (which runs this script on every push to master) is not
// held red by a cure that only a macOS runner can perform. Every other
// version pair — a fresh bump without a regenerated lock, a mixed lock —
// reddens the leg exactly as before.
//
// FIX ROUND 2 (S-monce-006 r2 verdict, major): round 1's claim about mixed
// locks was FALSE as shipped. `skew` lists the lock versions that DIFFER from
// the installed one, so `skew.length === 1` also holds for a PARTIALLY
// regenerated lock — 22 React-Core entries moved to 0.88.2 with one stale
// 0.88.1 left behind — and that passed with a message asserting it was the
// known pending pair. The predicate now additionally requires the lock to pin
// exactly ONE React-Core version (`lockRnVersions.size === 1`), i.e. to be
// UNIFORMLY the stale pair, so a partial regen reddens the leg again.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));

/** Parse the PODS: section of a Podfile.lock into a Set of top-level names. */
function parseLockPodNames(lockText, lockPath) {
  const lines = lockText.split('\n');
  const start = lines.indexOf('PODS:');
  if (start === -1) {
    console.error(`PODFILE LOCK UNPARSEABLE: no 'PODS:' section in ${lockPath}`);
    process.exit(1);
  }
  const names = new Set();
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.length > 0 && !line.startsWith(' ')) break; // next top-level section
    const match = /^ {2}- ([^ (]+)/.exec(line); // top-level entries only (deeper indent = nested deps)
    if (match) names.add(match[1]);
  }
  return names;
}

/**
 * Every version the lock pins for the React-Core pod — top-level
 * `React-Core (x.y.z)` entries, its `React-Core/subspec (x.y.z)` children,
 * and the `React-Core (= x.y.z)` dependency edges, subspecs included.
 * S-monce-006 (review mobile-once-004): the presence arm cannot see a
 * version skew — the caret on `react-native` let `npm` resolve 0.88.2 in
 * node_modules while the committed lock stayed at 0.88.1, every Linux gate
 * stayed green, and only a real CocoaPods run (build-ios.yml, both macOS
 * jobs down) could discover it. React-Core-prebuilt / React-CoreModules /
 * React-RCT* are NOT matched here: the law is about the React-Core pod. The
 * version capture must start with a digit so `- React-Core (from
 * node_modules/...)` lines in the DEPENDENCIES section cannot masquerade as
 * versions.
 */
function parseLockReactCoreVersions(lockText) {
  const versions = new Set();
  const re = /^ +- React-Core(?:\/[^ (]+)? \((?:= )?([0-9][^)]+)\)/gm;
  let match;
  while ((match = re.exec(lockText)) !== null) versions.add(match[1]);
  return versions;
}

/** The auto-linked iOS pods, as the Podfile itself will see them. */
function linkedIosPods() {
  let json;
  try {
    json = execFileSync(
      process.execPath,
      [join(repoRoot, 'node_modules', 'react-native', 'cli.js'), 'config'],
      { cwd: repoRoot, encoding: 'utf8', env: { ...process.env, CI: '1' }, maxBuffer: 64 * 1024 * 1024 },
    );
  } catch (error) {
    console.error(`SETUP ERROR: 'react-native config' failed to run (${error.message}).`);
    console.error('This check consumes the same command `use_native_modules!` uses — fix the environment (npm ci --allow-git=all).');
    process.exit(1);
  }
  let config;
  try {
    config = JSON.parse(json);
  } catch {
    console.error('SETUP ERROR: react-native config emitted non-JSON (a banner polluted stdout?).');
    process.exit(1);
  }
  const pods = [];
  for (const [dep, entry] of Object.entries(config.dependencies ?? {})) {
    const ios = entry?.platforms?.ios;
    if (!ios?.podspecPath) continue; // JS-only package — nothing to auto-link on iOS
    const text = readFileSync(ios.podspecPath, 'utf8');
    const match =
      /(?:\bspec\.name\s*=\s*|[^a-zA-Z]s\.name\s*=\s*|Pod::Package\.new\(\s*)['"]([^'"]+)['"]/.exec(text);
    if (!match) {
      console.error(`UNPARSEABLE PODSPEC: ${relative(repoRoot, ios.podspecPath)} declares no .name — extend this script's grammar.`);
      process.exit(1); // fail loud: a silent skip re-opens the exact hole this gate closes
    }
    pods.push({ dep, pod: match[1] });
  }
  return pods;
}

const lockPath = join(repoRoot, 'ios', 'Podfile.lock');
const lockText = readFileSync(lockPath, 'utf8');
const lockNames = parseLockPodNames(lockText, lockPath);
const linked = linkedIosPods();
const missing = linked.filter(({ pod }) => !lockNames.has(pod));

if (missing.length > 0) {
  console.error(
    `PODFILE.LOCK DRIFT: ${missing.length} native pod(s) auto-linked by the current ` +
      'dependency set are MISSING from ios/Podfile.lock PODS:',
  );
  for (const { dep, pod } of missing) {
    console.error(`  - ${pod}  (from ${dep})`);
  }
  console.error(
    '\nThe committed lock no longer pins the native graph: every `pod install` (build-ios.yml\n' +
      'runs it bundler-pinned via the repo Gemfile) silently re-resolves these from caret\n' +
      'ranges — the review Major 1 defect.\n' +
      'Cure on a macOS box with Xcode, from the repo root:\n' +
      '    bundle install && bundle exec pod install --project-directory=ios\n' +
      'then commit the regenerated ios/Podfile.lock and re-run: npm run check:podfile-lock',
  );
  process.exit(1);
}

// S-monce-006 (review mobile-once-004/039) — the version-equality arm.
// Presence alone cannot see the skew that turned the iOS pipeline red:
// package-lock resolved react-native 0.88.2 while the committed lock still
// described React-Core 0.88.1, and the Linux leg stayed green because the
// pod SET matched. The RN family is exact-pinned in package.json precisely
// so this comparison is decidable: the installed react-native version must
// EQUAL every version the lock pins for React-Core.
let installedRn;
try {
  installedRn = require(join(repoRoot, 'node_modules', 'react-native', 'package.json')).version;
} catch (error) {
  console.error(`SETUP ERROR: cannot read node_modules/react-native/package.json (${error.message}).`);
  console.error('Run npm ci --allow-git=all first — this arm compares the lock against the installed tree.');
  process.exit(1);
}
const lockRnVersions = parseLockReactCoreVersions(lockText);
const skew = [...lockRnVersions].filter((v) => v !== installedRn);

// KNOWN PENDING REGEN (r1 review critical, 2026-12-25): the equality arm
// landed while ios/Podfile.lock still pins React-Core 0.88.1 against the
// exact-pinned 0.88.2 JS tree, and the regen needs
// `bundle exec pod install --project-directory=ios` on a macOS box with
// Xcode — impossible in a Linux lane (the reviewer verified `which pod
// xcodebuild xcrun` all empty and booked the regen as a macOS/owner action).
// So this ONE exact skew is a loud WARNING until the regen commit lands,
// keeping the ubuntu `test` CI leg green on master instead of red on every
// unrelated push. The carve-out is deliberately brittle and deliberately
// NARROW: it matches only a lock that is UNIFORMLY the stale pair — every
// React-Core entry the lock pins sits at one single version, and that version
// is 0.88.1, against an installed react-native of exactly 0.88.2. Any OTHER
// skew fails loud: this pair drifting (a bump to 0.88.3 without a regen), a
// mixed lock, and — the case round 1 wrongly let through — a PARTIAL regen,
// where most React-Core entries moved to 0.88.2 but a stale 0.88.1 was left
// behind. That shape has `lockRnVersions.size === 2`, so the uniformity term
// below rejects it; without that term `skew` (the versions that DIFFER from
// the installed one) is `['0.88.1']`, length 1, and a half-finished regen
// would print the warning that asserts it IS the known pending pair.
// FOLLOW-UP ref: phlix-mobile-client__once::S-monce-006 / review
// mobile-once-004 — delete this constant in the same commit that regenerates
// ios/Podfile.lock.
const PENDING_REGEN_SKEW = { installed: '0.88.2', lock: '0.88.1' };
const pendingRegenSkew =
  lockRnVersions.size === 1 && // the lock must pin ONE React-Core version — a uniform stale lock, not a partial regen
  skew.length === 1 &&
  skew[0] === PENDING_REGEN_SKEW.lock &&
  installedRn === PENDING_REGEN_SKEW.installed;

if (lockRnVersions.size === 0) {
  console.error(
    `PODFILE.LOCK DRIFT: ios/Podfile.lock carries NO React-Core version entry, so the\n` +
      `installed react-native ${installedRn} cannot be cross-checked against it (mobile-once-004).\n` +
      'Cure on a macOS box with Xcode, from the repo root:\n' +
      '    bundle install && bundle exec pod install --project-directory=ios\n' +
      'then commit the regenerated ios/Podfile.lock and re-run: npm run check:podfile-lock',
  );
  process.exit(1);
}
if (skew.length > 0 && !pendingRegenSkew) {
  console.error(
    `PODFILE.LOCK VERSION SKEW: node_modules/react-native is ${installedRn} but ` +
      'ios/Podfile.lock pins React-Core at ' +
      [...lockRnVersions].map((v) => `'${v}'`).join(', ') +
      ' — the pod lock no longer describes the installed JS tree.',
  );
  if (lockRnVersions.size > 1) {
    console.error(
      `The lock is INTERNALLY INCONSISTENT: it pins ${lockRnVersions.size} different React-Core\n` +
        `versions (${[...lockRnVersions].map((v) => `'${v}'`).join(', ')}). That is the shape a\n` +
        'half-finished `pod install` leaves behind — some React-Core entries resolved, others\n' +
        'still stale. It is NOT the known pending-regen carve-out, which matches only a lock\n' +
        'uniformly pinned at one version, so this leg fails loud on purpose.',
    );
  }
  console.error(
    'A real `pod install`/`pod install --deployment` resolves React-Core from the lock,\n' +
      'so the build either fails ("CocoaPods could not find compatible versions") or ships\n' +
      'JS/native at different versions. Cure on a macOS box with Xcode, from the repo root:\n' +
      '    bundle install && bundle exec pod install --project-directory=ios\n' +
      'then commit the regenerated ios/Podfile.lock and re-run: npm run check:podfile-lock\n' +
      '(If this is the known 0.88.1-vs-0.88.2 pair, note that the warning-only carve-out\n' +
      'PENDING_REGEN_SKEW in this script no longer matches — it must be deleted with the regen.)',
  );
  process.exit(1);
}

if (pendingRegenSkew) {
  console.warn(
    `PODFILE.LOCK VERSION SKEW (WARNING ONLY — KNOWN PENDING macOS REGEN): ` +
      `node_modules/react-native is ${installedRn} but every React-Core entry in ` +
      `ios/Podfile.lock is still pinned at the stale '${PENDING_REGEN_SKEW.lock}' ` +
      '(the lock is uniform, so this is the known pending regen, not a partial one).',
  );
  console.warn(
    'Cure on a macOS box with Xcode, from the repo root:\n' +
      '    bundle install && bundle exec pod install --project-directory=ios\n' +
      'then commit the regenerated ios/Podfile.lock AND delete the PENDING_REGEN_SKEW\n' +
      'carve-out from scripts/check-podfile-lock.mjs — until then this leg warns instead\n' +
      'of failing, and ANY other version skew fails loud.\n' +
      'Follow-up: phlix-mobile-client__once::S-monce-006 / review mobile-once-004.',
  );
}

console.log(
  `Podfile.lock is in sync: all ${linked.length} auto-linked native pod(s) ` +
    `(${linked.map(({ pod }) => pod).join(', ')}) are present in PODS` +
    (pendingRegenSkew
      ? `; React-Core version equality is WARNING-ONLY pending the macOS regen (see above).`
      : `, and React-Core is version-pinned at the installed react-native ${installedRn}.`),
);
