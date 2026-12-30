import { config } from '@repo/config';
import { logger } from '@repo/logger';
import { embeddingProviderIdSchema, languageProviderIdSchema } from './provider-ids';
import type { ProviderId } from './provider-ids';
import { listMissingProviderEnvVars } from './provider-env-vars';

/** An AI feature whose provider is set through env vars, not per agent. */
export type EnvConfiguredAiFeature = 'chat-titles' | 'email-sorting' | 'embeddings';

interface AiFeatureProviderSetup {
  offNotice: string;
  getConfiguredProvider: () => string;
  supportedProviderIds: readonly ProviderId[];
  providerEnvVar: string;
  /** The env vars that move the feature to another provider. */
  switchProviderEnvVars: string;
}

const AI_FEATURE_PROVIDER_SETUPS: Record<EnvConfiguredAiFeature, AiFeatureProviderSetup> = {
  'chat-titles': {
    offNotice: 'Chat titles are off',
    getConfiguredProvider: () => config.chatTitleModelProvider,
    supportedProviderIds: languageProviderIdSchema.options,
    providerEnvVar: 'CHAT_TITLE_MODEL_PROVIDER',
    switchProviderEnvVars: 'CHAT_TITLE_MODEL_PROVIDER and CHAT_TITLE_MODEL',
  },
  'email-sorting': {
    offNotice: 'Email sorting is off',
    getConfiguredProvider: () => config.emailClassifyModelProvider,
    supportedProviderIds: languageProviderIdSchema.options,
    providerEnvVar: 'EMAIL_CLASSIFY_MODEL_PROVIDER',
    switchProviderEnvVars: 'EMAIL_CLASSIFY_MODEL_PROVIDER and EMAIL_CLASSIFY_MODEL',
  },
  embeddings: {
    offNotice: 'Document search is off',
    getConfiguredProvider: () => config.embeddingProfile,
    supportedProviderIds: embeddingProviderIdSchema.options,
    providerEnvVar: 'EMBEDDING_PROFILE',
    switchProviderEnvVars: 'EMBEDDING_PROFILE',
  },
};

function warnIfProviderUnusable(feature: EnvConfiguredAiFeature): void {
  const setup = AI_FEATURE_PROVIDER_SETUPS[feature];
  const configured = setup.getConfiguredProvider();
  const provider = setup.supportedProviderIds.find((id) => id === configured);

  if (!provider) {
    logger.warn(
      `${setup.offNotice}: provider "${configured}" is not supported. Set ` +
        `${setup.providerEnvVar} to one of ${setup.supportedProviderIds.join(', ')}.`,
    );
    return;
  }

  const missing = listMissingProviderEnvVars(provider);
  if (missing.length === 0) return;

  logger.warn(
    `${setup.offNotice}: provider "${provider}" is not configured. Set ${missing.join(', ')}, ` +
      `or choose another provider with ${setup.switchProviderEnvVars}.`,
  );
}

/** Run before the app starts. These features are best-effort, so a broken setup only warns. */
export function checkEnvConfiguredAiFeatures(features: readonly EnvConfiguredAiFeature[]): void {
  for (const feature of features) warnIfProviderUnusable(feature);
}
