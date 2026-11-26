import { MessageFlags, type InteractionReplyOptions, type RepliableInteraction } from 'discord.js';
import type { MusicPlayer } from '../MusicPlayer.js';
import type { GuildPlayer } from '../player/GuildPlayer.js';
import { truncate } from '../ui/format.js';

/** A message for the user (shown ephemerally), not an error to report. */
export class Refusal extends Error {}

export type ReplyPayload = string | Pick<InteractionReplyOptions, 'content' | 'embeds' | 'components'>;

/**
 * Reply, or edit the deferred reply. In widgets mode replies are ephemeral, since the panel
 * already shows the state to everyone.
 */
export async function reply(music: MusicPlayer, i: RepliableInteraction, payload: ReplyPayload): Promise<void> {
  const body = { allowedMentions: { parse: [] }, ...(typeof payload === 'string' ? { content: payload } : payload) };
  if (i.deferred || i.replied) await i.editReply(body);
  else await i.reply({ ...body, flags: music.options.ui === 'widgets' ? MessageFlags.Ephemeral : undefined });
}

/** Credit the user in the widgets panel footer: `recordAction(…, '⏸️', 'paused')` shows "⏸️ Alice paused". */
export function recordAction(
  music: MusicPlayer,
  i: RepliableInteraction<'cached'>,
  player: GuildPlayer,
  emoji: string,
  what: string,
): void {
  music.ui.recordAction(player, `${emoji} ${i.member.displayName} ${what}`);
}

/** A track title for plain-text places like embed footers. */
export const quoted = (track: { title: string }) => `“${truncate(track.title, 60)}”`;

/** Show an error or refusal, whatever state the interaction is in. */
export async function replyError(i: RepliableInteraction, content: string): Promise<void> {
  try {
    if (i.deferred && !i.replied) await i.editReply({ content, components: [], embeds: [] });
    else if (i.replied) await i.followUp({ content, flags: MessageFlags.Ephemeral });
    else await i.reply({ content, flags: MessageFlags.Ephemeral });
  } catch {
    // The interaction expired; nothing more we can do.
  }
}
