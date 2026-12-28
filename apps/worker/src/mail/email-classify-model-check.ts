import { languageProviderIdSchema, listMissingProviderEnvVars } from '@repo/ai-core';
import { config } from '@repo/config';
import { logger } from '@repo/logger';

/** Run before the worker starts. Sorting is best-effort, so a broken setup only warns. */
export function checkEmailClassifyModelAtStartup(): void {
  const configured = config.emailClassifyModelProvider;
  const provider = languageProviderIdSchema.safeParse(configured);

  if (!provider.success) {
    logger.warn(
      `Email sorting is off: provider "${configured}" is not supported. Set ` +
        `EMAIL_CLASSIFY_MODEL_PROVIDER to one of ${languageProviderIdSchema.options.join(', ')}.`,
    );
    return;
  }

  const missing = listMissingProviderEnvVars(provider.data);
  if (missing.length === 0) return;

  logger.warn(
    `Email sorting is off: provider "${provider.data}" is not configured. Set ${missing.join(', ')}, ` +
      'or choose another provider with EMAIL_CLASSIFY_MODEL_PROVIDER and EMAIL_CLASSIFY_MODEL.',
  );
}
