import type { generateImage } from 'ai';

export type ProviderOptions = Parameters<typeof generateImage>[0]['providerOptions'];

/**
 * The SDK wants Record<string, JSONObject>, but the typed vendor options have no index signature.
 * Each caller keeps its `satisfies <VendorOptions>` check, this only bridges the index signature.
 */
export const toProviderOptions = (options: unknown): ProviderOptions => options as ProviderOptions;
