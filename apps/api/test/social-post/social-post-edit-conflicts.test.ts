import { db, sql } from '@repo/database';
import {
  resetProviderMocks,
  seedAuthenticatedUser,
  seedLinkedinConnection,
  truncateAllTables,
} from '@repo/testing';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { app } from '../../src/app';
import { expectEditConflict } from '../expect-edit-conflict';
import { holdLock, releaseHeldLocks, untilQueriesWait } from '../held-lock';

const postResponseSchema = z.object({
  post: z.object({
    id: z.string(),
    content: z.string(),
    contentVersion: z.number(),
    status: z.string(),
  }),
});

/** A new draft, seen by a client that loaded it at version 1. */
async function seedDraft() {
  const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
  const headers = { cookie: cookieHeader, 'content-type': 'application/json' };
  const collectionPath = `/workspace/${workspaceId}/social-post`;
  const createResponse = await app.request(collectionPath, {
    method: 'POST',
    headers,
    body: JSON.stringify({ content: 'A draft' }),
  });
  const { post } = postResponseSchema.parse(await createResponse.json());
  const path = `${collectionPath}/${post.id}`;

  const save = (body: Record<string, unknown>) =>
    app.request(path, { method: 'PATCH', headers, body: JSON.stringify(body) });
  const saved = async (body: Record<string, unknown>) => {
    const response = await save(body);
    expect(response.status).toBe(StatusCodes.OK);
    return postResponseSchema.parse(await response.json()).post;
  };
  const read = async () => {
    const response = await app.request(path, { headers });
    return postResponseSchema.parse(await response.json()).post;
  };
  const publish = async () => {
    await seedLinkedinConnection({ userId });
    const response = await app.request(`${path}/publish`, { method: 'POST', headers });
    expect(response.status).toBe(StatusCodes.OK);
  };

  return { postId: post.id, save, saved, read, publish };
}

describe('PATCH /workspace/:workspaceId/social-post/:socialPostId with an expected version', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  afterEach(async () => {
    await releaseHeldLocks();
  });

  test('a new draft starts at version 1 and only a changed text raises it', async () => {
    const { saved, read } = await seedDraft();
    expect((await read()).contentVersion).toBe(1);

    const unchanged = await saved({ content: 'A draft', expectedContentVersion: 1 });
    const changed = await saved({ content: 'My edit', expectedContentVersion: 1 });

    expect([unchanged.contentVersion, changed.contentVersion]).toEqual([1, 2]);
  });

  test('rejects a save based on an outdated text and keeps the stored one', async () => {
    const { save, saved, read } = await seedDraft();
    await saved({ content: 'Changed elsewhere' });

    const response = await save({ content: 'My edit', expectedContentVersion: 1 });

    await expectEditConflict(response, {
      field: 'content',
      text: 'Changed elsewhere',
      version: 2,
      isReplaceable: true,
    });
    expect((await read()).content).toBe('Changed elsewhere');
  });

  test('a save sent again after its answer was lost succeeds', async () => {
    const { saved } = await seedDraft();
    await saved({ content: 'My edit', expectedContentVersion: 1 });

    const post = await saved({ content: 'My edit', expectedContentVersion: 1 });

    expect(post.contentVersion).toBe(2);
  });

  test('a save without a version overwrites as before', async () => {
    const { saved } = await seedDraft();
    await saved({ content: 'Changed elsewhere' });

    const post = await saved({ content: 'My edit' });

    expect(post).toMatchObject({ content: 'My edit', contentVersion: 3 });
  });

  test('answers with the saved text and version when another save lands right after', async () => {
    const { postId, save, read } = await seedDraft();
    // Only the read after the write joins this table, so that read waits for the lock.
    const readGate = holdLock(sql`lock table social_post_media in access exclusive mode`);
    await readGate.applied;
    const response = save({ content: 'My edit', expectedContentVersion: 1 });
    await untilQueriesWait(1, ['relation']);
    await db.execute(
      sql`update social_posts set content = 'Later', content_version = content_version + 1 where id = ${postId}`,
    );
    await readGate.commit();

    const { post } = postResponseSchema.parse(await (await response).json());

    expect(post).toMatchObject({ content: 'My edit', contentVersion: 2 });
    expect(await read()).toMatchObject({ content: 'Later', contentVersion: 3 });
  });

  test.each([1, 7])(
    'a published post answers an unreplaceable conflict for expected version %i',
    async (expectedContentVersion) => {
      const { save, publish, read } = await seedDraft();
      await publish();

      const response = await save({ content: 'My edit', expectedContentVersion });

      await expectEditConflict(response, {
        field: 'content',
        text: 'A draft',
        version: 1,
        isReplaceable: false,
      });
      expect((await read()).content).toBe('A draft');
    },
  );

  test('a published post stays not found for a save without a version', async () => {
    const { save, publish } = await seedDraft();
    await publish();

    const response = await save({ content: 'My edit' });

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
  });
});
