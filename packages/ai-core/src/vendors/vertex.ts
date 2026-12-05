import type {
  GoogleVertexImageProviderOptions,
  GoogleVertexVideoModelOptions,
} from '@ai-sdk/google-vertex';
import { logger } from '@repo/logger';
import type { ImageCallOptions, ImageSettings } from './image-settings';
import type { ProviderOptions } from './provider-options';
import { toProviderOptions } from './provider-options';
import type { VideoResolution } from './video-settings';

const VERTEX_PROVIDER = 'google-vertex';

export function vertexImageOptions({
  model,
  resolution,
  aspectRatio,
  seed,
  negativePrompt,
}: ImageSettings): ImageCallOptions {
  // Vertex image requests go through Gemini's generateContent: no negativePrompt, no seed, and
  // SynthID is applied unconditionally with no API toggle.
  if (negativePrompt) {
    logger.warn(
      'negativePrompt dropped for Vertex: Gemini image models have no equivalent option',
      { provider: VERTEX_PROVIDER, model },
    );
  }

  if (seed !== null) {
    logger.warn(
      'Seed dropped for Vertex Gemini image models: not supported for reproducible output',
      { provider: VERTEX_PROVIDER, model },
    );
  }

  return {
    aspectRatio,
    seed: undefined,
    // doGenerate throws for n > 1, so the batch fans out into one call per image.
    maxImagesPerCall: 1,
    providerOptions: toProviderOptions({
      vertex: {
        imageConfig: {
          imageSize: resolution === '1K' ? '1K' : '2K',
          personGeneration: 'ALLOW_ALL',
        },
        safetySettings: [
          { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
          { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
          { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
          { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
        ],
      } satisfies GoogleVertexImageProviderOptions,
    }),
  };
}

const VERTEX_ASPECT_RATIOS = ['16:9', '9:16'] as const;
export type VertexAspectRatio = (typeof VERTEX_ASPECT_RATIOS)[number];

// 1080p is only documented for 16:9, portrait stays at 720p.
const supportedResolutionsByAspectRatio: Record<VertexAspectRatio, readonly VideoResolution[]> = {
  '16:9': ['720p', '1080p'],
  '9:16': ['720p'],
};

// The SDK takes `{width}x{height}` and maps it back to '720p' / '1080p' internally.
const resolutionDimensions: Record<VideoResolution, `${number}x${number}`> = {
  '720p': '1280x720',
  '1080p': '1920x1080',
};

/** Narrows a stored ratio to the two Veo accepts. Request validation already rejected others. */
export function resolveVertexAspectRatio(aspectRatio: string): VertexAspectRatio {
  for (const ratio of VERTEX_ASPECT_RATIOS) {
    if (ratio === aspectRatio) {
      return ratio;
    }
  }

  return '16:9';
}

export function resolveVertexResolution(
  aspectRatio: VertexAspectRatio,
  resolution: VideoResolution,
): `${number}x${number}` {
  if (!supportedResolutionsByAspectRatio[aspectRatio].includes(resolution)) {
    logger.warn(
      `Resolution ${resolution} is not supported for aspect ratio ${aspectRatio}, using 720p`,
    );
    return resolutionDimensions['720p'];
  }

  return resolutionDimensions[resolution];
}

export function vertexVideoOptions(negativePrompt: string | null): ProviderOptions | undefined {
  if (!negativePrompt) {
    return undefined;
  }

  return toProviderOptions({
    vertex: { negativePrompt } satisfies GoogleVertexVideoModelOptions,
  });
}
