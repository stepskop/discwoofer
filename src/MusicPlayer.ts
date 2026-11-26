import { EventEmitter } from 'node:events';
import {
  Collection,
  Events,
  GatewayIntentBits,
  type Client,
  type Interaction,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
  type SendableChannels,
  type VoiceBasedChannel,
  type VoiceState,
} from 'discord.js';
import { CommandSet } from './commands/definitions.js';
import { InteractionRouter } from './commands/router.js';
import { resolveOptions, type MusicPlayerOptions, type ResolvedOptions } from './options.js';
import { GuildPlayer } from './player/GuildPlayer.js';
import { Sources } from './sources/Sources.js';
import { findMissingTools, missingToolsMessage } from './systemTools.js';
import type { PlaylistInfo, Requester, Track } from './types.js';
import { UiController } from './ui/UiController.js';

export interface MusicPlayerEvents {
  trackStart: [player: GuildPlayer, track: Track];
  trackEnd: [player: GuildPlayer, track: Track];
  trackAdd: [player: GuildPlayer, tracks: Track[], playlist: PlaylistInfo | undefined];
  queueEnd: [player: GuildPlayer];
  disconnect: [player: GuildPlayer];
  /** Source failures, playback errors and unexpected interaction errors. */
  error: [error: unknown, player: GuildPlayer | undefined, track: Track | undefined];
}

export interface PlayOptions {
  /** Channel for announcements and the widgets panel. */
  textChannel?: SendableChannels | null;
  requestedBy?: Requester;
  /** Insert at the front of the queue. */
  next?: boolean;
}

/**
 * Adds a music player to a discord.js client.
 *
 * ```ts
 * const music = new MusicPlayer(client, { sources: ['youtube', 'soundcloud'] });
 * client.once('ready', () => music.registerCommands());
 * ```
 */
export class MusicPlayer extends EventEmitter<MusicPlayerEvents> {
  readonly options: ResolvedOptions;
  readonly players = new Collection<string, GuildPlayer>();
  /** @internal */
  readonly sources: Sources;
  /** @internal */
  readonly commands: CommandSet;
  /** @internal */
  readonly ui: UiController;
  private readonly router: InteractionRouter;
  private readonly clientListeners: [string, (...args: never[]) => unknown][] = [];
  private systemToolsChecked = false;

  constructor(
    readonly client: Client,
    options: MusicPlayerOptions = {},
  ) {
    super();
    this.options = resolveOptions(options);
    this.sources = Sources.create(this.options, (error) => this.reportError(error));
    this.commands = new CommandSet(this.options.commands);
    this.ui = new UiController(this);
    this.router = new InteractionRouter(this);

    warnAboutIntents(client);
    this.listen(Events.VoiceStateUpdate, (_old: VoiceState, state: VoiceState) => this.onVoiceState(state));
    if (this.options.listen) {
      this.listen(Events.InteractionCreate, (i: Interaction) => void this.handleInteraction(i));
    }
    this.registerOnReady();
  }

  /** Command JSON, for merging into your own command registration. */
  get commandData(): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
    return this.commands.toJSON();
  }

  /**
   * Create or update the music commands, leaving your other commands alone.
   * Pass server ids for instant per-server registration, or nothing for global commands.
   */
  async registerCommands(guildIds?: readonly string[]): Promise<void> {
    const app = this.client.application;
    if (!app) throw new Error('The client is not ready yet; call registerCommands() after the "ready" event');
    for (const guildId of guildIds ?? [undefined]) {
      for (const command of this.commandData) await app.commands.create(command, guildId);
    }
  }

  /**
   * Handle an interaction if it belongs to the music player.
   * Resolves to `true` when it did, `false` when your bot should handle it.
   */
  handleInteraction(interaction: Interaction): Promise<boolean> {
    return this.router.handle(interaction);
  }

  get(guildId: string): GuildPlayer | undefined {
    return this.players.get(guildId);
  }

  /** Get or create the server's player and connect it to `channel`. */
  async join(channel: VoiceBasedChannel, textChannel?: SendableChannels | null): Promise<GuildPlayer> {
    this.checkSystemTools();
    let player = this.players.get(channel.guild.id);
    if (!player) {
      player = new GuildPlayer(this, channel.guild);
      this.players.set(channel.guild.id, player);
    }
    if (textChannel) player.textChannel = textChannel;
    await player.connect(channel);
    player.setChannelEmpty(!hasListeners(channel));
    return player;
  }

  /** Play a link or search query in `channel` from code. Returns the queued tracks. */
  async play(channel: VoiceBasedChannel, query: string, options: PlayOptions = {}) {
    const result = await this.sources.resolve(query);
    if (result.tracks.length === 0) throw new Error(`Nothing found for "${query}"`);

    const player = await this.join(channel, options.textChannel);
    const tracks = result.tracks
      .slice(0, this.options.maxPlaylistSize)
      .map((t) => (options.requestedBy ? { ...t, requestedBy: options.requestedBy } : t));
    const added = player.add(tracks, options.next);
    this.emit('trackAdd', player, added, result.playlist);
    return { player, tracks: added, playlist: result.playlist };
  }

  /** Leave all voice channels and detach from the client. */
  destroy(): void {
    for (const player of [...this.players.values()]) player.destroy();
    for (const [event, fn] of this.clientListeners) this.client.off(event, fn as (...args: unknown[]) => void);
    this.clientListeners.length = 0;
  }

  /** @internal Emit `error` if anyone listens, otherwise log it. */
  reportError(error: unknown, player?: GuildPlayer, track?: Track): void {
    if (this.listenerCount('error') > 0) this.emit('error', error, player, track);
    else console.error('[discwoofer]', error);
  }

  /** @internal Voice connection group, so several bots can share one process. */
  get voiceGroup(): string {
    return this.client.user?.id ?? 'default';
  }

  /** Warn once, on first use, when FFmpeg or yt-dlp is missing. */
  private checkSystemTools() {
    if (this.systemToolsChecked) return;
    this.systemToolsChecked = true;
    void findMissingTools(this.options.ytdlp.path).then((missing) => {
      if (missing.length) console.warn(missingToolsMessage(missing));
    });
  }

  private listen(event: string, fn: (...args: never[]) => unknown) {
    this.client.on(event, fn as (...args: unknown[]) => void);
    this.clientListeners.push([event, fn]);
  }

  private registerOnReady() {
    const { register } = this.options.commands;
    if (!register) return;
    const run = () =>
      this.registerCommands(register === 'global' ? undefined : register.guildIds).catch((e) => this.reportError(e));
    if (this.client.isReady()) void run();
    else this.client.once(Events.ClientReady, () => void run());
  }

  private onVoiceState(state: VoiceState) {
    const player = this.players.get(state.guild.id);
    if (!player?.voiceChannelId) return;
    const channel = state.guild.channels.cache.get(player.voiceChannelId);
    if (channel?.isVoiceBased()) player.setChannelEmpty(!hasListeners(channel));
  }
}

function hasListeners(channel: VoiceBasedChannel): boolean {
  return channel.members.some((m) => !m.user.bot);
}

function warnAboutIntents(client: Client) {
  const required = [
    [GatewayIntentBits.Guilds, 'Guilds'],
    [GatewayIntentBits.GuildVoiceStates, 'GuildVoiceStates'],
  ] as const;
  for (const [flag, name] of required) {
    if (!client.options.intents.has(flag)) {
      console.warn(`[discwoofer] The client is missing the ${name} intent; the music player won't work properly.`);
    }
  }
}
