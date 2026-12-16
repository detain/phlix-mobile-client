#!/usr/bin/env node
/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
/**
 * scripts/audit-gate.mjs — the npm-audit gate (review w07L4 DD #3; MW-100).
 *
 * WHAT THIS IS (read this before touching anything below)
 * -------------------------------------------------------
 * `npm audit` has no allowlist, so the ONLY way to keep a KNOWN, REVIEWED,
 * UNFIXABLE-WITHIN-RANGE advisory from redding CI forever is to filter by
 * ADVISORY ID. This file carries the entire filter, as data:
 * `ALLOWED_ADVISORIES` maps each allowed GHSA id -> its review record.
 *
 * THE LAW, in code: every advisory npm reports must be a member of that Map.
 * Report clean                       -> exit 0.
 * Report advisories, all allowed      -> exit 0 (each one PRINTED with its
 *                                        package + reason, so the green run
 *                                        stays honest in the CI log).
 * Report ANY id not in the Map        -> exit 1 (fail loud, listing
 *                                        unknown ids, packages, severities,
 *                                        and the broken chain paths).
 * npm audit itself broken (exit >= 2, unparseable report, or a NONZERO-but-
 * LESS-THAN-2 exit that reports ZERO advisories — the one shape where a naive
 * filter could green-on-broken) -> exit 2 (structural error, distinct code,
 * never conflated with a policy violation).
 *
 * WHY NOT just `npm audit --audit-level=high`? (the step this gate replaced)
 * -------------------------------------------------------------------------
 * The severity filter is not a decision record: it hides EVERY future
 * moderate-or-below advisory (the whole 7-low + 28-moderate parent census
 * ran silently under it at b029b694), it greens on a broken audit, and it
 * makes the actual accepted-risk set invisible. This gate inverts that: the
 * accepted set is EXPLICIT, COUNTED, and ID-PINNED; everything else — ANY
 * severity — is a red build until consciously adjudicated.
 *
 * HOW TO CLEAR AN ENTRY (the removal ritual — the list is NEVER a graveyard)
 * --------------------------------------------------------------------------
 * Run `npm update` (the whole dev chain resolves in-range; package.json
 * ranges untouched) and `node scripts/audit-gate.mjs` at the moment you
 * expect the fix to have landed. If the gate reports the advisory CLEARED,
 * delete its Map entry IN THAT SAME commit — the matching fixture in
 * src/__tests__/fixtures/audit-gate/ and the exact-set census in
 * src/__tests__/workflowInstalls.gate.test.ts rotate together with it (the
 * census test reddens on any silent add OR drop — that is the point).
 * The re-verify-by date in each entry is a HARD CI-adjacent duty: when it
 * passes, re-run the probe ritual whether or not you expect movement.
 *
 * HISTORY (each date = a decision, not a status)
 * -----------------------------------------------
 * 2026-11-08  Opened (fix lane w12 L10, MW-100) with three entries, each
 *             MEASURED on this repo's tree at b029b694 — the mobile port of
 *             the windows-client gate design (same subset law, same exit
 *             taxonomy, same anti-neutering law, same mirror-fixture law).
 *             The in-range clear was EXECUTED, not assumed: `npm update
 *             --legacy-peer-deps` (a bare resolve ERESOLVEs — the repo's
 *             own react-native-reanimated range ^4.5.0 admits 4.7.1, whose
 *             peer floor is react-native 0.86-0.88 against this repo's
 *             0.85.3) on a probe clone left EXACTLY these three ids
 *             flagged; the 6 highs + every other moderate/low cleared
 *             in-range (body-parser 2.4.0, follow-redirects 1.16.2,
 *             joi 17.13.9, launch-editor 2.14.2, qs 6.17.1, zod 4.6.7,
 *             image-size via the metro-family 0.84.4 -> 0.84.6 bump);
 *             the committed package-lock.json IS that cleared re-resolve,
 *             with reanimated re-pinned to 4.5.1 INSIDE its declared range
 *             so the strict-peer `npm ci --allow-git=all` CI runs (no legacy
 *             flag) resolves clean — verified by a strict ci dry-run; every
 *             package.json dependency RANGE is byte-identical to the
 *             reviewed parent (this wave's only package.json edit is the
 *             audit:gate script line), the @phlix tag pins unmoved, and the
 *             battery passed 128 suites/1829 passed + 1 skip EXACT on the
 *             updated probe tree (jest, runInBand); the final-tree battery
 *             with this wave's new suites is recorded in CHANGELOG.
 *             The same three ids then required the allowlist because their
 *             patched lines sit BEYOND the declared parent ranges.
 *
 * 2026-11-11  The glob entry DIED by its own removal ritual (latest-secure
 *             dep lane): the package.json override moved "^13.0.6" ->
 *             "^14.0.5" (glob @latest, advisory-free; engines node
 *             18/20/22+ — CI runs 24.x) with the FULL jest battery green on
 *             the bumped tree. The v8-provider law in jest.config.js held
 *             untouched — test-exclude@6's promisify(require('glob')) shape
 *             never executes under coverageProvider 'v8' (and never did
 *             under the ^13 pin either; the battery is the proof). glob's own
 *             minimatch line now resolves clean 11.0.8 nested under glob; the
 *             MINIMATCH ENTRY REMAINS because its sole surviving declaring
 *             parent, typescript-estree, still caps at ^10.2.2. The entry +
 *             its mirror fixture + the census row dropped in the SAME commit
 *             (ritual above); deepmerge stays — true no-patch.
 *
 * 2026-12-08  The deepmerge entry DIED by its own removal ritual (contracts
 *             re-pin wave; owner-authorized estate pin sweep): the advisory
 *             is GONE FROM THE AUDIT REPORT while deepmerge@4.3.1 stays
 *             installed — an upstream advisory retraction/removal, not a
 *             version clear (4.3.1 remains the last version deepmerge ever
 *             published). The entry + its mirror-fixture blocks + the census
 *             row dropped in the SAME commit (ritual above). The minimatch
 *             entry's record was TRUTH-ROTATED same-commit: the flagged
 *             10.2.6 copy's sole declaring parent moved from
 *             typescript-estree (now ^11.0.1, clean) to test-exclude@7.0.2
 *             (^10.2.2), and the measured fixAvailable is now a
 *             babel-jest@30.4.1 downgrade-major. A SECOND minimatch alert
 *             (moderate, same flagged 10.2.6 node; id withheld from THIS
 *             file by the census law — its record rides the lane register
 *             and CHANGELOG) remains UNALLOWLISTED pending OWNER
 *             adjudication: the 10.x lineage head 10.2.6 predates every
 *             patched line, so in-range fixing is structurally impossible
 *             and this is a parent-cap decision, not a lane decision.
 *
 * 2026-12-11  The withheld id was SANCTIONED (plate-wave P5: the owner ruling
 *             "do all plate items" selected the allow-list path, executed per
 *             the windows/website reviewed-decision ritual). GHSA-c859-jr93-m5j4
 *             (minimatch escape() correctness, moderate, dev-chain — same
 *             flagged 10.2.6 node as g3hv) joined ALLOWED_ADVISORIES with the
 *             measured no-fix-in-range packet its owner-proposal adjudication
 *             carried (first-patched 11.0.8; full registry enumeration proves
 *             10.2.6 is the 10.x lineage head; every parent at @latest still
 *             caps below 11.x) and a 2027-03-10 re-verify duty. The g3hv
 *             record was TRUTH-ROTATED in the same commit: the shared node
 *             clears only when test-exclude admits >=11.0.8, so the two lines
 *             retire in ONE family-clear. Mirror fixture + census + this
 *             header rotated together (ritual above), and a new bond pin in
 *             workflowInstalls.gate.test.ts reddens if fixture and list drift.
 * 2026-12-16  activesupport (RUBY gem, CocoaPods toolchain — NOT npm-reportable)
 *             OWNER-SANCTIONED onto the reviewed set as the alert-96 DECISION
 *             RECORD (mobdiag rider; CVE-2026-126080 HIGH, GHSA-8474-xrp6-wh69;
 *             patched 8.0.5.2 sits above cocoapods' declared <8 activesupport
 *             cap and no 7.2 backport exists; dev-tooling-only exposure; census
 *             + mirror + fixture rotated together, re-verify 2027-03-10 with
 *             the minimatch family duty).
 *
 * ADDING AN ENTRY (only on an owner-adjudicated decision, never to un-redden
 * a build casually) — ALL mandatory:
 *   1. the advisory must be UNFIXABLE without a major version change (dev
 *      chain: the parent's declared range cannot reach the patched version;
 *      production: no fixed release exists at all — attach the registry
 *      evidence in the justification),
 *   2. justification naming the vulnerable package, the dependency path, the
 *      exposure class, and why the risk is accepted,
 *   3. the re-verify-by duty date (within ~3 months),
 *   4. the removal plan (what upstream event clears it, and HOW it will be
 *      verified — the bump ritual above),
 *   5. the matching fixture in src/__tests__/fixtures/audit-gate/ (mirror
 *      law: one entry, one fixture — the workflow-gate census test asserts
 *      the exact allowed-id set, so a new entry without it reddens CI),
 *   6. an entry row in CHANGELOG.md.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

/** Exit codes. Keep them distinct: a broken audit must never masquerade as a policy verdict. */
export const EXIT_OK = 0;
export const EXIT_VIOLATION = 1;
export const EXIT_STRUCTURE_ERROR = 2;

