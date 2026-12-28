import { config } from '@repo/config';
import { logger } from '@repo/logger';
import {
  embeddingProviderIdSchema,
  languageProviderIdSchema,
  type ProviderId,
} from './provider-ids';
import { listMissingProviderEnvVars } from './provider-settings';

/** A feature that runs on a model the operator chooses. */
export type ModelFeature = 'chat-titles' | 'email-sorting' | 'embeddings';

interface FeatureModelSetup {
  offNotice: string;
  configuredProvider: () => string;
  providerIds: readonly ProviderId[];
  providerEnvVar: string;
  /** The env vars that move the feature to another provider. */
  choiceEnvVars: string;
}

const FEATURE_MODEL_SETUPS: Record<ModelFeature, FeatureModelSetup> = {
  'chat-titles': {
    offNotice: 'Chat titles are off',
    configuredProvider: () => config.chatTitleModelProvider,
    providerIds: languageProviderIdSchema.options,
    providerEnvVar: 'CHAT_TITLE_MODEL_PROVIDER',
    choiceEnvVars: 'CHAT_TITLE_MODEL_PROVIDER and CHAT_TITLE_MODEL',
  },
  'email-sorting': {
    offNotice: 'Email sorting is off',
    configuredProvider: () => config.emailClassifyModelProvider,
    providerIds: languageProviderIdSchema.options,
    providerEnvVar: 'EMAIL_CLASSIFY_MODEL_PROVIDER',
    choiceEnvVars: 'EMAIL_CLASSIFY_MODEL_PROVIDER and EMAIL_CLASSIFY_MODEL',
  },
  embeddings: {
    offNotice: 'Document search is off',
    configuredProvider: () => config.embeddingProfile,
    providerIds: embeddingProviderIdSchema.options,
    providerEnvVar: 'EMBEDDING_PROFILE',
    choiceEnvVars: 'EMBEDDING_PROFILE',
  },
};

function warnIfFeatureModelUnusable(feature: ModelFeature): void {
  const setup = FEATURE_MODEL_SETUPS[feature];
  const configured = setup.configuredProvider();
  const provider = setup.providerIds.find((id) => id === configured);

  if (!provider) {
    logger.warn(
      `${setup.offNotice}: provider "${configured}" is not supported. Set ` +
        `${setup.providerEnvVar} to one of ${setup.providerIds.join(', ')}.`,
    );
    return;
  }

  const missing = listMissingProviderEnvVars(provider);
  if (missing.length === 0) return;

  logger.warn(
    `${setup.offNotice}: provider "${provider}" is not configured. Set ${missing.join(', ')}, ` +
      `or choose another provider with ${setup.choiceEnvVars}.`,
  );
}

/** Run before the app starts. These features are best-effort, so a broken setup only warns. */
export function checkFeatureModelsAtStartup(features: readonly ModelFeature[]): void {
  for (const feature of features) warnIfFeatureModelUnusable(feature);
}
