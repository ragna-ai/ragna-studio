import { checkEnvConfiguredAiFeatures } from '@repo/ai-core';
import { config } from '@repo/config';
import { logger } from '@repo/logger';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import type { Mock } from 'bun:test';
import { overrideConfig, restoreConfig } from './config-override';

const PROVIDER_KEY = 'test-provider-key';

describe('checking the email sorting model at startup', () => {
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
    restoreConfig();
    warnLog.mockClear();
  });

  test('warns once, naming the provider and the env vars, when the provider has no key', () => {
    overrideConfig('emailClassifyModelProvider', 'anthropic');
    useSecrets({});

    checkEnvConfiguredAiFeatures(['email-sorting']);

    expect(warnings()).toEqual([
      'Email sorting is off: provider "anthropic" is not configured. Set ANTHROPIC_API_KEY, or choose another provider with EMAIL_CLASSIFY_MODEL_PROVIDER and EMAIL_CLASSIFY_MODEL.',
    ]);
  });

  test('names only the settings that are missing', () => {
    overrideConfig('emailClassifyModelProvider', 'google-vertex');
    overrideConfig('googleVertexProjectId', '');
    overrideConfig('googleVertexLocation', '');
    useSecrets({ GOOGLE_VERTEX_PRIVATE_KEY: PROVIDER_KEY });

    checkEnvConfiguredAiFeatures(['email-sorting']);

    const [warning] = warnings();
    expect(warning).toContain(
      'Set GOOGLE_VERTEX_PROJECT_ID, GOOGLE_VERTEX_LOCATION, GOOGLE_VERTEX_CLIENT_EMAIL, or',
    );
    expect(warning).not.toContain(PROVIDER_KEY);
  });

  test('names the base URL when local-llm has none', () => {
    overrideConfig('emailClassifyModelProvider', 'local-llm');
    overrideConfig('localLlmApiBaseUrl', '');
    useSecrets({});

    checkEnvConfiguredAiFeatures(['email-sorting']);

    const [warning] = warnings();
    expect(warning).toContain('Set LOCAL_LLM_API_BASE_URL, or');
  });

  test('warns for an unsupported provider id and does not throw', () => {
    overrideConfig('emailClassifyModelProvider', 'bfl');
    useSecrets({});

    checkEnvConfiguredAiFeatures(['email-sorting']);

    expect(warnings()).toEqual([
      'Email sorting is off: provider "bfl" is not supported. Set EMAIL_CLASSIFY_MODEL_PROVIDER to one of anthropic, google-genai, google-vertex, openai, mistral, local-llm.',
    ]);
  });

  test('stays silent when the provider has a key', () => {
    overrideConfig('emailClassifyModelProvider', 'openai');
    useSecrets({ OPENAI_API_KEY: PROVIDER_KEY });

    checkEnvConfiguredAiFeatures(['email-sorting']);

    expect(warnings()).toEqual([]);
  });

  test('stays silent for local-llm with a base URL and no key', () => {
    overrideConfig('emailClassifyModelProvider', 'local-llm');
    overrideConfig('localLlmApiBaseUrl', 'http://localhost:1234/v1');
    useSecrets({});

    checkEnvConfiguredAiFeatures(['email-sorting']);

    expect(warnings()).toEqual([]);
  });
});
