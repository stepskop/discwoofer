import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { NoStreamError, Sources, UnsupportedUrlError, searchQuery, type Backends } from '../src/sources/Sources.js';
import type { AudioSource, Platform, Track } from '../src/types.js';

const track = (platform: Platform, title = 'Song', author = 'Artist'): Track => ({
  title,
  author,
  platform,
  url: `https://${platform}.test/${encodeURIComponent(title)}`,
});

/** Backends where searches return one track per platform and `broken` URLs fail to stream. */
function fakeBackends(opts: { empty?: AudioSource[]; broken?: Platform[] } = {}) {
  const search = (platform: AudioSource) =>
    vi.fn(async (query: string) => (opts.empty?.includes(platform) ? [] : [track(platform, query)]));
  const backends = {
    youtube: { search: search('youtube'), resolve: vi.fn(async (url: URL) => ({ tracks: [track('youtube', url.href)] })) },
    soundcloud: { search: search('soundcloud'), resolve: vi.fn(async (url: URL) => ({ tracks: [track('soundcloud', url.href)] })) },
    spotify: { resolve: vi.fn(async (url: URL) => ({ tracks: [track('spotify', url.href)] })) },
    stream: vi.fn(async (url: string) => {
      if (opts.broken?.some((p) => url.includes(`${p}.test`))) throw new Error('blocked');
      return Readable.from([url]);
    }),
  } satisfies Backends;
  return backends;
}

const streamedUrl = (b: ReturnType<typeof fakeBackends>) => b.stream.mock.calls.at(-1)?.[0];

describe('Sources.resolve', () => {
  it('routes links to their platform', async () => {
    const b = fakeBackends();
    const sources = new Sources(['youtube'], b);
    await sources.resolve('https://youtu.be/dQw4w9WgXcQ');
    await sources.resolve('https://soundcloud.com/a/b');
    await sources.resolve('https://open.spotify.com/track/abc');
    expect(b.youtube.resolve).toHaveBeenCalledTimes(1);
    expect(b.soundcloud.resolve).toHaveBeenCalledTimes(1);
    expect(b.spotify.resolve).toHaveBeenCalledTimes(1);
  });

  it('rejects links from other sites', async () => {
    await expect(new Sources(['youtube'], fakeBackends()).resolve('https://example.com/a.mp3')).rejects.toBeInstanceOf(
      UnsupportedUrlError,
    );
  });

  it('searches text on the sources in order', async () => {
    const b = fakeBackends({ empty: ['soundcloud'] });
    const { tracks } = await new Sources(['soundcloud', 'youtube'], b).resolve('some song');
    expect(b.soundcloud.search).toHaveBeenCalled();
    expect(tracks[0]?.platform).toBe('youtube');
  });

  it('keeps going when a source search throws', async () => {
    const b = fakeBackends();
    b.youtube.search.mockRejectedValueOnce(new Error('down'));
    const onError = vi.fn();
    const results = await new Sources(['youtube', 'soundcloud'], b, onError).search('q', 1);
    expect(results[0]?.platform).toBe('soundcloud');
    expect(onError).toHaveBeenCalled();
  });
});

describe('Sources.stream', () => {
  it('plays YouTube and SoundCloud tracks directly', async () => {
    const b = fakeBackends();
    await new Sources(['youtube'], b).stream(track('soundcloud'));
    expect(streamedUrl(b)).toContain('soundcloud.test');
    expect(b.youtube.search).not.toHaveBeenCalled();
  });

  it('falls back to the next source when the direct stream fails', async () => {
    const b = fakeBackends({ broken: ['youtube'] });
    await new Sources(['youtube', 'soundcloud'], b, () => {}).stream(track('youtube', 'Song (Official Video)'));
    expect(b.soundcloud.search).toHaveBeenCalledWith('Artist - Song', 3);
    expect(streamedUrl(b)).toContain('soundcloud.test');
  });

  it('plays Spotify tracks from the first source that works, and remembers the match', async () => {
    const b = fakeBackends({ broken: ['youtube'] });
    const sources = new Sources(['youtube', 'soundcloud'], b, () => {});
    const spotifyTrack = track('spotify');

    await sources.stream(spotifyTrack);
    expect(b.youtube.search).toHaveBeenCalledTimes(1);
    expect(streamedUrl(b)).toContain('soundcloud.test');

    await sources.stream(spotifyTrack);
    expect(b.soundcloud.search).toHaveBeenCalledTimes(1);
  });

  it('throws NoStreamError when every source fails', async () => {
    const b = fakeBackends({ broken: ['youtube', 'soundcloud'] });
    await expect(new Sources(['youtube', 'soundcloud'], b, () => {}).stream(track('spotify'))).rejects.toBeInstanceOf(
      NoStreamError,
    );
  });
});

describe('searchQuery', () => {
  it.each([
    [{ title: 'Never Gonna Give You Up', author: 'Rick Astley, Someone' }, 'Rick Astley - Never Gonna Give You Up'],
    [{ title: 'Rick Astley - Never Gonna Give You Up (Official Video) [4K]', author: 'Rick Astley' }, 'Rick Astley - Never Gonna Give You Up'],
    [{ title: 'Song', author: 'Artist - Topic' }, 'Artist - Song'],
    [{ title: 'Song (Live)', author: undefined }, 'Song (Live)'],
  ])('%o -> %s', (t, expected) => expect(searchQuery({ ...t, url: '', platform: 'youtube' })).toBe(expected));
});