/**
 * The allowlist. Every advisory `npm audit` reports must appear here — a bare
 * id would be meaningless, so each entry carries its review record (the
 * adjudicated decision, not a status). See the header for how entries are
 * born (owner adjudication) and die (bump + verify, same commit as the
 * fixture + census rotation).
 * @type {Map<string, {package: string, justification: string}>}
 */
export const ALLOWED_ADVISORIES = new Map([
  [
    // MEASURED 2026-11-08 (w12 L10, review w07L4 DD #3 / MW-100); flagged-copy
    // lineage RE-ANCHORED 2026-12-08 (CI-sweep re-pin wave, npm audit on the
    // re-resolved tree):
    // GHSA-g3hv-75wg-m249 — minimatch '>=7.0.0 <11.0.1' (MODERATE, CWE-405):
    // resource-consumption DoS via crafted brace-heavy patterns amplified
    // across repeated expansion (minimatch 9/10 lack the optimisation added
    // in 11.0.1). FLAGGED COPY: hoisted minimatch@10.2.6, dev=true — the
    // LEGACY 3.1.x line is NOT in the advisory range, so the flagged copies
    // are precisely the 10.x+ materialisations. As of the 2026-12-08
    // re-anchor the SOLE declaring parent of the flagged copy is
    // test-exclude@7.0.2 "^10.2.2" (chain: babel-jest -> babel-plugin-
    // istanbul -> test-exclude; @latest test-exclude 8.0.0 still declares
    // ^10.2.2 — probe-measured). The 2026-11-11 parent, typescript-estree,
    // moved to "^11.0.1" and now materialises a clean 11.0.11; glob's line
    // resolves clean nested (cured 2026-11-11).
    // UNFIXABLE-WITHIN-RANGE MEASURED 2026-12-08: patched 11.0.1+ sits ABOVE
    // test-exclude's declared ^10.2.2, and the 10.x LINEAGE HEAD IS 10.2.6
    // — no patched release exists inside the range. npm's measured
    // fixAvailable is a babel-jest@30.4.1 DOWNGRADE-major (jest pins exact
    // versions — rejected lineage).
    // DEV-CHAIN-ONLY EXPOSURE: coverage/babel tooling matching repo-authored
    // patterns; no production surface, no attacker input.
    // REMOVAL PLAN: when test-exclude's declared minimatch range admits
    // >=11.0.1 (follow @istanbuljs/test-exclude releases), re-run the gate;
    // it reports CLEARED; drop this entry IN THAT COMMIT together with its
    // fixture and the census row. [TRUTH-ROTATED 2026-12-11: the shared
    // flagged 10.2.6 node is ALSO inside GHSA-c859-jr93-m5j4's range (first-
    // patched 11.0.8), so the practical family floor one bump must clear is
    // >=11.0.8, retiring BOTH minimatch lines together; g3hv on its own
    // still closes at 11.0.1.]
    // RE-VERIFY BY: 2027-02-04 (the parent-range probe above; the later
    // 2027-03-10 c859 duty run discharges the whole family in one probe).
    'GHSA-g3hv-75wg-m249',
    {
      package: 'minimatch',
      justification:
        'dev-chain only (hoisted minimatch@10.2.6, dev=true — 2026-12-08 re-anchor: sole declaring parent test-exclude@7.0.2 (babel-jest -> babel-plugin-istanbul -> test-exclude; @latest 8.0.0 also caps at ^10.2.2); former parents typescript-estree (now ^11.0.1, clean 11.0.11) and glob (cured 2026-11-11) resolved out; the 3.1.x legacy copies are outside the advisory range); patched 11.0.1 above the parent range and the 10.x lineage head is 10.2.6 — no in-range fix MEASURED; fixAvailable = babel-jest@30.4.1 downgrade-major (rejected lineage); removal requires test-exclude to admit >=11.0.8 (family floor raised 2026-12-11 by the sanctioned GHSA-c859-jr93-m5j4 line sharing this flagged node — g3hv alone closes at 11.0.1) — same-advisory family the windows gate adjudicated 2026-11-06',
    },
  ],
  [
    // OWNER-SANCTIONED 2026-12-11 (plate-wave P5, owner ruling "do all
    // plate items"; windows 8469902 / website precedent ritual — an entry
    // is born only from owner adjudication, and this one rides with the
    // full packet that adjudication produced):
    // GHSA-c859-jr93-m5j4 — "minimatch: minimatch.escape() output matches
    // more or less than the literal input" (MODERATE, CWE-116, CVSS 5.4):
    // range >=7.4.0 <=11.0.7, FIRST PATCHED 11.0.8 (gh api /advisories,
    // probed 2026-12-10). FLAGGED COPY: nested minimatch@10.2.6 under
    // test-exclude@7.0.2, dev=true — the SAME single materialisation the
    // g3hv line above flags (chain: jest-cli -> jest-config ->
    // babel-jest@30.5.2 -> babel-plugin-istanbul@8.0.0 -> test-exclude
    // @7.0.2 -> minimatch ^10.2.2 -> 10.2.6). The hoisted root 11.0.11
    // (typescript-estree ^11.0.1, glob ^11.0.5) and the 3.1.5 legacy
    // copies (eslint family + @react-native/jest-preset/test-exclude@6)
    // sit OUTSIDE the range — one vulnerable materialisation, zero
    // ambiguity, measured on the live npm-audit report at this lock.
    // UNFIXABLE-WITHIN-RANGE MEASURED 2026-12-10 (sync-wave dep lane,
    // full registry enumeration): NO patched 10.x exists — the complete
    // 10.0.0..10.2.6 sweep proves 10.2.6 is the 10.x LINEAGE HEAD — and
    // ^10.2.2 can never reach 11.x (cross-major). Parents probed at
    // @latest: test-exclude 8.0.0 STILL caps minimatch at ^10.2.2;
    // babel-plugin-istanbul 8.0.1/8.0.2 depend unchanged; babel-jest and
    // jest are already at latest 30.5.2. npm's own fixAvailable is a
    // babel-jest@30.4.1 DOWNGRADE-major (jest pins exact versions —
    // rejected lineage, same refusal the g3hv record carries). A forced
    // `overrides` line was REFUSED by estate precedent (S430 / windows
    // ch52: fix-coupled override-forbidden) and would substitute an
    // untested major API line into coverage tooling.
    // DEV-CHAIN-ONLY EXPOSURE: escape() correctness (CWE-116) in
    // coverage/glob pattern handling over REPO-AUTHORED patterns (jest
    // coveragePathIgnorePatterns etc.); no production surface, no
    // attacker-controlled input — a strictly lower-severity cousin of the
    // g3hv DoS line already on this list.
    // REMOVAL PLAN: when test-exclude's declared minimatch range admits
    // >=11.0.8, `npm update` + re-run the gate — BOTH minimatch ids report
    // CLEARED in ONE family-clear; drop BOTH entries + their mirror-
    // fixture blocks + both census rows IN THAT SAME COMMIT (ritual above;
    // the g3hv record was truth-rotated to this shared floor the same day
    // this entry was born).
    // RE-VERIFY BY: 2027-03-10 (<=3-month duty cap; deliberately placed
    // AFTER g3hv's 2027-02-04 ritual so ONE later probe run can clear or
    // sustain the whole family).
    'GHSA-c859-jr93-m5j4',
    {
      package: 'minimatch',
      justification:
        'dev-chain only (nested minimatch@10.2.6 under test-exclude@7.0.2, dev=true — same single materialisation as the sanctioned GHSA-g3hv line: jest-cli -> jest-config -> babel-jest -> babel-plugin-istanbul -> test-exclude; the hoisted root 11.0.11 and the legacy 3.1.5 copies sit outside the >=7.4.0 <=11.0.7 range); first-patched 11.0.8 is above the parent cap ^10.2.2 and NO patched 10.x exists (full 10.0.0..10.2.6 registry enumeration 2026-12-10 — 10.2.6 is the lineage head); every parent at @latest still caps below 11.x; npm fixAvailable = babel-jest@30.4.1 downgrade-major (rejected lineage); overrides REFUSED per estate S430 precedent; escape() correctness over repo-authored coverage/glob patterns only — no production surface, no attacker input; removal requires test-exclude to admit >=11.0.8 — one family-clear then drops BOTH minimatch entries + fixtures + census rows in that commit',
    },
  ],
  // OWNER-SANCTIONED 2026-12-16 (mobdiag rider item 3; alerts3 probed today):
  // GHSA-8474-xrp6-wh69 — CVE-2026-126080 (HIGH): activesupport — RUBY GEM,
  // NPM-REPORT-INERT BY CONSTRUCTION (collectAdvisoryIds walks only
  // report.vulnerabilities via-objects; this id can never appear in an npm
  // audit report). The entry exists so the estate alert-96 adjudication is
  // CENSUS-VISIBLE and MIRROR-BOUND, mirroring the windows 8469902
  // allowlist-with-evidence precedent in shape and rigor.
  // CHAIN: cocoapods 1.17.0 -> activesupport ~> 7.2 (Gemfile.lock resolves
  // 7.2.4). Patched 8.0.5.2 sits ABOVE cocoapods' declared <8 cap; no 7.2.x
  // backport exists (measured 2026-12-16).
  // EXPOSURE: DEV/TOOLING-ONLY — the pod-install ruby process on macOS CI
  // legs + dev boxes; nothing ships in the app binary; zero runtime surface.
  // REMOVAL PLAN: when cocoapods admits activesupport >= 8.0.5.2 or a 7.2.x
  // backport ships — `bundle update activesupport` + verify, then drop THIS
  // entry + the mirror-fixture node + the census row IN THAT SAME COMMIT.
  // RE-VERIFY BY: 2027-03-10 — runs together with the minimatch family duty
  // probe (same c859 ritual date; one later pass can clear or sustain all).
  [
    'GHSA-8474-xrp6-wh69',
    {
      package: 'activesupport',
      justification:
        'ruby gem (CocoaPods toolchain), npm-report-inert — listed so the estate alert-96 adjudication is census-visible; CVE-2026-126080 (HIGH) patched only at 8.0.5.2, above cocoapods\' declared <8 activesupport cap, no 7.2.x backport (measured 2026-12-16); dev-only pod-install process, zero shipped runtime surface; removal ritual: when activesupport >= 8.0.5.2 resolves under cocoapods, drop entry + fixture node + census row in that same commit',
    },
  ],
  ]);

