import type { Message, MessageCreateOptions } from 'discord.js';
import type { GuildPlayer } from '../player/GuildPlayer.js';
import type { MusicPlayer } from '../MusicPlayer.js';
import type { Track } from '../types.js';
import { controlRows, nowPlayingEmbed, queueFinishedEmbed, type LastAction } from './views.js';
import { trackLine, trackTitle } from './format.js';

const REFRESH_DELAY = 750;

/** Sends announcements and keeps the widgets panel up to date. */
export class UiController {
  private readonly panels = new Map<string, Message>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly silenced = new Set<string>();
  private readonly lastActions = new Map<string, LastAction>();

  constructor(private readonly mp: MusicPlayer) {}

  private get widgets(): boolean {
    return this.mp.options.ui === 'widgets';
  }

  /**
   * Show who did what in the panel footer, e.g. "⏸️ Alice paused". Widgets mode only: in commands
   * mode the public command replies already show who ran them.
   */
  recordAction(player: GuildPlayer, text: string): void {
    if (!this.widgets) return;
    this.lastActions.set(player.guildId, { text, at: new Date() });
    this.refresh(player);
  }

  trackStart(player: GuildPlayer, track: Track): void {
    if (this.widgets) {
      void this.showPanel(player);
    } else if (this.silenced.delete(player.guildId)) {
      // The /play reply already said "Now playing".
    } else if (this.mp.options.announceTracks) {
      const by = track.requestedBy ? ` · requested by <@${track.requestedBy.id}>` : '';
      void this.send(player, { content: `🎶 Now playing ${trackLine(track)}${by}` });
    }
  }

  /** Skip the next "Now playing" message for this guild (commands mode). */
  suppressNextAnnouncement(player: GuildPlayer): void {
    this.silenced.add(player.guildId);
  }

  trackFailed(player: GuildPlayer, track: Track, error: unknown): void {
    this.silenced.delete(player.guildId);
    const reason = error instanceof Error ? `: ${error.message.split('\n')[0]!.slice(0, 200)}` : '';
    void this.send(player, { content: `⚠️ Could not play ${trackTitle(track)}${reason}` });
  }

  queueEnd(player: GuildPlayer): void {
    if (this.widgets) {
      this.cancelRefresh(player);
      const panel = this.panels.get(player.guildId);
      if (panel) {
        const embed = queueFinishedEmbed(this.mp.options.embedColor, this.lastActions.get(player.guildId));
        void panel.edit({ embeds: [embed], components: [] }).catch(() => this.panels.delete(player.guildId));
      }
    }
  }

  /** Schedule a (debounced) panel update after a state change. */
  refresh(player: GuildPlayer): void {
    if (!this.widgets || !this.panels.has(player.guildId) || this.timers.has(player.guildId)) return;
    this.timers.set(
      player.guildId,
      setTimeout(() => {
        this.timers.delete(player.guildId);
        void this.editPanel(player);
      }, REFRESH_DELAY),
    );
  }

  disconnect(player: GuildPlayer): void {
    this.cancelRefresh(player);
    this.silenced.delete(player.guildId);
    this.lastActions.delete(player.guildId);
    const panel = this.panels.get(player.guildId);
    this.panels.delete(player.guildId);
    void panel?.delete().catch(() => {});
  }

  /** Render the panel payload (also used to answer button presses with an in-place update). */
  panelPayload(player: GuildPlayer) {
    return {
      embeds: [nowPlayingEmbed(player, this.mp.options.embedColor, this.lastActions.get(player.guildId))],
      components: player.current ? controlRows(player, this.mp.options.customIdPrefix) : [],
    };
  }

  /** Post a fresh panel for a new track; reuse the old one if it is still the latest message. */
  private async showPanel(player: GuildPlayer): Promise<void> {
    this.cancelRefresh(player);
    const old = this.panels.get(player.guildId);
    const channel = player.textChannel;
    if (old && channel && 'lastMessageId' in channel && channel.lastMessageId === old.id) {
      return this.editPanel(player);
    }
    this.panels.delete(player.guildId);
    void old?.delete().catch(() => {});
    const msg = await this.send(player, this.panelPayload(player));
    if (msg) this.panels.set(player.guildId, msg);
  }

  private async editPanel(player: GuildPlayer): Promise<void> {
    const panel = this.panels.get(player.guildId);
    if (!panel) return;
    try {
      await panel.edit(this.panelPayload(player));
    } catch {
      this.panels.delete(player.guildId);
    }
  }

  private cancelRefresh(player: GuildPlayer) {
    clearTimeout(this.timers.get(player.guildId));
    this.timers.delete(player.guildId);
  }

  private async send(player: GuildPlayer, payload: MessageCreateOptions): Promise<Message | null> {
    if (!player.textChannel) return null;
    try {
      return await player.textChannel.send({ allowedMentions: { parse: [] }, ...payload });
    } catch (error) {
      this.mp.reportError(error, player);
      return null;
    }
  }
}
