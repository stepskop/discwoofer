import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  escapeMarkdown,
} from 'discord.js';
import type { GuildPlayer } from '../player/GuildPlayer.js';
import type { Track } from '../types.js';
import { LOOP_LABELS, PLATFORM_LABELS, formatDuration, progressBar, trackLabel, trackLine, trackTitle, truncate } from './format.js';

export const QUEUE_PAGE_SIZE = 10;

export type ControlAction = 'toggle' | 'skip' | 'stop' | 'shuffle' | 'loop' | 'voldown' | 'volup' | 'queue';

/** The latest thing someone did, e.g. "⏸️ Alice paused". */
export interface LastAction {
  text: string;
  at: Date;
}

/** Footer with the latest action; Discord shows the timestamp next to it. */
function withLastAction(embed: EmbedBuilder, action: LastAction | undefined): EmbedBuilder {
  return action ? embed.setFooter({ text: action.text }).setTimestamp(action.at) : embed;
}

export function queueFinishedEmbed(color: number, lastAction?: LastAction): EmbedBuilder {
  return withLastAction(new EmbedBuilder().setColor(color).setDescription('⏹️ Queue finished.'), lastAction);
}

export function nowPlayingEmbed(player: GuildPlayer, color: number, lastAction?: LastAction): EmbedBuilder {
  const track = player.current;
  const embed = withLastAction(new EmbedBuilder().setColor(color), lastAction);
  if (!track) return embed.setDescription('Nothing is playing.');

  const status = player.isLoading && !player.isPlaying ? '⏳ Loading' : player.isPaused ? '⏸️ Paused' : '🎶 Now playing';
  const pos = player.position;
  const timeline = track.isLive
    ? '🔴 LIVE'
    : `\`${formatDuration(pos)}\` ${progressBar(pos, track.duration)} \`${formatDuration(track.duration)}\``;

  embed
    .setAuthor({ name: status })
    .setDescription(`### ${trackTitle(track, 200)}\n${track.author ? `${escapeMarkdown(track.author)}\n` : ''}${timeline}`)
    .addFields(
      { name: 'Requested by', value: track.requestedBy ? `<@${track.requestedBy.id}>` : '—', inline: true },
      { name: 'Loop', value: LOOP_LABELS[player.loop], inline: true },
      { name: 'Volume', value: `${player.volume}%`, inline: true },
    );
  if (track.thumbnail) embed.setThumbnail(track.thumbnail);

  const next = player.queue.upcoming[0];
  if (next) {
    const more = player.queue.size > 1 ? `\n+${player.queue.size - 1} more · ${formatDuration(player.queue.totalDuration)} total` : '';
    embed.addFields({ name: 'Up next', value: `${trackLine(next, 60)}${more}` });
  }
  return embed;
}

export function controlRows(player: GuildPlayer, prefix: string): ActionRowBuilder<ButtonBuilder>[] {
  const id = (action: ControlAction) => `${prefix}:ctl:${action}`;
  const disabled = !player.current;
  const button = (action: ControlAction, emoji: string, style = ButtonStyle.Secondary, label?: string) => {
    const b = new ButtonBuilder().setCustomId(id(action)).setEmoji(emoji).setStyle(style).setDisabled(disabled);
    return label ? b.setLabel(label) : b;
  };
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button('toggle', player.isPaused ? '▶️' : '⏸️', ButtonStyle.Primary),
      button('skip', '⏭️'),
      button('stop', '⏹️', ButtonStyle.Danger),
      button('shuffle', '🔀'),
      button('loop', player.loop === 'track' ? '🔂' : '🔁', player.loop === 'off' ? ButtonStyle.Secondary : ButtonStyle.Success),
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button('voldown', '🔉'),
      button('volup', '🔊'),
      button('queue', '📜', ButtonStyle.Secondary, `Queue (${player.queue.size})`),
    ),
  ];
}

export function queueEmbed(player: GuildPlayer, page: number, color: number): { embed: EmbedBuilder; page: number; pages: number } {
  const { upcoming } = player.queue;
  const pages = Math.max(1, Math.ceil(upcoming.length / QUEUE_PAGE_SIZE));
  page = Math.min(Math.max(1, page), pages);
  const start = (page - 1) * QUEUE_PAGE_SIZE;
  const lines = upcoming
    .slice(start, start + QUEUE_PAGE_SIZE)
    .map((t, i) => `\`${start + i + 1}.\` ${trackLine(t, 60)}`);

  const current = player.current ? `**Now:** ${trackLine(player.current, 80)}\n\n` : '';
  const body = lines.length ? lines.join('\n') : '*The queue is empty.*';
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle('Queue')
    .setDescription(truncate(current + body, 4096))
    .setFooter({
      text: `Page ${page}/${pages} · ${upcoming.length} tracks · ${formatDuration(player.queue.totalDuration)} · Loop: ${LOOP_LABELS[player.loop]}`,
    });
  return { embed, page, pages };
}

export function queuePager(prefix: string, page: number, pages: number): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${prefix}:queue:${page - 1}`)
      .setEmoji('◀️')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page <= 1),
    new ButtonBuilder()
      .setCustomId(`${prefix}:queue:${page + 1}`)
      .setEmoji('▶️')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page >= pages),
  );
}

export function searchPicker(tracks: readonly Track[], prefix: string, key: string): ActionRowBuilder<StringSelectMenuBuilder> {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`${prefix}:pick:${key}`)
      .setPlaceholder('Choose a track')
      .addOptions(
        tracks.slice(0, 25).map((t, i) => ({
          label: trackLabel(t, 100),
          description: truncate(`${PLATFORM_LABELS[t.platform]}${t.author ? ` · ${t.author}` : ''}`, 100),
          value: String(i),
        })),
      ),
  );
}
