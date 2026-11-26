import type { APIEmbed } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import type { Track } from '../src/types.js';
import { UiController } from '../src/ui/UiController.js';

const track: Track = { title: 'Song', url: 'https://youtube.test/song', platform: 'youtube' };

function setup(ui: 'commands' | 'widgets') {
  const panel = { id: 'panel', edit: vi.fn(async () => panel), delete: vi.fn(async () => panel) };
  const player = {
    guildId: 'g1',
    current: track as Track | null,
    isLoading: false,
    isPlaying: true,
    isPaused: false,
    position: 0,
    loop: 'off',
    volume: 80,
    queue: { upcoming: [], size: 0, totalDuration: 0 },
    textChannel: { send: vi.fn(async () => panel) },
  };
  const mp = { options: { ui, embedColor: 0, customIdPrefix: 'dw', announceTracks: true }, reportError: vi.fn() };
  const controller = new UiController(mp as never);
  const footer = () => (controller.panelPayload(player as never).embeds[0]!.toJSON() as APIEmbed).footer?.text;
  return { controller, player, panel, footer };
}

describe('UiController last action', () => {
  it('shows the latest action in the panel footer with a timestamp', () => {
    const { controller, player, footer } = setup('widgets');
    expect(footer()).toBeUndefined();

    controller.recordAction(player as never, '⏸️ Alice paused');
    controller.recordAction(player as never, '▶️ Bob resumed');

    expect(footer()).toBe('▶️ Bob resumed');
    expect(controller.panelPayload(player as never).embeds[0]!.toJSON().timestamp).toBeDefined();
  });

  it('keeps the action on the "Queue finished" panel', async () => {
    const { controller, player, panel } = setup('widgets');
    controller.trackStart(player as never, track);
    await new Promise((r) => setTimeout(r, 0)); // let the panel message be sent and stored

    controller.recordAction(player as never, '⏹️ Alice stopped the music');
    player.current = null;
    controller.queueEnd(player as never);

    const [{ embeds }] = panel.edit.mock.calls.at(-1) as unknown as [{ embeds: { toJSON(): APIEmbed }[] }];
    expect(embeds[0]!.toJSON().footer?.text).toBe('⏹️ Alice stopped the music');
  });

  it('is ignored in commands mode, where command replies are public', () => {
    const { controller, player, footer } = setup('commands');
    controller.recordAction(player as never, '⏸️ Alice paused');
    expect(footer()).toBeUndefined();
  });

  it('forgets the action when the bot leaves', () => {
    const { controller, player, footer } = setup('widgets');
    controller.recordAction(player as never, '⏸️ Alice paused');
    controller.disconnect(player as never);
    expect(footer()).toBeUndefined();
  });
});
