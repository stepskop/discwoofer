# discwoofer

Drop-in music player for [discord.js](https://discord.js.org) bots. One class adds slash commands, a queue and an optional interactive "now playing" panel. It plays YouTube, SoundCloud and Spotify links, and plain text searches.

```ts
import { MusicPlayer } from 'discwoofer';

const music = new MusicPlayer(client, {
  sources: ['youtube', 'soundcloud'],
  commands: { register: 'global' },
});
```

## Requirements

- Node.js **22.12+** or Bun
- `discord.js` 14
- Two programs on your `PATH`:
  - [FFmpeg](https://ffmpeg.org/download.html), which converts the audio
  - [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation), which fetches it. Keep it updated (`yt-dlp -U`), since YouTube changes often.

```sh
pnpm add discwoofer discord.js

brew install ffmpeg yt-dlp      # macOS
apk add ffmpeg yt-dlp           # Alpine / Docker
apt install ffmpeg && pipx install yt-dlp   # Debian / Ubuntu (apt's yt-dlp is usually outdated)
```

Everything else (`@discordjs/voice`, an Opus encoder) comes with the package. For lower CPU use you can also install the native encoder `@discordjs/opus`; it's picked up automatically (with pnpm 10+, allow its build script via `pnpm approve-builds`).

Your client needs the `Guilds` and `GuildVoiceStates` intents. If FFmpeg or yt-dlp is missing, the player logs a warning the first time it joins a voice channel.

## What it plays

| Input | How |
|---|---|
| Text | Searched on your `sources` in order; the first source with results wins |
| YouTube link (video, playlist, YouTube Music) | Played from YouTube |
| SoundCloud link (track, set) | Played from SoundCloud |
| Spotify link (track, album, playlist) | Spotify doesn't allow streaming, so each song is searched on your `sources` in order |

**`sources`** sets the fallback order (default `['youtube', 'soundcloud']`). When a YouTube or SoundCloud track can't be played (blocked, removed, region-locked), the same song is searched on the next source. Use `['soundcloud', 'youtube']` to prefer SoundCloud, or a single entry to use only that one.

**Spotify credentials are optional.** Links work without them, but playlists and albums are limited to their first 100 tracks. With [app credentials](https://developer.spotify.com/dashboard) (`spotify: { clientId, clientSecret }`) there's no limit.

## Commands

| Command | |
|---|---|
| `/play query [next]` | Link or search terms. Autocomplete shows results as you type. `next` puts it at the front of the queue. |
| `/skip [to]` | Skip, or jump to a queue position |
| `/stop` | Stop and clear the queue |
| `/pause`, `/resume` | |
| `/queue [page]` | Show the queue |
| `/nowplaying` | Current track with progress |
| `/volume [level]` | 0-200% |
| `/loop [mode]` | `off` / `track` / `queue` (cycles when omitted) |
| `/shuffle`, `/clear`, `/remove position`, `/leave` | |

Commands only work in servers. Control commands require the user to be in the bot's voice channel.

### UI modes

- **`commands`** (default): plain slash commands. Replies are public and each new track is announced in the channel.
- **`widgets`**: a now-playing panel with buttons (play/pause, skip, stop, shuffle, loop, volume, queue) that updates as the state changes. Its footer shows who did the latest action and when (for example "⏸️ Alice paused" or "⏭️ Bob skipped …"). Typing a search into `/play` (without picking an autocomplete result) shows a menu to choose from. Command replies are ephemeral, since the panel shows the state.

## Options

All options are optional.

| Option | Default | |
|---|---|---|
| `sources` | `['youtube', 'soundcloud']` | Where audio comes from, in fallback order |
| `ui` | `'commands'` | `'commands'` or `'widgets'` |
| `channels.text` | any | Channel ids, or `(channel) => boolean`, where commands are allowed |
| `channels.voice` | any | Channel ids, or `(channel) => boolean`, that the bot may join |
| `commands.group` | none | Register everything under one command, e.g. `'music'` gives `/music play` |
| `commands.names` | none | Rename commands: `{ nowplaying: 'np' }` |
| `commands.disabled` | none | Leave commands out: `['shuffle']` |
| `commands.register` | `false` | `'global'` or `{ guildIds }` to register on ready |
| `spotify` | none | `{ clientId, clientSecret }` for Spotify playlists over 100 tracks |
| `ytdlp.path` | `$YTDLP_PATH` or `yt-dlp` | Path to the yt-dlp binary |
| `ytdlp.args` | none | Extra yt-dlp arguments, e.g. `['--cookies', 'cookies.txt']` |
| `listen` | `true` | Attach an `interactionCreate` listener. Set to `false` and call `handleInteraction()` yourself. |
| `canUse` | none | `(interaction) => boolean \| string`. Return `false` or a message to deny. |
| `defaultVolume` | `80` | Percent |
| `maxQueueSize` | `500` | |
| `maxPlaylistSize` | `200` | |
| `searchLimit` | `5` | Results shown in the picker and autocomplete |
| `leaveOnEmpty` | `60` | Seconds to stay in an empty channel, or `false` to stay |
| `leaveOnFinish` | `300` | Seconds to stay after the queue ends, or `false` to stay |
| `announceTracks` | `true` | Post "Now playing" messages in commands mode |
| `embedColor` | `0x5865f2` | |
| `customIdPrefix` | `'dw'` | Prefix for button and menu ids |

## Example bot

[`examples/bot.ts`](./examples/bot.ts) is a complete bot that only needs a token. It plays from YouTube with SoundCloud as fallback, uses the widgets panel, and registers global commands. To change any of that, edit the `MusicPlayer` options in the file.

It runs on [Bun](https://bun.sh) straight from the TypeScript sources, with no build step. Bun is a dev dependency, so you don't need it installed globally.

1. In the [Discord developer portal](https://discord.com/developers/applications), create an application, open **Bot**, and copy the token.
2. Install [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation) (`brew install yt-dlp`, `pipx install yt-dlp`, …).
3. Create a `.env` file in the repository root with your token. Bun loads it automatically.

   ```sh
   DISCORD_TOKEN=your-bot-token
   ```

4. Run it:

   ```sh
   pnpm install
   pnpm bot        # or `pnpm bot:dev` to restart on file changes
   ```

   On startup the bot prints an invite link with the permissions it needs. Open it to add the bot to your server, join a voice channel, and run `/play`.

## Using it in an existing bot

```ts
const music = new MusicPlayer(client, {
  commands: { group: 'music' }, // `/music play` etc., so nothing clashes with your commands
  listen: false,
});

// Registration: merge the music commands into your own bulk registration...
await rest.put(Routes.applicationCommands(appId), { body: [...myCommands, ...music.commandData] });
// ...or let the player create/update only its own commands:
await music.registerCommands(); // or registerCommands([guildId])

// Routing:
client.on('interactionCreate', async (interaction) => {
  if (await music.handleInteraction(interaction)) return;
  // your handlers
});
```

`registerCommands()` creates or updates the music commands one by one and leaves your other commands alone. Don't call it on every start in production, because command creation is rate limited. See [`examples/existing-bot.ts`](./examples/existing-bot.ts).

## Programmatic API

```ts
const { player, tracks } = await music.play(voiceChannel, 'daft punk around the world', {
  textChannel,
  requestedBy: { id: user.id, name: user.username },
});

const player = music.get(guildId);
player?.pause();
player?.skip();
player?.setVolume(50);
player?.setLoop('queue');
player?.queue.upcoming;    // Track[]
player?.current;           // Track | null
player?.destroy();         // leave
```

### Events

```ts
music.on('trackStart', (player, track) => {});
music.on('trackEnd', (player, track) => {});
music.on('trackAdd', (player, tracks, playlist) => {});
music.on('queueEnd', (player) => {});
music.on('disconnect', (player) => {});
music.on('error', (error, player, track) => {}); // without a listener, errors are logged to the console
```

## Troubleshooting

- **`FFmpeg not found`**: install FFmpeg and make sure `ffmpeg` is on the `PATH` of the process running the bot.
- **`yt-dlp not found`**: install yt-dlp, or set `ytdlp.path` / `YTDLP_PATH`.
- **YouTube errors such as "Sign in to confirm you're not a bot"**: update yt-dlp first. On server IPs you may need cookies: `ytdlp: { args: ['--cookies', 'cookies.txt'] }`. Add `'soundcloud'` to `sources` so songs fall back to SoundCloud meanwhile.
- **A Spotify playlist stops at 100 tracks**: add Spotify credentials.

## Development

```sh
pnpm install
pnpm test          # vitest
pnpm typecheck
pnpm build         # tsdown -> dist (ESM + CJS + .d.ts)
pnpm bot           # example bot on Bun, see "Example bot"
```

Source layout:

```
src/
  MusicPlayer.ts     public class: options, events, command registration
  options.ts         option types and defaults
  types.ts           Track, Platform, ...
  player/            per-server playback (GuildPlayer) and the queue
  sources/           link detection, YouTube, SoundCloud, Spotify, yt-dlp, fallback order
  commands/          slash command definitions and handlers, buttons, autocomplete
  ui/                embeds, panel and message formatting
```

## Releasing

CI (`.github/workflows/ci.yml`) runs typecheck, tests and build on every pull request and push. On `main`, it also publishes to npm when the `version` in `package.json` isn't on npm yet, then tags the commit and creates a GitHub release. Versions with a pre-release suffix (`1.0.0-beta.1`) are published under the `next` tag.

To release, bump the version and merge to `main`:

```sh
npm version patch   # or minor / major / prerelease --preid beta
git push --follow-tags
```

Publishing uses [npm trusted publishing](https://docs.npmjs.com/trusted-publishers), so no npm token is stored in GitHub. One-time setup:

1. npm can't trust-publish a package that doesn't exist yet, so publish the first version by hand: `npm login`, then `npm publish --access public` (runs typecheck, tests and build first).
2. On npmjs.com, open the package → **Settings** → **Trusted publishing** → **GitHub Actions**, and enter owner `stepskop`, repository `discwoofer`, workflow `ci.yml`. A new trusted publisher must publish within 2 days, or it expires.
3. Optional: under **Publishing access**, require two-factor authentication and disallow tokens, so only CI can publish.

## License

MIT
