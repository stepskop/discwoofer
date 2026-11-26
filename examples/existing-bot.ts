/**
 * Plugging the player into a bot that already registers and routes its own commands.
 */
import { Client, Events, GatewayIntentBits, REST, Routes, SlashCommandBuilder } from 'discord.js';
import { MusicPlayer } from 'discwoofer';

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

const music = new MusicPlayer(client, {
  sources: ['soundcloud', 'youtube'], // prefer SoundCloud, fall back to YouTube
  ui: 'widgets',
  // `/music play`, `/music skip`, ... so nothing clashes with the bot's own commands.
  commands: { group: 'music' },
  // The bot has its own interactionCreate handler; we call handleInteraction from it.
  listen: false,
  // Only members with the DJ role may control playback.
  canUse: (i) => (i.inCachedGuild() && i.member.roles.cache.some((r) => r.name === 'DJ')) || 'You need the DJ role.',
});

const ownCommands = [new SlashCommandBuilder().setName('ping').setDescription('Pong!').toJSON()];

client.once(Events.ClientReady, async (c) => {
  // Register everything in one bulk call, merging the music commands with your own.
  await new REST().setToken(c.token).put(Routes.applicationCommands(c.user.id), {
    body: [...ownCommands, ...music.commandData],
  });
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (await music.handleInteraction(interaction)) return;

  if (interaction.isChatInputCommand() && interaction.commandName === 'ping') {
    await interaction.reply('Pong!');
  }
});

await client.login(process.env.DISCORD_TOKEN);
