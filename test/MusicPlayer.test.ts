import { Client, GatewayIntentBits, type Interaction } from 'discord.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MusicPlayer } from '../src/MusicPlayer.js';

const clients: Client[] = [];
const makeClient = (intents = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates]) => {
  const c = new Client({ intents });
  clients.push(c);
  return c;
};

afterEach(async () => {
  for (const c of clients.splice(0)) await c.destroy();
});

describe('MusicPlayer', () => {
  it('works with no options', () => {
    const player = new MusicPlayer(makeClient());
    expect(player.options.sources).toEqual(['youtube', 'soundcloud']);
    expect(player.options.ui).toBe('commands');
  });

  it('attaches and detaches client listeners', () => {
    const client = makeClient();
    const player = new MusicPlayer(client);
    expect(client.listenerCount('interactionCreate')).toBe(1);
    expect(client.listenerCount('voiceStateUpdate')).toBe(1);
    player.destroy();
    expect(client.listenerCount('interactionCreate')).toBe(0);
    expect(client.listenerCount('voiceStateUpdate')).toBe(0);
  });

  it('does not listen for interactions with listen: false', () => {
    const client = makeClient();
    new MusicPlayer(client, { listen: false });
    expect(client.listenerCount('interactionCreate')).toBe(0);
  });

  it('exposes command data honoring the group option', () => {
    const player = new MusicPlayer(makeClient(), { commands: { group: 'music' } });
    expect(player.commandData.map((c) => c.name)).toEqual(['music']);
  });

  it('ignores interactions that are not its own', async () => {
    const player = new MusicPlayer(makeClient());
    const foreignCommand = {
      isAutocomplete: () => false,
      isChatInputCommand: () => true,
      commandName: 'ping',
      options: { getSubcommand: () => null },
    } as unknown as Interaction;
    const foreignButton = {
      isAutocomplete: () => false,
      isChatInputCommand: () => false,
      isButton: () => true,
      isStringSelectMenu: () => false,
      customId: 'other:thing',
    } as unknown as Interaction;
    expect(await player.handleInteraction(foreignCommand)).toBe(false);
    expect(await player.handleInteraction(foreignButton)).toBe(false);
  });

  it('warns about a missing voice intent', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    new MusicPlayer(makeClient([GatewayIntentBits.Guilds]));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('GuildVoiceStates'));
    warn.mockRestore();
  });
});
