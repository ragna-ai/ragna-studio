import { documentToolDefinitions } from '@repo/ai';
import type { ToolContext } from '@repo/ai';
import { createDocument, getDocumentById } from '@repo/database';
import { seedAuthenticatedUser, truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import * as z from 'zod';

const CONTENT_LIMIT = 1_000_000;
const savedSchema = z.strictObject({ ok: z.literal(true) });
const failureSchema = z.strictObject({ status: z.string(), message: z.string() });

function documentTool(name: 'createDocument' | 'editDocument') {
  const definition = documentToolDefinitions({ agentId: 'agent-1' }).find(
    (candidate) => candidate.name === name,
  );
  if (!definition) {
    throw new Error(`Missing ${name} tool`);
  }
  return definition;
}

async function seedDocument(content: string) {
  const { userId, workspaceId } = await seedAuthenticatedUser();
  const created = await createDocument({ workspaceId, title: 'Notes', content });
  const ctx: ToolContext = { userId, workspaceId, origin: 'agent' };
  return {
    edit: (input: Record<string, string>) =>
      documentTool('editDocument').execute({ documentId: created.id, ...input }, ctx),
    storedContent: async () => {
      const stored = await getDocumentById({ documentId: created.id, workspaceId });
      return stored?.content;
    },
  };
}

describe('document tool content limits', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test.each([
    [CONTENT_LIMIT, true],
    [CONTENT_LIMIT + 1, false],
  ])('createDocument input with %i characters of content is valid: %s', (length, isValid) => {
    const { inputSchema } = documentTool('createDocument');

    const parsed = inputSchema.safeParse({ title: 'Notes', content: 'a'.repeat(length) });

    expect(parsed.success).toBe(isValid);
  });

  test('appends up to the content limit', async () => {
    const { edit, storedContent } = await seedDocument('a'.repeat(CONTENT_LIMIT - 3));

    savedSchema.parse(await edit({ action: 'append', text: 'b' }));

    expect(await storedContent()).toHaveLength(CONTENT_LIMIT);
  });

  test('refuses an append that would pass the limit and keeps the content', async () => {
    const content = 'a'.repeat(CONTENT_LIMIT - 3);
    const { edit, storedContent } = await seedDocument(content);

    const result = failureSchema.parse(await edit({ action: 'append', text: 'bb' }));

    expect(result.status).toBe('invalid_input');
    expect(result.message).toContain('1000000');
    expect(result.message).toContain('Shorten');
    expect(await storedContent()).toBe(content);
  });

  test('refuses a replace that would pass the limit', async () => {
    const content = `x${'a'.repeat(CONTENT_LIMIT - 1)}`;
    const { edit, storedContent } = await seedDocument(content);

    const result = failureSchema.parse(await edit({ action: 'replace', old: 'x', new: 'xy' }));

    expect(result.status).toBe('invalid_input');
    expect(await storedContent()).toBe(content);
  });

  test('allows shortening content that is already over the limit', async () => {
    const { edit, storedContent } = await seedDocument(
      `remove me${'a'.repeat(CONTENT_LIMIT + 100)}`,
    );

    savedSchema.parse(await edit({ action: 'replace', old: 'remove me', new: '' }));

    expect(await storedContent()).toBe('a'.repeat(CONTENT_LIMIT + 100));
  });
});
