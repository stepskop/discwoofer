import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveOptions } from '../src/options.js';

describe('resolveOptions', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('applies defaults', () => {
    const o = resolveOptions({});
    expect(o.sources).toEqual(['youtube', 'soundcloud']);
    expect(o.ui).toBe('commands');
    expect(o.defaultVolume).toBe(80);
    expect(o.spotify).toBeUndefined();
  });

  it('dedupes sources and keeps their order', () => {
    expect(resolveOptions({ sources: ['soundcloud', 'youtube', 'soundcloud'] }).sources).toEqual(['soundcloud', 'youtube']);
  });

  it('rejects empty or unknown sources', () => {
    expect(() => resolveOptions({ sources: [] })).toThrow(/at least one/);
    expect(() => resolveOptions({ sources: ['spotify' as never] })).toThrow(/Unknown source/);
  });

  it('reads the yt-dlp path from the option, then YTDLP_PATH, ignoring empty values', () => {
    vi.stubEnv('YTDLP_PATH', '');
    expect(resolveOptions({}).ytdlp.path).toBe('yt-dlp');
    vi.stubEnv('YTDLP_PATH', '/opt/yt-dlp');
    expect(resolveOptions({}).ytdlp.path).toBe('/opt/yt-dlp');
    expect(resolveOptions({ ytdlp: { path: '/bin/x' } }).ytdlp.path).toBe('/bin/x');
  });

  it('clamps numbers and validates the custom id prefix', () => {
    expect(resolveOptions({ defaultVolume: 999, searchLimit: 100 })).toMatchObject({ defaultVolume: 200, searchLimit: 25 });
    expect(() => resolveOptions({ customIdPrefix: 'a:b' })).toThrow();
  });
});
