import { spawn, type ChildProcess } from 'node:child_process';
import type { Readable } from 'node:stream';
import type { AudioSource, ResolveResult, Track } from '../types.js';

/** The part of yt-dlp's info JSON we use. */
export interface YtDlpEntry {
  _type?: string;
  id?: string;
  title?: string;
  url?: string;
  webpage_url?: string;
  ie_key?: string;
  extractor_key?: string;
  duration?: number | null;
  channel?: string;
  uploader?: string;
  artist?: string;
  thumbnail?: string;
  thumbnails?: { url: string; preference?: number; width?: number }[];
  live_status?: string | null;
  is_live?: boolean | null;
  entries?: YtDlpEntry[];
}

const SEARCH_PREFIX: Record<AudioSource, string> = { youtube: 'ytsearch', soundcloud: 'scsearch' };
const UNAVAILABLE = /^\[(private|deleted|unavailable) video\]$/i;

/** Runs the yt-dlp binary for metadata and audio. */
export class YtDlp {
  constructor(
    private readonly binary: string,
    private readonly extraArgs: string[] = [],
    private readonly timeoutMs = 30_000,
  ) {}

  async search(platform: AudioSource, query: string, limit: number): Promise<Track[]> {
    const data = await this.json(`${SEARCH_PREFIX[platform]}${limit}:${query}`);
    return toTracks(data.entries, platform);
  }

  async resolve(url: URL, platform: AudioSource, maxEntries: number): Promise<ResolveResult | null> {
    const data = await this.json(url.href, ['--playlist-end', String(maxEntries)]);
    if (data._type === 'playlist' || data.entries) {
      return {
        tracks: toTracks(data.entries, platform),
        playlist: {
          title: data.title ?? 'Playlist',
          url: data.webpage_url ?? url.href,
          thumbnail: data.thumbnail ?? bestThumbnail(data.thumbnails),
          author: data.channel ?? data.uploader,
        },
      };
    }
    const track = entryToTrack({ ...data, webpage_url: data.webpage_url ?? url.href }, platform);
    return track ? { tracks: [track] } : null;
  }

  /** Start streaming audio. Resolves once data flows, rejects if yt-dlp fails first. */
  async stream(url: string): Promise<Readable> {
    const proc = spawn(
      this.binary,
      ['-f', 'bestaudio/best', '-o', '-', '--no-playlist', '--quiet', '--no-warnings', ...this.extraArgs, '--', url],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    await this.firstData(proc);
    const stdout = proc.stdout!;
    stdout.once('close', () => proc.kill());
    return stdout;
  }

  private json(target: string, args: string[] = []): Promise<YtDlpEntry> {
    const proc = spawn(this.binary, ['-J', '--flat-playlist', '--no-warnings', ...args, ...this.extraArgs, '--', target], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stderr = collectErrors(proc);
    const chunks: Buffer[] = [];
    proc.stdout!.on('data', (c: Buffer) => chunks.push(c));

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        proc.kill();
        reject(new Error(`yt-dlp timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);
      proc.once('error', (e) => {
        clearTimeout(timer);
        reject(this.spawnError(e));
      });
      proc.once('close', (code) => {
        clearTimeout(timer);
        if (code !== 0) return reject(new Error(stderr() || `yt-dlp exited with code ${code}`));
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as YtDlpEntry);
        } catch (e) {
          reject(e);
        }
      });
    });
  }

  private firstData(proc: ChildProcess): Promise<void> {
    const stderr = collectErrors(proc);
    const stdout = proc.stdout as Readable;

    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer);
        stdout.off('readable', onReadable);
        proc.off('error', onError);
        proc.off('exit', onExit);
      };
      const fail = (error: Error) => {
        done();
        proc.kill();
        reject(error);
      };
      const onReadable = () => {
        // 'readable' also fires at EOF; only real data counts.
        if (stdout.readableLength === 0) return;
        done();
        resolve();
      };
      const onError = (e: NodeJS.ErrnoException) => fail(this.spawnError(e));
      const onExit = (code: number | null) => {
        // A very short file may be fully written before 'readable' fires.
        if (code === 0 && stdout.readableLength > 0) return onReadable();
        fail(new Error(stderr() || `yt-dlp exited with code ${code} before streaming`));
      };
      const timer = setTimeout(() => fail(new Error(`yt-dlp produced no audio within ${this.timeoutMs}ms`)), this.timeoutMs);

      stdout.on('readable', onReadable);
      proc.once('error', onError);
      proc.once('exit', onExit);
    });
  }

  private spawnError(error: NodeJS.ErrnoException): Error {
    if (error.code !== 'ENOENT') return error;
    return new Error(`yt-dlp not found ("${this.binary}"). Install it or set the \`ytdlp.path\` option / YTDLP_PATH.`);
  }
}

export function entryToTrack(e: YtDlpEntry, platform: AudioSource): Track | null {
  if (!e.title || UNAVAILABLE.test(e.title)) return null;

  let url = e.webpage_url ?? e.url;
  const isYouTube = (e.ie_key ?? e.extractor_key) === 'Youtube';
  if ((!url || !/^https?:/.test(url)) && isYouTube && e.id) url = `https://www.youtube.com/watch?v=${e.id}`;
  if (!url) return null;

  const isLive = e.live_status === 'is_live' || e.is_live === true;
  return {
    title: e.title,
    url,
    author: e.channel ?? e.uploader ?? e.artist,
    duration: !isLive && e.duration ? Math.round(e.duration) : undefined,
    thumbnail: e.thumbnail ?? bestThumbnail(e.thumbnails),
    isLive,
    platform,
  };
}

function toTracks(entries: YtDlpEntry[] | undefined, platform: AudioSource): Track[] {
  return (entries ?? []).map((e) => entryToTrack(e, platform)).filter((t) => t !== null);
}

function bestThumbnail(thumbs: YtDlpEntry['thumbnails']): string | undefined {
  if (!thumbs?.length) return undefined;
  const score = (t: NonNullable<YtDlpEntry['thumbnails']>[number]) => [t.preference ?? 0, t.width ?? 0] as const;
  return [...thumbs].sort((a, b) => score(a)[0] - score(b)[0] || score(a)[1] - score(b)[1]).at(-1)?.url;
}

/** Collect stderr and return the ERROR lines (or everything if there are none). */
function collectErrors(proc: ChildProcess): () => string {
  let stderr = '';
  proc.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
    if (stderr.length < 4096) stderr += chunk;
  });
  return () => stderr.trim().split('\n').filter((l) => l.startsWith('ERROR')).join('\n') || stderr.trim();
}
