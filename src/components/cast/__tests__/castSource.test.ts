/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/cast/__tests__/castSource.test.ts
//
// S-monce-047 (finding mobile-once-064): the cast handoff must never put
// bytes on a device the phone itself could not decode. `getStreamUrl` mints
// the raw signed DIRECT-PLAY URL and carries no device profile, so while a
// transcode-fallback ladder is playing, the handoff takes the phone's
// ACTIVE rendition URL instead. These are the pure arms of that choice —
// the same no-renderer law as castPillHelpers.test.ts.

import type { StreamInfo } from '../../../types/playback';
import { castSourceUrl } from '../castSource';

const DIRECT: StreamInfo = {
  url: 'https://cdn/direct.mkv?exp=1&sig=x',
  stream_url: 'https://cdn/direct.mkv?exp=1&sig=x',
  protocol: 'http',
  container: 'matroska',
  size: 0,
  bitrate: 0,
  duration_seconds: 0,
};

const MASTER: StreamInfo = {
  url: 'https://cdn/master.m3u8?exp=2&sig=y',
  stream_url: 'https://cdn/master.m3u8?exp=2&sig=y',
  protocol: 'hls',
  container: 'hls',
  size: 0,
  bitrate: 0,
  duration_seconds: 0,
};

const RUNG: StreamInfo = {
  ...MASTER,
  url: 'https://cdn/media_v480.m3u8?exp=3&sig=z',
  stream_url: 'https://cdn/media_v480.m3u8?exp=3&sig=z',
};

// S-ui-18 shape: a downloaded file rides a StreamInfo with protocol 'http'
// (the union's only non-hls value) plus the PlayerScreen-owned `isLocal`.
const LOCAL: StreamInfo = {
  url: 'file:///var/media/offline.mp4',
  protocol: 'http',
  container: 'mp4',
  size: 0,
  bitrate: 0,
  duration_seconds: 0,
  isLocal: true,
} as StreamInfo;

describe('castSourceUrl — device-decodability handoff (S-monce-047)', () => {
  it('an active HLS source is cast verbatim; the direct-play mint is never consulted', async () => {
    const mint = jest.fn(async () => 'https://cdn/raw-direct.mp4');
    await expect(castSourceUrl(MASTER, mint)).resolves.toBe(
      'https://cdn/master.m3u8?exp=2&sig=y',
    );
    expect(mint).not.toHaveBeenCalled();
  });

  it('a PINNED rung casts that rung — the active rendition of the phone, not the master', async () => {
    const mint = jest.fn(async () => 'https://cdn/raw-direct.mp4');
    await expect(castSourceUrl(RUNG, mint)).resolves.toBe(
      'https://cdn/media_v480.m3u8?exp=3&sig=z',
    );
    expect(mint).not.toHaveBeenCalled();
  });

  it('direct play keeps the press-time mint (a detail payload URL can go stale)', async () => {
    const mint = jest.fn(async () => 'https://cdn/fresh.mp4?exp=9&sig=q');
    await expect(castSourceUrl(DIRECT, mint)).resolves.toBe('https://cdn/fresh.mp4?exp=9&sig=q');
    expect(mint).toHaveBeenCalledTimes(1);
  });

  it('nothing loaded yet mints — the pre-play detail-page shape is unchanged', async () => {
    const mint = jest.fn(async () => 'https://cdn/fresh.mp4');
    await expect(castSourceUrl(null, mint)).resolves.toBe('https://cdn/fresh.mp4');
    expect(mint).toHaveBeenCalledTimes(1);
  });

  it('a LOCAL file is never castable: it falls through to the mint', async () => {
    const mint = jest.fn(async () => 'https://cdn/fresh.mp4');
    await expect(castSourceUrl(LOCAL, mint)).resolves.toBe('https://cdn/fresh.mp4');
    expect(mint).toHaveBeenCalledTimes(1);
  });

  it('a mint resolving undefined passes undefined through (the launcher Alert arm)', async () => {
    await expect(castSourceUrl(DIRECT, async () => undefined)).resolves.toBeUndefined();
  });

  it('a rejecting mint rejects (the launcher Alert arm), never swallows', async () => {
    await expect(
      castSourceUrl(null, () => Promise.reject(new Error('offline'))),
    ).rejects.toThrow('offline');
  });
});
