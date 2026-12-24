/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/__tests__/albumTrackWalk.test.ts
//
// S-mobile-once-07 (finding mobile-once-005): unit tests on the sibling-track
// walk — WHAT "next track of the album" means, pinned as a pure law over an
// injected music-rail fake (the autoplayNextEpisode.test.ts vocabulary). The
// PlayerScreen wiring guards live in the screen suite; this file pins the
// ordering law (disc-then-track via the shared sortTracks comparator), the
// trust law, and the disclosed end-of-album stop (no wraparound).

import {
  orderedAlbumTracks,
  resolveNextTrackId,
  type NextTrackWireDeps,
} from '../albumTrackWalk';
import { musicManager } from '../../api/MusicManager';
import type { Album, Track } from '../../types/music';

// The walk's default deps are the live musicManager — mock it the way the
// store suites do so the default-parameter law is testable without a wire.
jest.mock('../../api/MusicManager', () => ({
  musicManager: {
    getTrack: jest.fn(),
    getAlbum: jest.fn(),
  },
}));

const track = (id: string, album: string | null): Track => ({
  id,
  name: `Track ${id}`,
  artist: 'Artist',
  album,
  album_artist: null,
  year: null,
  genre: null,
  track_number: null,
  disc_number: null,
  duration_secs: null,
  composer: null,
  path: `/x/${id}.flac`,
});

/** A RAW album-track row (the album endpoints' shape — metadata-nested). */
const raw = (
  id: string,
  numbers: { track?: number; disc?: number; title?: string } = {},
) => ({
  id,
  metadata: {
    title: numbers.title ?? `Track ${id}`,
    track_number: numbers.track,
    disc_number: numbers.disc,
    album: 'A',
    artist: 'Artist',
  },
});

const albumOf = (tracks: Array<ReturnType<typeof raw>>): Album => ({
  name: 'A',
  artist: 'Artist',
  year: null,
  track_count: tracks.length,
  tracks,
});

const fakeDeps = (opts: {
  tracks?: Record<string, Track | null>;
  albums?: Record<string, Album>;
}): NextTrackWireDeps & {
  trackCalls: string[];
  albumCalls: string[];
} => {
  const trackCalls: string[] = [];
  const albumCalls: string[] = [];
  return {
    trackCalls,
    albumCalls,
    getTrack: async (id: string) => {
      trackCalls.push(id);
      const row = opts.tracks?.[id];
      if (row === undefined) {
        throw new Error(`unexpected track read: ${id}`);
      }
      return row;
    },
    getAlbum: async (name: string) => {
      albumCalls.push(name);
      const album = opts.albums?.[name];
      if (album === undefined) {
        throw new Error(`unexpected album read: ${name}`);
      }
      return album;
    },
  };
};

describe('orderedAlbumTracks — the shared screen comparator, verbatim', () => {
  it('orders by disc then track number, nulls last, stable on ties', () => {
    const ordered = orderedAlbumTracks(
      albumOf([
        raw('d2t1', { disc: 2, track: 1 }),
        raw('un', {}),
        raw('d1t2', { disc: 1, track: 2 }),
        raw('d1t1', { disc: 1, track: 1 }),
      ]),
    );
    expect(ordered.map((t) => t.id)).toEqual(['d1t1', 'd1t2', 'd2t1', 'un']);
  });

  it('normalizes RAW rows (title lives under metadata)', () => {
    const ordered = orderedAlbumTracks(albumOf([raw('x', { track: 1, title: 'Real Title' })]));
    expect(ordered[0].name).toBe('Real Title');
  });
});

