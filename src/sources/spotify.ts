import type { PlaylistInfo, ResolveResult, Track } from '../types.js';
import { parseSpotifyUrl, type SpotifyTarget } from './urls.js';

export interface SpotifyCredentials {
  clientId: string;
  clientSecret: string;
}

/**
 * Spotify link metadata. Audio is never streamed from Spotify: the player searches the configured
 * sources for each track.
 *
 * Reads Spotify's public embed page, which needs no credentials but caps playlists and albums at
 * 100 tracks. With credentials, playlists and albums come from the Web API instead (no cap).
 */
export class Spotify {
  private readonly api: SpotifyApi | null;

  constructor(
    credentials: SpotifyCredentials | undefined,
    private readonly maxPlaylistSize: number,
    private readonly onError: (error: unknown) => void,
  ) {
    this.api = credentials ? new SpotifyApi(credentials) : null;
  }

  async resolve(url: URL): Promise<ResolveResult | null> {
    const target = parseSpotifyUrl(url);
    if (!target) return null;
    if (this.api && target.type !== 'track') {
      try {
        return await this.api.collection(target, this.maxPlaylistSize);
      } catch (error) {
        // Spotify blocks some playlists for API apps; the embed page still works for those.
        this.onError(error);
      }
    }
    return fromEmbed(target, this.maxPlaylistSize);
  }
}

interface EmbedImage {
  url: string;
  maxWidth?: number;
}

interface EmbedEntity {
  type: string;
  id: string;
  name?: string;
  title?: string;
  subtitle?: string;
  duration?: number;
  artists?: { name: string }[];
  trackList?: { uri: string; title: string; subtitle: string; duration: number; isPlayable?: boolean }[];
  coverArt?: { sources: EmbedImage[] };
  visualIdentity?: { image?: EmbedImage[] };
}

const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

async function fromEmbed(target: SpotifyTarget, limit: number): Promise<ResolveResult> {
  const res = await fetch(`https://open.spotify.com/embed/${target.type}/${target.id}`, {
    headers: { 'User-Agent': BROWSER_UA },
  });
  if (!res.ok) throw new Error(`Spotify embed returned ${res.status} for ${target.type} ${target.id}`);

  const html = await res.text();
  const json = /<script id="__NEXT_DATA__" type="application\/json">([^<]+)<\/script>/.exec(html)?.[1];
  const entity = json && (JSON.parse(json).props?.pageProps?.state?.data?.entity as EmbedEntity | undefined);
  if (!entity) throw new Error('Could not read Spotify embed data (page format changed?)');

  const cover = largestImage(entity.visualIdentity?.image ?? entity.coverArt?.sources);
  const name = entity.name ?? entity.title ?? 'Unknown';

  if (target.type === 'track') {
    return {
      tracks: [
        {
          title: name,
          url: trackUrl(target.id),
          author: entity.artists?.map((a) => a.name).join(', '),
          duration: msToSeconds(entity.duration),
          thumbnail: cover,
          platform: 'spotify',
        },
      ],
    };
  }

  const tracks = (entity.trackList ?? [])
    .filter((t) => t.isPlayable !== false)
    .slice(0, limit)
    .map(
      (t): Track => ({
        title: t.title,
        url: trackUrl(t.uri.split(':').pop()!),
        author: t.subtitle,
        duration: msToSeconds(t.duration),
        // Album tracks share the cover; playlist entries don't include their artwork.
        thumbnail: target.type === 'album' ? cover : undefined,
        platform: 'spotify',
      }),
    );

  return {
    tracks,
    playlist: { title: name, url: `https://open.spotify.com/${target.type}/${target.id}`, thumbnail: cover, author: entity.subtitle },
  };
}

interface ApiTrack {
  id: string | null;
  name: string;
  type?: string;
  duration_ms: number;
  artists: { name: string }[];
  album?: { images: { url: string }[] };
  is_local?: boolean;
}