const AUDIT_ARGS = ['audit', '--json', '--audit-level=high'];
const MAX_BUFFER = 64 * 1024 * 1024;

/**
 * @param {unknown} value
 * @returns {string|null} the GHSA id embedded in an advisory URL, else null.
 */
function ghsaFromUrl(value) {
  if (typeof value !== 'string') return null;
  const m = value.match(/\/(GHSA-[0-9a-z]+(-[0-9a-z]+){2,3})$/i);
  return m ? m[1] : null;
}

/**
 * @param {unknown} viaEntry one element of a vulnerability's `via` array.
 * @returns {string} the advisory id it carries — or THROWS rather than
 *   inventing a stand-in for a shape the gate cannot identify: an unnamed
 *   advisory can never be matched against the allowlist, and letting it pass
 *   silently is precisely the green-on-broken failure this gate exists to
 *   prevent. The throw is converted to exit 2 by runAudit.
 */
function advisoryIdOf(viaEntry) {
  if (viaEntry && typeof viaEntry === 'object' && !Array.isArray(viaEntry)) {
    const fromUrl = ghsaFromUrl(viaEntry.url);
    if (fromUrl) return fromUrl;
    const direct = viaEntry.github_advisory_id;
    if (typeof direct === 'string' && direct.startsWith('GHSA-')) return direct;
  }
  throw new AuditGateError(
    `unidentifiable advisory entry in npm audit report (${JSON.stringify(viaEntry).slice(0, 120)}) — a via entry with neither a parseable GHSA url nor a github_advisory_id cannot be matched against the allowlist, and passing it silently would defeat the gate`,
  );
}

