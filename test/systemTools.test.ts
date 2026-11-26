import { describe, expect, it } from 'vitest';
import { explainFfmpegError, findMissingTools, missingToolsMessage } from '../src/systemTools.js';

describe('systemTools', () => {
  it('reports a yt-dlp binary that cannot run', async () => {
    expect(await findMissingTools('/nonexistent/yt-dlp')).toContain('yt-dlp (/nonexistent/yt-dlp)');
  });

  it('builds a readable warning', () => {
    expect(missingToolsMessage(['ffmpeg'])).toMatch(/ffmpeg not found.*Install it/);
    expect(missingToolsMessage(['ffmpeg', 'yt-dlp'])).toMatch(/ffmpeg and yt-dlp not found.*Install them/);
  });

  it('rewords only the FFmpeg-missing error', () => {
    expect((explainFfmpegError(new Error('FFmpeg/avconv not found!')) as Error).message).toContain('Install ffmpeg');
    const other = new Error('boom');
    expect(explainFfmpegError(other)).toBe(other);
  });
});
