import type { OpenAIImageModelGenerationOptions } from '@ai-sdk/openai';
import type { ImageAspectRatio, ImageCallOptions, ImageSettings } from './image-settings';
import { toProviderOptions } from './provider-options';

type OpenAIImageSize = '1024x1024' | '1024x1536' | '1536x1024';

const sizeByAspectRatio: Record<ImageAspectRatio, OpenAIImageSize> = {
  '1:1': '1024x1024',
  '4:3': '1536x1024',
  '16:9': '1536x1024',
};

export function openAiImageOptions({
  resolution,
  aspectRatio,
  seed,
}: ImageSettings): ImageCallOptions {
  return {
    size: sizeByAspectRatio[aspectRatio],
    seed: seed ?? undefined,
    providerOptions: toProviderOptions({
      openai: {
        quality: resolution === '2K' ? 'high' : 'medium',
        outputFormat: 'png',
      } satisfies OpenAIImageModelGenerationOptions,
    }),
  };
}