class AuditGateError extends Error {}

/**
 * Extract every advisory id from a parsed npm audit report — v3 schema
 * (`vulnerabilities` map whose `via` arrays carry advisory objects), the
 * older `advisories` map, or AuditGateError on an unknown shape (fail LOUD,
 * never default to allow).
 * @param {any} report
 * @returns {Set<string>}
 */
export function collectAdvisoryIds(report) {
  const ids = new Set();
  if (report && typeof report === 'object' && report.vulnerabilities && typeof report.vulnerabilities === 'object') {
    for (const vuln of Object.values(report.vulnerabilities)) {
      const via = Array.isArray(vuln?.via) ? vuln.via : [];
      for (const entry of via) {
        if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
          if (entry.source !== undefined || entry.url !== undefined || entry.github_advisory_id !== undefined) {
            ids.add(advisoryIdOf(entry));
          }
        }
      }
    }
    return ids;
  }
  if (report && typeof report === 'object' && report.advisories && typeof report.advisories === 'object') {
    for (const adv of Object.values(report.advisories)) {
      const fromUrl = ghsaFromUrl(adv?.url);
      if (fromUrl) {
        ids.add(fromUrl);
      } else if (typeof adv?.github_advisory_id === 'string') {
        ids.add(adv.github_advisory_id);
      }
    }
    return ids;
  }
  throw new AuditGateError('unrecognised npm audit report shape (neither `vulnerabilities` nor `advisories`) — refusing to guess');
}

