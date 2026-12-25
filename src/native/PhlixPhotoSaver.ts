/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/native/PhlixPhotoSaver.ts
//
// S-monce-026 (finding mobile-once-027): typed JS seam over the native
// `PhlixPhotoSaver` module — save-to-gallery and system share for the photo
// the viewer is showing.
//
// Why a native module instead of RN core `Share` + a camera-roll package:
// RN 0.88's `Share` on Android passes ONLY title/message to the native
// share sheet — an `url` is ignored — so it cannot hand another app the
// photo itself, and the legacy `@react-native-camera-roll/camera-roll`
// gallery API cannot write a REMOTE url without a filesystem dependency
// this app does not carry. One small local module (Android MediaStore +
// ACTION_SEND, iOS PHPhotoLibrary addOnly + UIActivityViewController)
// covers both acceptance legs with zero new npm dependencies, the same
// "expose the platform directly" law as PhlixRandom (M7) and
// PhlixDownloader (E4).
//
// Permission law (mirrors the AndroidManifest MW-013 comment: the
// declaration AND the request AND the consumer land in this one change):
//  - Android 10+ (SDK 29+): scoped storage — a MediaStore.Images insert
//    needs NO runtime permission; the wrapper requests nothing.
//  - Android 9- (SDK < 29): the legacy WRITE_EXTERNAL_STORAGE grant
//    (declared with maxSdkVersion="28") is requested HERE, and a denial
//    surfaces as E_PHOTO_PERM without ever touching the native arm.
//  - iOS: PHPhotoLibrary.requestAuthorization(for: .addOnly) runs natively;
//    a denial rejects with E_PHOTO_PERM there.
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import type { PhlixPhotoSaverInterface } from './types';

/**
 * A photo save/share failure with the platform code the native arm (or the
 * JS permission gate) attached. `code` is one of E_PHOTO_ARGS, E_PHOTO_PERM,
 * E_PHOTO_NATIVE, E_PHOTO_MODULE_MISSING. Consumers branch on `code`; the
 * message is honest user-facing copy.
 */
export class PhotoSaverError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'PhotoSaverError';
    this.code = code;
  }
}

/** The bridge rejects with an Error carrying `code` (RCTPromiseReject /
 *  Android promise.reject both land here); pull the code out, defaulting
 *  honestly to E_PHOTO_NATIVE. */
function nativeErrorCode(err: unknown): string {
  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code: unknown }).code === 'string'
  ) {
    return (err as { code: string }).code;
  }
  return 'E_PHOTO_NATIVE';
}

function getNativeModule(): PhlixPhotoSaverInterface | undefined {
  // Defensive read: the closed react-native jest mocks used by screen tests
  // may not carry NativeModules at all — a missing module means "unavailable
  // in this build", never a crash.
  const modules = NativeModules as Record<string, unknown> | undefined;
  return modules?.PhlixPhotoSaver as PhlixPhotoSaverInterface | undefined;
}

/** False under Jest and any build whose native registration failed — the
 *  screen uses it to hide the Save/Share affordances rather than offer a
 *  dead button. */
export function photoSaverAvailable(): boolean {
  return getNativeModule() !== undefined;
}

/** Characters no filesystem/gallery name should carry (path separators,
 *  control chars, the Windows-reserved punctuation set). */
