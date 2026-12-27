import {
  resetProviderMocks,
  seedAuthenticatedUser,
  truncateAllTables,
  uploadObjectBufferMock,
} from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { app } from '../../src/app';
import { expectValidationProblem } from '../expect-validation-problem';

const ALT_TEXT_LIMIT = 4_086;

const createdSchema = z.object({ post: z.object({ id: z.string() }) });
const uploadedSchema = z.strictObject({
  media: z.strictObject({
    id: z.string(),
    storageKey: z.string(),
    mimeType: z.string(),
    altText: z.string().nullable(),
    sortOrder: z.number(),
    imageUrl: z.string(),
  }),
});
const postSchema = z.object({ post: z.object({ media: z.array(z.object({ id: z.string() })) }) });

async function seedDraft() {
  const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
  const basePath = `/workspace/${workspaceId}/social-post`;
  const response = await app.request(basePath, {
    method: 'POST',
    headers: { cookie: cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify({ content: 'Draft' }),
  });
  const { post } = createdSchema.parse(await response.json());
  return { cookieHeader, postPath: `${basePath}/${post.id}` };
}

function uploadImage(postPath: string, cookieHeader: string, altText: string) {
  const formData = new FormData();
  formData.append('file', new File(['png'], 'image.png', { type: 'image/png' }));
  formData.append('altText', altText);
  return app.request(`${postPath}/media`, {
    method: 'POST',
    headers: { cookie: cookieHeader },
    body: formData,
  });
}

describe('POST /workspace/:workspaceId/social-post/:socialPostId/media alt text', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('accepts an alt text at the limit', async () => {
    const { cookieHeader, postPath } = await seedDraft();

    const response = await uploadImage(postPath, cookieHeader, 'a'.repeat(ALT_TEXT_LIMIT));

    expect(response.status).toBe(StatusCodes.CREATED);
    uploadedSchema.parse(await response.json());
  });

  test('rejects an alt text over the limit and stores nothing', async () => {
    const { cookieHeader, postPath } = await seedDraft();

    const response = await uploadImage(postPath, cookieHeader, 'a'.repeat(ALT_TEXT_LIMIT + 1));

    await expectValidationProblem(response, { pointer: '#/altText', rule: 'too_big' });
    expect(uploadObjectBufferMock).not.toHaveBeenCalled();
    const stored = await app.request(postPath, { headers: { cookie: cookieHeader } });
    expect(postSchema.parse(await stored.json()).post.media).toEqual([]);
  });
});

describe('PATCH /workspace/:workspaceId/social-post/:socialPostId/media/:mediaId', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('returns the image with its new alt text', async () => {
    const { cookieHeader, postPath } = await seedDraft();
    const uploaded = await uploadImage(postPath, cookieHeader, 'A chart');
    const { media } = uploadedSchema.parse(await uploaded.json());

    const response = await app.request(`${postPath}/media/${media.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ altText: 'A bar chart' }),
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = uploadedSchema.parse(await response.json());
    expect(body.media).toEqual({
      id: media.id,
      storageKey: media.storageKey,
      mimeType: 'image/png',
      altText: 'A bar chart',
      sortOrder: 0,
      imageUrl: media.imageUrl,
    });
  });
});

describe('DELETE /workspace/:workspaceId/social-post/:socialPostId/media/:mediaId', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('removes the image from the draft', async () => {
    const { cookieHeader, postPath } = await seedDraft();
    const uploaded = await uploadImage(postPath, cookieHeader, 'A chart');
    const { media } = uploadedSchema.parse(await uploaded.json());

    const response = await app.request(`${postPath}/media/${media.id}`, {
      method: 'DELETE',
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.NO_CONTENT);
    expect(await response.text()).toBe('');
    const stored = await app.request(postPath, { headers: { cookie: cookieHeader } });
    expect(postSchema.parse(await stored.json()).post.media).toEqual([]);
  });
});
