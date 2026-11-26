import {
  AudioPlayerStatus,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
  type AudioPlayer,
  type AudioResource,
  type VoiceConnection,
} from '@discordjs/voice';
import type { Readable } from 'node:stream';
import type { Guild, SendableChannels, VoiceBasedChannel } from 'discord.js';
import type { MusicPlayer } from '../MusicPlayer.js';
import { explainFfmpegError } from '../systemTools.js';
import type { LoopMode, Track } from '../types.js';
import { TrackQueue } from './TrackQueue.js';

/** Music state and playback for one guild. Create through `MusicPlayer`, not directly. */
export class GuildPlayer {
  readonly queue: TrackQueue;
  readonly audio: AudioPlayer;
  connection: VoiceConnection | null = null;
  /** Where announcements and widgets go. Updated to the channel of the latest /play. */
  textChannel: SendableChannels | null = null;
  volume: number;
  /** Playing resource. `null` while idle or while the next track is loading. */
  private resource: AudioResource<Track> | null = null;
  private failedResource: AudioResource<Track> | null = null;
  /** Incremented on every load; a stale load discards its stream. */
  private loadId = 0;
  private loading = false;
  private emptyTimer: NodeJS.Timeout | undefined;
  private finishTimer: NodeJS.Timeout | undefined;
  private destroyed = false;

