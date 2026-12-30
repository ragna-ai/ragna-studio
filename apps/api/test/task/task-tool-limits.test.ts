import { taskToolDefinitions } from '@repo/ai';
import type { ToolContext } from '@repo/ai';
import { createTask, getTaskById, listTasks } from '@repo/database';
import { seedAuthenticatedUser, truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import * as z from 'zod';

const DESCRIPTION_LIMIT = 1_000_000;
const UNPARSEABLE_DATE = 'next Friday';
const DUE_DATE = new Date('2027-03-31T12:00:00.000Z');
const failureSchema = z.strictObject({ status: z.string(), message: z.string() });

function taskTool(name: 'createTask' | 'updateTask') {
  const definition = taskToolDefinitions({ agentId: 'agent-1' }).find(
    (candidate) => candidate.name === name,
  );
  if (!definition) {
    throw new Error(`Missing ${name} tool`);
  }
  return definition;
}

async function seedToolContext(): Promise<ToolContext> {
  const { userId, workspaceId } = await seedAuthenticatedUser();
  return { userId, workspaceId, origin: 'agent' };
}

async function seedDatedTask(ctx: ToolContext) {
  return createTask({
    workspaceId: ctx.workspaceId,
    title: 'Dated',
    dueDate: DUE_DATE,
    createdByUserId: ctx.userId,
  });
}

describe('task tool input limits', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test.each(['createTask', 'updateTask'] as const)(
    '%s accepts a description at the limit and rejects one above it',
    (name) => {
      const { inputSchema } = taskTool(name);
      const input = { id: 'task-1', title: 'A task' };

      const atLimit = { ...input, description: 'a'.repeat(DESCRIPTION_LIMIT) };
      const overLimit = { ...input, description: 'a'.repeat(DESCRIPTION_LIMIT + 1) };

      expect(inputSchema.safeParse(atLimit).success).toBe(true);
      expect(inputSchema.safeParse(overLimit).success).toBe(false);
    },
  );

  test('createTask reports an unparseable due date and saves nothing', async () => {
    const ctx = await seedToolContext();

    const result = failureSchema.parse(
      await taskTool('createTask').execute({ title: 'A task', dueDate: UNPARSEABLE_DATE }, ctx),
    );

    expect(result.status).toBe('invalid_input');
    expect(result.message).toContain('ISO');
    expect(await listTasks({ workspaceId: ctx.workspaceId })).toHaveLength(0);
  });

  test('updateTask reports an unparseable due date and changes nothing', async () => {
    const ctx = await seedToolContext();
    const created = await seedDatedTask(ctx);

    const result = failureSchema.parse(
      await taskTool('updateTask').execute(
        { id: created.id, title: 'Renamed', dueDate: UNPARSEABLE_DATE },
        ctx,
      ),
    );

    expect(result.status).toBe('invalid_input');
    expect(result.message).toContain('ISO');
    const stored = await getTaskById({ id: created.id, workspaceId: ctx.workspaceId });
    expect(stored?.title).toBe('Dated');
    expect(stored?.dueDate).toEqual(DUE_DATE);
  });

  test('updateTask still clears the due date with null', async () => {
    const ctx = await seedToolContext();
    const created = await seedDatedTask(ctx);

    await taskTool('updateTask').execute({ id: created.id, dueDate: null }, ctx);

    const stored = await getTaskById({ id: created.id, workspaceId: ctx.workspaceId });
    expect(stored?.dueDate).toBeNull();
  });
});