/**
 * The gate decision — PURE, no I/O, so the behavior tests drive it with
 * crafted fixtures instead of planted advisories.
 * @param {{exitCode: number|null, stdout: string, spawnError: unknown, allowList: {has: (id: string) => boolean}}} input
 * @returns {{code: number, clean: boolean, allowed: string[], unknown: string[], problems: string[]}}
 *   `code` — the process exit code for this verdict;
 *   `clean` — whether npm reported ZERO advisories;
 *   `allowed` — allowed ids the report flagged (printed for an honest log);
 *   `unknown` — ids NOT on the allowlist (these are what redden CI);
 *   `problems` — structural failures (broken audit, unparseable output).
 */
export function decide({ exitCode, stdout, spawnError, allowList }) {
  const problems = [];
  if (spawnError) {
    return { code: EXIT_STRUCTURE_ERROR, clean: false, allowed: [], unknown: [], problems: [`npm audit could not be run: ${spawnError.message ?? spawnError}`] };
  }
  if (exitCode === null || exitCode === undefined) {
    return { code: EXIT_STRUCTURE_ERROR, clean: false, allowed: [], unknown: [], problems: ['npm audit produced no exit code'] };
  }
  // Exit >= 2 means npm audit itself failed (bad config, registry unreachable
  // after retries, internal error) — never let that read as "clean".
  if (exitCode >= 2) {
    return { code: EXIT_STRUCTURE_ERROR, clean: false, allowed: [], unknown: [], problems: [`npm audit exited ${exitCode} (structural failure — not a policy verdict)`] };
  }

  let report;
  try {
    report = JSON.parse(stdout);
  } catch (e) {
    return { code: EXIT_STRUCTURE_ERROR, clean: false, allowed: [], unknown: [], problems: [`npm audit --json output is not parseable JSON: ${e.message}`] };
  }

  let ids;
  try {
    ids = collectAdvisoryIds(report);
  } catch (e) {
    return { code: EXIT_STRUCTURE_ERROR, clean: false, allowed: [], unknown: [], problems: [e.message] };
  }

  // A NONZERO-but-not-structural exit (npm audit found advisories yet reports
  // zero advisory entries in the JSON) is a structural failure of the report,
  // not a clean result — the only way to reach "clean" is exit 0 WITH zero
  // advisories.
  if (ids.size === 0) {
    if (exitCode !== 0) {
      return { code: EXIT_STRUCTURE_ERROR, clean: false, allowed: [], unknown: [], problems: [`npm audit exited ${exitCode} but the report carries ZERO advisories — refusing to read a broken report as clean`] };
    }
    return { code: EXIT_OK, clean: true, allowed: [], unknown: [], problems: [] };
  }

  const allowed = [];
  const unknown = [];
  for (const id of ids) {
    if (allowList.has(id)) allowed.push(id);
    else unknown.push(id);
  }
  if (unknown.length > 0) {
    return { code: EXIT_VIOLATION, clean: false, allowed: allowed.sort(), unknown: unknown.sort(), problems: [] };
  }
  return { code: EXIT_OK, clean: false, allowed: allowed.sort(), unknown: [], problems: [] };
}

