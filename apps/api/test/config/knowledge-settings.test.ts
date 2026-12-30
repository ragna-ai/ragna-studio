import { ConfigService } from '@repo/config';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import type { Mock } from 'bun:test';

const KNOWLEDGE_ENV_KEYS = [
  'KNOWLEDGE_ENGINE',
  'EMBEDDING_PROFILE',
  'EMBEDDING_MODEL',
  'EMBEDDING_DIMENSIONS',
  'EMBEDDING_API_BASE_URL',
  'EMBEDDING_API_KEY',
] as const;

type KnowledgeEnvKey = (typeof KNOWLEDGE_ENV_KEYS)[number];

describe('ConfigService knowledge settings', () => {
  const originalEnv = new Map<KnowledgeEnvKey, string | undefined>();
  let errorLog: Mock<typeof console.error>;

  function setEnv(values: Partial<Record<KnowledgeEnvKey, string>>) {
    for (const key of KNOWLEDGE_ENV_KEYS) {
      const value = values[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }

  function loggedText(): string {
    return errorLog.mock.calls.flat().map(String).join('\n');
  }

  beforeEach(() => {
    for (const key of KNOWLEDGE_ENV_KEYS) originalEnv.set(key, process.env[key]);
    errorLog = spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    for (const key of KNOWLEDGE_ENV_KEYS) {
      const value = originalEnv.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    errorLog.mockRestore();
  });

  test('defaults to the ragna engine with the openai embedding profile', () => {
    setEnv({});

    const settings = new ConfigService();

    expect(settings.knowledgeEngine).toBe('ragna');
    expect(settings.embeddingProfile).toBe('openai');
  });

  test('empty engine and profile values fall back to the defaults', () => {
    setEnv({ KNOWLEDGE_ENGINE: '', EMBEDDING_PROFILE: '' });

    const settings = new ConfigService();

    expect(settings.knowledgeEngine).toBe('ragna');
    expect(settings.embeddingProfile).toBe('openai');
  });

  test('an unknown knowledge engine fails at start and names the setting', () => {
    setEnv({ KNOWLEDGE_ENGINE: 'azure-typo' });

    expect(() => new ConfigService()).toThrow();
    expect(loggedText()).toContain('KNOWLEDGE_ENGINE');
  });

  test('an unknown embedding profile fails at start and names the setting', () => {
    setEnv({ EMBEDDING_PROFILE: 'cohere' });

    expect(() => new ConfigService()).toThrow();
    expect(loggedText()).toContain('EMBEDDING_PROFILE');
  });

  test('the openai-compatible profile without a model fails and names the setting', () => {
    setEnv({
      EMBEDDING_PROFILE: 'openai-compatible',
      EMBEDDING_API_BASE_URL: 'http://localhost:1234/v1',
      EMBEDDING_DIMENSIONS: '768',
    });

    expect(() => new ConfigService()).toThrow();
    expect(loggedText()).toContain('EMBEDDING_MODEL');
  });

  test('the openai-compatible profile without dimensions or base URL names both settings', () => {
    setEnv({ EMBEDDING_PROFILE: 'openai-compatible', EMBEDDING_MODEL: 'nomic-embed-text' });

    expect(() => new ConfigService()).toThrow();
    expect(loggedText()).toContain('EMBEDDING_DIMENSIONS');
    expect(loggedText()).toContain('EMBEDDING_API_BASE_URL');
  });

  test('a complete openai-compatible profile is accepted and redacts its key', () => {
    setEnv({
      EMBEDDING_PROFILE: 'openai-compatible',
      EMBEDDING_MODEL: 'nomic-embed-text',
      EMBEDDING_DIMENSIONS: '768',
      EMBEDDING_API_BASE_URL: 'http://localhost:1234/v1',
      EMBEDDING_API_KEY: 'sk-local',
    });

    const settings = new ConfigService();

    expect(settings.embeddingModel).toBe('nomic-embed-text');
    expect(settings.embeddingDimensions).toBe(768);
    expect(settings.toSafeObject().EMBEDDING_API_KEY).toBe('***REDACTED***');
  });
});
