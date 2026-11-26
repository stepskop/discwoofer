import { randomUUID } from 'node:crypto';
import { MessageFlags, type ChatInputCommandInteraction, type RepliableInteraction, type VoiceBasedChannel } from 'discord.js';
import type { MusicPlayer } from '../MusicPlayer.js';
import type { GuildPlayer } from '../player/GuildPlayer.js';
import { UnsupportedUrlError } from '../sources/Sources.js';
import { parseUrl } from '../sources/urls.js';
import type { ResolveResult, Track } from '../types.js';
import { trackLine, trackTitle } from '../ui/format.js';
import { searchPicker } from '../ui/views.js';
import { checkChannelRule } from './guard.js';
import { Refusal, quoted, recordAction, reply } from './respond.js';
import type { Context } from './router.js';

const PICK_TTL = 10 * 60_000;
const MAX_PICKS = 500;

interface Pick {
  tracks: Track[];
  next: boolean;
  userId: string;
  expires: number;
}

/** Search results waiting for the user to choose one in the picker menu. */
export class PickStore {
  private readonly picks = new Map<string, Pick>();

  add(tracks: Track[], next: boolean, userId: string): string {
    const now = Date.now();
    for (const [key, pick] of this.picks) {
      if (pick.expires < now || this.picks.size >= MAX_PICKS) this.picks.delete(key);
    }
    const key = randomUUID().slice(0, 8);
    this.picks.set(key, { tracks, next, userId, expires: now + PICK_TTL });
    return key;
  }

  /** Remove and return a pick, or `null` when it expired. */
  take(key: string): Pick | null {
    const pick = this.picks.get(key);
    this.picks.delete(key);
    return pick && pick.expires > Date.now() ? pick : null;
  }
}

export async function play(ctx: Context, i: ChatInputCommandInteraction<'cached'>, voice: VoiceBasedChannel): Promise<void> {
  const { music } = ctx;
  const query = i.options.getString('query', true);
  const next = i.options.getBoolean('next') ?? false;

  if (!(await checkChannelRule(music.options.channels.voice, voice))) {
    throw new Refusal(`🚫 I’m not allowed to play music in <#${voice.id}>.`);
  }
  if (!voice.joinable) throw new Refusal(`🚫 I can’t join <#${voice.id}>.`);

  const widgets = music.options.ui === 'widgets';
  await i.deferReply({ flags: widgets ? MessageFlags.Ephemeral : undefined });

  const isLink = parseUrl(query) !== null;
  if (!isLink && widgets && music.options.searchLimit > 1) {
    return showPicker(ctx, i, query, next);
  }

  const suggested = isLink ? ctx.suggestions.findByUrl(query) : undefined;
  const result = suggested ? { tracks: [suggested] } : await resolve(ctx, query);
  if (result.tracks.length === 0) throw new Refusal(`🔍 Nothing found for **${query.slice(0, 100)}**.`);
  await enqueue(ctx, i, voice, result, next);
}

/** Queue tracks for the user who ran the interaction and reply with what happened. */
export async function enqueue(
  { music }: Context,
  i: RepliableInteraction<'cached'>,
  voice: VoiceBasedChannel,
  result: ResolveResult,
  next: boolean,
): Promise<void> {
  const player = await connect(music, i, voice);
  const requestedBy = { id: i.user.id, name: i.member.displayName };
  const tracks = result.tracks.slice(0, music.options.maxPlaylistSize).map((t) => ({ ...t, requestedBy }));

  const startsNow = !player.current && !player.isLoading;
  // The reply below says "Now playing" already.
  if (startsNow && music.options.ui === 'commands') music.ui.suppressNextAnnouncement(player);

  const added = player.add(tracks, next);
  if (added.length === 0) throw new Refusal(`📛 The queue is full (${music.options.maxQueueSize} tracks).`);
  music.emit('trackAdd', player, added, result.playlist);
  recordAction(
    music,
    i,
    player,
    '➕',
    result.playlist ? `added ${added.length} tracks from ${quoted(result.playlist)}` : `added ${quoted(added[0]!)}`,
  );

  const skipped = tracks.length - added.length;
  let content: string;
  if (result.playlist) {
    const full = skipped > 0 ? ` (${skipped} skipped, queue full)` : '';
    content = `📃 Added **${added.length}** tracks from ${trackTitle(result.playlist)}${full}.`;
  } else if (startsNow) {
    content = `🎶 Now playing ${trackLine(added[0]!)}`;
  } else {
    content = `➕ Queued ${trackLine(added[0]!)} at position **${next ? 1 : player.queue.size}**.`;
  }
  await reply(music, i, { content, components: [] });
}

async function showPicker(ctx: Context, i: ChatInputCommandInteraction<'cached'>, query: string, next: boolean) {
  const tracks = await ctx.music.sources.search(query, ctx.music.options.searchLimit);
  if (tracks.length === 0) throw new Refusal(`🔍 Nothing found for **${query.slice(0, 100)}**.`);
  const key = ctx.picks.add(tracks, next, i.user.id);
  await i.editReply({
    content: '🔍 Pick a track:',
    components: [searchPicker(tracks, ctx.music.options.customIdPrefix, key)],
  });
}

async function resolve({ music }: Context, query: string): Promise<ResolveResult> {
  try {
    return await music.sources.resolve(query);
  } catch (error) {
    if (error instanceof UnsupportedUrlError) {
      throw new Refusal('🔗 Only YouTube, SoundCloud and Spotify links are supported.');
    }
    throw error;
  }
}

async function connect(music: MusicPlayer, i: RepliableInteraction<'cached'>, voice: VoiceBasedChannel): Promise<GuildPlayer> {
  try {
    return await music.join(voice, i.channel?.isSendable() ? i.channel : null);
  } catch (error) {
    music.reportError(error);
    throw new Refusal(`🔇 Couldn’t connect to <#${voice.id}>.`);
  }
}
