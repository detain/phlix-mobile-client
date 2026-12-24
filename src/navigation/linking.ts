/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/navigation/linking.ts
//
// M-MOBILE-17 (review mobile__gameux M-F, part b — external entry). Until now
// the app had NO way in from outside: no `linking` prop on the
// NavigationContainer, no OS url handling, no scheme registration in either
// manifest. A `phlix://` link typed, messaged, or scanned anywhere opened
// nothing.
//
// THE LAW: only routes that actually EXIST in RootNavigator are mapped —
// unknown links resolve to nothing and are dropped by react-navigation
// itself (honest failure). Registering phantom routes to make links "work"
// is forbidden. Param-required routes are mapped ONLY where every required
// param arrives through the path itself: `Cast` is deliberately absent
// because its `streamUrl` can never come from a URL (it is minted per
// playback request); `PhotoViewer` stays in-app for the same reason
// (session-scoped context); `PhotoAlbum` is absent because
// `RootStackParamList` requires BOTH `albumId` and `libraryId` while a path
// of the shape `album/:albumId/photos` carries only one — such a link
// deterministically renders ErrorView (r1 shipped exactly that mapping and
// a test pinned the broken resolution; r2 removed both — re-adding it
// needs a screen-side libraryId guard AND a real wire producer, and the
// estate today has none: windows emits only media/play/accept-invite/
// server/internal).
//
// AUTH COLD-START (M-MOBILE-67, review mobile__gameux Major 9 — CURED): a link
// that arrives while the session is unauthenticated used to resolve against
// the Login-only tree and be dropped by react-navigation, silently. It is now
// PARKED by the gate in src/navigation/deepLinkGate.ts (latest-wins, one slot)
// and replayed through this same config the moment the tree can host its
// routes. Resolution law is unchanged: unmapped paths are still dropped,
// honestly — the gate parks requests, it does not invent routes.
//
// SCHEME PARITY with the windows client (`deepLinkValidator.ts`, W3
// unification): `phlix://media/{id}` and `phlix://play/{id}` mean the same
// thing on every Phlix desktop. The other paths are mobile-route names kept
// literal so a maintainer can read a link and predict its screen.
//
// react-navigation's `linking` prop subscribes to `Linking.getInitialURL` /
// the `url` event at the container root (useLinking.native) — cold-start AND
// warm links need no extra wiring here, and NO new dependency was added.

import type {
  LinkingOptions,
  NavigationState,
} from '@react-navigation/native';
import type { RootStackParamList } from '../types/navigation';

/** Registered scheme(s). Single custom scheme; https app-links are absent
 *  because they require per-domain assetlinks.json / apple-app-site-
 *  association hosting that this client does not control (disclosed gap,
 *  not silently dropped). */
export const PHLIX_URL_PREFIXES = ['phlix://'];

/**
 * The nested screen map. TYPING SEAM: react-navigation's
 * `LinkingOptions<RootStackParamList>` only types the FIRST level against
 * the param list — full nested typing would need `NavigatorScreenParams`
 * threading through RootStackParamList/TabParamList (a cross-screen types
 * refactor outside this lane). Behavior is instead pinned at runtime by
 * src/__tests__/navigation/linking.test.ts, which drives the REAL
 * `getStateFromPath` over this exact object.
 */
