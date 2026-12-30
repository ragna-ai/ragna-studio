import type { generateImage } from 'ai';

export type ProviderOptions = Parameters<typeof generateImage>[0]['providerOptions'];

/** The typed vendor options have no index signature, which the SDK's JSONObject needs. */
export const toProviderOptions = (options: unknown): ProviderOptions => options as ProviderOptions;
