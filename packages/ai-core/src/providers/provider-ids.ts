import * as z from 'zod';

export const providerIdSchema = z.enum([
  'anthropic',
  'google-genai',
  'google-vertex',
  'openai',
  'mistral',
  'lm-studio',
  'bfl',
  'openai-compatible',
]);
export type ProviderId = z.infer<typeof providerIdSchema>;

export const languageProviderIdSchema = providerIdSchema.extract([
  'anthropic',
  'google-genai',
  'google-vertex',
  'openai',
  'mistral',
  'lm-studio',
]);
export type LanguageProviderId = z.infer<typeof languageProviderIdSchema>;

export const imageProviderIdSchema = providerIdSchema.extract(['bfl', 'google-vertex', 'openai']);
export type ImageProviderId = z.infer<typeof imageProviderIdSchema>;

export const videoProviderIdSchema = providerIdSchema.extract(['google-vertex', 'bfl']);
export type VideoProviderId = z.infer<typeof videoProviderIdSchema>;

export const embeddingProviderIdSchema = providerIdSchema.extract([
  'openai',
  'mistral',
  'openai-compatible',
]);
export type EmbeddingProviderId = z.infer<typeof embeddingProviderIdSchema>;