/**
 * Run `npm audit` (or read the report fixture named by
 * PHLIX_AUDIT_GATE_INPUT — a TESTABILITY SEAM for the jest venue: jest
 * cannot import this .mjs through the babel/CJS transform chain, so the
 * behavior pins spawn `node scripts/audit-gate.mjs` with the env var and
 * assert exit codes against committed fixtures. In seam mode the npm exit
 * code is DERIVED from the report (advisories present -> 1, none -> 0)
 * because the fixture has no process behind it; the real spawn path below
 * keeps the full exit taxonomy). Never returns a green verdict on a broken
 * audit — that is decide()'s contract.
 * @returns {{exitCode: number|null, stdout: string, spawnError: unknown}}
 */
export function runAudit() {
  const seam = process.env.PHLIX_AUDIT_GATE_INPUT;
  if (seam) {
    try {
      const stdout = readFileSync(seam, 'utf8');
      let advisories = 0;
      try {
        advisories = collectAdvisoryIds(JSON.parse(stdout)).size;
      } catch {
        return { exitCode: 1, stdout, spawnError: null }; // let decide() parse-fail loudly
      }
      return { exitCode: advisories > 0 ? 1 : 0, stdout, spawnError: null };
    } catch (e) {
      return { exitCode: null, stdout: '', spawnError: e };
    }
  }
  const isWin = process.platform === 'win32';
  const result = spawnSync(isWin ? 'npm.cmd' : 'npm', AUDIT_ARGS, {
    encoding: 'utf8',
    shell: isWin,
    maxBuffer: MAX_BUFFER,
  });
  if (result.error) {
    return { exitCode: null, stdout: result.stdout ?? '', spawnError: result.error };
  }
  return { exitCode: result.status, stdout: result.stdout ?? '', spawnError: null };
}

