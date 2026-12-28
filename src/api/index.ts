/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/index.ts
export { default as apiClient, setActiveSessionId } from './client';
export {
  default as authManager,
  type LoginResponse,
  type RegisterResponse,
  type RegisterPending,
  type User,
  // S-mobile-once-33: the Quick-Connect approver wire types (server state
  // enum verbatim — the barrel is their only import path for screens).
  type QuickConnectState,
  type QuickConnectStatus,
} from './AuthManager';
export {
  default as libraryManager,
  type PaginatedResponse,
  type BrowseMediaParams,
} from './LibraryManager';
export type {
  LetterIndex,
  LetterIndexEntry,
  MediaFilters,
  RatingOption,
  SortOption,
  SortOrder,
} from '../types/search';
export { default as userManager, type UserSettings } from './UserManager';
export { default as profileManager } from './ProfileManager';
export { default as parentalControlsManager } from './ParentalControlsManager';
export {
  default as adminManager,
  type CreateUserResult,
  type ResetPasswordResult,
  type CreateLibraryResult,
  type JobTriggerResult,
  type AuthProviderToggleResult,
} from './AdminManager';
export {
  default as playbackManager,
  type CreateSessionParams,
  type ReportProgressParams,
} from './PlaybackManager';
export {
  default as transcodeManager,
  type PrepareOptions,
  type PrepareResult,
  type PrepareHandle,
} from './TranscodeManager';
export {
  default as markerManager,
  isWithinMarker,
  type MarkersResponse,
} from './MarkerManager';
// S-monce-030 (finding mobile-once-031): the scrub-preview rail (typed parse
// lives in src/utils/trickplay.ts; this is the fetch half).
export {
  default as trickplayManager,
  TRICKPLAY_SHEET_CACHE_LIMIT,
} from './TrickplayManager';
export {
  default as castManager,
  type CastMediaInput,
} from './CastManager';
export {
  default as liveTvManager,
  isNotConfiguredError,
} from './LiveTvManager';
export {
  default as musicManager,
  type TracksResponse,
} from './MusicManager';
export {
  default as photoManager,
  type PhotosResponse,
  type SlideshowResponse,
} from './PhotoManager';
export {
  default as collectionManager,
  type CollectionWithItems,
  type BulkAddResult,
} from './CollectionManager';
export {
  default as favoritesManager,
  type FavoritesResponse,
} from './FavoritesManager';
export { default as webAuthnManager } from './WebAuthnManager';
export type {
  PasskeyCredential,
  CreationOptions,
  RequestOptions,
  RegistrationResult,
  AuthResult,
} from '../types/webauthn';
export {
  default as syncPlayManager,
  type SyncPlayRoom,
  type CreateRoomParams,
  type CreateRoomResponse,
  type JoinRoomResponse,
  type SyncPlayMember,
  type SyncPlayPlaybackState,
} from './SyncPlayManager';
export {
  getDeviceId,
  getDeviceName,
  getCachedDeviceId,
  initDeviceIdentity,
} from './deviceIdentity';
