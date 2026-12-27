/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/recommendationsRouting.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: BEHAVIOR PROXY -
// Home's entry leg and the card press-to-MediaDetail routing are
// observable-behavior laws (press -> navigate); navigation is now observable
// through the S-mui-017 spy and the twin is owed S-mui-015 (which names
// RecommendationCard). The negative legs (no straight-to-Player path, a
// count-0 Home reddening the gate) are STRUCTURAL absence censuses that no
// element tree can convict.
//
// S-mobile-once-15 (finding phlix-mobile-once-028) source-read pins
// (homeContinueWatchingResume.test.ts idiom):
//
// 1. Home must carry a live entry point for the 'Recommendations' route.
//    The route was registered (RootNavigator + linking) with ZERO
//    navigate() callers — an orphan screen. A count-0 Home reddens here.
// 2. The "For You" press on RecommendationsScreen must land on MediaDetail
//    (series get the episode chooser, films the detail-then-play flow);
//    the old straight-to-Player path is convicted by the negative pin.

import * as fs from 'fs';
import * as path from 'path';

const read = (screen: string): string =>
  fs.readFileSync(path.join(__dirname, '..', screen), 'utf8');

describe('S-mobile-once-15 — "For You" is reachable from Home', () => {
  const home = read('HomeScreen.tsx');

  it('Home navigates to the Recommendations route', () => {
    expect(home).toMatch(/navigation\.navigate\('Recommendations'\)/);
  });

  it('the entry is wired (handler → row) and announced as a link', () => {
    expect(home).toMatch(/const handleForYouPress = useCallback\(/);
    expect(home).toMatch(/onPress=\{handleForYouPress\}/);
    expect(home).toMatch(/accessibilityRole="link"/);
    expect(home).toMatch(/accessibilityLabel="For You recommendations"/);
  });

  it('the row sits behind the signed-in gate (the rail it opens is a /me/ call)', () => {
    // The gate must reference the auth user, not a rail-length proxy.
    expect(home).toMatch(/\{user && \(\s*<TouchableOpacity\s+style=\{styles\.forYouRow\}/);
  });
});

describe('S-mobile-once-15 — recommendation presses route through MediaDetail', () => {
  const rec = read('RecommendationsScreen.tsx');

  it('handlePress navigates to MediaDetail with the item id', () => {
    expect(rec).toMatch(/navigation\.navigate\('MediaDetail',\s*\{\s*itemId:\s*id\s*\}\)/);
  });

  it('no straight-to-Player path survives on the screen (anti-rot)', () => {
    expect(rec).not.toMatch(/navigate\('Player'/);
  });

  it('the handler is actually wired to the cards', () => {
    expect(rec).toMatch(/<RecommendationCard item=\{item\} onPress=\{handlePress\} \/>/);
  });
});
