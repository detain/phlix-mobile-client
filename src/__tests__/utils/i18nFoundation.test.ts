/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/utils/i18nFoundation.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Config/manifest/version equivalence pin against a data file
// that IS the source of truth; no runtime render expresses the equality.
// Not a behavior proxy.
//
// S-ui-04: the i18n foundation — one keyed catalog (src/i18n/lang/en.json),
// one resolver (src/i18n t), a grow-only pinned-file list, and a checker
// (scripts/check-i18n-catalogs.mjs) enforcing the console client's catalog
// laws in the repo's TS dialect. This suite is the CI mirror of that script
// (same doctrine as the console's LocaleCatalogsTest mirroring its PHP
// checker): the checker must exit 0 on the real tree, its self-test must
// prove the prose detector actually convicts planted prose, and every
// catalog-backed sentence must render byte-identically to what shipped
// before the catalog did.

import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import { hostChangedNotice, memberJoinedNotice, memberLeftNotice, queueUpdatedNotice } from '../../screens/syncplayNoticeCopy';
import { SERVER_UNREACHABLE_STEM } from '../../utils/serverUnreachableCopy';
import { RELAY_MODE_LABEL } from '../../utils/serverLabel'; // S-ui-04b
import { HOME_SERVER_BLACKOUT_MESSAGE } from '../../screens/homeFailurePolicy'; // S-ui-04b
import { t, type MessageKey } from '../../i18n';

const repoRoot = path.resolve(__dirname, '../../..');
const checker = path.join(repoRoot, 'scripts', 'check-i18n-catalogs.mjs');

const runChecker = (extraArgs: string[]): string =>
  execFileSync(process.execPath, [checker, ...extraArgs], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

describe('i18n foundation (S-ui-04)', () => {
  it('the catalog checker passes on the real tree', () => {
    const out = runChecker([]);
    expect(out).toContain('i18n catalog check OK');
  });

  it('the checker self-test proves the prose detector has teeth', () => {
    const out = runChecker(['--self-test']);
    expect(out).toContain('self-test OK');
  });

  it('the key pin file lists exactly the catalog keys, sorted', () => {
    const catalog = JSON.parse(fs.readFileSync(path.join(repoRoot, 'src', 'i18n', 'lang', 'en.json'), 'utf8'));
    const pin = JSON.parse(fs.readFileSync(path.join(repoRoot, 'src', 'i18n', 'keys.json'), 'utf8'));
    expect(pin).toEqual(Object.keys(catalog).sort());
  });

  it('t() interpolates {tokens}, leaves unknown tokens visible, ignores extra params', () => {
    expect(t('syncplay.notice.joined', { member: 'Ada' })).toBe('Ada joined');
    expect(t('syncplay.notice.joined' as MessageKey)).toBe('{member} joined');
    expect(t('syncplay.notice.queue_updated', { queue_summary: '1 item', next_title: 'Dune', unused: 'x' })).toBe(
      'Queue updated — 1 item — next: Dune',
    );
  });

  it('an unknown key surfaces raw (loud and greppable), never an empty label', () => {
    expect(t('no.such.key' as MessageKey)).toBe('no.such.key');
  });

  it('the catalog-backed sentences render byte-identically to their pre-catalog bytes', () => {
    expect(memberJoinedNotice('Ada')).toBe('Ada joined');
    expect(memberLeftNotice('Ada')).toBe('Ada left');
    expect(hostChangedNotice('Grace')).toBe('Grace is now the host');
    expect(hostChangedNotice(null)).toBe('Host changed');
    expect(queueUpdatedNotice(1, 'Dune')).toBe('Queue updated — 1 item — next: Dune');
    expect(queueUpdatedNotice(3, 'Dune')).toBe('Queue updated — 3 items — next: Dune');
    expect(SERVER_UNREACHABLE_STEM).toBe(
      "Can't reach your Phlix server. Check that it's running and that this device is on the same network.",
    );
    // S-ui-04b tranche: the Settings relay term and the Home blackout tail
    // render byte-ident to the pre-catalog literals they replaced.
    expect(RELAY_MODE_LABEL).toBe('Via Hub Relay');
    expect(HOME_SERVER_BLACKOUT_MESSAGE).toBe(
      "Can't reach your Phlix server. Check that it's running and that this device is on the same network. " +
        'If its address changed, sign out and sign in again with the new address.',
    );
  });

  it('the pinned list is pinned to its artifact by exact set equality — grow-only is machine-enforced', () => {
    const src = fs.readFileSync(checker, 'utf8');
    const match = /const PINNED_FILES = \[([\s\S]*?)\];/.exec(src);
    expect(match).not.toBeNull();
    const files = [...match![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    const artifact = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'src', 'i18n', 'pinned-files.json'), 'utf8'),
    ) as string[];
    // Dropping an entry from the checker list reddens this test (and the
    // spawned checker above) — the pin is an exact set, not a floor, so
    // de-protecting a converted module is a deliberate act, never an accident.
    expect(artifact).toEqual([...files].sort());
    for (const rel of files) {
      const abs = path.join(repoRoot, rel);
      expect(fs.existsSync(abs)).toBe(true);
      expect(fs.readFileSync(abs, 'utf8')).toMatch(/from '\.\.\/\.\.\/i18n'|from '\.\.\/i18n'/);
    }
  });
});
