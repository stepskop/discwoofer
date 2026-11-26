import { describe, expect, it } from 'vitest';
import { checkChannelRule } from '../src/commands/guard.js';
import { detectPlatform, parseSpotifyUrl, parseUrl, parseYouTubeUrl } from '../src/sources/urls.js';
import { entryToTrack } from '../src/sources/ytdlp.js';
import { formatDuration, progressBar, trackLabel, trackTitle } from '../src/ui/format.js';

const u = (s: string) => new URL(s);

describe('parseUrl / detectPlatform', () => {
  it('treats text as a search', () => {
    expect(parseUrl('daft punk around the world')).toBeNull();
    expect(parseUrl('artist: song')).toBeNull();
  });

  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube'],
    ['https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube'],
    ['https://youtu.be/dQw4w9WgXcQ', 'youtube'],
    ['https://soundcloud.com/artist/song', 'soundcloud'],
    ['https://m.soundcloud.com/artist/song', 'soundcloud'],
    ['https://open.spotify.com/track/abc', 'spotify'],
    ['spotify:track:abc', 'spotify'],
    ['https://example.com/song.mp3', null],
  ])('%s -> %s', (input, platform) => expect(detectPlatform(parseUrl(input)!)).toBe(platform));
});

describe('parseYouTubeUrl', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', { type: 'video', id: 'dQw4w9WgXcQ' }],
    ['https://youtu.be/dQw4w9WgXcQ?t=10', { type: 'video', id: 'dQw4w9WgXcQ' }],
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ', { type: 'video', id: 'dQw4w9WgXcQ' }],
    ['https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVM', { type: 'video', id: 'dQw4w9WgXcQ' }],
    ['https://www.youtube.com/playlist?list=PL123', { type: 'playlist', id: 'PL123' }],
    ['https://example.com/watch?v=dQw4w9WgXcQ', null],
    ['https://www.youtube.com/channel/abc', null],
  ])('%s', (url, expected) => expect(parseYouTubeUrl(u(url))).toEqual(expected));
});

describe('parseSpotifyUrl', () => {
  it.each([
    ['https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=x', { type: 'track', id: '4uLU6hMCjMI75M1A2tKUQC' }],
    ['https://open.spotify.com/intl-de/album/abc123', { type: 'album', id: 'abc123' }],
    ['spotify:playlist:37i9dQZF1DXcBWIGoYBM5M', { type: 'playlist', id: '37i9dQZF1DXcBWIGoYBM5M' }],
    ['https://open.spotify.com/artist/abc', null],
  ])('%s', (url, expected) => expect(parseSpotifyUrl(u(url))).toEqual(expected));
});

describe('entryToTrack', () => {
  it('maps flat search entries', () => {
    expect(
      entryToTrack(
        { _type: 'url', id: 'dQw4w9WgXcQ', title: 'Song', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', duration: 213.6, channel: 'Rick' },
        'youtube',
      ),
    ).toEqual({
      title: 'Song',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      author: 'Rick',
      duration: 214,
      thumbnail: undefined,
      isLive: false,
      platform: 'youtube',
    });
  });

  it('prefers webpage_url over API urls and picks the best thumbnail', () => {
    const track = entryToTrack(
      {
        title: 'Song',
        url: 'https://api.soundcloud.com/tracks/1',
        webpage_url: 'https://soundcloud.com/a/song',
        thumbnails: [
          { url: 'small', width: 10 },
          { url: 'orig', preference: 10 },
          { url: 'big', width: 500 },
        ],
      },
      'soundcloud',
    );
    expect(track?.url).toBe('https://soundcloud.com/a/song');
    expect(track?.thumbnail).toBe('orig');
  });

  it('skips private videos', () => {
    expect(entryToTrack({ title: '[Private video]', url: 'https://youtube.com/watch?v=x' }, 'youtube')).toBeNull();
  });
});

describe('format', () => {
  it('formats durations', () => {
    expect(formatDuration(5)).toBe('0:05');
    expect(formatDuration(214)).toBe('3:34');
    expect(formatDuration(3723)).toBe('1:02:03');
    expect(formatDuration(undefined)).toBe('0:00');
    expect(formatDuration(10, true)).toBe('LIVE');
  });

  it('keeps labels within Discord limits', () => {
    const label = trackLabel({ title: 'x'.repeat(300), url: 'u', platform: 'youtube', duration: 60 }, 100);
    expect(label.length).toBeLessThanOrEqual(100);
    expect(label.endsWith('(1:00)')).toBe(true);
  });

  it('escapes titles and strips brackets inside links', () => {
    expect(trackTitle({ title: '[Official] *Song*', url: 'https://a.test' })).toBe('[Official \\*Song\\*](<https://a.test>)');
  });

  it('draws a progress bar', () => {
    expect(progressBar(0, 100, 5)).toBe('🔘▬▬▬▬');
    expect(progressBar(100, 100, 5)).toBe('▬▬▬▬🔘');
  });
});

describe('checkChannelRule', () => {
  const ch = { id: '1' };
  it('allows everything without a rule', async () => expect(await checkChannelRule(undefined, ch)).toBe(true));
  it('checks id lists', async () => {
    expect(await checkChannelRule(['1', '2'], ch)).toBe(true);
    expect(await checkChannelRule(['2'], ch)).toBe(false);
  });
  it('supports async predicates', async () => expect(await checkChannelRule(async (c) => c.id === '1', ch)).toBe(true));
});
