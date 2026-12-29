/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/types/navigation.ts
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';

// Root Stack
export type RootStackParamList = {
  Login: undefined;
  Main: undefined;
  // `streamUrl`/`liveTitle` are ADDITIVE (E8 Live TV): when `streamUrl` is
  // present the player plays it directly and SKIPS the itemId
  // detail-fetch/transcode lifecycle. The existing itemId path is unchanged.
  Player: {
    itemId: string;
    startPosition?: number;
    streamUrl?: string;
    liveTitle?: string;
    // S-mui-029 (finding mobile-ui-037): the ROOM's playback verdict carried
    // across a SyncPlay media change. Present only on the group-follow
    // replace(): true = the party is playing, so the new title starts with
    // it; false = the party is not, so the mount never autoplays. Absent on
    // every other entry, where the personal Autoplay setting owns the native
    // start-immediately prop (M-MOBILE-01).
    autoPlayStart?: boolean;
  };
  Profiles: undefined;
  AdminDashboard: undefined;
  AdminUsers: undefined;
  AdminLibraries: undefined;
  // E10c (Remaining admin part 1).
  AdminPlugins: undefined;
  AdminAuthProviders: undefined;
  AdminServerSettings: undefined;
  // E10d (Remaining admin part 2). AdminFsBrowse doubles as a path picker:
  // in `mode:'pick'` it offers a "Select this folder" action that sets
  // `fsPickedPath` on useAdminStore for AdminLibraries to consume.
  AdminBackup: undefined;
  AdminLogs: undefined;
  AdminFsBrowse: { mode?: 'browse' | 'pick' } | undefined;
  // S-mobile-once-37b (admin parity slice, part 2): the phone-shaped
  // health/streams/tasks screens from part 1 (S-mobile-once-37). Routes carry
  // no params — each screen self-guards on the signed-in user's is_admin.
  AdminHealth: undefined;
  AdminStreams: undefined;
  AdminTasks: undefined;
  LiveTv: undefined;
  LiveTvRecordings: undefined;
  // E9a (Music). Music aggregates across all music libs server-side, so
  // `libraryId` is informational only.
  Music: { libraryId?: string };
  MusicAlbum: { albumName: string };
  // E9b (Photos). `library_id` is REQUIRED on the album/photo/slideshow routes.
  // PhotoViewer re-fetches the album by (albumId, libraryId) and uses
  // startIndex — photo arrays are NEVER passed through nav params.
  Photos: { libraryId?: string };
  PhotoAlbum: { albumId: string; libraryId: string; title?: string };
  PhotoViewer: { libraryId: string; albumId: string; startIndex?: number };
  // E10a (Collections). CollectionDetail re-fetches the collection by id; only
  // serializable scalars are passed through nav params.
  Collections: undefined;
  CollectionDetail: { collectionId: string; title?: string };
  // E10 (Favorites). Account-level favorited items; the list re-fetches from
  // the server, so no params are passed.
  Favorites: undefined;
  // S-monce-004 (finding mobile-once-003): the account-deletion confirm
  // surface reached from Settings → Account. Param-free BY LAW — the sweep
  // reads its own session state; nothing about the account rides nav
  // params (and a deep link must never be able to pre-arm a deletion).
  DeleteAccount: undefined;
  // P4-S6 (Watch History). Recently watched items; the list re-fetches from
  // the server, so no params are passed.
  WatchHistory: undefined;
  // E10e (WebAuthn / passkeys). Passkey management for the current user;
  // re-fetches the credential list on mount, so no params are passed.
  Passkeys: undefined;
  // P5-S5 (Parental Controls). Access schedules, tag blocking, stream limits.
  ParentalControls: undefined;
  // S-mobile-once-44 (phlix-mobile-once-044). Minimal About screen reached
  // from Settings: version (derived from package.json, never a second
  // literal) + user-doc links. Param-free.
  About: undefined;
  // S-mobile-once-33 (phlix-mobile-once-033). Quick-Connect APPROVER leg:
  // enter the pairing code (+ secret) the TV shows and approve it from the
  // signed-in session. Param-free — the pairing state is server truth,
  // never nav payload.
  QuickConnect: undefined;
  // S-mobile-once-10 (phlix-mobile-once-008). Hub member surfaces.
  // SharedWithMe lists `GET /api/v1/me/shares` incoming grants through the
  // hub session; Requests is the hub media-request queue (approve/deny).
  // Both param-free — the lists are hub truth, never nav payload.
  SharedWithMe: undefined;
  Requests: undefined;
  // AcceptInvite is the landing route for the windows client's
  // `phlix://accept-invite/{token}` deep link (deepLinkValidator.ts mint
  // grammar). The token arrives through the PATH — the only required param
  // that can (linking.ts THE LAW) — and is a one-time secret: it rides the
  // redeem leg and is never logged or stored by this client.
  AcceptInvite: { token: string };
  Cast: {
    mediaItemId: string;
    streamUrl: string;
    title?: string;
    thumbnail?: string;
    durationSecs?: number;
  };
};

// Tab Navigator
export type TabParamList = {
  Home: undefined;
  Library: undefined;
  Search: undefined;
  Downloads: undefined;
  Settings: undefined;
};

// Home Stack
export type HomeStackParamList = {
  HomeMain: undefined;
  MediaDetail: { itemId: string };
  // phlix-mobile-ui-045 (review mobile__ui QA R-009): `SeasonDetail` was a
  // phantom — declared here, never registered by any navigator, never a
  // navigate() target, and no SeasonDetailScreen.tsx exists. The
  // routeRegistration gate test now forbids new phantoms.
  Recommendations: undefined;
};

// Library Stack
export type LibraryStackParamList = {
  LibraryMain: undefined;
  MediaDetail: { itemId: string };
};

// Search Stack
export type SearchStackParamList = {
  SearchMain: undefined;
  MediaDetail: { itemId: string };
};

// Screen props
export type RootStackScreenProps<T extends keyof RootStackParamList> =
  NativeStackScreenProps<RootStackParamList, T>;

export type TabScreenProps<T extends keyof TabParamList> = CompositeScreenProps<
  BottomTabScreenProps<TabParamList, T>,
  NativeStackScreenProps<RootStackParamList>
>;

export type HomeStackScreenProps<T extends keyof HomeStackParamList> =
  NativeStackScreenProps<HomeStackParamList, T>;

export type LibraryStackScreenProps<T extends keyof LibraryStackParamList> =
  NativeStackScreenProps<LibraryStackParamList, T>;

declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootStackParamList {}
  }
}
