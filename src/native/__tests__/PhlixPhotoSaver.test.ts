/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/native/__tests__/PhlixPhotoSaver.test.ts
//
// S-monce-026 (finding mobile-once-027): the JS seam over the native
// PhlixPhotoSaver module — availability, filename sanitization, the typed
// error door, and the Android ≤9-only permission law. Same
// NativeModules-injection pattern as PhlixWebAuthn.test.ts; Platform is
// flipped per the haptics.test.ts precedent.

import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import {
  PhotoSaverError,
  deriveSaveFileName,
  photoSaverAvailable,
  savePhotoToGallery,
  sharePhotoFile,
} from '../PhlixPhotoSaver';

interface SaverMock {
  savePhoto: jest.Mock;
  sharePhoto: jest.Mock;
}

function setNativeModule(mock: SaverMock | undefined): void {
  (NativeModules as Record<string, unknown>).PhlixPhotoSaver = mock;
}

function mockNative(overrides: Partial<SaverMock> = {}): SaverMock {
  const mock: SaverMock = {
    savePhoto: jest.fn().mockResolvedValue('Phlix/one.jpg'),
    sharePhoto: jest.fn().mockResolvedValue('one.jpg'),
    ...overrides,
  };
  setNativeModule(mock);
  return mock;
}

/** Reject the way RCTPromiseReject / Android promise.reject land: an Error
 *  carrying `code`. */
function nativeReject(code: string): Error {
  const err = new Error(`native failure (${code})`) as Error & { code: string };
  err.code = code;
  return err;
}

const realOS = Platform.OS;
const realVersion = Platform.Version;

// Platform.ios.js exposes Version as a GETTER-ONLY property — a plain
// assignment is silently ignored (jest transpiles to sloppy CJS), which is
// exactly what made the legacy-SDK legs look "not requested". Redefine it as
// a real data property for the duration of these tests and restore nothing
// fancier than re-assigning the flipped values in afterAll.
function setPlatform(os: 'android' | 'ios', version: number | string): void {
  Object.defineProperty(Platform, 'OS', {
    value: os,
    writable: true,
    configurable: true,
    enumerable: true,
  });
  Object.defineProperty(Platform, 'Version', {
    value: version,
    writable: true,
    configurable: true,
    enumerable: true,
  });
}

function asAndroid(sdk: number): void {
  setPlatform('android', sdk);
}

beforeEach(() => {
  setNativeModule(undefined);
  jest.clearAllMocks();
});

afterAll(() => {
  setPlatform(realOS as 'android' | 'ios', realVersion as number | string);
});

describe('photoSaverAvailable', () => {
  it('is false when the native module is absent (Jest / failed registration)', () => {
    setNativeModule(undefined);
    expect(photoSaverAvailable()).toBe(false);
  });

  it('is true when the native module is present', () => {
    mockNative();
    expect(photoSaverAvailable()).toBe(true);
  });
});

describe('deriveSaveFileName', () => {
  it('keeps a sane name with its extension', () => {
    expect(deriveSaveFileName('sunset.jpg', 'p1')).toBe('sunset.jpg');
  });

  it('appends .jpg when the name carries no extension', () => {
    expect(deriveSaveFileName('IMG 2026 vacation', 'p1')).toBe(
      'IMG 2026 vacation.jpg'
    );
  });

  it('strips path separators and reserved characters', () => {
    expect(deriveSaveFileName('../../etc/passwd', 'p1')).toBe(
      'etc passwd.jpg'
    );
    expect(deriveSaveFileName('a<b>c|d?e*.png', 'p1')).toBe('a b c d e.png');
  });

  it('collapses runs of whitespace and trims', () => {
    expect(deriveSaveFileName('  two   words  .jpg', 'p1')).toBe(
      'two words.jpg'
    );
  });

  it('falls back to the photo id for a blank/dots-only name', () => {
    expect(deriveSaveFileName('...', 'p1')).toBe('phlix-photo-p1.jpg');
    expect(deriveSaveFileName(undefined, 'p1')).toBe('phlix-photo-p1.jpg');
  });

  it('caps a runaway name but keeps its extension', () => {
    const out = deriveSaveFileName(`${'x'.repeat(300)}.png`, 'p1');
    expect(out.length).toBeLessThanOrEqual(96 + '.png'.length);
    expect(out.endsWith('.png')).toBe(true);
  });

  it('keeps a short extension and rejects a too-long one', () => {
    expect(deriveSaveFileName('photo.jpeg', 'p1')).toBe('photo.jpeg');
    // "123456" is 6 chars — not an extension, so the default rides on.
    expect(deriveSaveFileName('photo.123456', 'p1')).toBe('photo.123456.jpg');
  });
});

