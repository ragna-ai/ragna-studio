import { config } from '@repo/config';
import type { LanguageProviderId } from './provider-ids';

/** The values each provider can't work without, keyed by env var name. */
const REQUIRED_SETTINGS: Record<LanguageProviderId, () => Record<string, string>> = {
  anthropic: () => ({ ANTHROPIC_API_KEY: config.getSecret('ANTHROPIC_API_KEY') }),
  'google-genai': () => ({ GOOGLE_GENAI_API_KEY: config.getSecret('GOOGLE_GENAI_API_KEY') }),
  'google-vertex': () => ({
    GOOGLE_VERTEX_PROJECT_ID: config.googleVertexProjectId,
    GOOGLE_VERTEX_LOCATION: config.googleVertexLocation,
    GOOGLE_VERTEX_CLIENT_EMAIL: config.getSecret('GOOGLE_VERTEX_CLIENT_EMAIL'),
    GOOGLE_VERTEX_PRIVATE_KEY: config.getSecret('GOOGLE_VERTEX_PRIVATE_KEY'),
  }),
  openai: () => ({ OPENAI_API_KEY: config.getSecret('OPENAI_API_KEY') }),
  mistral: () => ({ MISTRAL_API_KEY: config.getSecret('MISTRAL_API_KEY') }),
  'local-llm': () => ({ LOCAL_LLM_API_BASE_URL: config.localLlmApiBaseUrl }),
};

/** Env var names still to set before the provider can be called. */
export function listMissingProviderEnvVars(provider: LanguageProviderId): string[] {
  return Object.entries(REQUIRED_SETTINGS[provider]())
    .filter(([, value]) => !value)
    .map(([envVar]) => envVar);
}
