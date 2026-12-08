/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/index.ts
//
// S-native-22 (finding phlix-mobile-native-024) — BARREL POSTURE. These value
// re-exports DO evaluate their modules at import time (that is plain ESM
// semantics), but since S-native-22 evaluating a service module performs no
// boot work: both singletons' constructors are gone, and every bridge/storage
// leg waits behind the service's ensureStarted() — fired by the App mount
// effect, or by first public use as a backstop. Importing this barrel is
// therefore import-graph-cheap; consumers needing only a module's lazy pure
// helpers (e.g. DownloadService's scrub/extension exports) remain free to
// import the concrete file instead.
export { secureStorage } from './SecureStorage';
export { downloadService } from './DownloadService';
export { notificationService } from './NotificationService';
export { webAuthnService } from './WebAuthnService';