const UNSAFE_NAME_CHARS = /[\\/:*?"<>|\u0000-\u001f]+/g;

const MAX_BASE_NAME = 96;

/**
 * Sanitize a server-supplied photo name into a safe display filename.
 * Strips separators/control/reserved characters, collapses whitespace,
 * trims stray dots, and caps the STEM length so a runaway name never eats
 * its own extension. A name that already carries a sane 2..5 char extension
 * keeps it; anything else defaults to `.jpg` (the server delivers JPEG/PNG
 * originals). Falls back to the photo id when nothing survives cleaning, so
 * the save target is never blank and is unique-ish.
 */
export function deriveSaveFileName(
  name: string | undefined | null,
  photoId: string
): string {
  let base = (name ?? '')
    .replace(UNSAFE_NAME_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[ .]+/, '')
    .replace(/[ .]+$/, '');
  const extMatch = base.match(/\.[A-Za-z0-9]{2,5}$/);
  const ext = extMatch ? extMatch[0] : '.jpg';
  let stem = extMatch ? base.slice(0, base.length - ext.length).trim() : base;
  if (stem.length === 0) {
    stem = `phlix-photo-${photoId}`.replace(UNSAFE_NAME_CHARS, ' ').trim();
  }
  if (stem.length > MAX_BASE_NAME) {
    stem = stem.slice(0, MAX_BASE_NAME).trimEnd();
  }
  return `${stem}${ext}`;
}

/**
 * Android ≤9 legacy storage grant. Scoped storage (10+) needs nothing —
 * inserting into MediaStore.Images is permission-free there — and iOS is
 * handled natively, so this is the ONLY runtime permission request the
 * save lane makes.
 */
async function ensureAndroidLegacyWritePermission(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }
  // Platform.Version is `number` on Android and a constants OBJECT on iOS;
  // read it through a local so the union never indexes. A non-numeric
  // version is treated as modern (no legacy grant exists to ask for).
  const version: unknown = Platform.Version;
  if (typeof version !== 'number' || version >= 29) {
    return;
  }
  let result: string | null;
  try {
    result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE,
      {
        title: 'Save photos',
        message:
          'Phlix needs permission to save photos to your device gallery.',
        buttonPositive: 'Allow',
      }
    );
  } catch {
    throw new PhotoSaverError(
      'E_PHOTO_PERM',
      'Save permission could not be requested on this device.'
    );
  }
  // PermissionsAndroid.request resolves the literal 'granted' on success
  // ('denied' / 'never_ask_again' otherwise; null on some emulator paths).
  if (result !== 'granted') {
    throw new PhotoSaverError(
      'E_PHOTO_PERM',
      'Save permission denied — allow storage access in system settings to save photos.'
    );
  }
}

/**
 * Download the photo and insert it into the system gallery
 * (Android MediaStore Pictures/Phlix, iOS Photo Library add-only).
 * Rejects with a typed `PhotoSaverError` on every failure path.
 */
export async function savePhotoToGallery(
  url: string,
  fileName: string
): Promise<string> {
  const native = getNativeModule();
  if (!native) {
    throw new PhotoSaverError(
      'E_PHOTO_MODULE_MISSING',
      'Photo saving is unavailable in this build.'
    );
  }
  // The permission prompt is only worth showing when there is an arm behind
  // it — module-absent never asks the OS for anything.
  await ensureAndroidLegacyWritePermission();
  try {
    return await native.savePhoto(url, fileName);
  } catch (err) {
    const code = nativeErrorCode(err);
    throw new PhotoSaverError(
      code,
      code === 'E_PHOTO_PERM'
        ? 'Photo library permission denied — allow access in system settings.'
        : 'Could not save the photo.'
    );
  }
}

/**
 * Present the system share sheet with the photo file (Android chooser /
 * iOS UIActivityViewController). No gallery write happens here, so no
 * storage permission is requested — the share lane only needs the network
 * fetch, which the OS grants the app process outright.
 */
export async function sharePhotoFile(
  url: string,
  fileName: string
): Promise<void> {
  const native = getNativeModule();
  if (!native) {
    throw new PhotoSaverError(
      'E_PHOTO_MODULE_MISSING',
      'Photo sharing is unavailable in this build.'
    );
  }
  try {
    await native.sharePhoto(url, fileName);
  } catch (err) {
    const code = nativeErrorCode(err);
    throw new PhotoSaverError(
      code,
      code === 'E_PHOTO_ARGS' ? 'This photo cannot be shared.' : 'Could not open the share sheet.'
    );
  }
}
