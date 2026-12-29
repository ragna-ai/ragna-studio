import { problemDetailsSchema, problemTypeUri } from '@repo/api-errors';
import { buildAgentToolset } from '@repo/ai';
import {
  createGenImageRecords,
  createMedia,
  createSocialPostMediaRecords,
  db,
} from '@repo/database';
import { account } from '@repo/database/schema';
import {
  expireConnectionAccessToken,
  failVendorEndpoint,
  LINKEDIN_ENDPOINTS,
  rejectProviderRefresh,
  resetProviderMocks,
  seedAuthenticatedUser,
  seedLinkedinConnection,
  truncateAllTables,
  vendorRequestsTo,
} from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { app } from '../../src/app';
import { stubToolExecutionOptions } from '../stub-tool-execution-options';

// social-post.
// Auth/authorization are covered exhaustively in test/auth/
// and test/workspace/workspace-authorization.test.ts; this file only checks
// the social-post feature's own behavior. CRUD needs no mock at all;
// `/publish` runs the real LinkedIn publisher against the vendor HTTP fake
// (@repo/testing's linkedin.routes.ts).

// userId, workspaceId and deletedAt never leave the API, so the schemas are strict.
const postSchema = z
  .object({
    id: z.string(),
    platform: z.string(),
    content: z.string(),
    contentVersion: z.number(),
    status: z.enum(['draft', 'published', 'failed']),
    source: z.string(),
    externalId: z.string().nullable(),
    externalUrl: z.string().nullable(),
    publishedAt: z.string().nullable(),
    publishError: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
    media: z.array(
      z.strictObject({
        id: z.string(),
        storageKey: z.string(),
        mimeType: z.string(),
        altText: z.string().nullable(),
        sortOrder: z.number(),
        imageUrl: z.string(),
      }),
    ),
    connection: z
      .object({
        id: z.string(),
        externalEmail: z.string().nullable(),
        displayName: z.string().nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();

const postBodySchema = z.object({ commentary: z.string(), author: z.string() });

const postResponseSchema = z.strictObject({ post: postSchema });
const listResponseSchema = z.strictObject({
  posts: z.array(postSchema),
  meta: z.strictObject({ totalCount: z.number() }),
});

async function createDraft(cookieHeader: string, workspaceId: string, content = 'Draft content') {
  const response = await app.request(`/workspace/${workspaceId}/social-post`, {
    method: 'POST',
    headers: { cookie: cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify({ content }),
  });
  return postResponseSchema.parse(await response.json()).post;
}

describe('GET /workspace/:workspaceId/social-post', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('rejects the request when no session cookie is sent', async () => {
    const response = await app.request('/workspace/any-workspace-id/social-post');

    expect(response.status).toBe(StatusCodes.UNAUTHORIZED);
  });

  test('starts empty for a new workspace', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();

    const response = await app.request(`/workspace/${workspaceId}/social-post`, {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = listResponseSchema.parse(await response.json());
    expect(body.posts).toEqual([]);
  });
});

describe('POST /workspace/:workspaceId/social-post', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('creates a draft and it shows up in the list', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();

    const created = await createDraft(cookieHeader, workspaceId, 'Hello LinkedIn');
    expect(created.status).toBe('draft');
    expect(created.content).toBe('Hello LinkedIn');

    const listResponse = await app.request(`/workspace/${workspaceId}/social-post`, {
      headers: { cookie: cookieHeader },
    });
    const body = listResponseSchema.parse(await listResponse.json());
    expect(body.posts.map((post) => post.id)).toEqual([created.id]);
  });
});

describe('PATCH /workspace/:workspaceId/social-post/:socialPostId', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('edits a draft', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const created = await createDraft(cookieHeader, workspaceId);

    const response = await app.request(`/workspace/${workspaceId}/social-post/${created.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Updated content' }),
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = postResponseSchema.parse(await response.json());
    expect(body.post.content).toBe('Updated content');
  });

  test('404s for a post id that does not exist', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();

    const response = await app.request(
      `/workspace/${workspaceId}/social-post/019fb2d8-0000-7000-8000-000000000000`,
      {
        method: 'PATCH',
        headers: { cookie: cookieHeader, 'content-type': 'application/json' },
        body: JSON.stringify({ content: 'Updated content' }),
      },
    );

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
  });
});

describe('DELETE /workspace/:workspaceId/social-post/:socialPostId', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('removes the draft from the list', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const created = await createDraft(cookieHeader, workspaceId);

    const deleteResponse = await app.request(
      `/workspace/${workspaceId}/social-post/${created.id}`,
      { method: 'DELETE', headers: { cookie: cookieHeader } },
    );
    expect(deleteResponse.status).toBe(StatusCodes.NO_CONTENT);
    expect(await deleteResponse.text()).toBe('');

    const listResponse = await app.request(`/workspace/${workspaceId}/social-post`, {
      headers: { cookie: cookieHeader },
    });
    const body = listResponseSchema.parse(await listResponse.json());
    expect(body.posts).toEqual([]);
  });
});

describe('POST /workspace/:workspaceId/social-post/:socialPostId/publish', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('answers a linkedin-not-connected problem when no LinkedIn account is linked', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const created = await createDraft(cookieHeader, workspaceId, 'Ready to publish');

    const response = await app.request(
      `/workspace/${workspaceId}/social-post/${created.id}/publish`,
      { method: 'POST', headers: { cookie: cookieHeader } },
    );

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    const body = problemDetailsSchema.parse(await response.json());
    expect(body.type).toBe(problemTypeUri('linkedin-not-connected'));
    expect(vendorRequestsTo(LINKEDIN_ENDPOINTS.createPost)).toHaveLength(0);
  });

  test('publishes the text through LinkedIn and flips the post to published', async () => {
    const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
    await seedLinkedinConnection({ userId });
    const created = await createDraft(cookieHeader, workspaceId, 'Ready to publish');

    const response = await app.request(
      `/workspace/${workspaceId}/social-post/${created.id}/publish`,
      { method: 'POST', headers: { cookie: cookieHeader } },
    );

    expect(response.status).toBe(StatusCodes.OK);
    const body = postResponseSchema.parse(await response.json());
    expect(body.post.status).toBe('published');
    const [createRequest] = vendorRequestsTo(LINKEDIN_ENDPOINTS.createPost);
    expect(vendorRequestsTo(LINKEDIN_ENDPOINTS.createPost)).toHaveLength(1);
    expect(
      createRequest ? postBodySchema.parse(JSON.parse(createRequest.body ?? '{}')) : null,
    ).toMatchObject({ commentary: 'Ready to publish' });
  });

  test('publishes with the token and profile of the LinkedIn connection and records the account used', async () => {
    const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { connection, accessToken } = await seedLinkedinConnection({
      userId,
      externalEmail: 'anna@brand.example',
    });
    const created = await createDraft(cookieHeader, workspaceId, 'Ready to publish');
    const media = await createMedia({
      ownerWorkspaceId: workspaceId,
      bucket: 'images',
      storageKey: `${userId}/social/photo.png`,
      filename: 'photo.png',
      mimeType: 'image/png',
      size: 10,
      origin: 'uploaded',
    });
    await createSocialPostMediaRecords([
      {
        socialPostId: created.id,
        mediaId: media.id,
        mimeType: 'image/png',
        origin: 'upload',
        sortOrder: 0,
      },
    ]);

    const response = await app.request(
      `/workspace/${workspaceId}/social-post/${created.id}/publish`,
      { method: 'POST', headers: { cookie: cookieHeader } },
    );

    expect(response.status).toBe(StatusCodes.OK);
    const [createRequest] = vendorRequestsTo(LINKEDIN_ENDPOINTS.createPost);
    expect(createRequest?.headers.get('Authorization')).toBe(`Bearer ${accessToken}`);
    expect(createRequest?.headers.get('LinkedIn-Version')).toMatch(/^\d{6}$/);
    expect(
      createRequest ? postBodySchema.parse(JSON.parse(createRequest.body ?? '{}')) : null,
    ).toMatchObject({ author: `urn:li:person:${connection.externalAccountId}` });
    const body = postResponseSchema.parse(await response.json());
    expect(body.post.connection).toEqual({
      id: connection.id,
      externalEmail: 'anna@brand.example',
      displayName: null,
    });
    expect(body.post.media.map((item) => item.storageKey)).toEqual([media.storageKey]);

    const listResponse = await app.request(`/workspace/${workspaceId}/social-post`, {
      headers: { cookie: cookieHeader },
    });
    const list = listResponseSchema.parse(await listResponse.json());
    expect(list.posts[0]?.connection?.id).toBe(connection.id);
  });

  test('refreshes an expired LinkedIn token before publishing', async () => {
    const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { connection } = await seedLinkedinConnection({ userId });
    await expireConnectionAccessToken({ connectionId: connection.id });
    const created = await createDraft(cookieHeader, workspaceId, 'Ready to publish');

    const response = await app.request(
      `/workspace/${workspaceId}/social-post/${created.id}/publish`,
      { method: 'POST', headers: { cookie: cookieHeader } },
    );

    expect(response.status).toBe(StatusCodes.OK);
    const [createRequest] = vendorRequestsTo(LINKEDIN_ENDPOINTS.createPost);
    expect(createRequest?.headers.get('Authorization')).toBe('Bearer refreshed-access-token');
  });

  test('asks to connect LinkedIn again when the connection is rejected and keeps the draft', async () => {
    const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { connection } = await seedLinkedinConnection({ userId });
    await expireConnectionAccessToken({ connectionId: connection.id });
    rejectProviderRefresh('linkedin');
    const created = await createDraft(cookieHeader, workspaceId, 'Ready to publish');

    const response = await app.request(
      `/workspace/${workspaceId}/social-post/${created.id}/publish`,
      { method: 'POST', headers: { cookie: cookieHeader } },
    );

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    const body = problemDetailsSchema.parse(await response.json());
    expect(body.type).toBe(problemTypeUri('linkedin-not-connected'));
    expect(vendorRequestsTo(LINKEDIN_ENDPOINTS.createPost)).toHaveLength(0);
    const getResponse = await app.request(`/workspace/${workspaceId}/social-post/${created.id}`, {
      headers: { cookie: cookieHeader },
    });
    expect(postResponseSchema.parse(await getResponse.json()).post.status).toBe('draft');
  });

  test('does not publish with a LinkedIn sign-in account that has no connection', async () => {
    const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
    await db.insert(account).values({
      userId,
      accountId: 'linkedin-person',
      providerId: 'linkedin',
      accessToken: 'sign-in-access-token',
      scope: 'openid,profile,email,w_member_social',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const created = await createDraft(cookieHeader, workspaceId, 'Ready to publish');

    const response = await app.request(
      `/workspace/${workspaceId}/social-post/${created.id}/publish`,
      { method: 'POST', headers: { cookie: cookieHeader } },
    );

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    expect(vendorRequestsTo(LINKEDIN_ENDPOINTS.createPost)).toHaveLength(0);
  });

  test('rejects publishing a draft with empty content', async () => {
    const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
    await seedLinkedinConnection({ userId });
    const created = await createDraft(cookieHeader, workspaceId, '');

    const response = await app.request(
      `/workspace/${workspaceId}/social-post/${created.id}/publish`,
      { method: 'POST', headers: { cookie: cookieHeader } },
    );

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    expect(vendorRequestsTo(LINKEDIN_ENDPOINTS.createPost)).toHaveLength(0);
  });

  test('marks the post failed when LinkedIn rejects the post', async () => {
    const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
    await seedLinkedinConnection({ userId });
    const created = await createDraft(cookieHeader, workspaceId, 'Ready to publish');

    failVendorEndpoint(LINKEDIN_ENDPOINTS.createPost, { status: 400 });

    const publishResponse = await app.request(
      `/workspace/${workspaceId}/social-post/${created.id}/publish`,
      { method: 'POST', headers: { cookie: cookieHeader } },
    );
    expect(publishResponse.status).toBe(StatusCodes.INTERNAL_SERVER_ERROR);

    const getResponse = await app.request(`/workspace/${workspaceId}/social-post/${created.id}`, {
      headers: { cookie: cookieHeader },
    });
    const body = postResponseSchema.parse(await getResponse.json());
    expect(body.post.status).toBe('failed');
  });
});

describe('linkedinDraft tool image attachments', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('stores the mime type of the attached gen image', async () => {
    const { userId, workspaceId } = await seedAuthenticatedUser();
    const media = await createMedia({
      ownerWorkspaceId: workspaceId,
      bucket: 'images',
      storageKey: `${userId}/images/generated/photo.jpg`,
      filename: 'photo.jpg',
      mimeType: 'image/jpeg',
      size: 10,
      origin: 'generated',
    });
    const [genImage] = await createGenImageRecords([
      {
        userId,
        workspaceId,
        mediaId: media.id,
        status: 'completed',
        prompt: 'a red bicycle',
        provider: 'bfl',
        model: 'flux-3-image',
      },
    ]);
    if (!genImage) {
      throw new Error('Gen image was not created');
    }
    const tools = buildAgentToolset([{ id: 'linkedinDraft' }], {
      userId,
      agentId: 'agent-1',
      workspaceId,
    });

    await tools.linkedinDraft?.execute?.(
      { text: 'Hello', imageIds: [genImage.id] },
      stubToolExecutionOptions,
    );

    const attached = await db.query.socialPostMedia.findMany();
    expect(attached.map((item) => item.mimeType)).toEqual(['image/jpeg']);
  });
});
