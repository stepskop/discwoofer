import { Innertube, YTNodes } from 'youtubei.js';
import type { ResolveResult, Track } from '../types.js';
import type { SearchBackend } from './Sources.js';
import { parseYouTubeUrl } from './urls.js';
import type { YtDlp } from './ytdlp.js';

const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/**
 * YouTube metadata via youtubei.js (fast, good for autocomplete).
 * Falls back to yt-dlp when YouTube changes break youtubei.js.
 */
export class YouTube implements SearchBackend {
  private client: Promise<Innertube> | undefined;

  constructor(
    private readonly ytdlp: YtDlp,
    private readonly maxPlaylistSize: number,
  ) {}

  async search(query: string, limit: number): Promise<Track[]> {
    try {
      const yt = await this.innertube();
      const res = await yt.search(query, { type: 'video' });
      return res.results
        .filterType(YTNodes.Video)
        .slice(0, limit)
        .map((v) => ({
          title: v.title.toString(),
          url: watchUrl(v.video_id),
          author: v.author?.name,
          duration: v.is_live ? undefined : v.duration.seconds || undefined,
          thumbnail: v.best_thumbnail?.url,
          isLive: v.is_live,
          platform: 'youtube',
        }));
    } catch {
      return this.ytdlp.search('youtube', query, limit);
    }
  }

  async resolve(url: URL): Promise<ResolveResult | null> {
    const target = parseYouTubeUrl(url);
    if (!target) return null;
    try {
      return target.type === 'video' ? await this.video(target.id) : await this.playlist(target.id);
    } catch {
      return this.ytdlp.resolve(url, 'youtube', this.maxPlaylistSize);
    }
  }

  private async video(id: string): Promise<ResolveResult> {
    const { basic_info: info } = await (await this.innertube()).getBasicInfo(id);
    return {
      tracks: [
        {
          title: info.title ?? 'Unknown title',
          url: watchUrl(id),
          author: info.author,
          duration: info.is_live ? undefined : info.duration || undefined,
          thumbnail: info.thumbnail?.[0]?.url,
          isLive: info.is_live ?? false,
          platform: 'youtube',
        },
      ],
    };
  }

  private async playlist(id: string): Promise<ResolveResult> {
    let page = await (await this.innertube()).getPlaylist(id);
    const { title, thumbnails } = page.info;
    const items = [...page.items];
    while (items.length < this.maxPlaylistSize && page.has_continuation) {
      page = await page.getContinuation();
      items.push(...page.items);
    }

    const tracks: Track[] = [];
    for (const item of items.slice(0, this.maxPlaylistSize)) {
      if (item.is(YTNodes.PlaylistVideo) && item.is_playable) {
        tracks.push({
          title: item.title.toString(),
          url: watchUrl(item.id),
          author: item.author?.name,
          duration: item.duration.seconds || undefined,
          thumbnail: item.thumbnails[0]?.url,
          isLive: item.is_live,
          platform: 'youtube',
        });
      } else if (item.is(YTNodes.LockupView) && item.content_type === 'VIDEO' && item.content_id) {
        const image = item.content_image && 'image' in item.content_image ? item.content_image.image : [];
        tracks.push({
          title: item.metadata?.title?.toString() ?? 'Unknown title',
          url: watchUrl(item.content_id),
          author: item.metadata?.metadata?.metadata_rows?.[0]?.metadata_parts?.[0]?.text?.toString(),
          duration: item.duration.seconds || undefined,
          thumbnail: image[0]?.url,
          platform: 'youtube',
        });
      }
    }

    return {
      tracks,
      playlist: {
        title: title ?? 'Playlist',
        url: `https://www.youtube.com/playlist?list=${id}`,
        thumbnail: thumbnails?.[0]?.url,
      },
    };
  }

  private innertube(): Promise<Innertube> {
    this.client ??= Innertube.create({ retrieve_player: false }).catch((error: unknown) => {
      this.client = undefined;
      throw error;
    });
    return this.client;
  }
}
