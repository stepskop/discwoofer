import type { Readable } from 'node:stream';
import type { ResolvedOptions } from '../options.js';
import type { AudioSource, ResolveResult, Track } from '../types.js';
import { SoundCloud } from './soundcloud.js';
import { Spotify } from './spotify.js';
import { detectPlatform, parseUrl } from './urls.js';
import { YouTube } from './youtube.js';
import { YtDlp } from './ytdlp.js';

export interface SearchBackend {
  search(query: string, limit: number): Promise<Track[]>;
  resolve(url: URL): Promise<ResolveResult | null>;
}

export interface Backends {
  youtube: SearchBackend;
  soundcloud: SearchBackend;
  spotify: Pick<SearchBackend, 'resolve'>;
  /** Stream audio for a YouTube or SoundCloud URL. */
  stream(url: string): Promise<Readable>;
}

export class UnsupportedUrlError extends Error {
  constructor(readonly url: string) {
    super(`Unsupported link: ${url}`);
    this.name = 'UnsupportedUrlError';
  }
}

export class NoStreamError extends Error {
  constructor(readonly track: Track) {
    super(`No source could play "${track.title}"`);
    this.name = 'NoStreamError';
  }
}

/** Turns user input into tracks and tracks into audio, honoring the `sources` fallback order. */
export class Sources {
  /** Stand-ins found on another platform, so a looping track isn't searched again. */
  private readonly substitutes = new WeakMap<Track, Track>();

  constructor(
    private readonly order: readonly AudioSource[],
    private readonly backends: Backends,
    private readonly onError: (error: unknown) => void = () => {},
  ) {}

  static create(options: ResolvedOptions, onError: (error: unknown) => void): Sources {
    const ytdlp = new YtDlp(options.ytdlp.path, options.ytdlp.args);
    const backends: Backends = {
      youtube: new YouTube(ytdlp, options.maxPlaylistSize),
      soundcloud: new SoundCloud(ytdlp, options.maxPlaylistSize),
      spotify: new Spotify(options.spotify, options.maxPlaylistSize, onError),
      stream: (url) => ytdlp.stream(url),
    };
    return new Sources(options.sources, backends, onError);
  }

  /** Links resolve on their own platform; anything else is searched and the top result used. */
  async resolve(input: string): Promise<ResolveResult> {
    const url = parseUrl(input);
    if (!url) return { tracks: (await this.search(input, 1)).slice(0, 1) };

    const platform = detectPlatform(url);
    if (!platform) throw new UnsupportedUrlError(url.href);
    return (await this.backends[platform].resolve(url)) ?? { tracks: [] };
  }

  /** Search each source in order and return the first non-empty results. */
  async search(query: string, limit: number): Promise<Track[]> {
    for (const source of this.order) {
      const results = await this.searchOn(source, query, limit);
      if (results.length > 0) return results;
    }
    return [];
  }

  /** Like `search`, but gives up after `timeoutMs` (Discord allows ~3s for autocomplete). */
  async autocomplete(query: string, limit: number, timeoutMs = 2500): Promise<Track[]> {
    if (!query.trim()) return [];
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<Track[]>((resolve) => (timer = setTimeout(resolve, timeoutMs, [])));
    try {
      return await Promise.race([this.search(query, limit), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Stream a track: YouTube and SoundCloud tracks play directly first. If that fails, or the
   * track is from Spotify, the song is searched on the other sources in order.
   */
  async stream(track: Track): Promise<Readable> {
    if (track.platform !== 'spotify') {
      const direct = await this.tryStream(track);
      if (direct) return direct;
    }

    const known = this.substitutes.get(track);
    const knownStream = known && (await this.tryStream(known));
    if (knownStream) return knownStream;

    const query = searchQuery(track);
    for (const source of this.order) {
      if (source === track.platform) continue;
      // Several candidates: top results can be unplayable (e.g. DRM-protected SoundCloud uploads).
      for (const match of await this.searchOn(source, query, FALLBACK_CANDIDATES)) {
        const stream = await this.tryStream(match);
        if (stream) {
          this.substitutes.set(track, match);
          return stream;
        }
      }
    }
    throw new NoStreamError(track);
  }

  private async searchOn(source: AudioSource, query: string, limit: number): Promise<Track[]> {
    try {
      return await this.backends[source].search(query, limit);
    } catch (error) {
      this.onError(new Error(`${source} search failed: ${errorMessage(error)}`, { cause: error }));
      return [];
    }
  }

  private async tryStream(track: Track): Promise<Readable | null> {
    try {
      return await this.backends.stream(track.url);
    } catch (error) {
      this.onError(new Error(`Streaming "${track.title}" from ${track.platform} failed: ${errorMessage(error)}`, { cause: error }));
      return null;
    }
  }
}

const FALLBACK_CANDIDATES = 3;

const NOISE =/\s*[([][^)\]]*\b(official|video|audio|lyrics?|visualizer|remaster(ed)?|hd|4k)\b[^)\]]*[)\]]/gi;

/** Search terms for finding the same song elsewhere: "Artist - Title" without "(Official Video)" etc. */
export function searchQuery(track: Track): string {
  const title = track.title.replace(NOISE, '').trim() || track.title;
  const artist = track.author?.split(', ')[0]?.replace(/\s*-\s*Topic$/, '');
  if (!artist || title.toLowerCase().includes(artist.toLowerCase())) return title;
  return `${artist} - ${title}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message.split('\n')[0]! : String(error);
}
