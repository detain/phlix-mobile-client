/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/harness/navigationSpy.ts
//
// mobile-ui-019 (S-mui-017): the ONE module-stable navigate/goBack spy pair
// behind the global `@react-navigation/native` mock in jest.setup.js. Before
// this accessor, setup's factory built a fresh `{ navigate: jest.fn(),
// goBack: jest.fn() }` on every useNavigation() call, so no test could see a
// navigation call unless it hand-rolled a local module override
// (PlayerScreen.test.tsx's mockNavigation precedent, re-copied by the
// pollLatch tests) — press→navigate laws were silently unassertable for
// every screen that didn't.
//
// jest.setup.js runs once per test FILE and the mock module instance is
// cached for the whole file, so these two fns are one pair per test lifetime;
// resetNavigationSpies() (wired as an afterEach inside jest.setup.js) clears
// their call history between tests. Screens may still jest.mock the module
// locally for call-order introspection — a local override simply wins.

/** The stable handle `useNavigation()` returns under the global mock. */
export interface NavigationSpy {
  navigate: jest.Mock;
  goBack: jest.Mock;
}

export const navigationSpy: NavigationSpy = {
  navigate: jest.fn(),
  goBack: jest.fn(),
};

/** Wipe both spies' call history — called from jest.setup.js's afterEach. */
export const resetNavigationSpies = (): void => {
  navigationSpy.navigate.mockReset();
  navigationSpy.goBack.mockReset();
};
