import { spawn } from 'node:child_process';
import { generateDependencyReport } from '@discordjs/voice';

const INSTALL_HINT = 'e.g. `brew install …`, `apt install …` or `apk add …`';

/** Names of required system tools (FFmpeg, yt-dlp) that can't be found. */
export async function findMissingTools(ytdlpPath: string): Promise<string[]> {
  const missing: string[] = [];
  if (/FFmpeg\n- not found/.test(generateDependencyReport())) missing.push('ffmpeg');
  if (!(await canRun(ytdlpPath, ['--version']))) missing.push(ytdlpPath === 'yt-dlp' ? 'yt-dlp' : `yt-dlp (${ytdlpPath})`);
  return missing;
}

export function missingToolsMessage(missing: string[]): string {
  return `[discwoofer] ${missing.join(' and ')} not found, so playback will fail. Install ${missing.length > 1 ? 'them' : 'it'} (${INSTALL_HINT}) and make sure ${missing.length > 1 ? 'they are' : 'it is'} on PATH.`;
}

/** prism-media's error when FFmpeg is missing, reworded with the fix. */
export function explainFfmpegError(error: unknown): unknown {
  if (error instanceof Error && error.message.includes('FFmpeg/avconv not found')) {
    return new Error(`FFmpeg not found. Install ffmpeg (${INSTALL_HINT}) and make sure it is on PATH.`, { cause: error });
  }
  return error;
}

function canRun(command: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn(command, args, { stdio: 'ignore' });
    proc.once('error', () => resolve(false));
    proc.once('close', (code) => resolve(code === 0));
  });
}
