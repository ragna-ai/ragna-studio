import { createAnthropic } from '@ai-sdk/anthropic';
import { createBlackForestLabs } from '@ai-sdk/black-forest-labs';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createVertex } from '@ai-sdk/google-vertex';
import type { GoogleVertexProvider } from '@ai-sdk/google-vertex';
import { createMistral } from '@ai-sdk/mistral';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ProviderV4 } from '@ai-sdk/provider';
import { config } from '@repo/config';
import { createProviderRegistry } from 'ai';
import type { ProviderId } from './provider-ids';

function createVertexProvider(): GoogleVertexProvider {
  return createVertex({
    baseURL: config.googleVertexApiBaseUrl,
    project: config.googleVertexProjectId,
    location: config.googleVertexLocation,
    googleAuthOptions: {
      credentials: {
        client_email: config.getSecret('GOOGLE_VERTEX_CLIENT_EMAIL'),
        private_key: config.getSecret('GOOGLE_VERTEX_PRIVATE_KEY'),
      },
    },
  });
}

/** Creates Vertex on its first model: its auth library logs a deprecation warning when created. */
function createLazyVertex() {
  let vertex: GoogleVertexProvider | undefined;
  const getVertex = () => (vertex ??= createVertexProvider());

  return {
    specificationVersion: 'v4',
    languageModel: (modelId: string) => getVertex().languageModel(modelId),
    embeddingModel: (modelId: string) => getVertex().embeddingModel(modelId),
    imageModel: (modelId: string) => getVertex().imageModel(modelId),
    videoModel: (modelId: string) => getVertex().videoModel(modelId),
  } satisfies ProviderV4 & Pick<GoogleVertexProvider, 'videoModel'>;
}

function buildProviderRegistry() {
  const providers = {
    anthropic: createAnthropic({
      baseURL: config.anthropicApiBaseUrl,
      apiKey: config.getSecret('ANTHROPIC_API_KEY'),
    }),
    'google-genai': createGoogleGenerativeAI({
      baseURL: config.googleGenAiApiBaseUrl,
      apiKey: config.getSecret('GOOGLE_GENAI_API_KEY'),
    }),
    'google-vertex': createLazyVertex(),
    openai: createOpenAI({
      baseURL: config.openAiApiBaseUrl,
      apiKey: config.getSecret('OPENAI_API_KEY'),
    }),
    mistral: createMistral({
      baseURL: config.mistralApiBaseUrl,
      apiKey: config.getSecret('MISTRAL_API_KEY'),
    }),
    'local-llm': createOpenAICompatible({
      name: 'local-llm',
      baseURL: config.localLlmApiBaseUrl,
      apiKey: config.getSecret('LOCAL_LLM_API_KEY') || undefined,
      // Without this the adapter leaves the JSON schema out of the request.
      supportsStructuredOutputs: true,
      // Without this streamed answers report no token counts.
      includeUsage: true,
    }),
    bfl: createBlackForestLabs({
      baseURL: config.bflApiBaseUrl,
      apiKey: config.getSecret('BFL_API_KEY'),
    }),
    'openai-compatible': createOpenAICompatible({
      name: 'embedding',
      baseURL: config.embeddingApiBaseUrl,
      apiKey: config.getSecret('EMBEDDING_API_KEY') || undefined,
    }),
  } satisfies Record<ProviderId, unknown>;

  return createProviderRegistry(providers);
}

let registry: ReturnType<typeof buildProviderRegistry> | undefined;

/** Built on first use so a test's module mocks apply and an import alone reads no config. */
export function getProviderRegistry() {
  registry ??= buildProviderRegistry();
  return registry;
}