interface Paging<T> {
  items: T[];
  next: string | null;
}

class SpotifyApi {
  private token: { value: string; expires: number } | undefined;

  constructor(private readonly credentials: SpotifyCredentials) {}

  async collection(target: SpotifyTarget, limit: number): Promise<ResolveResult> {
    if (target.type === 'album') {
      const album = await this.get<{
        name: string;
        images: { url: string }[];
        artists: { name: string }[];
        tracks: Paging<ApiTrack>;
      }>(`/albums/${target.id}`);
      const cover = album.images[0]?.url;
      const items = await this.collect(album.tracks, limit);
      return {
        tracks: items.map((t) => apiTrackToTrack(t, cover)).filter((t) => t !== null),
        playlist: this.info(target, album.name, cover, album.artists.map((a) => a.name).join(', ')),
      };
    }

    const playlist = await this.get<{ name: string; images: { url: string }[] | null; owner?: { display_name?: string } }>(
      `/playlists/${target.id}?fields=name,images,owner(display_name)`,
    );
    // Newer API versions list entries under /items with an `item` field, older ones under /tracks with `track`.
    type Entry = { item?: ApiTrack | null; track?: ApiTrack | null };
    const first = await this.get<Paging<Entry>>(`/playlists/${target.id}/items?limit=100`).catch(() =>
      this.get<Paging<Entry>>(`/playlists/${target.id}/tracks?limit=100`),
    );
    const entries = await this.collect(first, limit);
    return {
      tracks: entries
        .map((e) => e.item ?? e.track)
        .filter((t) => t != null)
        .map((t) => apiTrackToTrack(t))
        .filter((t) => t !== null),
      playlist: this.info(target, playlist.name, playlist.images?.[0]?.url, playlist.owner?.display_name),
    };
  }

  private info(target: SpotifyTarget, title: string, thumbnail?: string, author?: string): PlaylistInfo {
    return { title, url: `https://open.spotify.com/${target.type}/${target.id}`, thumbnail, author };
  }

  private async collect<T>(first: Paging<T>, limit: number): Promise<T[]> {
    const items = [...first.items];
    let next = first.next;
    while (next && items.length < limit) {
      const page = await this.get<Paging<T>>(next);
      items.push(...page.items);
      next = page.next;
    }
    return items.slice(0, limit);
  }

  private async get<T>(path: string): Promise<T> {
    const url = path.startsWith('http') ? path : `https://api.spotify.com/v1${path}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${await this.accessToken()}` } });
    if (!res.ok) throw new Error(`Spotify API returned ${res.status} for ${url}`);
    return (await res.json()) as T;
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expires > Date.now() + 60_000) return this.token.value;
    const { clientId, clientSecret } = this.credentials;
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      },
      body: 'grant_type=client_credentials',
    });
    if (!res.ok) throw new Error(`Spotify auth failed with ${res.status}`);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: body.access_token, expires: Date.now() + body.expires_in * 1000 };
    return this.token.value;
  }
}

function apiTrackToTrack(t: ApiTrack, cover?: string): Track | null {
  if (!t.id || t.is_local || (t.type && t.type !== 'track')) return null;
  return {
    title: t.name,
    url: trackUrl(t.id),
    author: t.artists.map((a) => a.name).join(', '),
    duration: msToSeconds(t.duration_ms),
    thumbnail: t.album?.images[0]?.url ?? cover,
    platform: 'spotify',
  };
}

const trackUrl = (id: string) => `https://open.spotify.com/track/${id}`;

const msToSeconds = (ms: number | undefined) => (ms ? Math.round(ms / 1000) : undefined);

function largestImage(images: EmbedImage[] | undefined): string | undefined {
  return images?.reduce<EmbedImage | undefined>((best, img) => ((img.maxWidth ?? 0) >= (best?.maxWidth ?? 0) ? img : best), undefined)?.url;
}
