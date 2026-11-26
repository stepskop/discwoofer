import type { Interaction, RepliableInteraction } from 'discord.js';
import type { MusicPlayer } from '../MusicPlayer.js';
import { autocomplete, SuggestionCache } from './autocomplete.js';
import { handleComponent } from './components.js';
import { PickStore } from './play.js';
import { Refusal, replyError } from './respond.js';
import { runCommand } from './slash.js';

const GUILD_ONLY = 'Music commands only work in servers.';

/** Shared state for interaction handlers. */
export interface Context {
  music: MusicPlayer;
  picks: PickStore;
  suggestions: SuggestionCache;
}

/** Sends interactions that belong to the music player to their handlers. */
export class InteractionRouter {
  private readonly ctx: Context;

  constructor(music: MusicPlayer) {
    this.ctx = { music, picks: new PickStore(), suggestions: new SuggestionCache() };
  }

  /** Returns `true` when the interaction belonged to the music player. */
  async handle(i: Interaction): Promise<boolean> {
    const { commands, options } = this.ctx.music;

    if (i.isAutocomplete()) {
      if (commands.resolve(i.commandName, i.options.getSubcommand(false)) !== 'play') return false;
      await autocomplete(this.ctx, i);
      return true;
    }

    if (i.isChatInputCommand()) {
      const key = commands.resolve(i.commandName, i.options.getSubcommand(false));
      if (!key) return false;
      await this.safely(i, () => {
        if (!i.inCachedGuild()) throw new Refusal(GUILD_ONLY);
        return runCommand(this.ctx, key, i);
      });
      return true;
    }

    if ((i.isButton() || i.isStringSelectMenu()) && i.customId.startsWith(`${options.customIdPrefix}:`)) {
      await this.safely(i, () => {
        if (!i.inCachedGuild()) throw new Refusal(GUILD_ONLY);
        return handleComponent(this.ctx, i);
      });
      return true;
    }

    return false;
  }

  /** Run a handler, turning refusals and errors into ephemeral replies. */
  private async safely(i: RepliableInteraction, run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (error) {
      if (error instanceof Refusal) return replyError(i, error.message);
      this.ctx.music.reportError(error, i.guildId ? this.ctx.music.get(i.guildId) : undefined);
      await replyError(i, '❌ Something went wrong.');
    }
  }
}
