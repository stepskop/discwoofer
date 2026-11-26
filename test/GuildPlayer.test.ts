import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '../src/types.js';

class FakeAudioPlayer extends EventEmitter {
  state: { status: string; resource?: unknown } = { status: 'idle' };
  private set(next: { status: string; resource?: unknown }) {
    const old = this.state;
    this.state = next;
    if (old.status !== next.status) this.emit(next.status, old, next);
  }
  play(resource: unknown) {
    this.set({ status: 'playing', resource });
  }
  stop() {
    if (this.state.status === 'idle') return false;
    this.set({ status: 'idle' });
    return true;
  }
  pause() {
    if (this.state.status !== 'playing') return false;
    this.set({ ...this.state, status: 'paused' });
    return true;
  }
  unpause() {
    if (this.state.status !== 'paused') return false;
    this.set({ ...this.state, status: 'playing' });
    return true;
  }
  /** Simulate the current resource finishing. */
  finish() {
    this.stop();
  }
}

vi.mock('@discordjs/voice', async (importActual) => {
  const actual = await importActual<typeof import('@discordjs/voice')>();
  return {
    ...actual,
    createAudioPlayer: () => new FakeAudioPlayer(),
    createAudioResource: (_stream: unknown, opts: { metadata: Track }) => {
      // What prism-media throws when FFmpeg isn't installed.
      if (opts.metadata.title === 'no-ffmpeg') throw new Error('FFmpeg/avconv not found!');
      return { metadata: opts.metadata, playbackDuration: 0, volume: { setVolumeLogarithmic: vi.fn() } };
    },
  };
});

const { GuildPlayer } = await import('../src/player/GuildPlayer.js');

const t = (title: string): Track => ({ title, url: `https://x.test/${title}`, platform: 'youtube' });
const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(stream: (track: Track) => Promise<Readable> = async () => Readable.from([])) {
  const manager = {
    options: { maxQueueSize: 100, defaultVolume: 80, leaveOnEmpty: false, leaveOnFinish: false },
    sources: { stream: vi.fn(stream) },
    ui: { refresh: vi.fn(), trackStart: vi.fn(), trackFailed: vi.fn(), queueEnd: vi.fn(), disconnect: vi.fn() },
    emit: vi.fn(),
    reportError: vi.fn(),
    players: new Map(),
    voiceGroup: 'test',
  };
  const player = new GuildPlayer(manager as never, { id: 'g1' } as never);
  const audio = player.audio as unknown as FakeAudioPlayer;
  const started = () => manager.ui.trackStart.mock.calls.map((c) => (c[1] as Track).title);
  return { manager, player, audio, started };
}

describe('GuildPlayer', () => {
  beforeEach(() => vi.clearAllMocks());

  it('starts playing when tracks are added and advances on natural end', async () => {
    const { player, audio, started, manager } = setup();
    player.add([t('a'), t('b')]);
    await flush();
    expect(started()).toEqual(['a']);
    expect(player.isPlaying).toBe(true);

    audio.finish();
    await flush();
    expect(started()).toEqual(['a', 'b']);

    audio.finish();
    await flush();
    expect(player.current).toBeNull();
    expect(manager.ui.queueEnd).toHaveBeenCalledTimes(1);
  });

  it('repeats with loop=track and moves on when skipped', async () => {
    const { player, audio, started } = setup();
    player.add([t('a'), t('b')]);
    await flush();
    player.setLoop('track');
    audio.finish();
    await flush();
    expect(started()).toEqual(['a', 'a']);
    player.skip();
    await flush();
    expect(started()).toEqual(['a', 'a', 'b']);
  });

  it('skip while the next track is loading does not double-advance', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { player, audio, started } = setup(async (track) => {
      if (track.title === 'b') await gate;
      return Readable.from([]);
    });
    player.add([t('a'), t('b'), t('c'), t('d')]);
    await flush();
    player.skip(); // starts loading b (blocked), a keeps playing
    await flush();
    audio.finish(); // a ends naturally while b loads: must not advance again
    await flush();
    player.skip(); // skip the loading b -> c
    await flush();
    release();
    await flush();
    expect(started()).toEqual(['a', 'c']);
    expect(player.queue.upcoming.map((x) => x.title)).toEqual(['d']);
  });

  it('stop cancels a pending load and clears everything', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const destroyed = vi.fn();
    const { player, started } = setup(async () => {
      await gate;
      const stream = Readable.from([]);
      stream.on('close', destroyed);
      return stream;
    });
    player.add([t('a'), t('b')]);
    player.stop();
    release();
    await flush();
    expect(started()).toEqual([]);
    expect(player.current).toBeNull();
    expect(player.queue.size).toBe(0);
    expect(destroyed).toHaveBeenCalled();
  });

  it('skips tracks that fail to stream', async () => {
    const { player, started, manager } = setup(async (track) => {
      if (track.title === 'bad') throw new Error('nope');
      return Readable.from([]);
    });
    player.add([t('bad'), t('good')]);
    await flush();
    expect(started()).toEqual(['good']);
    expect(manager.ui.trackFailed).toHaveBeenCalledTimes(1);
  });

  it('gives up when every track fails with loop=queue', async () => {
    const { player, manager } = setup(async () => {
      throw new Error('down');
    });
    player.setLoop('queue');
    player.add([t('a'), t('b'), t('c')]);
    await flush();
    expect(manager.sources.stream).toHaveBeenCalledTimes(3);
    expect(player.current).toBeNull();
    expect(manager.ui.queueEnd).toHaveBeenCalled();
  });

  it('a player error skips the track even with loop=track', async () => {
    const { player, audio, started } = setup();
    player.add([t('a'), t('b')]);
    await flush();
    player.setLoop('track');
    audio.emit('error', Object.assign(new Error('boom'), { resource: audio.state.resource }));
    audio.finish();
    await flush();
    expect(started()).toEqual(['a', 'b']);
  });

  it('closes the stream and explains the fix when FFmpeg is missing', async () => {
    const stream = Readable.from([]);
    const { player, manager, started } = setup(async (track) => (track.title === 'no-ffmpeg' ? stream : Readable.from([])));
    player.add([t('no-ffmpeg'), t('next')]);
    await flush();
    expect(stream.destroyed).toBe(true);
    expect(manager.ui.trackFailed.mock.calls[0]?.[2]).toHaveProperty('message', expect.stringContaining('Install ffmpeg'));
    expect(started()).toEqual(['next']);
  });

  it('pause and resume', async () => {
    const { player } = setup();
    player.add([t('a')]);
    await flush();
    expect(player.pause()).toBe(true);
    expect(player.isPaused).toBe(true);
    expect(player.pause()).toBe(false);
    expect(player.resume()).toBe(true);
    expect(player.isPaused).toBe(false);
  });

  it('clamps volume', () => {
    const { player } = setup();
    expect(player.setVolume(500)).toBe(200);
    expect(player.setVolume(-5)).toBe(0);
  });

  it('skip to a position drops the tracks before it', async () => {
    const { player, started } = setup();
    player.add([t('a'), t('b'), t('c'), t('d')]);
    await flush();
    player.skip(3);
    await flush();
    expect(started()).toEqual(['a', 'd']);
  });
});
