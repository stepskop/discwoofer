import type { ChatInputCommandInteraction } from 'discord.js';
import type { CommandKey, LoopMode } from '../types.js';
import { LOOP_LABELS, nextLoopMode, trackTitle } from '../ui/format.js';
import { nowPlayingEmbed, queueEmbed, queuePager } from '../ui/views.js';
import { checkAccess, requireConnected, requirePlaying, requireSameVoice } from './guard.js';
import { play } from './play.js';
import { Refusal, quoted, recordAction, reply } from './respond.js';
import type { Context } from './router.js';

type Interaction = ChatInputCommandInteraction<'cached'>;
type Handler = (ctx: Context, i: Interaction) => Promise<void>;

/** Commands anyone may use without joining the bot's voice channel. */
const READ_ONLY = new Set<CommandKey>(['queue', 'nowplaying']);

export async function runCommand(ctx: Context, key: CommandKey, i: Interaction): Promise<void> {
  await checkAccess(ctx.music, i);
  if (key === 'play') return play(ctx, i, requireSameVoice(ctx.music, i));
  if (!READ_ONLY.has(key)) requireSameVoice(ctx.music, i);
  return handlers[key](ctx, i);
}

const handlers: Record<Exclude<CommandKey, 'play'>, Handler> = {
  async skip({ music }, i) {
    const player = requirePlaying(music, i.guildId);
    const to = i.options.getInteger('to') ?? undefined;
    if (to && to > player.queue.size) throw new Refusal(`The queue only has ${player.queue.size} tracks.`);
    recordAction(music, i, player, '⏭️', `skipped ${quoted(player.current)}`);
    const skipped = player.skip(to);
    await reply(music, i, `⏭️ Skipped ${skipped ? trackTitle(skipped) : 'the track'}.`);
  },

  async stop({ music }, i) {
    const player = requirePlaying(music, i.guildId);
    recordAction(music, i, player, '⏹️', 'stopped the music');
    player.stop();
    await reply(music, i, '⏹️ Stopped and cleared the queue.');
  },

  async pause({ music }, i) {
    const player = requirePlaying(music, i.guildId);
    if (!player.pause()) return reply(music, i, 'Already paused.');
    recordAction(music, i, player, '⏸️', 'paused');
    await reply(music, i, '⏸️ Paused.');
  },

  async resume({ music }, i) {
    const player = requirePlaying(music, i.guildId);
    if (!player.resume()) return reply(music, i, 'Not paused.');
    recordAction(music, i, player, '▶️', 'resumed');
    await reply(music, i, '▶️ Resumed.');
  },

  async queue({ music }, i) {
    const player = music.get(i.guildId);
    if (!player?.current && !player?.queue.size) throw new Refusal('📭 The queue is empty.');
    const { embed, page, pages } = queueEmbed(player, i.options.getInteger('page') ?? 1, music.options.embedColor);
    const pager = music.options.ui === 'widgets' && pages > 1;
    await reply(music, i, { embeds: [embed], components: pager ? [queuePager(music.options.customIdPrefix, page, pages)] : [] });
  },

  async nowplaying({ music }, i) {
    const player = requirePlaying(music, i.guildId);
    await reply(music, i, { embeds: [nowPlayingEmbed(player, music.options.embedColor)] });
  },

  async volume({ music }, i) {
    const player = requireConnected(music, i.guildId);
    const level = i.options.getInteger('level');
    if (level === null) return reply(music, i, `🔊 Volume: **${player.volume}%**`);
    const volume = player.setVolume(level);
    recordAction(music, i, player, '🔊', `set the volume to ${volume}%`);
    await reply(music, i, `🔊 Volume set to **${volume}%**.`);
  },

  async loop({ music }, i) {
    const player = requirePlaying(music, i.guildId);
    const mode = (i.options.getString('mode') as LoopMode | null) ?? nextLoopMode(player.loop);
    player.setLoop(mode);
    recordAction(music, i, player, '🔁', `set loop to ${LOOP_LABELS[mode]}`);
    await reply(music, i, `🔁 Loop: **${LOOP_LABELS[mode]}**`);
  },

  async shuffle({ music }, i) {
    const player = requirePlaying(music, i.guildId);
    if (player.queue.size < 2) throw new Refusal('Not enough tracks in the queue to shuffle.');
    player.shuffle();
    recordAction(music, i, player, '🔀', 'shuffled the queue');
    await reply(music, i, `🔀 Shuffled ${player.queue.size} tracks.`);
  },

  async remove({ music }, i) {
    const player = requirePlaying(music, i.guildId);
    const removed = player.remove(i.options.getInteger('position', true));
    if (!removed) throw new Refusal('No track at that position.');
    recordAction(music, i, player, '🗑️', `removed ${quoted(removed)}`);
    await reply(music, i, `🗑️ Removed ${trackTitle(removed)}.`);
  },

  async clear({ music }, i) {
    const player = requirePlaying(music, i.guildId);
    const count = player.queue.size;
    player.clear();
    recordAction(music, i, player, '🧹', 'cleared the queue');
    await reply(music, i, `🧹 Cleared ${count} tracks.`);
  },

  async leave({ music }, i) {
    requireConnected(music, i.guildId).destroy();
    await reply(music, i, '👋 Left the voice channel.');
  },
};
