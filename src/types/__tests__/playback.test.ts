/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/types/__tests__/playback.test.ts
//
// `playback.ts` re-exports `Rendition`, `RenditionId`, `QualitySelection` from
// `@phlix/contracts` and declares StreamInfo, SubtitleTrack, AudioTrack,
// SkipMarkers, etc. These are compile-time shape assertions.
import type {
  StreamInfo,
  SubtitleTrack,
  AudioTrack,
  SkipMarkers,
  Marker,
  Chapter,
  PlaybackInfo,
  Rendition,
  TranscodeJob,
  TranscodeStatus,
  TranscodeStatusValue,
  PlaybackSession,
} from '../playback';
import {
  KNOWN_TRANSCODE_STATUS_VALUES,
  isTranscodeStatusValue,
} from '../playback';

/**
 * `true` only when `A` and `B` are the SAME type, not merely assignable to one
 * another. Assignability is too weak for an absence pin: `false` is assignable
 * to `boolean`, so a widened result would slip through a subtype check.
 * (Mirrors the `Exact<A, B>` helper in `@phlix/contracts`' own S11 pin.)
 */
type Exact<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/**
 * `true` iff `K` is a member of `keyof T`. `keyof` includes OPTIONAL members,
 * so this is RED for `dash_url?: string` just as it is for `dash_url: string` —
 * which a value-level fixture or assignability check would NOT catch.
 */
type HasKey<T, K extends PropertyKey> = K extends keyof T ? true : false;

/**
 * Compile-time assertion: the type argument must resolve to exactly `true`.
 * Anything else is a typecheck error.
 *
 * ⚠ The executing gate is `npm run typecheck` (`tsc --noEmit`), run by
 * `.github/workflows/test.yml` before lint and jest. Jest uses the babel-based
 * `@react-native/jest-preset`, which STRIPS types without checking them — a
 * broken assertion here still shows GREEN under `npm test`.
 */
function assertExact<T extends true>(value: T): T {
  return value;
}

