import { getGenVideoById } from '@repo/database';
import { GEN_VIDEO_JOB } from '@repo/queue';
import {
  resetProviderMocks,
  truncateAllTables,
  uploadObjectBufferMock,
  videoModelGenerateMock,
} from '@repo/testing';
import { logger } from '@repo/logger';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { processGenVideoJob } from '../../src/processors/gen-video.processor';
import { seedGenVideo } from '../support/generation-fixtures';
import type { SeedGenVideoParams } from '../support/generation-fixtures';
import { buildJob } from '../support/job';

const originalFetch = globalThis.fetch;
const DRAFT_CACHE_URL = 'https://bfl.example/draft-cache.bin';

async function runVideo(params: SeedGenVideoParams) {
  const { row } = await seedGenVideo(params);
  await processGenVideoJob(buildJob({ name: GEN_VIDEO_JOB, data: { genVideoId: row.id } }));
  return { row, options: videoModelGenerateMock.mock.calls[0]?.[0] };
}

describe('video generation provider options', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test('bfl standard sends the hd tier, the ratio and no draft flag', async () => {
    const { options } = await runVideo({
      provider: 'bfl',
      aspectRatio: '21:9',
      resolution: '720p',
    });

    expect(options?.providerOptions).toEqual({
      blackForestLabs: { resolution: 'hd', aspectRatio: '21:9' },
    });
    expect(options?.seed).toBeUndefined();
    expect(options?.image).toBeUndefined();
  });

  test('bfl standard maps 1080p to the fhd tier and defaults to 16:9', async () => {
    const { options } = await runVideo({ provider: 'bfl', resolution: '1080p' });

    expect(options?.providerOptions).toEqual({
      blackForestLabs: { resolution: 'fhd', aspectRatio: '16:9' },
    });
  });

  test('bfl draft sets the draft flag and keeps the draft cache bundle', async () => {
    videoModelGenerateMock.mockImplementationOnce(() =>
      Promise.resolve({
        videos: [{ type: 'binary', data: new Uint8Array([0, 0, 0, 24]), mediaType: 'video/mp4' }],
        warnings: [],
        response: { timestamp: new Date(), modelId: 'flux-3-video', headers: undefined },
        providerMetadata: { blackForestLabs: { videos: [{ draftCache: DRAFT_CACHE_URL }] } },
      }),
    );
    const fetchMock = spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3])),
    );

    const { row, options } = await runVideo({ provider: 'bfl', isDraft: true });

    expect(options?.providerOptions).toEqual({
      blackForestLabs: { resolution: 'hd', aspectRatio: '16:9', draft: true },
    });
    expect(fetchMock).toHaveBeenCalledWith(DRAFT_CACHE_URL);
    const updated = await getGenVideoById({ id: row.id });
    expect(updated?.draftCacheKey).toEndWith('.bin');
    const draftUpload = uploadObjectBufferMock.mock.calls.find(([params]) =>
      params.key.endsWith('.bin'),
    );
    expect(draftUpload?.[0].key).toBe(updated?.draftCacheKey ?? '');
    expect(draftUpload?.[0].contentType).toBe('application/octet-stream');
  });

  test('bfl draft without a draft cache url in the response fails the row', async () => {
    const { row } = await seedGenVideo({ provider: 'bfl', isDraft: true });

    const run = processGenVideoJob(buildJob({ name: GEN_VIDEO_JOB, data: { genVideoId: row.id } }));

    await expect(run).rejects.toThrow('no draftCache URL');
  });

  test('bfl enhance replays the parent draft cache as base64 and nothing else', async () => {
    const { row: parent } = await seedGenVideo({
      provider: 'bfl',
      isDraft: true,
      status: 'completed',
      draftCacheKey: 'drafts/parent.bin',
    });

    const { options } = await runVideo({ provider: 'bfl', parentGenVideoId: parent.id });

    const fakeBundle = 'fake object bytes from storage-provider.mock.ts';
    expect(options?.providerOptions).toEqual({
      blackForestLabs: { draftCache: Buffer.from(fakeBundle).toString('base64') },
    });
    expect(options?.prompt).toBe('a drone shot over a city');
  });

  test('veo sends ratio, resolution, seed and negative prompt', async () => {
    const { options } = await runVideo({
      provider: 'google-vertex',
      model: 'veo-3.1-generate-001',
      aspectRatio: '16:9',
      resolution: '1080p',
      seed: 99,
      negativePrompt: 'no text',
    });

    expect(options?.aspectRatio).toBe('16:9');
    expect(options?.resolution).toBe('1920x1080');
    expect(options?.seed).toBe(99);
    expect(options?.providerOptions).toEqual({ vertex: { negativePrompt: 'no text' } });
  });

  test('veo sends no provider options without a negative prompt', async () => {
    const { options } = await runVideo({
      provider: 'google-vertex',
      model: 'veo-3.1-generate-001',
    });

    expect(options?.aspectRatio).toBe('16:9');
    expect(options?.resolution).toBe('1280x720');
    expect(options?.providerOptions).toEqual({});
  });

  test('veo falls back to 720p with a warning for 1080p in portrait', async () => {
    const warn = spyOn(logger, 'warn');
    warn.mockClear();

    const { options } = await runVideo({
      provider: 'google-vertex',
      model: 'veo-3.1-generate-001',
      aspectRatio: '9:16',
      resolution: '1080p',
    });

    expect(options?.aspectRatio).toBe('9:16');
    expect(options?.resolution).toBe('1280x720');
    expect(warn.mock.calls.map(([message]) => String(message))).toContain(
      'Resolution 1080p is not supported for aspect ratio 9:16, using 720p',
    );
    warn.mockRestore();
  });
});
