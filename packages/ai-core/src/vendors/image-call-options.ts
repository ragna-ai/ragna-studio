import { imageProviderIdSchema } from '../providers/provider-ids';
import type { ImageProviderId } from '../providers/provider-ids';
import { bflImageOptions } from './bfl';
import type { ImageCallOptions, ImageSettings } from './image-settings';
import { openAiImageOptions } from './openai';
import { vertexImageOptions } from './vertex';

const imageOptionsByProvider: Record<
  ImageProviderId,
  (settings: ImageSettings) => ImageCallOptions
> = {
  bfl: bflImageOptions,
  'google-vertex': vertexImageOptions,
  openai: openAiImageOptions,
};

/** Translates our image settings into the call options the provider's SDK expects. */
export function getImageCallOptions(provider: string, settings: ImageSettings): ImageCallOptions {
  const parsed = imageProviderIdSchema.safeParse(provider);
  if (!parsed.success) {
    throw new Error(`Unsupported provider: ${provider}`);
  }
  return imageOptionsByProvider[parsed.data](settings);
}
