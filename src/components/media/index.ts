/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/media/index.ts
export { PosterCard } from './PosterCard';
export { MediaCard } from './MediaCard';
export { MediaList } from './MediaList';
export { ContinueWatching } from './ContinueWatching';
export { default as RecommendationCard } from './RecommendationCard';
// S-mobile-once-17 (phlix-mobile-once-030): the download creation sheet and
// its pure option builders — exported so callers (and the route-manifest of
// future detail-screen wiring) import from one door.
export {
  default as DownloadOptionsSheet,
  buildQualityChoices,
  buildSubtitleChoices,
  seedSubtitleChoiceForLanguage,
  defaultDownloadOptions,
  ORIGINAL_QUALITY,
  NO_SUBTITLE,
} from './DownloadOptionsSheet';
export type {
  DownloadOptionsSheetProps,
  DownloadChoice,
} from './DownloadOptionsSheet';
