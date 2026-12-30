import { checkEnvConfiguredAiFeatures } from '@repo/ai-core';
import { config } from '@repo/config';
import { logger } from '@repo/logger';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import type { Mock } from 'bun:test';

describe('checking the chat title model at startup', () => {
  const warnLog = spyOn(logger, 'warn');
  let secretSpy: Mock<typeof config.getSecret> | undefined;

  function useSecrets(secrets: Record<string, string>): void {
    secretSpy = spyOn(config, 'getSecret').mockImplementation((key) => secrets[key] ?? '');
  }

  function useTitleProvider(provider: string): void {
    Object.defineProperty(config, 'chatTitleModelProvider', {
      get: () => provider,
      configurable: true,
    });
  }

  function warnings(): string[] {
    return warnLog.mock.calls.map((call) => call.map(String).join(' '));
  }

  afterEach(() => {
    secretSpy?.mockRestore();
    Reflect.deleteProperty(config, 'chatTitleModelProvider');
    warnLog.mockClear();
  });

  test('warns once, naming the feature, the setting and how to choose another provider', () => {
    useTitleProvider('anthropic');
    useSecrets({});

    checkEnvConfiguredAiFeatures(['chat-titles']);

    expect(warnings()).toEqual([
      'Chat titles are off: provider "anthropic" is not configured. Set ANTHROPIC_API_KEY, or choose another provider with CHAT_TITLE_MODEL_PROVIDER and CHAT_TITLE_MODEL.',
    ]);
  });

  test('lists the valid values for an unknown provider', () => {
    useTitleProvider('local-lm');
    useSecrets({});

    checkEnvConfiguredAiFeatures(['chat-titles']);

    expect(warnings()).toEqual([
      'Chat titles are off: provider "local-lm" is not supported. Set CHAT_TITLE_MODEL_PROVIDER to one of anthropic, google-genai, google-vertex, openai, mistral, local-llm.',
    ]);
  });

  test('stays silent when the provider has a key', () => {
    useTitleProvider('openai');
    useSecrets({ OPENAI_API_KEY: 'test-provider-key' });

    checkEnvConfiguredAiFeatures(['chat-titles']);

    expect(warnings()).toEqual([]);
  });
});