export const PHLIX_LINKING_CONFIG = {
  initialRouteName: 'Main',
  screens: {
    Main: {
      initialRouteName: 'Home',
      screens: {
        Home: {
          screens: {
            HomeMain: 'home',
            Recommendations: 'recommendations',
            // windows parity: phlix://media/{itemId}
            MediaDetail: 'media/:itemId',
          },
        },
        Library: {
          screens: {
            LibraryMain: 'library',
          },
        },
        Search: 'search',
        Downloads: 'downloads',
        Settings: 'settings',
      },
    },
    // windows parity: phlix://play/{itemId}
    Player: 'play/:itemId',
    Favorites: 'favorites',
    WatchHistory: 'history',
    Collections: 'collections',
    CollectionDetail: 'collection/:collectionId',
    Music: 'music',
    MusicAlbum: 'album/:albumName',
    Photos: 'photos',
    // PhotoAlbum deliberately absent — required `libraryId` can never arrive
    // through a path (see THE LAW above + the r2 test). Re-adding needs both
    // a screen guard and a real producer.
    LiveTv: 'livetv',
    LiveTvRecordings: 'livetv/recordings',
    Profiles: 'profiles',
    Passkeys: 'passkeys',
    // S-mobile-once-01 (phlix-mobile-once-001 critical): the Settings
    // "Parental Controls" row. Param-free, so a path addresses it honestly —
    // same class as Passkeys/Profiles above. The screen was already
    // registered (routeRegistration gate era); this closes the linking leg,
    // and src/__tests__/navigation/registeredRoutesGuard.test.ts now keeps
    // the whole table honest.
    ParentalControls: 'parental-controls',
    // S-mobile-once-44 (phlix-mobile-once-044): the Settings→About row.
    // Param-free, so a path addresses it honestly — same class as
    // Passkeys/Profiles/ParentalControls above; registeredRoutesGuard keeps
    // the whole table honest.
    About: 'about',
    // S-mobile-once-33 (phlix-mobile-once-033): the Quick-Connect approver
    // leg. The LoginScreen entry affordance parks exactly this URL and the
    // post-auth replay resolves it here; the screen only exists behind the
    // auth gate, so a cold unsigned link parks honestly instead of lying
    // with a 404-to-nowhere. registeredRoutesGuard keeps the table honest.
    QuickConnect: 'quick-connect',
    // S-mobile-once-10 (phlix-mobile-once-008): the hub member surfaces.
    // SharedWithMe/Requests are param-free (same class as About/
    // ParentalControls above); AcceptInvite carries its token IN THE PATH —
    // the windows client mints `phlix://accept-invite/{token}`
    // (deepLinkValidator.ts KNOWN_HOSTS + the base64url ≤256-char law), so
    // every required param arrives through the path itself and the mapping
    // is honest under THE LAW. registeredRoutesGuard keeps the table honest.
    SharedWithMe: 'shared-with-me',
    Requests: 'requests',
    AcceptInvite: 'accept-invite/:token',
  },
};

export const PHLIX_LINKING: LinkingOptions<RootStackParamList> = {
  prefixes: PHLIX_URL_PREFIXES,
  // Documented typing seam (see PHLIX_LINKING_CONFIG above): the object's
  // SHAPE is runtime-verified against real routes by the linking suite.
  config:
    PHLIX_LINKING_CONFIG as unknown as LinkingOptions<RootStackParamList>['config'],
};

/**
 * `phlix://media/42` → `media/42`; anything outside the registered prefix →
 * undefined. Mirrors the scheme-stripping step of @react-navigation/native's
 * extractPathFromURL for OUR prefix set (single custom scheme, path follows
 * the authority separator directly).
 */
export function extractPhlixPath(url: string): string | undefined {
  if (!url.startsWith('phlix://')) {
    return undefined;
  }
  const rest = url.slice('phlix://'.length).replace(/^\/+/, '');
  return rest.length > 0 ? rest : undefined;
}

/**
 * Pure resolver mirroring the production pipeline: prefix strip (above) +
 * react-navigation's `getStateFromPath` over the SAME config the container
 * uses. The `getStateFromPath` function is injected (loosely typed) so this
 * module keeps a navigation-runtime-free import surface for tests and future
 * callers that want to validate a link without navigating.
 */
export function resolvePhlixUrl(
  url: string,
  getStateFromPath: (
    path: string,
    options: unknown
  ) => NavigationState | Partial<NavigationState> | undefined
): NavigationState | Partial<NavigationState> | undefined {
  const path = extractPhlixPath(url);
  if (path === undefined) {
    return undefined;
  }
  return getStateFromPath(path, PHLIX_LINKING_CONFIG);
}