describe('resolveNextTrackId — positional continuation over the music rail', () => {
  const world = () =>
    fakeDeps({
      tracks: { t1: track('t1', 'A'), t2: track('t2', 'A'), t3: track('t3', 'A') },
      albums: {
        A: albumOf([raw('t1', { track: 1 }), raw('t2', { track: 2 }), raw('t3', { track: 3 })]),
      },
    });

  it('returns the positional next within the album', async () => {
    await expect(resolveNextTrackId('t1', world())).resolves.toBe('t2');
    await expect(resolveNextTrackId('t2', world())).resolves.toBe('t3');
  });

  it('end of album → null (the disclosed stop, NO wraparound)', async () => {
    await expect(resolveNextTrackId('t3', world())).resolves.toBeNull();
  });

  it('a track the rail does not know → null, no album read', async () => {
    const deps = fakeDeps({ tracks: { ghost: null } });
    await expect(resolveNextTrackId('ghost', deps)).resolves.toBeNull();
    expect(deps.albumCalls).toEqual([]);
  });

  it('a rail answer for a DIFFERENT id than asked is refused (trust law)', async () => {
    const deps = fakeDeps({ tracks: { t1: track('other', 'A') } });
    await expect(resolveNextTrackId('t1', deps)).resolves.toBeNull();
    expect(deps.albumCalls).toEqual([]);
  });

  it('a track with no album name refuses to guess a neighbor (no album read)', async () => {
    const deps = fakeDeps({ tracks: { t1: track('t1', null) } });
    await expect(resolveNextTrackId('t1', deps)).resolves.toBeNull();
    expect(deps.trackCalls).toEqual(['t1']); // ONE read, no parent walk
    expect(deps.albumCalls).toEqual([]);
  });

  it('current missing from its own album listing → null (nothing to trust)', async () => {
    const deps = fakeDeps({
      tracks: { tX: track('tX', 'A') },
      albums: { A: albumOf([raw('t1', { track: 1 }), raw('t2', { track: 2 })]) },
    });
    await expect(resolveNextTrackId('tX', deps)).resolves.toBeNull();
  });

  it('degenerate listing that lists the CURRENT track as its own successor → null', async () => {
    const deps = fakeDeps({
      tracks: { t1: track('t1', 'A') },
      albums: { A: albumOf([raw('t1', { track: 1 }), raw('t1', { track: 1 })]) },
    });
    await expect(resolveNextTrackId('t1', deps)).resolves.toBeNull();
  });

  it('multi-disc: the last disc-1 track walks into the FIRST disc-2 track', async () => {
    const deps = fakeDeps({
      tracks: { d1t2: track('d1t2', 'A'), d2t1: track('d2t1', 'A') },
      albums: {
        A: albumOf([
          raw('d2t1', { disc: 2, track: 1 }),
          raw('d1t2', { disc: 1, track: 2 }),
          raw('d1t1', { disc: 1, track: 1 }),
        ]),
      },
    });
    await expect(resolveNextTrackId('d1t2', deps)).resolves.toBe('d2t1');
  });

  it('unnumbered tracks sort LAST against numbered siblings: the last numbered track continues into them', async () => {
    // Same disc (1) so the comparator's track arm runs: hidden has no
    // track_number, and ord(null)=+Infinity sorts after every finite number.
    const deps = fakeDeps({
      tracks: { t1: track('t1', 'A'), hidden: track('hidden', 'A') },
      albums: {
        A: albumOf([raw('hidden', { disc: 1 }), raw('t1', { disc: 1, track: 1 })]),
      },
    });
    await expect(resolveNextTrackId('t1', deps)).resolves.toBe('hidden');
    await expect(resolveNextTrackId('hidden', deps)).resolves.toBeNull(); // true tail
  });

  it('two NULL-disc rows keep the server listing order (the screen shows exactly this)', async () => {
    // sortTracks subtracts, and ord(null)-ord(null) is NaN — V8 treats a NaN
    // comparator result as equal, so both-null-disc rows stay in server order
    // (disc/track are NOT NULL columns server-side; this only shapes malformed
    // metadata). The walk REUSES that comparator: whatever MusicAlbumScreen
    // renders, the continuation walks — screen order == queue order, quirks
    // included, is the consistency law.
    const deps = fakeDeps({
      tracks: { hidden: track('hidden', 'A'), t1: track('t1', 'A') },
      albums: { A: albumOf([raw('hidden', {}), raw('t1', { track: 1 })]) },
    });
    // Server order [hidden, t1] is preserved → hidden's successor is t1, and
    // t1 is the tail (null = the disclosed stop), NOT hidden-first guessing.
    await expect(resolveNextTrackId('hidden', deps)).resolves.toBe('t1');
    await expect(resolveNextTrackId('t1', deps)).resolves.toBeNull();
  });

  it('wire throws propagate — the caller owns the degrade-to-stop', async () => {
    const deps: NextTrackWireDeps = {
      getTrack: async () => {
        throw new Error('500 from the wire');
      },
      getAlbum: async () => {
        throw new Error('unreachable');
      },
    };
    await expect(resolveNextTrackId('t1', deps)).rejects.toThrow('500 from the wire');
  });

  it('the default deps ARE the live musicManager (no-arg call reads the rail)', async () => {
    const mocked = musicManager as jest.Mocked<typeof musicManager>;
    mocked.getTrack.mockResolvedValue(track('t1', 'A'));
    mocked.getAlbum.mockResolvedValue(
      albumOf([raw('t1', { track: 1 }), raw('t2', { track: 2 })]),
    );
    await expect(resolveNextTrackId('t1')).resolves.toBe('t2');
    expect(mocked.getTrack).toHaveBeenCalledWith('t1');
    expect(mocked.getAlbum).toHaveBeenCalledWith('A');
  });
});
