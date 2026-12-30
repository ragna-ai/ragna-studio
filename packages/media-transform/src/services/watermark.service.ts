// Throws on failure: the caller decides what best-effort means, so a paid generation is never lost.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { buildWatermarkFfmpegArgs, probeVideoDimensions } from '../lib/watermark-ffmpeg.util';

// From the system PATH (brew, or apt in Docker), not npm.
const FFMPEG_BINARY = 'ffmpeg';

// Strokes instead of <text> because librsvg has no bundled font. The dark layer keeps it legible on light footage.
const BADGE_SVG = readFileSync(new URL('./assets/ai-badge.svg', import.meta.url));

// At the default density of 72, one viewBox unit is one pixel.
const BADGE_VIEWBOX_PX = 100;
const BADGE_BASE_DENSITY = 72;

async function renderBadgePng(diameterPx: number): Promise<Buffer> {
  const density = Math.max(
    BADGE_BASE_DENSITY,
    Math.round((diameterPx / BADGE_VIEWBOX_PX) * BADGE_BASE_DENSITY),
  );

  return sharp(BADGE_SVG, { density }).png().toBuffer();
}

export interface ApplyImageWatermarkParams {
  buffer: Buffer;
  mimeType: string;
}

export interface ApplyImageWatermarkResult {
  buffer: Buffer;
}

// Margin scales with the badge, not the frame.
const IMAGE_BADGE_SIZE_RATIO = 0.033;
const IMAGE_BADGE_MIN_DIAMETER_PX = 14;
const IMAGE_BADGE_MARGIN_RATIO = 0.4;

function resolveSharpFormat(mimeType: string): 'png' | 'jpeg' | 'webp' {
  if (mimeType === 'image/jpeg') {
    return 'jpeg';
  }

  if (mimeType === 'image/webp') {
    return 'webp';
  }

  return 'png';
}

/** sharp only, no ffmpeg. */
export async function applyImageWatermark({
  buffer,
  mimeType,
}: ApplyImageWatermarkParams): Promise<ApplyImageWatermarkResult> {
  const { width = 0, height = 0 } = await sharp(buffer).metadata();
  const shortSide = Math.min(width, height) || Math.max(width, height);
  const diameter = Math.max(
    IMAGE_BADGE_MIN_DIAMETER_PX,
    Math.round(shortSide * IMAGE_BADGE_SIZE_RATIO),
  );
  const margin = Math.round(diameter * IMAGE_BADGE_MARGIN_RATIO);

  const badgePng = await renderBadgePng(diameter);
  const badgeMeta = await sharp(badgePng).metadata();
  const badgeWidth = badgeMeta.width ?? diameter;
  const badgeHeight = badgeMeta.height ?? diameter;

  const left = Math.max(0, width - badgeWidth - margin);
  const top = Math.max(0, height - badgeHeight - margin);

  const watermarked = await sharp(buffer)
    .composite([{ input: badgePng, left, top }])
    .toFormat(resolveSharpFormat(mimeType))
    .toBuffer();

  return { buffer: watermarked };
}

export interface ApplyVideoWatermarkParams {
  buffer: Buffer;
}

export interface ApplyVideoWatermarkResult {
  buffer: Buffer;
}

// Rasterized at final size, so ffmpeg does no scaling.
const VIDEO_BADGE_HEIGHT_RATIO = 0.04;
const VIDEO_BADGE_MIN_HEIGHT_PX = 16;
const VIDEO_BADGE_MARGIN_RATIO = 0.03;

// ffmpeg logs the actual error in the last lines.
const STDERR_TAIL_CHARS = 4000;

function runFfmpeg(binaryPath: string, args: string[]): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(binaryPath, args);
    let stderrTail = '';

    child.stderr.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-STDERR_TAIL_CHARS);
    });

    child.on('error', rejectPromise);
    child.on('close', (code) => {
      if (code === 0) {
        resolvePromise();
        return;
      }

      rejectPromise(new Error(`ffmpeg exited with code ${code}: ${stderrTail}`));
    });
  });
}

/** Temp files, since ffmpeg can't stream mp4 reliably. No `scale2ref`: it differs across ffmpeg versions. */
export async function applyVideoWatermark({
  buffer,
}: ApplyVideoWatermarkParams): Promise<ApplyVideoWatermarkResult> {
  const workDir = await mkdtemp(join(tmpdir(), 'gen-video-watermark-'));
  const inputPath = join(workDir, 'input.mp4');
  const badgePath = join(workDir, 'badge.png');
  const outputPath = join(workDir, 'output.mp4');

  try {
    await writeFile(inputPath, buffer);

    const { height } = await probeVideoDimensions(FFMPEG_BINARY, inputPath);
    const diameter = Math.max(
      VIDEO_BADGE_MIN_HEIGHT_PX,
      Math.round(height * VIDEO_BADGE_HEIGHT_RATIO),
    );
    const margin = Math.round(height * VIDEO_BADGE_MARGIN_RATIO);

    const badgePng = await renderBadgePng(diameter);
    await writeFile(badgePath, badgePng);

    const args = buildWatermarkFfmpegArgs({ inputPath, badgePath, outputPath, margin });
    await runFfmpeg(FFMPEG_BINARY, args);

    const watermarked = await readFile(outputPath);
    return { buffer: watermarked };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
