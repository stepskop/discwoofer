import type { Platform } from '../types.js';

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtube-nocookie.com',
]);

const VIDEO_ID = /^[\w-]{11}$/;

/** Parse user input as a link. Returns `null` for plain text. */
export function parseUrl(input: string): URL | null {
  const text = input.trim();
  if (/\s/.test(text) || !URL.canParse(text)) return null;
  const url = new URL(text);
  return ['http:', 'https:', 'spotify:'].includes(url.protocol) ? url : null;
}

export function detectPlatform(url: URL): Platform | null {
  if (url.protocol === 'spotify:' || url.hostname === 'open.spotify.com') return 'spotify';
  if (YOUTUBE_HOSTS.has(url.hostname)) return 'youtube';
  if (url.hostname === 'soundcloud.com' || url.hostname.endsWith('.soundcloud.com')) return 'soundcloud';
  return null;
}

export type YouTubeTarget = { type: 'video' | 'playlist'; id: string };

/** A `v` param wins over `list`, so links into mixes play the single video. */
export function parseYouTubeUrl(url: URL): YouTubeTarget | null {
  if (!YOUTUBE_HOSTS.has(url.hostname)) return null;
  const list = url.searchParams.get('list');

  if (url.hostname === 'youtu.be') {
    const id = url.pathname.slice(1).split('/')[0] ?? '';
    return VIDEO_ID.test(id) ? { type: 'video', id } : null;
  }
  if (url.pathname === '/playlist' && list) return { type: 'playlist', id: list };

  const v = url.searchParams.get('v');
  if (v && VIDEO_ID.test(v)) return { type: 'video', id: v };

  const path = /^\/(?:shorts|live|embed|v)\/([\w-]{11})/.exec(url.pathname);
  if (path) return { type: 'video', id: path[1]! };

  return list ? { type: 'playlist', id: list } : null;
}

export type SpotifyTarget = { type: 'track' | 'album' | 'playlist'; id: string };

/** `https://open.spotify.com/(intl-xx/)<type>/<id>` and `spotify:<type>:<id>`. */
export function parseSpotifyUrl(url: URL): SpotifyTarget | null {
  let parts: string[];
  if (url.protocol === 'spotify:') parts = url.pathname.split(':');
  else if (url.hostname === 'open.spotify.com') parts = url.pathname.split('/').filter(Boolean);
  else return null;

  if (parts[0]?.startsWith('intl-')) parts.shift();
  const [type, id] = parts;
  if ((type === 'track' || type === 'album' || type === 'playlist') && id && /^[A-Za-z0-9]+$/.test(id)) {
    return { type, id };
  }
  return null;
}
