import { config } from '@repo/config';
import type { ProviderId } from './provider-ids';

/** The values each provider can't work without, keyed by env var name. */
const REQUIRED_PROVIDER_ENV_VARS: Record<ProviderId, () => Record<string, string>> = {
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
  bfl: () => ({ BFL_API_KEY: config.getSecret('BFL_API_KEY') }),
  'openai-compatible': () => ({ EMBEDDING_API_BASE_URL: config.embeddingApiBaseUrl }),
};

/** Env var names still to set before the provider can be called. */
export function listMissingProviderEnvVars(provider: ProviderId): string[] {
  return Object.entries(REQUIRED_PROVIDER_ENV_VARS[provider]())
    .filter(([, value]) => !value)
    .map(([envVar]) => envVar);
}
