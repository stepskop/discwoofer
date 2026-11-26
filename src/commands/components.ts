import { MessageFlags, type ButtonInteraction, type StringSelectMenuInteraction } from 'discord.js';
import { LOOP_LABELS, nextLoopMode, trackTitle } from '../ui/format.js';
import { queueEmbed, queuePager, type ControlAction } from '../ui/views.js';
import { checkAccess, requireSameVoice } from './guard.js';
import { enqueue } from './play.js';
import { Refusal, quoted, recordAction } from './respond.js';
import type { Context } from './router.js';

type Button = ButtonInteraction<'cached'>;
type Select = StringSelectMenuInteraction<'cached'>;

const VOLUME_STEP = 10;

/** Buttons and menus. Custom ids look like `<prefix>:<kind>:<arg>`. */
export async function handleComponent(ctx: Context, i: Button | Select): Promise<void> {
  const [, kind, arg = ''] = i.customId.split(':');
  await checkAccess(ctx.music, i);

  if (kind === 'queue' && i.isButton()) return showQueuePage(ctx, i, Number(arg) || 1);
  if (kind === 'pick' && i.isStringSelectMenu()) return pickTrack(ctx, i, arg);
  if (kind === 'ctl' && i.isButton()) return control(ctx, i, arg as ControlAction);
  await i.deferUpdate();
}

async function showQueuePage({ music }: Context, i: Button, page: number) {
  const player = music.get(i.guildId);
  if (!player) return void (await i.update({ components: [] }));
  const view = queueEmbed(player, page, music.options.embedColor);
  const components = view.pages > 1 ? [queuePager(music.options.customIdPrefix, view.page, view.pages)] : [];
  await i.update({ embeds: [view.embed], components });
}

async function pickTrack(ctx: Context, i: Select, key: string) {
  const pick = ctx.picks.take(key);
  if (!pick) return void (await i.update({ content: '⌛ This search expired, run the command again.', components: [] }));
  if (pick.userId !== i.user.id) throw new Refusal('This menu isn’t yours.');

  const voice = requireSameVoice(ctx.music, i);
  const track = pick.tracks[Number(i.values[0])];
  if (!track) throw new Refusal('Unknown choice.');

  await i.update({ content: `⏳ Adding ${trackTitle(track)}…`, components: [] });
  await enqueue(ctx, i, voice, { tracks: [track] }, pick.next);
}

/** Now-playing panel buttons. */
async function control({ music }: Context, i: Button, action: ControlAction) {
  const player = music.get(i.guildId);

  if (action === 'queue') {
    if (!player) throw new Refusal('📭 The queue is empty.');
    const view = queueEmbed(player, 1, music.options.embedColor);
    const components = view.pages > 1 ? [queuePager(music.options.customIdPrefix, view.page, view.pages)] : [];
    await i.reply({ embeds: [view.embed], components, flags: MessageFlags.Ephemeral });
    return;
  }

  requireSameVoice(music, i);
  if (!player?.current) return void (await i.update({ components: [] }));

  const record = (emoji: string, what: string) => recordAction(music, i, player, emoji, what);

  switch (action) {
    case 'skip':
      record('⏭️', `skipped ${quoted(player.current)}`);
      player.skip();
      return void (await i.deferUpdate()); // the panel is replaced when the next track starts
    case 'stop':
      record('⏹️', 'stopped the music');
      player.stop();
      return void (await i.deferUpdate());
    case 'toggle':
      if (player.isPaused) {
        player.resume();
        record('▶️', 'resumed');
      } else {
        player.pause();
        record('⏸️', 'paused');
      }
      break;
    case 'shuffle':
      player.shuffle();
      record('🔀', 'shuffled the queue');
      break;
    case 'loop':
      player.setLoop(nextLoopMode(player.loop));
      record('🔁', `set loop to ${LOOP_LABELS[player.loop]}`);
      break;
    case 'voldown':
    case 'volup':
      player.setVolume(player.volume + (action === 'volup' ? VOLUME_STEP : -VOLUME_STEP));
      record(action === 'volup' ? '🔊' : '🔉', `set the volume to ${player.volume}%`);
      break;
  }
  // Redraw the panel right away instead of waiting for the debounced refresh.
  await i.update(music.ui.panelPayload(player));
}
