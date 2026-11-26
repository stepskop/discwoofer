import { describe, expect, it } from 'vitest';
import { TrackQueue } from '../src/player/TrackQueue.js';
import type { Track } from '../src/types.js';

const t = (title: string): Track => ({ title, url: `https://x.test/${title}`, platform: 'youtube' });
const titles = (q: TrackQueue) => q.upcoming.map((x) => x.title);

describe('TrackQueue', () => {
  it('adds to the end or front and assigns uids', () => {
    const q = new TrackQueue();
    q.add([t('a'), t('b')]);
    q.add([t('c')], true);
    expect(titles(q)).toEqual(['c', 'a', 'b']);
    expect(new Set(q.upcoming.map((x) => x.uid)).size).toBe(3);
  });

  it('respects maxSize', () => {
    const q = new TrackQueue(2);
    expect(q.add([t('a'), t('b'), t('c')])).toHaveLength(2);
    expect(q.add([t('d')])).toHaveLength(0);
  });

  it('advances without loop', () => {
    const q = new TrackQueue();
    q.add([t('a'), t('b')]);
    expect(q.advance()?.title).toBe('a');
    expect(q.advance()?.title).toBe('b');
    expect(q.advance()).toBeNull();
  });

  it('repeats the track with loop=track unless skipped', () => {
    const q = new TrackQueue();
    q.add([t('a'), t('b')]);
    q.advance();
    q.loop = 'track';
    expect(q.advance()?.title).toBe('a');
    expect(q.advance(true)?.title).toBe('b');
  });

  it('cycles with loop=queue', () => {
    const q = new TrackQueue();
    q.add([t('a'), t('b')]);
    q.loop = 'queue';
    expect([q.advance(), q.advance(), q.advance(), q.advance()].map((x) => x?.title)).toEqual(['a', 'b', 'a', 'b']);
  });

  it('skipTo drops tracks, or rotates them with loop=queue', () => {
    const q = new TrackQueue();
    q.add([t('a'), t('b'), t('c'), t('d')]);
    q.skipTo(3);
    expect(titles(q)).toEqual(['c', 'd']);

    const l = new TrackQueue();
    l.loop = 'queue';
    l.add([t('a'), t('b'), t('c')]);
    l.skipTo(3);
    expect(titles(l)).toEqual(['c', 'a', 'b']);
  });

  it('removes and moves by 1-based position', () => {
    const q = new TrackQueue();
    q.add([t('a'), t('b'), t('c')]);
    expect(q.remove(0)).toBeNull();
    expect(q.remove(4)).toBeNull();
    expect(q.remove(2)?.title).toBe('b');
    expect(q.move(2, 1)).toBe(true);
    expect(titles(q)).toEqual(['c', 'a']);
  });

  it('shuffles deterministically with a given random', () => {
    const q = new TrackQueue();
    q.add([t('a'), t('b'), t('c')]);
    q.shuffle(() => 0);
    expect(titles(q)).toEqual(['b', 'c', 'a']);
  });

  it('sums known durations', () => {
    const q = new TrackQueue();
    q.add([{ ...t('a'), duration: 60 }, t('b'), { ...t('c'), duration: 30 }]);
    expect(q.totalDuration).toBe(90);
  });
});
