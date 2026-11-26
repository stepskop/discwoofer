/**
 * Example music bot.
 * Needs just DISCORD_TOKEN env var set
 */
import { Client, Events, GatewayIntentBits, OAuth2Scopes, PermissionFlagsBits } from 'discord.js';
import { MusicPlayer } from 'discwoofer';

const env = process.env;
if (!env.DISCORD_TOKEN) {
  console.error('DISCORD_TOKEN is missing');
  process.exit(1);
}

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

const music = new MusicPlayer(client, {
  sources: ['youtube', 'soundcloud'],
  ui: 'widgets',
  commands: { register: 'global' },
});

music
  .on('trackStart', (player, track) => console.log(`[${player.guild.name}] ▶ ${track.title} (${track.platform})`))
  .on('error', (error) => console.error('[music]', error));

client.once(Events.ClientReady, (c) => {
  console.log(`Logged in as ${c.user.tag}`);
  const invite = c.generateInvite({
    scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
    permissions: [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.Connect,
      PermissionFlagsBits.Speak,
    ],
  });
  console.log(`Invite: ${invite}`);
});

const shutdown = async () => {
  music.destroy();
  await client.destroy();
  process.exit(0);
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

await client.login(env.DISCORD_TOKEN);
