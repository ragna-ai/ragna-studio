import { checkEnvConfiguredAiFeatures } from '@repo/ai-core';
import { config } from '@repo/config';
import { logger } from '@repo/logger';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import type { Mock } from 'bun:test';

describe('checking the embedding model at startup', () => {
  const warnLog = spyOn(logger, 'warn');
  let secretSpy: Mock<typeof config.getSecret> | undefined;

  function useSecrets(secrets: Record<string, string>): void {
    secretSpy = spyOn(config, 'getSecret').mockImplementation((key) => secrets[key] ?? '');
  }

  function warnings(): string[] {
    return warnLog.mock.calls.map((call) => call.map(String).join(' '));
  }

  afterEach(() => {
    secretSpy?.mockRestore();
    Reflect.deleteProperty(config, 'embeddingProfile');
    warnLog.mockClear();
  });

  test('warns once that document search is off when the provider has no key', () => {
    useSecrets({});

    checkEnvConfiguredAiFeatures(['embeddings']);

    expect(warnings()).toEqual([
      'Document search is off: provider "openai" is not configured. Set OPENAI_API_KEY, or choose another provider with EMBEDDING_PROFILE.',
    ]);
  });

  test('names the key of the configured embedding profile', () => {
    Object.defineProperty(config, 'embeddingProfile', {
      get: () => 'mistral',
      configurable: true,
    });
    useSecrets({ OPENAI_API_KEY: 'test-provider-key' });

    checkEnvConfiguredAiFeatures(['embeddings']);

    const [warning] = warnings();
    expect(warning).toContain('Set MISTRAL_API_KEY, or');
  });

  test('stays silent when email sorting and embeddings are both set up', () => {
    useSecrets({ ANTHROPIC_API_KEY: 'test-anthropic', OPENAI_API_KEY: 'test-openai' });

    checkEnvConfiguredAiFeatures(['email-sorting', 'embeddings']);

    expect(warnings()).toEqual([]);
  });
});
