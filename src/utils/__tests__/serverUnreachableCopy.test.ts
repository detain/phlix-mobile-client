/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/__tests__/serverUnreachableCopy.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: the source-read legs in
// this suite are STRUCTURAL conduit + absence-census pins (wiring and
// attribute laws a mock tree cannot convict); the behavioral laws are driven
// directly by the rest of the file.
//
// MOB-35: the "can't reach your server" stem is single-sourced. Both lanes
// must start with the exact shared stem and keep their own, distinct remedy
// tail (transport lane: full address; Home blackout: sign out → sign in).

import fs from 'fs';
import path from 'path';

import { SERVER_UNREACHABLE_STEM } from '../serverUnreachableCopy';
import { SERVER_UNREACHABLE_MESSAGE } from '../../api/client';
import { HOME_SERVER_BLACKOUT_MESSAGE } from '../../screens/homeFailurePolicy';

const read = (rel: string): string => fs.readFileSync(path.resolve(__dirname, rel), 'utf8');

describe('serverUnreachableCopy (MOB-35)', () => {
  it('the stem is one honest checklist sentence pair', () => {
    expect(SERVER_UNREACHABLE_STEM).toBe(
      "Can't reach your Phlix server. Check that it's running and that this device is on the same network."
    );
  });

  it('transport lane = stem + full-address remedy', () => {
    expect(SERVER_UNREACHABLE_MESSAGE.startsWith(`${SERVER_UNREACHABLE_STEM} `)).toBe(true);
    expect(SERVER_UNREACHABLE_MESSAGE).toContain('http://192.168.1.100:8096');
    expect(SERVER_UNREACHABLE_MESSAGE).not.toContain('sign out');
  });

  it('Home blackout lane = stem + sign-out remedy', () => {
    expect(HOME_SERVER_BLACKOUT_MESSAGE.startsWith(`${SERVER_UNREACHABLE_STEM} `)).toBe(true);
    expect(HOME_SERVER_BLACKOUT_MESSAGE).toContain('sign out');
    expect(HOME_SERVER_BLACKOUT_MESSAGE).not.toContain('192.168.1.100');
  });

  it('no consumer re-types the stem literally (drift guard)', () => {
    // S-mui-014 (mobile-ui-015): the Home blackout lane is now ONE whole-
    // sentence catalog key (`errors.home_server_blackout`) — the stem+tail JS
    // concat is gone, so the policy file no longer imports the stem module at
    // all. The literal-stem ban still covers it; the import pin now applies
    // to the transport lane, which still stitches stem + its own remedy tail.
    for (const rel of ['../../api/client.ts', '../../screens/homeFailurePolicy.ts']) {
      const src = read(rel);
      expect(src).not.toContain("Can't reach your Phlix server");
    }
    expect(read('../../api/client.ts')).toContain("from '../utils/serverUnreachableCopy'");
  });
});
