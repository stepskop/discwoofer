import { randomUUID } from 'node:crypto';
import type { LoopMode, Track } from '../types.js';

/** Pure queue state: no voice, no Discord. */
export class TrackQueue {
  current: Track | null = null;
  readonly upcoming: Track[] = [];
  loop: LoopMode = 'off';

  constructor(private readonly maxSize = Infinity) {}

  get size(): number {
    return this.upcoming.length;
  }

  /** Free slots left before `maxSize` is reached. */
  get remaining(): number {
    return Math.max(0, this.maxSize - this.upcoming.length);
  }

  /**
   * Add tracks to the end, or right after the current track when `next` is true.
   * Returns the tracks that were actually added (may be truncated by `maxSize`).
   */
  add(tracks: readonly Track[], next = false): Track[] {
    const added = tracks.slice(0, this.remaining).map((t) => ({ ...t, uid: t.uid ?? randomUUID() }));
    if (next) this.upcoming.unshift(...added);
    else this.upcoming.push(...added);
    return added;
  }

  /**
   * Advance to the next track according to the loop mode and return it.
   * `skip` ignores `loop = 'track'` (a manual skip should move on).
   */
  advance(skip = false): Track | null {
    const prev = this.current;
    if (prev && this.loop === 'track' && !skip) return prev;
    if (prev && this.loop === 'queue') this.upcoming.push(prev);
    this.current = this.upcoming.shift() ?? null;
    return this.current;
  }

  /** Skip ahead so that the track at 1-based `position` plays next. Returns the dropped tracks. */
  skipTo(position: number): Track[] {
    const dropped = this.upcoming.splice(0, Math.max(0, position - 1));
    if (this.loop === 'queue') this.upcoming.push(...dropped);
    return dropped;
  }

  /** Remove the track at 1-based `position`. */
  remove(position: number): Track | null {
    if (position < 1 || position > this.upcoming.length) return null;
    return this.upcoming.splice(position - 1, 1)[0] ?? null;
  }

  /** Move a track from one 1-based position to another. */
  move(from: number, to: number): boolean {
    if (from < 1 || from > this.upcoming.length || to < 1 || to > this.upcoming.length) return false;
    const [track] = this.upcoming.splice(from - 1, 1);
    this.upcoming.splice(to - 1, 0, track!);
    return true;
  }

  shuffle(random: () => number = Math.random): void {
    const a = this.upcoming;
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [a[i], a[j]] = [a[j]!, a[i]!];
    }
  }

  clear(): void {
    this.upcoming.length = 0;
  }

  reset(): void {
    this.clear();
    this.current = null;
    this.loop = 'off';
  }

  /** Total duration in seconds of upcoming tracks with known length. */
  get totalDuration(): number {
    return this.upcoming.reduce((sum, t) => sum + (t.duration ?? 0), 0);
  }
}
