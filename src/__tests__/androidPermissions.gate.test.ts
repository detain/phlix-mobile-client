/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/androidPermissions.gate.test.ts
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Config/manifest/version equivalence pin against a data file
// that IS the source of truth; no runtime render expresses the equality.
// Not a behavior proxy.

/**
 * fs-gate precedent: versionSync.test.ts / routeManifest.gate.test.ts /
 * linking.test.ts (manifest reads). Review mobile__crossfe M3: at targetSdk
 * 36, Android 13+ refuses to grant runtime notification permission unless
 * POST_NOTIFICATIONS is declared — so without this line,
 * notifee.requestPermission() could NEVER authorize and every wired
 * notification would silently die on Android while working on iOS.
 */
import fs from 'fs';
import path from 'path';

const manifest = fs.readFileSync(
  path.resolve(__dirname, '../../android/app/src/main/AndroidManifest.xml'),
  'utf8'
);

describe('AndroidManifest notification permission (review mobile__crossfe M3)', () => {
  it('declares POST_NOTIFICATIONS so notifee.requestPermission can grant on Android 13+', () => {
    expect(manifest).toContain(
      '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />'
    );
  });
});

/**
 * MW-013 (review mobile__crossfe): the READ_MEDIA_* trio declared a gallery
 * capability the app does not have — zero MediaStore/Environment usage in
 * android/ and src/, zero PermissionsAndroid calls in src/ (so on API 33+ the
 * trio was never even requested). Dead media permissions surface in the
 * Play Store permission disclosure; retirement is fs-pinned HERE, so a
 * re-declaration (or a resurrection of the legacy pair) reddens the gate
 * instead of silently shipping. If a real gallery feature lands, its lane
 * updates this table in the SAME change that wires the consumer.
 *
 * S-monce-026 (finding mobile-once-027) IS that change for the WRITE leg:
 * the photo viewer gained a real gallery consumer
 * (android/.../photos/PhlixPhotoSaverModule.kt + the JS permission request
 * in src/native/PhlixPhotoSaver.ts), so WRITE_EXTERNAL_STORAGE is
 * re-declared — LEGACY-ONLY (maxSdkVersion 28; on API 29+ the
 * MediaStore.Images insert is permission-free and the grant must NOT ride
 * along). The READ trio and READ_EXTERNAL_STORAGE stay retired: the app
 * still never reads the gallery, and this gate keeps it that way.
 */
describe('AndroidManifest media-permission retirement (review mobile__crossfe, MW-013)', () => {
  const DEAD_MEDIA_PERMISSIONS = [
    'android.permission.READ_MEDIA_IMAGES',
    'android.permission.READ_MEDIA_VIDEO',
    'android.permission.READ_MEDIA_AUDIO',
    'android.permission.READ_EXTERNAL_STORAGE',
  ];

  it.each(DEAD_MEDIA_PERMISSIONS)('does not declare %s', (permission) => {
    expect(manifest).not.toContain(`<uses-permission android:name="${permission}"`);
  });

  it('declares WRITE_EXTERNAL_STORAGE legacy-only (maxSdkVersion 28) for the photo-save lane (S-monce-026)', () => {
    expect(manifest).toContain(
      '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />'
    );
  });
});
