import type { GuildBasedChannel, RepliableInteraction, VoiceBasedChannel } from 'discord.js';
import type { MusicPlayer } from '../MusicPlayer.js';
import type { ChannelRule } from '../options.js';
import type { GuildPlayer } from '../player/GuildPlayer.js';
import type { Track } from '../types.js';
import { Refusal } from './respond.js';

export async function checkChannelRule<C extends { id: string }>(rule: ChannelRule<C> | undefined, channel: C): Promise<boolean> {
  if (!rule) return true;
  return typeof rule === 'function' ? rule(channel) : rule.includes(channel.id);
}

/** Text channel restriction and the `canUse` hook. */
export async function checkAccess(music: MusicPlayer, i: RepliableInteraction<'cached'>): Promise<void> {
  const { channels, canUse } = music.options;

  if (i.channel && !(await checkChannelRule<GuildBasedChannel>(channels.text, i.channel))) {
    const allowed = Array.isArray(channels.text) ? channels.text.map((id) => `<#${id}>`).join(', ') : '';
    throw new Refusal(allowed ? `🚫 Music commands can only be used in ${allowed}.` : '🚫 Music commands can’t be used here.');
  }

  if (canUse) {
    const verdict = await canUse(i);
    if (verdict !== true) throw new Refusal(typeof verdict === 'string' ? verdict : '🚫 You can’t use the music player.');
  }
}

/** The user must be in a voice channel, and in the bot's channel if it is already connected. */
export function requireSameVoice(music: MusicPlayer, i: RepliableInteraction<'cached'>): VoiceBasedChannel {
  const voice = i.member.voice.channel;
  if (!voice) throw new Refusal('🔇 Join a voice channel first.');

  const botChannel = music.get(i.guildId)?.voiceChannelId;
  if (botChannel && botChannel !== voice.id) {
    throw new Refusal(`🔇 You need to be in <#${botChannel}> to control the music.`);
  }
  return voice;
}

export function requireConnected(music: MusicPlayer, guildId: string): GuildPlayer {
  const player = music.get(guildId);
  if (!player) throw new Refusal('🔇 I’m not in a voice channel.');
  return player;
}

export function requirePlaying(music: MusicPlayer, guildId: string): GuildPlayer & { current: Track } {
  const player = music.get(guildId);
  if (!player?.current) throw new Refusal('🔇 Nothing is playing.');
  return player as GuildPlayer & { current: Track };
}