/** Print per-path dependency chains for the offending ids (stderr, violations only). */
function describeChains(report, ids) {
  const lines = [];
  for (const id of ids) {
    const paths = [];
    const vulns = report?.vulnerabilities ?? {};
    for (const [pkg, vuln] of Object.entries(vulns)) {
      const via = Array.isArray(vuln?.via) ? vuln.via : [];
      if (via.some((entry) => { try { return advisoryIdOf(entry) === id; } catch { return false; } })) {
        paths.push(pkg);
      }
    }
    lines.push(`  ${id} -> ${paths.length ? paths.join(', ') : '(package not resolvable from report)'}`);
  }
  return lines.join('\n');
}

/**
 * The gate body. Returns the process exit code.
 * @param {{has: (id: string) => boolean}} allowList
 * @param {(line?: string) => void} log
 * @param {(line?: string) => void} error
 */
export function main({ allowList = ALLOWED_ADVISORIES, log = console.log, error = console.error } = {}) {
  const { exitCode, stdout, spawnError } = runAudit();
  const verdict = decide({ exitCode, stdout, spawnError, allowList });

  if (verdict.problems.length > 0) {
    for (const p of verdict.problems) error(`AUDIT-GATE STRUCTURAL ERROR: ${p}`);
    error('AUDIT-GATE: cannot render a policy verdict on a broken audit — failing (exit 2, distinct from a policy violation).');
    return verdict.code;
  }

  if (verdict.clean) {
    log('AUDIT-GATE: npm audit reports no advisories — PASS (allowlist untouched).');
    return verdict.code;
  }

  for (const id of verdict.allowed) {
    const entry = allowList.get ? allowList.get(id) : undefined;
    log(`AUDIT-GATE: allowed advisory ${id}${entry ? ` (package: ${entry.package}) — ${entry.justification}` : ''}`);
  }
  log(`AUDIT-GATE: ${verdict.allowed.length} advisory(ies) found, all explicitly allowed (allowed advisories printed above with their review records).`);

  if (verdict.unknown.length > 0) {
    error(`AUDIT-GATE: ${verdict.unknown.length} advisory id(s) NOT on the reviewed allowlist: ${verdict.unknown.join(', ')}`);
    try {
      error(describeChains(JSON.parse(stdout), verdict.unknown));
    } catch {
      /* the parse already succeeded in decide(); no-op keeps the gate honest */
    }
    error('AUDIT-GATE: clear it via an in-range bump (the fix may live beyond the declared parent range — package.json stays untouched), or an owner-adjudicated ALLOWED_ADVISORIES entry with review record + re-verify duty + removal plan + the matching fixture, per the header law. Failing (exit 1).');
    return verdict.code;
  }

  return verdict.code;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main();
}
