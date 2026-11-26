import type { AutocompleteInteraction } from 'discord.js';
import { parseUrl } from '../sources/urls.js';
import type { Track } from '../types.js';
import { trackLabel } from '../ui/format.js';
import type { Context } from './router.js';

const TTL = 5 * 60_000;
const MAX_ENTRIES = 200;

/** Recent autocomplete results: saves searching on every keystroke and re-resolving the picked link. */
export class SuggestionCache {
  private readonly entries = new Map<string, { tracks: Track[]; expires: number }>();

  get(query: string): Track[] | undefined {
    const entry = this.entries.get(query.toLowerCase());
    return entry && entry.expires > Date.now() ? entry.tracks : undefined;
  }

  set(query: string, tracks: Track[]): void {
    const now = Date.now();
    for (const [key, entry] of this.entries) {
      if (entry.expires < now || this.entries.size >= MAX_ENTRIES) this.entries.delete(key);
    }
    this.entries.set(query.toLowerCase(), { tracks, expires: now + TTL });
  }

  /** A track recently suggested under this URL, if any. */
  findByUrl(url: string): Track | undefined {
    const now = Date.now();
    for (const { tracks, expires } of this.entries.values()) {
      if (expires < now) continue;
      const hit = tracks.find((t) => t.url === url);
      if (hit) return hit;
    }
    return undefined;
  }
}

export async function autocomplete({ music, suggestions }: Context, i: AutocompleteInteraction): Promise<void> {
  const query = i.options.getFocused().trim();
  try {
    if (!query || parseUrl(query)) {
      await i.respond(query && query.length <= 100 ? [{ name: query, value: query }] : []);
      return;
    }

    let tracks = suggestions.get(query);
    if (!tracks) {
      tracks = await music.sources.autocomplete(query, music.options.searchLimit);
      if (tracks.length) suggestions.set(query, tracks);
    }

    await i.respond(
      tracks.map((t) => ({
        name: trackLabel(t, 100),
        // Choice values are capped at 100 characters; fall back to searching the title.
        value: t.url.length <= 100 ? t.url : t.title.slice(0, 100),
      })),
    );
  } catch (error) {
    music.reportError(error);
    await i.respond([]).catch(() => {});
  }
}
