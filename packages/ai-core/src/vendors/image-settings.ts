import type { generateImage } from 'ai';

export const imageResolutions = ['1K', '2K'] as const;
export type ImageResolution = (typeof imageResolutions)[number];

export const imageAspectRatios = ['1:1', '4:3', '16:9'] as const;
export type ImageAspectRatio = (typeof imageAspectRatios)[number];

export interface ImageSettings {
  model: string;
  resolution: ImageResolution;
  aspectRatio: ImageAspectRatio;
  seed: number | null;
  negativePrompt: string | null;
}

export type ImageCallOptions = Pick<
  Parameters<typeof generateImage>[0],
  'aspectRatio' | 'size' | 'seed' | 'providerOptions' | 'maxImagesPerCall'
>;
