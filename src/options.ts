import type { GuildBasedChannel, Interaction, VoiceBasedChannel } from 'discord.js';
import type { AudioSource, CommandKey } from './types.js';

/** Channel ids, or a predicate (sync or async). */
export type ChannelRule<C> = readonly string[] | ((channel: C) => boolean | Promise<boolean>);

export interface MusicPlayerOptions {
  /**
   * Where audio is played from, in fallback order. Default `['youtube', 'soundcloud']`.
   *
   * - Text searches try each source in order until one has results.
   * - YouTube and SoundCloud links play from their own platform first; if that fails,
   *   the same song is searched on the remaining sources in order.
   * - Spotify tracks are searched on the sources in order.
   */
  sources?: AudioSource[];

  /** `'commands'` (default) for plain slash commands, `'widgets'` for an interactive now-playing panel. */
  ui?: 'commands' | 'widgets';

  channels?: {
    /** Text channels where music commands can be used. */
    text?: ChannelRule<GuildBasedChannel>;
    /** Voice channels the bot may join. */
    voice?: ChannelRule<VoiceBasedChannel>;
  };

  commands?: {
    /** Register all commands as subcommands of one command, e.g. `'music'` gives `/music play`. */
    group?: string;
    /** Rename commands, e.g. `{ nowplaying: 'np' }`. */
    names?: Partial<Record<CommandKey, string>>;
    /** Commands to leave out. */
    disabled?: CommandKey[];
    /**
     * Register commands once the client is ready: `'global'`, or `{ guildIds }` for instant
     * per-server registration. Default `false`: call `registerCommands()` or use `commandData` yourself.
     */
    register?: false | 'global' | { guildIds: readonly string[] };
  };

  /**
   * Spotify app credentials. Optional: without them Spotify links still work, but playlists and
   * albums are limited to their first 100 tracks.
   */
  spotify?: { clientId: string; clientSecret: string };

  /** yt-dlp settings. yt-dlp must be installed. */
  ytdlp?: {
    /** Path to the binary. Default `$YTDLP_PATH` or `yt-dlp` on PATH. */
    path?: string;
    /** Extra arguments, e.g. `['--cookies', 'cookies.txt']`. */
    args?: string[];
  };

  /**
   * Attach an `interactionCreate` listener (default `true`). Set to `false` when your bot routes
   * interactions itself, and call `handleInteraction()`.
   */
  listen?: boolean;
  /** Extra check before every command or button. Return `false` or a message to deny. */
  canUse?: (interaction: Interaction) => boolean | string | Promise<boolean | string>;

  /** Initial volume in percent, 0-200. Default 80. */
  defaultVolume?: number;
  /** Default 500. */
  maxQueueSize?: number;
  /** Tracks taken from one playlist. Default 200. */
  maxPlaylistSize?: number;
  /** Results in the search picker and autocomplete. Default 5, max 25. */
  searchLimit?: number;
  /** Seconds to stay in an empty voice channel, or `false`. Default 60. */
  leaveOnEmpty?: number | false;
  /** Seconds to stay after the queue ends, or `false`. Default 300. */
  leaveOnFinish?: number | false;
  /** Post "Now playing" messages in commands mode. Default `true`. */
  announceTracks?: boolean;
  /** Embed accent color. */
  embedColor?: number;
  /** Prefix for button and menu ids, to avoid clashes with your own. Default `'dw'`. */
  customIdPrefix?: string;
}

export type ResolvedOptions = Required<
  Omit<MusicPlayerOptions, 'spotify' | 'canUse' | 'channels' | 'commands' | 'ytdlp'>
> &
  Pick<MusicPlayerOptions, 'spotify' | 'canUse'> & {
    channels: NonNullable<MusicPlayerOptions['channels']>;
    commands: NonNullable<MusicPlayerOptions['commands']>;
    ytdlp: { path: string; args: string[] };
  };

export function resolveOptions(options: MusicPlayerOptions): ResolvedOptions {
  const sources = options.sources ?? ['youtube', 'soundcloud'];
  if (sources.length === 0) throw new Error('`sources` needs at least one entry');
  for (const s of sources) {
    if (s !== 'youtube' && s !== 'soundcloud') throw new Error(`Unknown source "${String(s)}"`);
  }
  const customIdPrefix = options.customIdPrefix ?? 'dw';
  if (customIdPrefix.includes(':')) throw new Error('`customIdPrefix` must not contain ":"');

  return {
    sources: [...new Set(sources)],
    ui: options.ui ?? 'commands',
    channels: options.channels ?? {},
    commands: options.commands ?? {},
    spotify: options.spotify,
    ytdlp: {
      path: options.ytdlp?.path || process.env.YTDLP_PATH || 'yt-dlp',
      args: options.ytdlp?.args ?? [],
    },
    listen: options.listen ?? true,
    canUse: options.canUse,
    defaultVolume: clamp(options.defaultVolume ?? 80, 0, 200),
    maxQueueSize: options.maxQueueSize ?? 500,
    maxPlaylistSize: options.maxPlaylistSize ?? 200,
    searchLimit: clamp(options.searchLimit ?? 5, 1, 25),
    leaveOnEmpty: options.leaveOnEmpty ?? 60,
    leaveOnFinish: options.leaveOnFinish ?? 300,
    announceTracks: options.announceTracks ?? true,
    embedColor: options.embedColor ?? 0x5865f2,
    customIdPrefix,
  };
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}
