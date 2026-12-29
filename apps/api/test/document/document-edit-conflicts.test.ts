import { db, sql } from '@repo/database';
import { seedAuthenticatedUser, truncateAllTables } from '@repo/testing';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { app } from '../../src/app';
import { expectEditConflict } from '../expect-edit-conflict';
import { expectValidationProblem } from '../expect-validation-problem';
import { holdLock, releaseHeldLocks, untilQueriesWait } from '../held-lock';
import { createDocument, createFolder, getRequest, jsonRequest } from './document-fixtures';

const documentResponseSchema = z.strictObject({
  document: z.strictObject({
    id: z.string(),
    workspaceId: z.string(),
    folderId: z.string().nullable(),
    folderName: z.string().nullable(),
    title: z.string(),
    content: z.string(),
    contentVersion: z.number(),
    createdByUserId: z.string().nullable(),
    createdByUserName: z.string().nullable(),
    createdByAgentId: z.string().nullable(),
    createdByAgentName: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  }),
});

/** A new document, seen by a client that loaded it at version 1. */
async function seedDocument() {
  const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
  const documentId = await createDocument(cookieHeader, workspaceId);
  const path = `/workspace/${workspaceId}/document/${documentId}`;

  const save = (body: Record<string, unknown>) =>
    app.request(path, jsonRequest(cookieHeader, 'PATCH', body));
  const read = async () => {
    const response = await app.request(path, getRequest(cookieHeader));
    return documentResponseSchema.parse(await response.json()).document;
  };
  const saved = async (body: Record<string, unknown>) => {
    const response = await save(body);
    expect(response.status).toBe(StatusCodes.OK);
    return documentResponseSchema.parse(await response.json()).document;
  };

  return { documentId, workspaceId, cookieHeader, save, saved, read };
}

describe('PATCH /workspace/:workspaceId/document/:documentId with an expected version', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  afterEach(async () => {
    await releaseHeldLocks();
  });

  test('a new document starts at version 1 and a changed text raises it', async () => {
    const { read, saved } = await seedDocument();
    expect((await read()).contentVersion).toBe(1);

    const document = await saved({ content: 'First', expectedContentVersion: 1 });

    expect(document.contentVersion).toBe(2);
  });

  test('rejects a save based on an outdated text and keeps the stored one', async () => {
    const { save, saved, read } = await seedDocument();
    await saved({ content: 'Changed elsewhere' });

    const response = await save({
      title: 'Renamed',
      content: 'My edit',
      expectedContentVersion: 1,
    });

    await expectEditConflict(response, {
      field: 'content',
      text: 'Changed elsewhere',
      version: 2,
      isReplaceable: true,
    });
    expect(await read()).toMatchObject({
      title: 'A document',
      content: 'Changed elsewhere',
      contentVersion: 2,
    });
  });

  test('saving keeps working after a rename and a folder move', async () => {
    const { workspaceId, cookieHeader, saved } = await seedDocument();
    const folderId = await createFolder(cookieHeader, workspaceId);
    const renamed = await saved({ title: 'Renamed' });
    const moved = await saved({ folderId });

    const document = await saved({ content: 'My edit', expectedContentVersion: 1 });

    expect([renamed.contentVersion, moved.contentVersion]).toEqual([1, 1]);
    expect(document).toMatchObject({ content: 'My edit', contentVersion: 2 });
  });

  test('saving an unchanged text keeps the version', async () => {
    const { saved } = await seedDocument();
    await saved({ content: 'Same' });

    const document = await saved({ content: 'Same', expectedContentVersion: 2 });

    expect(document.contentVersion).toBe(2);
  });

  test('a save sent again after its answer was lost succeeds', async () => {
    const { saved } = await seedDocument();
    await saved({ content: 'My edit', expectedContentVersion: 1 });

    const document = await saved({
      title: 'Renamed',
      content: 'My edit',
      expectedContentVersion: 1,
    });

    expect(document).toMatchObject({ title: 'Renamed', content: 'My edit', contentVersion: 2 });
  });

  test('a save without a version overwrites as before', async () => {
    const { saved } = await seedDocument();
    await saved({ content: 'Changed elsewhere' });

    const document = await saved({ content: 'My edit' });

    expect(document).toMatchObject({ content: 'My edit', contentVersion: 3 });
  });

  test('answers with the saved text and version when another save lands right after', async () => {
    const { documentId, save, read } = await seedDocument();
    // Only the read after the write joins this table, so that read waits for the lock.
    const readGate = holdLock(sql`lock table folders in access exclusive mode`);
    await readGate.applied;
    const response = save({ content: 'My edit', expectedContentVersion: 1 });
    await untilQueriesWait(1, ['relation']);
    await db.execute(
      sql`update documents set content = 'Later', content_version = content_version + 1 where id = ${documentId}`,
    );
    await readGate.commit();

    const { document } = documentResponseSchema.parse(await (await response).json());

    expect(document).toMatchObject({ content: 'My edit', contentVersion: 2 });
    expect(await read()).toMatchObject({ content: 'Later', contentVersion: 3 });
  });

  test('a version without its text is a validation problem', async () => {
    const { save } = await seedDocument();

    const response = await save({ title: 'Renamed', expectedContentVersion: 1 });

    await expectValidationProblem(response, {
      pointer: '#/expectedContentVersion',
      rule: 'custom',
    });
  });

  test.each([
    [0, 'too_small'],
    [1.5, 'invalid_type'],
  ])('the expected version %p is a validation problem', async (version, rule) => {
    const { save } = await seedDocument();

    const response = await save({ content: 'My edit', expectedContentVersion: version });

    await expectValidationProblem(response, { pointer: '#/expectedContentVersion', rule });
  });
});
