import type {
  BlackForestLabsImageProviderOptions,
  BlackForestLabsVideoModelOptions,
} from '@ai-sdk/black-forest-labs';
import { isJSONArray, isJSONObject } from '@ai-sdk/provider';
import type { GenerateVideoResult } from 'ai';
import type { ImageCallOptions, ImageResolution, ImageSettings } from './image-settings';
import type { ProviderOptions } from './provider-options';
import { toProviderOptions } from './provider-options';
import type { VideoResolution } from './video-settings';

type BflImageResolution = NonNullable<BlackForestLabsImageProviderOptions['resolution']>;

const imageResolutionMap: Record<ImageResolution, BflImageResolution> = {
  '1K': '1k',
  '2K': '2k',
};

const videoResolutionTiers: Record<VideoResolution, 'hd' | 'fhd'> = {
  '720p': 'hd',
  '1080p': 'fhd',
};

export function bflImageOptions({ resolution, aspectRatio }: ImageSettings): ImageCallOptions {
  return {
    aspectRatio,
    seed: undefined,
    providerOptions: toProviderOptions({
      blackForestLabs: {
        resolution: imageResolutionMap[resolution],
      } satisfies BlackForestLabsImageProviderOptions,
    }),
  };
}

export interface BflVideoSettings {
  resolution: VideoResolution;
  aspectRatio: NonNullable<BlackForestLabsVideoModelOptions['aspectRatio']>;
  draft: boolean;
}

export function bflVideoOptions({
  resolution,
  aspectRatio,
  draft,
}: BflVideoSettings): ProviderOptions {
  return toProviderOptions({
    blackForestLabs: {
      resolution: videoResolutionTiers[resolution],
      aspectRatio,
      draft: draft || undefined,
    } satisfies BlackForestLabsVideoModelOptions,
  });
}

/** Enhance replays a draft's bundle: BFL ignores every other setting in that mode. */
export function bflEnhanceOptions(draftCacheBase64: string): ProviderOptions {
  return toProviderOptions({
    blackForestLabs: {
      draftCache: draftCacheBase64,
    } satisfies BlackForestLabsVideoModelOptions,
  });
}

/** The time-limited URL of a draft's `.bin` bundle, read from the response metadata. */
export function extractDraftCacheUrl(
  providerMetadata: GenerateVideoResult['providerMetadata'],
): string | undefined {
  const bfl = providerMetadata.blackForestLabs;

  if (!bfl || !isJSONArray(bfl.videos)) {
    return undefined;
  }

  const [first] = bfl.videos;

  if (!isJSONObject(first)) {
    return undefined;
  }

  return typeof first.draftCache === 'string' ? first.draftCache : undefined;
}