  constructor(
    readonly manager: MusicPlayer,
    readonly guild: Guild,
  ) {
    this.queue = new TrackQueue(manager.options.maxQueueSize);
    this.volume = manager.options.defaultVolume;
    this.audio = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });

    this.audio.on(AudioPlayerStatus.Idle, (oldState) => {
      if (oldState.status === AudioPlayerStatus.Idle) return;
      // Only a natural end of the track we started advances the queue; skips/stops clear `resource` first.
      if (oldState.resource !== this.resource) return;
      const failed = oldState.resource === this.failedResource;
      const prev = this.queue.current;
      this.resource = null;
      if (prev) this.manager.emit('trackEnd', this, prev);
      this.queue.advance(failed);
      void this.startCurrent();
    });
    this.audio.on('error', (error) => {
      this.failedResource = error.resource as AudioResource<Track>;
      this.manager.reportError(error, this, error.resource.metadata as Track);
    });
  }

  get guildId(): string {
    return this.guild.id;
  }

  get current(): Track | null {
    return this.queue.current;
  }

  get voiceChannelId(): string | null {
    return this.connection?.joinConfig.channelId ?? null;
  }

  get isPlaying(): boolean {
    return this.queue.current !== null && this.audio.state.status !== AudioPlayerStatus.Idle;
  }

  get isPaused(): boolean {
    const s = this.audio.state.status;
    return s === AudioPlayerStatus.Paused || s === AudioPlayerStatus.AutoPaused;
  }

  get isLoading(): boolean {
    return this.loading;
  }

  /** Playback position of the current track in seconds. */
  get position(): number {
    return this.resource ? Math.floor(this.resource.playbackDuration / 1000) : 0;
  }

  get loop(): LoopMode {
    return this.queue.loop;
  }

  /** Join (or move to) a voice channel. */
  async connect(channel: VoiceBasedChannel): Promise<void> {
    if (this.connection && this.voiceChannelId === channel.id &&
        this.connection.state.status !== VoiceConnectionStatus.Destroyed) return;
    const connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: channel.guild.id,
      adapterCreator: channel.guild.voiceAdapterCreator,
      group: this.manager.voiceGroup,
      selfDeaf: true,
    });
    if (connection !== this.connection) {
      this.connection = connection;
      connection.subscribe(this.audio);
      connection.on(VoiceConnectionStatus.Disconnected, async () => {
        try {
          // Moved to another channel or a transient drop: Discord reconnects by itself.
          await Promise.race([
            entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
            entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
          ]);
        } catch {
          this.destroy();
        }
      });
      connection.on(VoiceConnectionStatus.Destroyed, () => this.destroy());
      connection.on('error', (error) => this.manager.reportError(error, this));
    }
    try {
      await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
    } catch (error) {
      this.destroy();
      throw new Error(`Could not connect to voice channel ${channel.name}`, { cause: error });
    }
  }

  /**
   * Queue tracks. Starts playback when nothing is playing.
   * Returns the tracks actually added (can be fewer when the queue is full).
   */
  add(tracks: readonly Track[], next = false): Track[] {
    const added = this.queue.add(tracks, next);
    clearTimeout(this.finishTimer);
    if (!this.queue.current && !this.loading) {
      this.queue.advance(true);
      void this.startCurrent();
    } else {
      this.manager.ui.refresh(this);
    }
    return added;
  }

  /** Skip the current track, or jump to the 1-based queue `position`. */
  skip(position?: number): Track | null {
    const skipped = this.queue.current;
    if (!skipped) return null;
    if (position && position > 1) this.queue.skipTo(position);
    this.resource = null;
    this.manager.emit('trackEnd', this, skipped);
    if (this.queue.advance(true)) {
      void this.startCurrent();
    } else {
      this.audio.stop(true);
      this.onQueueEnd();
    }
    return skipped;
  }

  /** Stop playback and clear the queue. Stays connected until `leaveOnFinish` passes. */
  stop(): void {
    this.loadId++;
    this.loading = false;
    this.queue.reset();
    this.resource = null;
    this.audio.stop(true);
    this.onQueueEnd();
  }

  pause(): boolean {
    const ok = this.audio.pause();
    if (ok) this.manager.ui.refresh(this);
    return ok;
  }

  resume(): boolean {
    const ok = this.audio.unpause();
    if (ok) this.manager.ui.refresh(this);
    return ok;
  }

  /** Set volume in percent, 0-200. */
  setVolume(volume: number): number {
    this.volume = Math.max(0, Math.min(200, Math.round(volume)));
    this.resource?.volume?.setVolumeLogarithmic(this.volume / 100);
    this.manager.ui.refresh(this);
    return this.volume;
  }

  setLoop(mode: LoopMode): void {
    this.queue.loop = mode;
    this.manager.ui.refresh(this);
  }

  shuffle(): void {
    this.queue.shuffle();
    this.manager.ui.refresh(this);
  }

  remove(position: number): Track | null {
    const removed = this.queue.remove(position);
    if (removed) this.manager.ui.refresh(this);
    return removed;
  }

  clear(): void {
    this.queue.clear();
    this.manager.ui.refresh(this);
  }

  /** Disconnect and forget this guild's state. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.loadId++;
    clearTimeout(this.emptyTimer);
    clearTimeout(this.finishTimer);
    this.queue.reset();
    this.resource = null;
    this.audio.stop(true);
    if (this.connection && this.connection.state.status !== VoiceConnectionStatus.Destroyed) {
      this.connection.destroy();
    }
    this.connection = null;
    this.manager.players.delete(this.guildId);
    this.manager.ui.disconnect(this);
    this.manager.emit('disconnect', this);
  }

  /** Called by MusicPlayer when listeners in the voice channel change. */
  setChannelEmpty(empty: boolean): void {
    clearTimeout(this.emptyTimer);
    const delay = this.manager.options.leaveOnEmpty;
    if (empty && delay !== false) this.emptyTimer = setTimeout(() => this.destroy(), delay * 1000);
  }

  /** Stream and play `queue.current`, skipping tracks that fail to load. */
  private async startCurrent(): Promise<void> {
    const id = ++this.loadId;
    const failed = new Set<string | undefined>();
    this.loading = true;
    try {
      while (!this.destroyed) {
        const track = this.queue.current;
        if (!track) return this.onQueueEnd();
        // Seeing a failed track again means everything left failed (e.g. loop=queue): give up.
        if (failed.has(track.uid)) {
          this.queue.reset();
          return this.onQueueEnd();
        }
        try {
          const stream = await this.manager.sources.stream(track);
          if (id !== this.loadId) {
            stream.destroy();
            return;
          }
          const resource = this.createResource(stream, track);
          resource.volume?.setVolumeLogarithmic(this.volume / 100);
          this.resource = resource;
          this.failedResource = null;
          this.audio.play(resource);
          this.manager.emit('trackStart', this, track);
          this.manager.ui.trackStart(this, track);
          return;
        } catch (error) {
          if (id !== this.loadId) return;
          this.manager.reportError(error, this, track);
          this.manager.ui.trackFailed(this, track, error);
          failed.add(track.uid);
          this.queue.advance(true);
        }
      }
    } finally {
      if (id === this.loadId) this.loading = false;
    }
  }

  /** Wrap the stream for playback; closes it (and its yt-dlp process) if that fails. */
  private createResource(stream: Readable, track: Track): AudioResource<Track> {
    try {
      return createAudioResource(stream, { inputType: StreamType.Arbitrary, inlineVolume: true, metadata: track });
    } catch (error) {
      stream.destroy();
      throw explainFfmpegError(error);
    }
  }

  private onQueueEnd(): void {
    this.resource = null;
    this.audio.stop(true);
    this.manager.emit('queueEnd', this);
    this.manager.ui.queueEnd(this);
    clearTimeout(this.finishTimer);
    const delay = this.manager.options.leaveOnFinish;
    if (delay !== false) this.finishTimer = setTimeout(() => this.destroy(), delay * 1000);
  }
}