describe('playback types', () => {
  describe('StreamInfo', () => {
    it('matches the server shape for direct play', () => {
      const stream: StreamInfo = {
        url: 'https://server/stream.m3u8',
        protocol: 'hls',
        container: 'm3u8',
        size: 1073741824,
        bitrate: 5000000,
        duration_seconds: 7200,
      };
      expect(stream.protocol).toBe('hls');
      expect(stream.duration_seconds).toBe(7200);
    });

    it('allows optional stream_url for signed URLs', () => {
      const stream: StreamInfo = {
        url: 'https://server/stream.m3u8',
        stream_url: 'https://signed/stream.m3u8?exp=123&sig=abc',
        protocol: 'hls',
        container: 'm3u8',
        size: 1073741824,
        bitrate: 5000000,
        duration_seconds: 7200,
      };
      expect(stream.stream_url).toContain('sig=');
    });

    it('matches HTTP protocol shape', () => {
      const stream: StreamInfo = {
        url: 'https://server/stream.mp4',
        protocol: 'http',
        container: 'mp4',
        size: 2147483648,
        bitrate: 8000000,
        duration_seconds: 3600,
      };
      expect(stream.protocol).toBe('http');
    });
  });

  // S404: the local `SubtitleTrack`/`AudioTrack` mirror is RETIRED — these
  // names now re-export the `@phlix/contracts` playback.ts pair, which
  // declares the REAL `StreamTrackShaper` wire (re-verified through the
  // contracts v0.5.7 wire-truth rewrite at server a63dc0db; every subtitle
  // row carries `delivery: 'external'` — S507/AD-8).
  // The old fixtures pinned the `display_title` fiction the server never
  // emitted; they are rewritten honestly (not deleted), and the compile-time
  // `HasKey`/`assertExact` absences below are the anti-re-add gate — the
  // executing check is `npm run typecheck` (jest transpiles types away).
  describe('SubtitleTrack', () => {
    it('carries the full playback-info wire shape (StreamTrackShaper keys)', () => {
      const track: SubtitleTrack = {
        id: 'sub1',
        index: 0,
        stream_index: 1,
        language: 'eng',
        label: 'eng',
        codec: 'subrip',
        source: null,
        delivery: 'external',
        hearing_impaired: true,
        url: '/api/v1/media/m1/subtitles/0?exp=1800000000&sig=dGVzdC1zaWc',
      };
      expect(track.label).toBe('eng');
      expect(track.hearing_impaired).toBe(true);
      // Golden values from the contracts golden-vector capture (embedded row).
      const titled: SubtitleTrack = {
        id: 'sub2',
        index: 2,
        stream_index: 4,
        language: 'spa',
        label: 'Español (Forzada)',
        codec: 'mov_text',
        source: null,
        delivery: 'external',
        hearing_impaired: false,
        url: '/api/v1/media/m1/subtitles/2?exp=1800000000&sig=dGVzdC1zaWc',
      };
      expect(titled.label).toContain('Español');
    });

    it('admits a null url (server has no itemId to mint against)', () => {
      const track: SubtitleTrack = {
        id: 'sub3',
        index: 0,
        stream_index: 1,
        language: 'pt',
        label: 'pt',
        codec: 'ass',
        source: null,
        delivery: 'external',
        hearing_impaired: false,
        url: null,
      };
      expect(track.url).toBeNull();
    });

    it('external rows carry a source provenance string', () => {
      const track: SubtitleTrack = {
        id: 'ss-ext',
        index: 1,
        stream_index: 1,
        language: 'und',
        label: 'Subtitle 1',
        codec: 'webvtt',
        source: 'opensubtitles',
        delivery: 'external',
        hearing_impaired: true,
        url: '/api/v1/media/m1/subtitles/external/ss-ext?exp=1800000000&sig=dGVzdC1zaWc',
      };
      expect(track.source).toBe('opensubtitles');
    });

    it('declares the display string as label and NOT the retired display_title fiction', () => {
      expect(assertExact<Exact<HasKey<SubtitleTrack, 'label'>, true>>(true)).toBe(true);
      expect(assertExact<Exact<HasKey<SubtitleTrack, 'display_title'>, false>>(true)).toBe(true);
      expect(assertExact<Exact<HasKey<SubtitleTrack, 'title'>, false>>(true)).toBe(true);
      expect(assertExact<Exact<HasKey<SubtitleTrack, 'url'>, true>>(true)).toBe(true);
    });
  });

  describe('AudioTrack', () => {
    it('carries the full playback-info wire shape (StreamTrackShaper keys)', () => {
      const track: AudioTrack = {
        id: 'audio1',
        index: 0,
        stream_index: 1,
        codec: 'eac3',
        language: 'en',
        channels: 6,
        bitrate: 640000,
        title: null,
        default: false,
      };
      expect(track.channels).toBe(6);
      expect(track.default).toBe(false);
      const promoted: AudioTrack = {
        id: 'audio2',
        index: 1,
        stream_index: 2,
        codec: 'aac',
        language: 'en',
        channels: 2,
        bitrate: 128000,
        title: 'Commentary',
        default: true,
      };
      expect(promoted.title).toBe('Commentary');
      expect(promoted.default).toBe(true);
    });

    it('bitrate is REQUIRED-present and nullable (server always emits the key)', () => {
      const track: AudioTrack = {
        id: 'audio3',
        index: 0,
        stream_index: 0,
        codec: '',
        language: 'und',
        channels: 0,
        bitrate: null,
        title: null,
        default: true,
      };
      expect(track.bitrate).toBeNull();
    });

    it('has no url/label — the audio wire carries neither', () => {
      expect(assertExact<Exact<HasKey<AudioTrack, 'url'>, false>>(true)).toBe(true);
      expect(assertExact<Exact<HasKey<AudioTrack, 'label'>, false>>(true)).toBe(true);
      expect(assertExact<Exact<HasKey<AudioTrack, 'display_title'>, false>>(true)).toBe(true);
      expect(assertExact<Exact<HasKey<AudioTrack, 'bitrate'>, true>>(true)).toBe(true);
    });
  });

  describe('SkipMarkers', () => {
    it('matches the full skip markers shape', () => {
      const markers: SkipMarkers = {
        skip_intro_start: 0,
        skip_intro_end: 90000,
        skip_outro_start: 6930000,
        skip_outro_end: 7200000,
      };
      expect(markers.skip_intro_start).toBe(0);
      expect(markers.skip_outro_end).toBe(7200000);
    });

    it('allows null values when markers are not set', () => {
      const markers: SkipMarkers = {
        skip_intro_start: null,
        skip_intro_end: null,
        skip_outro_start: null,
        skip_outro_end: null,
      };
      expect(markers.skip_intro_start).toBeNull();
      expect(markers.skip_outro_end).toBeNull();
    });

    it('allows partial markers (intro only)', () => {
      const markers: SkipMarkers = {
        skip_intro_start: 0,
        skip_intro_end: 90000,
        skip_outro_start: null,
        skip_outro_end: null,
      };
      expect(markers.skip_intro_end).toBe(90000);
      expect(markers.skip_outro_start).toBeNull();
    });
  });

  describe('Marker', () => {
    it('matches the marker shape with start and end seconds', () => {
      const marker: Marker = {
        start_seconds: 0,
        end_seconds: 90,
      };
      expect(marker.start_seconds).toBe(0);
      expect(marker.end_seconds).toBe(90);
    });
  });

  describe('Chapter', () => {
    it('matches the chapter shape with title', () => {
      const chapter: Chapter = {
        start_seconds: 120,
        end_seconds: 300,
        title: 'Chapter 1: The Beginning',
      };
      expect(chapter.title).toBe('Chapter 1: The Beginning');
    });
  });

  describe('PlaybackInfo', () => {
    // S407: the server's getPlaybackInfo ALWAYS emits both track rails
    // (MediaItemController.php :340-341, StreamTrackShaper-shaped). They are
    // REQUIRED members here — fixtures below carry them on every case.
    it('matches the full playback info shape', () => {
      const info: PlaybackInfo = {
        item_id: 'm123',
        intro_marker: { start_seconds: 0, end_seconds: 90 },
        outro_marker: { start_seconds: 6930, end_seconds: 7200 },
        chapters: [
          { start_seconds: 120, end_seconds: 300, title: 'Chapter 1' },
          { start_seconds: 301, end_seconds: 600, title: 'Chapter 2' },
        ],
        // Golden values: contracts test/fixtures/stream-track-vectors.json @
        // da8c1e3 (provenance server a63dc0db; audio rows byte-held across the
        // v0.5.7 rewrite), audio case
        // `stored-default-on-second-nullables-passthrough`.
        audio_tracks: [
          {
            id: 'as-1',
            index: 0,
            stream_index: 1,
            codec: 'eac3',
            language: 'en',
            channels: 6,
            bitrate: 640000,
            title: null,
            default: false,
          },
          {
            id: 'as-2',
            index: 1,
            stream_index: 2,
            codec: 'aac',
            language: 'en',
            channels: 2,
            bitrate: 128000,
            title: 'Commentary',
            default: true,
          },
        ],
        // Golden values: same vectors file, subtitle case
        // `embedded-text-codecs-bitmap-skipped-but-counted` (the signer's
        // stripped `?exp&sig` re-appended in the documented mint form).
        subtitle_tracks: [
          {
            id: 'ss-1',
            index: 0,
            stream_index: 1,
            language: 'eng',
            label: 'eng',
            codec: 'subrip',
            source: null,
            delivery: 'external',
            hearing_impaired: true,
            url: '/api/v1/media/11111111-2222-3333-4444-555555555555/subtitles/0?exp=1800000000&sig=dGVzdC1zaWc',
          },
          {
            id: 'ss-2',
            index: 2,
            stream_index: 4,
            language: 'spa',
            label: 'Español (Forzada)',
            codec: 'mov_text',
            source: null,
            delivery: 'external',
            hearing_impaired: false,
            url: '/api/v1/media/11111111-2222-3333-4444-555555555555/subtitles/2?exp=1800000000&sig=dGVzdC1zaWc',
          },
        ],
      };
      expect(info.item_id).toBe('m123');
      expect(info.intro_marker?.start_seconds).toBe(0);
      expect(info.chapters).toHaveLength(2);
      expect(info.audio_tracks[1].title).toBe('Commentary');
      expect(info.subtitle_tracks[1].label).toBe('Español (Forzada)');
    });

    it('allows null markers when no intro/outro', () => {
      const info: PlaybackInfo = {
        item_id: 'm456',
        intro_marker: null,
        outro_marker: null,
        chapters: [],
        audio_tracks: [],
        subtitle_tracks: [],
      };
      expect(info.intro_marker).toBeNull();
      expect(info.outro_marker).toBeNull();
    });

    it('allows optional skip_button_spec', () => {
      const info: PlaybackInfo = {
        item_id: 'm789',
        intro_marker: null,
        outro_marker: null,
        chapters: [],
        skip_button_spec: { type: 'outro' },
        audio_tracks: [],
        subtitle_tracks: [],
      };
      expect(info.skip_button_spec).toBeDefined();
    });

    it('declares the track rails as REQUIRED wire-typed members (S407 both-direction pin)', () => {
      // Same gate style as the dash_url presence pin: the EXECUTING check is
      // `npm run typecheck` (jest transpiles types away).
      // Direction 1 — the keys exist at all (an absent key is a wire bug the
      // server cannot ship: MediaItemController.php :340-341).
      expect(assertExact<Exact<HasKey<PlaybackInfo, 'audio_tracks'>, true>>(true)).toBe(true);
      expect(assertExact<Exact<HasKey<PlaybackInfo, 'subtitle_tracks'>, true>>(true)).toBe(true);
      // Direction 2 — REQUIRED, not optional: `audio_tracks?: AudioTrack[]`
      // resolves to `AudioTrack[] | undefined`, breaking the Exact tie. This is
      // the anti-optional gate; the first fixture above is the anti-absence one.
      expect(assertExact<Exact<PlaybackInfo['audio_tracks'], AudioTrack[]>>(true)).toBe(true);
      expect(assertExact<Exact<PlaybackInfo['subtitle_tracks'], SubtitleTrack[]>>(true)).toBe(true);
      // Counterweight: the helper DOES report non-exactness for a genuinely
      // optional member (`stream_url?: string` reads as `string | undefined`),
      // so Direction 2 above cannot pass against an optionalised rail.
      expect(
        assertExact<Exact<Exact<StreamInfo['stream_url'], string>, false>>(true),
      ).toBe(true);
    });
  });

  describe('TranscodeJob', () => {
    it('matches the transcode job shape', () => {
      const job: TranscodeJob = {
        job_id: 'job-1',
        master_url: 'https://server/transcode/job-1/master.m3u8',
        hls_url: 'https://server/transcode/job-1/playlist.m3u8',
        dash_url: null,
        status: 'encoding',
        reused: false,
        subtitles: [],
      };
      expect(job.status).toBe('encoding');
      expect(job.reused).toBe(false);
    });

    it('allows variants for ABR ladder (type check)', () => {
      // variants is typed as Rendition[] | null | undefined from @phlix/contracts
      // This is a compile-time assertion that the field exists and accepts the right shape
      const job: TranscodeJob = {
        job_id: 'job-2',
        master_url: 'https://server/transcode/job-2/master.m3u8',
        hls_url: 'https://server/transcode/job-2/playlist.m3u8',
        dash_url: 'https://server/dash/job-2/manifest.mpd?sig=b',
        status: 'ready',
        reused: true,
        subtitles: [],
        variants: null,
      };
      expect(job.variants).toBeNull();
    });
  });

  describe('TranscodeStatus', () => {
    it('matches the transcode status shape', () => {
      const status: TranscodeStatus = {
        job_id: 'job-1',
        status: 'encoding',
        segments: 45,
        playlist_ready: false,
        progress: 45,
        master_url: 'https://server/transcode/job-1/master.m3u8',
        dash_url: null,
        subtitles: [],
      };
      expect(status.progress).toBe(45);
      expect(status.playlist_ready).toBe(false);
    });

    it('allows ready status with playlist', () => {
      const status: TranscodeStatus = {
        job_id: 'job-1',
        status: 'ready',
        segments: 100,
        playlist_ready: true,
        progress: 100,
        master_url: 'https://server/transcode/job-1/master.m3u8',
        dash_url: 'https://server/dash/job-1/manifest.mpd?sig=c',
        subtitles: [],
      };
      expect(status.status).toBe('ready');
      expect(status.playlist_ready).toBe(true);
    });

    it('declares dash_url on both transcode shapes, absent on Rendition (S325 / S11-tail presence pin) — S11TAILFIXX9Q7', () => {
      // phlix-server S59 restored what S11 removed: real DASH shipped, and the
      // `dash_url` key is back on every transcode payload — signed
      // `/dash/{job}/manifest.mpd` when the job published a manifest, null
      // otherwise (an mpegts job — the S60 rollback — and jobs created before
      // the flip). `@phlix/contracts` re-declared it REQUIRED (`string | null`,
      // key ALWAYS present) at v0.4.4 (S325 fold-in); this local mirror follows.
      //
      // `Exact<…, true>` rather than a bare assignability check, so re-declaring
      // the member as `dash_url?: string | null` is just as RED as removing it.
      // The fixtures above model both wire arms (null and populated).
      expect(assertExact<Exact<HasKey<TranscodeJob, 'dash_url'>, true>>(true)).toBe(true);
      expect(assertExact<Exact<HasKey<TranscodeStatus, 'dash_url'>, true>>(true)).toBe(true);
      // Null-admittance: a `dash_url: string` (or `string | undefined`)
      // declaration breaks this tie — the server ALWAYS sends the key and it is
      // nullable, both halves are pinned.
      expect(
        assertExact<Exact<null extends TranscodeJob['dash_url'] ? true : false, true>>(true),
      ).toBe(true);
      expect(
        assertExact<Exact<null extends TranscodeStatus['dash_url'] ? true : false, true>>(true),
      ).toBe(true);
      // Required, NOT optional: `keyof` includes optional members, so HasKey
      // alone cannot see `dash_url?:` — but an optional property's indexed
      // access widens to `string | null | undefined` and breaks this Exact tie
      // (same anti-optional gate as the S407 rails above).
      expect(assertExact<Exact<TranscodeJob['dash_url'], string | null>>(true)).toBe(true);
      expect(assertExact<Exact<TranscodeStatus['dash_url'], string | null>>(true)).toBe(true);

      // Counterweights: the helper must be capable of reporting `true`, else the
      // two presence assertions above would pass against literally any type —
      // and `Rendition` (re-exported verbatim from contracts) must stay
      // dash-free, so a blanket "add it everywhere" edit is also RED.
      expect(assertExact<Exact<HasKey<TranscodeJob, 'master_url'>, true>>(true)).toBe(true);
      expect(assertExact<Exact<HasKey<TranscodeStatus, 'master_url'>, true>>(true)).toBe(true);
      expect(assertExact<Exact<HasKey<Rendition, 'dash_url'>, false>>(true)).toBe(true);
    });
  });

  describe('TranscodeStatusValue (mobile-data-033)', () => {
    it('is a CLOSED literal union — no `| string` erasure', () => {
      // The historical `| string` arm collapsed the union to `string`, so a
      // renamed server vocabulary was type-visible as an ordinary value and
      // the ladder polled it silently. `string extends Union` is the direct
      // probe of that erasure; the unknown-status arms below are its
      // behavioral face.
      expect(
        assertExact<Exact<string extends TranscodeStatusValue ? true : false, false>>(true),
      ).toBe(true);
      // `status` on both transcode shapes stays the narrowed union (not
      // widened to `string`, not optionalised).
      expect(
        assertExact<Exact<TranscodeJob['status'], TranscodeStatusValue>>(true),
      ).toBe(true);
      expect(
        assertExact<Exact<TranscodeStatus['status'], TranscodeStatusValue>>(true),
      ).toBe(true);
    });

    it('admits the wire vocabulary and rejects unknown statuses at the type level', () => {
      // Known members (the server's readable DB vocabulary plus the client's
      // historical in-flight/ready aliases) assign; anything else is a tsc
      // error. These are compile-time arms: `tsc --noEmit` is the gate.
      const known: TranscodeStatusValue[] = [
        'encoding',
        'ready',
        'running',
        'completed',
        'failed',
        'cancelled',
      ];
      expect(known).toHaveLength(6);

      // An unknown status is NOT assignable to the union — the ternary form
      // keeps this a type-level check (a bare assignment would be the tsc
      // error we are pinning, which the file cannot contain).
      expect(
        assertExact<Exact<'in_progress' extends TranscodeStatusValue ? true : false, false>>(true),
      ).toBe(true);
      expect(
        assertExact<Exact<'not_found' extends TranscodeStatusValue ? true : false, false>>(true),
      ).toBe(true);
    });

    it('keeps unknown server input VISIBLE via status_raw, not via a widened union', () => {
      // The raw-field escape hatch (acceptance law): both shapes carry an
      // optional `status_raw: string` — the verbatim wire string the ladder
      // gate copies before narrowing. `Exact<…, string | undefined>` pins
      // both halves: the key exists, and it is the WIDE string (it must
      // survive garbage the union rejects), not a re-declared union member.
      expect(assertExact<Exact<HasKey<TranscodeJob, 'status_raw'>, true>>(true)).toBe(true);
      expect(assertExact<Exact<HasKey<TranscodeStatus, 'status_raw'>, true>>(true)).toBe(true);
      expect(
        assertExact<Exact<TranscodeJob['status_raw'], string | undefined>>(true),
      ).toBe(true);
      expect(
        assertExact<Exact<TranscodeStatus['status_raw'], string | undefined>>(true),
      ).toBe(true);
    });

    it('runtime guard agrees with the union: known passes, garbage fails', () => {
      // jest strips types, so the runtime face of the same law is pinned here.
      expect(isTranscodeStatusValue('running')).toBe(true);
      expect(isTranscodeStatusValue('completed')).toBe(true);
      expect(isTranscodeStatusValue('encoding')).toBe(true);
      expect(isTranscodeStatusValue('in_progress')).toBe(false);
      expect(isTranscodeStatusValue('')).toBe(false);
      expect(isTranscodeStatusValue(42)).toBe(false);
      expect(isTranscodeStatusValue(null)).toBe(false);
      // The exported list and the guard can never drift apart silently:
      // every listed member passes, and the list has no non-member.
      for (const value of KNOWN_TRANSCODE_STATUS_VALUES) {
        expect(isTranscodeStatusValue(value)).toBe(true);
      }
      expect(KNOWN_TRANSCODE_STATUS_VALUES).toEqual([
        'encoding',
        'ready',
        'running',
        'completed',
        'failed',
        'cancelled',
      ]);
    });
  });

  describe('PlaybackSession', () => {
    it('matches the playback session shape', () => {
      const session: PlaybackSession = {
        id: 'sess-1',
        user_id: 'u1',
        media_item_id: 'm123',
        server_id: 'srv-1',
        client_name: 'Phlix Mobile',
        device_id: 'device-abc',
      };
      expect(session.id).toBe('sess-1');
    });
  });
});