describe('savePhotoToGallery', () => {
  it('rejects with a typed E_PHOTO_MODULE_MISSING error when native is absent', async () => {
    setNativeModule(undefined);
    await expect(savePhotoToGallery('https://cdn/p1', 'p1.jpg')).rejects.toMatchObject({
      name: 'PhotoSaverError',
      code: 'E_PHOTO_MODULE_MISSING',
    });
  });

  it('passes url + fileName through and resolves the native location', async () => {
    const native = mockNative();
    await expect(savePhotoToGallery('https://cdn/p1', 'p1.jpg')).resolves.toBe(
      'Phlix/one.jpg'
    );
    expect(native.savePhoto).toHaveBeenCalledWith('https://cdn/p1', 'p1.jpg');
  });

  it('maps a native E_PHOTO_PERM reject to the settings-hint copy', async () => {
    mockNative({ savePhoto: jest.fn().mockRejectedValue(nativeReject('E_PHOTO_PERM')) });
    const err = await savePhotoToGallery('https://cdn/p1', 'p1.jpg').catch(
      (e: unknown) => e
    );
    expect(err).toBeInstanceOf(PhotoSaverError);
    expect((err as PhotoSaverError).code).toBe('E_PHOTO_PERM');
    expect((err as PhotoSaverError).message).toMatch(/permission denied/i);
  });

  it('maps any other native reject code honestly (no fake permission copy)', async () => {
    mockNative({ savePhoto: jest.fn().mockRejectedValue(nativeReject('E_PHOTO_NATIVE')) });
    const err = await savePhotoToGallery('https://cdn/p1', 'p1.jpg').catch(
      (e: unknown) => e
    );
    expect((err as PhotoSaverError).code).toBe('E_PHOTO_NATIVE');
    expect((err as PhotoSaverError).message).toBe('Could not save the photo.');
  });

  it('requests WRITE_EXTERNAL_STORAGE on Android ≤9 only', async () => {
    const request = jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue('granted');
    mockNative();
    try {
      asAndroid(28);
      await savePhotoToGallery('https://cdn/p1', 'p1.jpg');
      expect(request).toHaveBeenCalledWith(
        PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE,
        expect.objectContaining({ title: 'Save photos' })
      );

      request.mockClear();
      asAndroid(29);
      await savePhotoToGallery('https://cdn/p1', 'p1.jpg');
      expect(request).not.toHaveBeenCalled();

      request.mockClear();
      setPlatform('ios', '17.0');
      await savePhotoToGallery('https://cdn/p1', 'p1.jpg');
      expect(request).not.toHaveBeenCalled();
    } finally {
      request.mockRestore();
    }
  });

  it('a denied legacy grant rejects E_PHOTO_PERM and never touches native', async () => {
    const request = jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue('denied');
    const native = mockNative();
    asAndroid(28);
    try {
      const err = await savePhotoToGallery('https://cdn/p1', 'p1.jpg').catch(
        (e: unknown) => e
      );
      expect((err as PhotoSaverError).code).toBe('E_PHOTO_PERM');
      expect(native.savePhoto).not.toHaveBeenCalled();
    } finally {
      request.mockRestore();
    }
  });

  it('a throwing permission request is an honest E_PHOTO_PERM, never a crash', async () => {
    const request = jest
      .spyOn(PermissionsAndroid, 'request')
      .mockRejectedValue(new Error('no permission dialog'));
    mockNative();
    asAndroid(28);
    try {
      await expect(savePhotoToGallery('https://cdn/p1', 'p1.jpg')).rejects.toMatchObject({
        code: 'E_PHOTO_PERM',
      });
    } finally {
      request.mockRestore();
    }
  });

  it('asks the OS nothing when the native module is absent', async () => {
    const request = jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue('granted');
    setNativeModule(undefined);
    asAndroid(28);
    try {
      await expect(savePhotoToGallery('https://cdn/p1', 'p1.jpg')).rejects.toMatchObject({
        code: 'E_PHOTO_MODULE_MISSING',
      });
      expect(request).not.toHaveBeenCalled();
    } finally {
      request.mockRestore();
    }
  });
});

describe('sharePhotoFile', () => {
  it('rejects with a typed error when native is absent', async () => {
    setNativeModule(undefined);
    await expect(sharePhotoFile('https://cdn/p1', 'p1.jpg')).rejects.toMatchObject({
      code: 'E_PHOTO_MODULE_MISSING',
    });
  });

  it('resolves through the native share arm', async () => {
    const native = mockNative();
    await expect(sharePhotoFile('https://cdn/p1', 'p1.jpg')).resolves.toBeUndefined();
    expect(native.sharePhoto).toHaveBeenCalledWith('https://cdn/p1', 'p1.jpg');
  });

  it('never requests a storage permission (share writes no gallery row)', async () => {
    const request = jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue('granted');
    mockNative();
    asAndroid(28);
    try {
      await sharePhotoFile('https://cdn/p1', 'p1.jpg');
      expect(request).not.toHaveBeenCalled();
    } finally {
      request.mockRestore();
    }
  });

  it('maps a native reject to a typed share error', async () => {
    mockNative({ sharePhoto: jest.fn().mockRejectedValue(nativeReject('E_PHOTO_ARGS')) });
    const err = await sharePhotoFile('ftp://nope', 'p1.jpg').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PhotoSaverError);
    expect((err as PhotoSaverError).message).toBe('This photo cannot be shared.');
  });
});
