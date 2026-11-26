import { escapeMarkdown } from 'discord.js';
import type { LoopMode, Platform, Track } from '../types.js';

export const PLATFORM_LABELS: Record<Platform, string> = {
  youtube: 'YouTube',
  soundcloud: 'SoundCloud',
  spotify: 'Spotify',
};

export function formatDuration(seconds: number | undefined, isLive = false): string {
  if (isLive) return 'LIVE';
  if (!seconds || seconds < 0) return '0:00';
  const s = Math.floor(seconds % 60);
  const m = Math.floor((seconds / 60) % 60);
  const h = Math.floor(seconds / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** Markdown-safe title, linked when the URL is http(s). Works for tracks and playlists. */
export function trackTitle(track: { title: string; url: string }, max = 80): string {
  // Brackets would break the masked link.
  const title = escapeMarkdown(truncate(track.title, max)).replace(/[[\]]/g, '');
  return /^https?:\/\//.test(track.url) ? `[${title}](<${track.url}>)` : `**${title}**`;
}

export function trackLine(track: Track, max = 80): string {
  const by = track.author ? ` · ${escapeMarkdown(truncate(track.author, 40))}` : '';
  return `${trackTitle(track, max)}${by} \`${formatDuration(track.duration, track.isLive)}\``;
}

/** Plain text (no markdown) label, e.g. for select menus and autocomplete. */
export function trackLabel(track: Track, max = 100): string {
  const suffix = ` (${formatDuration(track.duration, track.isLive)})`;
  const by = track.author ? ` — ${track.author}` : '';
  return truncate(`${track.title}${by}`, max - suffix.length) + suffix;
}

export function progressBar(position: number, duration: number | undefined, size = 16): string {
  if (!duration) return '▬'.repeat(size);
  const filled = Math.min(size - 1, Math.floor((position / duration) * size));
  return `${'▬'.repeat(filled)}🔘${'▬'.repeat(size - filled - 1)}`;
}

export const LOOP_LABELS: Record<LoopMode, string> = {
  off: 'Off',
  track: 'Track',
  queue: 'Queue',
};

export const nextLoopMode = (mode: LoopMode): LoopMode =>
  mode === 'off' ? 'queue' : mode === 'queue' ? 'track' : 'off';
