import { documentToolDefinitions } from '@repo/ai';
import type { ToolContext } from '@repo/ai';
import { createDocument, getDocumentById, sql } from '@repo/database';
import { seedAuthenticatedUser, truncateAllTables } from '@repo/testing';
import { DOCUMENT_CONTENT_MAX_LENGTH } from '@repo/utils/field-schemas';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import * as z from 'zod';
import { holdLock, releaseHeldLocks, untilWritesWait } from '../held-lock';

const savedSchema = z.strictObject({ ok: z.literal(true) });
const failureSchema = z.strictObject({ status: z.string(), message: z.string() });

/** A user's save that is stored but not yet committed. */
function startUserSave({ documentId, content }: { documentId: string; content: string }) {
  return holdLock(
    sql`update documents set content = ${content}, content_version = content_version + 1 where id = ${documentId}`,
  );
}

async function seedDocument(content: string) {
  const { userId, workspaceId } = await seedAuthenticatedUser();
  const { id: documentId } = await createDocument({ workspaceId, title: 'Notes', content });
  const context: ToolContext = { userId, workspaceId, origin: 'agent' };
  const editTool = documentToolDefinitions({ agentId: 'agent-1' }).find(
    (candidate) => candidate.name === 'editDocument',
  );
  if (!editTool) throw new Error('Missing editDocument tool');

  return {
    documentId,
    edit: async (input: Record<string, string>) =>
      editTool.execute({ documentId, ...input }, context),
    readStored: () => getDocumentById({ documentId, workspaceId }),
  };
}

/** Lets the user's save land between the tool's read and its write. */
async function editDuringUserSave({
  documentId,
  userContent,
  edit,
}: {
  documentId: string;
  userContent: string;
  edit: () => Promise<unknown>;
}): Promise<unknown> {
  const userSave = startUserSave({ documentId, content: userContent });
  await userSave.applied;
  const result = edit();
  await untilWritesWait(1);
  await userSave.commit();
  return result;
}

describe('editDocument while the user saves the same document', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  afterEach(async () => {
    await releaseHeldLocks();
  });

  test('keeps both the saved text and the appended text', async () => {
    const { documentId, edit, readStored } = await seedDocument('Intro');

    const result = await editDuringUserSave({
      documentId,
      userContent: 'Intro by the user',
      edit: () => edit({ action: 'append', text: 'By the agent' }),
    });

    savedSchema.parse(result);
    expect(await readStored()).toMatchObject({
      content: 'Intro by the user\n\nBy the agent',
      contentVersion: 3,
    });
  });

  test('tells the agent when the save removed the passage to replace', async () => {
    const { documentId, edit, readStored } = await seedDocument('Old passage');

    const result = await editDuringUserSave({
      documentId,
      userContent: 'Rewritten by the user',
      edit: () => edit({ action: 'replace', old: 'Old passage', new: 'By the agent' }),
    });

    expect(failureSchema.parse(result).status).toBe('not_found');
    expect((await readStored())?.content).toBe('Rewritten by the user');
  });

  test('checks the length again against the saved text', async () => {
    const { documentId, edit, readStored } = await seedDocument('Short');
    const userContent = 'a'.repeat(DOCUMENT_CONTENT_MAX_LENGTH - 1);

    const result = await editDuringUserSave({
      documentId,
      userContent,
      edit: () => edit({ action: 'append', text: 'By the agent' }),
    });

    expect(failureSchema.parse(result).status).toBe('invalid_input');
    expect((await readStored())?.content).toBe(userContent);
  });

  test('gives up after three attempts and asks the agent to read again', async () => {
    const { documentId, edit, readStored } = await seedDocument('Intro');
    const first = startUserSave({ documentId, content: 'First save' });
    await first.applied;
    const result = edit({ action: 'append', text: 'By the agent' });
    await untilWritesWait(1);

    // Each next save queues behind the tool's write, so it lands before the tool's next attempt.
    const second = startUserSave({ documentId, content: 'Second save' });
    await untilWritesWait(2);
    await first.commit();
    await second.applied;
    await untilWritesWait(1);

    const third = startUserSave({ documentId, content: 'Third save' });
    await untilWritesWait(2);
    await second.commit();
    await third.applied;
    await untilWritesWait(1);
    await third.commit();

    const failure = failureSchema.parse(await result);
    expect(failure.status).toBe('conflict');
    expect(failure.message).toContain('Read the document again');
    expect((await readStored())?.content).toBe('Third save');
  });
});
