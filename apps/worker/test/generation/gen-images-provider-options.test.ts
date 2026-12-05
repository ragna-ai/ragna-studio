import { GEN_IMAGES_JOB } from '@repo/queue';
import { imageModelGenerateMock, resetProviderMocks, truncateAllTables } from '@repo/testing';
import { logger } from '@repo/logger';
import { beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { processGenImagesJob } from '../../src/processors/gen-images.processor';
import { seedGenImageBatch } from '../support/generation-fixtures';
import type { SeedGenImageBatchParams } from '../support/generation-fixtures';
import { buildJob } from '../support/job';

const VERTEX_SAFETY_SETTINGS = [
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
];

async function runBatch(params: SeedGenImageBatchParams) {
  const { rows } = await seedGenImageBatch(params);
  await processGenImagesJob(
    buildJob({ name: GEN_IMAGES_JOB, data: { genImageIds: rows.map((row) => row.id) } }),
  );
  return imageModelGenerateMock.mock.calls.map(([options]) => options);
}

describe('image generation provider options', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('vertex at 1K asks for 1K images, safety settings and one image per call', async () => {
    const calls = await runBatch({
      provider: 'google-vertex',
      count: 2,
      resolution: '1K',
      aspectRatio: '4:3',
    });

    expect(calls).toHaveLength(2);
    for (const options of calls) {
      expect(options?.n).toBe(1);
      expect(options?.aspectRatio).toBe('4:3');
      expect(options?.size).toBeUndefined();
      expect(options?.seed).toBeUndefined();
      expect(options?.providerOptions).toEqual({
        vertex: {
          imageConfig: { imageSize: '1K', personGeneration: 'ALLOW_ALL' },
          safetySettings: VERTEX_SAFETY_SETTINGS,
        },
      });
    }
  });

  test('vertex at 2K asks for 2K images', async () => {
    const [options] = await runBatch({ provider: 'google-vertex', count: 1, resolution: '2K' });

    expect(options?.providerOptions?.vertex).toMatchObject({
      imageConfig: { imageSize: '2K', personGeneration: 'ALLOW_ALL' },
    });
  });

  test('vertex drops a seed and a negative prompt with a warning each', async () => {
    const warn = spyOn(logger, 'warn');
    warn.mockClear();

    const [options] = await runBatch({
      provider: 'google-vertex',
      count: 1,
      seed: 7,
      negativePrompt: 'blurry',
    });

    expect(options?.seed).toBeUndefined();
    expect(JSON.stringify(options?.providerOptions)).not.toContain('blurry');
    const messages = warn.mock.calls.map(([message]) => String(message));
    expect(messages.some((message) => message.startsWith('negativePrompt dropped'))).toBe(true);
    expect(messages.some((message) => message.startsWith('Seed dropped'))).toBe(true);
    warn.mockRestore();
  });

  test('vertex without a seed or negative prompt logs no drop warning', async () => {
    const warn = spyOn(logger, 'warn');
    warn.mockClear();

    await runBatch({ provider: 'google-vertex', count: 1 });

    const messages = warn.mock.calls.map(([message]) => String(message));
    expect(messages.some((message) => message.includes('dropped'))).toBe(false);
    warn.mockRestore();
  });

  test('openai at 1K sends medium quality, png and the square size', async () => {
    const [options] = await runBatch({
      provider: 'openai',
      count: 1,
      resolution: '1K',
      aspectRatio: '1:1',
      seed: 5,
    });

    expect(options?.size).toBe('1024x1024');
    expect(options?.seed).toBe(5);
    expect(options?.aspectRatio).toBeUndefined();
    expect(options?.providerOptions).toEqual({
      openai: { quality: 'medium', outputFormat: 'png' },
    });
  });

  test('openai at 2K sends high quality and the landscape size for 16:9', async () => {
    const [options] = await runBatch({
      provider: 'openai',
      count: 1,
      resolution: '2K',
      aspectRatio: '16:9',
    });

    expect(options?.size).toBe('1536x1024');
    expect(options?.providerOptions).toEqual({
      openai: { quality: 'high', outputFormat: 'png' },
    });
  });

  test('openai maps 4:3 to the landscape size', async () => {
    const [options] = await runBatch({ provider: 'openai', count: 1, aspectRatio: '4:3' });

    expect(options?.size).toBe('1536x1024');
  });
});
