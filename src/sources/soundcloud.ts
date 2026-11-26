import type { ResolveResult, Track } from '../types.js';
import type { SearchBackend } from './Sources.js';
import type { YtDlp } from './ytdlp.js';

/** SoundCloud search and links through yt-dlp. */
export class SoundCloud implements SearchBackend {
  constructor(
    private readonly ytdlp: YtDlp,
    private readonly maxPlaylistSize: number,
  ) {}

  search(query: string, limit: number): Promise<Track[]> {
    return this.ytdlp.search('soundcloud', query, limit);
  }

  resolve(url: URL): Promise<ResolveResult | null> {
    return this.ytdlp.resolve(url, 'soundcloud', this.maxPlaylistSize);
  }
}
