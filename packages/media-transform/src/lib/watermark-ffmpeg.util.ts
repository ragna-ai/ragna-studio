// ffmpeg 6/7/8 disagree on `scale2ref` (7.0.2 drops the video), so scale in Node and only `overlay` here.
import { spawn } from 'node:child_process';

export interface VideoDimensions {
  width: number;
  height: number;
}

// Scoped to the video stream line, so other NxM tokens in stderr can't match.
const VIDEO_STREAM_LINE_PATTERN = /Stream #\d+:\d+.*Video:.*/;
const DIMENSIONS_PATTERN = /\b(\d{2,5})x(\d{2,5})\b/;

function captureFfmpegStderr(ffmpegPath: string, args: string[]): Promise<string> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(ffmpegPath, args);
    let stderr = '';

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    child.on('error', rejectPromise);
    // `-i` without output always exits non-zero, but stderr has the stream info.
    child.on('close', () => resolvePromise(stderr));
  });
}

/** No ffprobe is available, so parse ffmpeg's stderr. */
export async function probeVideoDimensions(
  ffmpegPath: string,
  inputPath: string,
): Promise<VideoDimensions> {
  const stderr = await captureFfmpegStderr(ffmpegPath, ['-i', inputPath]);
  const videoLine = stderr.split('\n').find((line) => VIDEO_STREAM_LINE_PATTERN.test(line));

  if (!videoLine) {
    throw new Error(`ffmpeg reported no video stream for ${inputPath}`);
  }

  const match = DIMENSIONS_PATTERN.exec(videoLine);

  if (!match) {
    throw new Error(`Could not parse video dimensions from ffmpeg output: ${videoLine}`);
  }

  return { width: Number(match[1]), height: Number(match[2]) };
}

export interface BuildWatermarkFfmpegArgsParams {
  inputPath: string;
  badgePath: string;
  outputPath: string;
  /** Pixels from both edges. */
  margin: number;
}

/** `0:a?` because a clip may have no audio. */
export function buildWatermarkFfmpegArgs({
  inputPath,
  badgePath,
  outputPath,
  margin,
}: BuildWatermarkFfmpegArgsParams): string[] {
  const filterComplex = `[0:v][1:v]overlay=x=main_w-overlay_w-${margin}:y=main_h-overlay_h-${margin}[outv]`;

  return [
    '-y',
    '-i',
    inputPath,
    '-i',
    badgePath,
    '-filter_complex',
    filterComplex,
    '-map',
    '[outv]',
    '-map',
    '0:a?',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'copy',
    outputPath,
  ];
}
