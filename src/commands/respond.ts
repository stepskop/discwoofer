import { MessageFlags, type InteractionReplyOptions, type RepliableInteraction } from 'discord.js';
import type { MusicPlayer } from '../MusicPlayer.js';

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
