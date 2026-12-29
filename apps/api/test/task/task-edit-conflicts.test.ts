import { approveAgent, createTaskRun, db } from '@repo/database';
import { agent } from '@repo/database/schema';
import { seedAuthenticatedUser, seedTokenPricedAiModel, truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { app } from '../../src/app';
import { expectEditConflict } from '../expect-edit-conflict';
import { expectValidationProblem } from '../expect-validation-problem';

const savedTaskSchema = z.object({
  task: z.object({
    id: z.string(),
    title: z.string(),
    titleVersion: z.number(),
    description: z.string(),
    descriptionVersion: z.number(),
    priority: z.string(),
    assignedAgentId: z.string().nullable(),
  }),
});

/** A new task, seen by a client that loaded both texts at version 1. */
async function seedTask() {
  const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
  const headers = { cookie: cookieHeader, 'content-type': 'application/json' };
  const createResponse = await app.request(`/workspace/${workspaceId}/task`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ title: 'A task', description: 'A description' }),
  });
  const { task } = savedTaskSchema.parse(await createResponse.json());
  const path = `/workspace/${workspaceId}/task/${task.id}`;

  const save = (body: Record<string, unknown>) =>
    app.request(path, { method: 'PATCH', headers, body: JSON.stringify(body) });
  const saved = async (body: Record<string, unknown>) => {
    const response = await save(body);
    expect(response.status).toBe(StatusCodes.OK);
    return savedTaskSchema.parse(await response.json()).task;
  };
  const read = async () => {
    const response = await app.request(path, { headers });
    return savedTaskSchema.parse(await response.json()).task;
  };

  return { userId, workspaceId, taskId: task.id, save, saved, read };
}

async function seedApprovedAgent({ userId, workspaceId }: { userId: string; workspaceId: string }) {
  const { aiModelId } = await seedTokenPricedAiModel();
  const [assignee] = await db
    .insert(agent)
    .values({
      userId,
      workspaceId,
      aiModelId,
      name: 'Helper',
      systemPrompt: 'x',
      icon: 'bot',
      tone: 'blue',
    })
    .returning({ id: agent.id });
  if (!assignee) throw new Error('agent not inserted');
  const approval = await approveAgent({ agentId: assignee.id, workspaceId, userId });
  if (approval.status !== 'approved') throw new Error(`agent not approved: ${approval.status}`);
  return { agentId: assignee.id, agentVersionId: approval.version.id };
}

/** A task that has an agent working on it. */
async function seedTaskWithActiveRun() {
  const setup = await seedTask();
  const { agentId, agentVersionId } = await seedApprovedAgent(setup);
  await setup.saved({ assignedAgentId: agentId });
  const started = await createTaskRun({
    workspaceId: setup.workspaceId,
    taskId: setup.taskId,
    agentId,
    agentVersionId,
    startedByUserId: setup.userId,
  });
  if (started.status !== 'created') throw new Error(`run not created: ${started.status}`);
  return setup;
}

describe('PATCH /workspace/:workspaceId/task/:taskId with expected versions', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test.each([
    ['title', 'titleVersion', 'expectedTitleVersion'],
    ['description', 'descriptionVersion', 'expectedDescriptionVersion'],
  ] as const)(
    'rejects a save based on an outdated %s and keeps the stored one',
    async (field, versionField, expectedField) => {
      const { save, saved, read } = await seedTask();
      await saved({ [field]: 'Changed elsewhere' });

      const response = await save({ [field]: 'My edit', [expectedField]: 1, priority: 'high' });

      await expectEditConflict(response, {
        field,
        text: 'Changed elsewhere',
        version: 2,
        isReplaceable: true,
      });
      expect(await read()).toMatchObject({
        [field]: 'Changed elsewhere',
        [versionField]: 2,
        priority: 'none',
      });
    },
  );

  test('saving the description keeps working after a property change', async () => {
    const { saved } = await seedTask();
    await saved({ priority: 'high', dueDate: '2027-01-01' });

    const task = await saved({ description: 'My edit', expectedDescriptionVersion: 1 });

    expect(task).toMatchObject({ titleVersion: 1, descriptionVersion: 2 });
  });

  test('title and description do not conflict with each other', async () => {
    const { saved } = await seedTask();
    await saved({ title: 'My title', expectedTitleVersion: 1 });

    const task = await saved({ description: 'My edit', expectedDescriptionVersion: 1 });

    expect(task).toMatchObject({
      title: 'My title',
      titleVersion: 2,
      description: 'My edit',
      descriptionVersion: 2,
    });
  });

  test('one outdated text of two writes nothing', async () => {
    const { save, saved, read } = await seedTask();
    await saved({ description: 'Changed elsewhere' });

    const response = await save({
      title: 'My title',
      expectedTitleVersion: 1,
      description: 'My edit',
      expectedDescriptionVersion: 1,
    });

    await expectEditConflict(response, {
      field: 'description',
      text: 'Changed elsewhere',
      version: 2,
      isReplaceable: true,
    });
    expect(await read()).toMatchObject({ title: 'A task', titleVersion: 1 });
  });

  test('saving unchanged texts keeps the versions', async () => {
    const { saved } = await seedTask();

    const task = await saved({ title: 'A task', description: 'A description' });

    expect(task).toMatchObject({ titleVersion: 1, descriptionVersion: 1 });
  });

  test('a save sent again after its answer was lost succeeds', async () => {
    const { saved } = await seedTask();
    await saved({ description: 'My edit', expectedDescriptionVersion: 1 });

    const task = await saved({
      description: 'My edit',
      expectedDescriptionVersion: 1,
      priority: 'high',
    });

    expect(task).toMatchObject({ descriptionVersion: 2, priority: 'high' });
  });

  test('a save without a version overwrites as before', async () => {
    const { saved } = await seedTask();
    await saved({ description: 'Changed elsewhere' });

    const task = await saved({ description: 'My edit' });

    expect(task).toMatchObject({ description: 'My edit', descriptionVersion: 3 });
  });

  test('an active run is reported before an outdated text', async () => {
    const { save } = await seedTaskWithActiveRun();

    const response = await save({ description: 'My edit', expectedDescriptionVersion: 9 });

    expect(response.status).toBe(StatusCodes.CONFLICT);
    expect(await response.json()).toMatchObject({
      type: 'https://docs.ragna.io/errors/task-run-active',
    });
  });

  test('a rejected reassignment leaves the active run in place', async () => {
    const { save, taskId, read } = await seedTaskWithActiveRun();

    const response = await save({
      assignedAgentId: null,
      description: 'My edit',
      expectedDescriptionVersion: 9,
    });

    await expectEditConflict(response, {
      field: 'description',
      text: 'A description',
      version: 1,
      isReplaceable: true,
    });
    const run = await db.query.taskRun.findFirst({ where: { taskId } });
    expect(run?.status).toBe('queued');
    expect((await read()).assignedAgentId).not.toBeNull();
  });

  test.each(['expectedTitleVersion', 'expectedDescriptionVersion'])(
    '%s without its text is a validation problem',
    async (expectedField) => {
      const { save } = await seedTask();

      const response = await save({ priority: 'high', [expectedField]: 1 });

      await expectValidationProblem(response, { pointer: `#/${expectedField}`, rule: 'custom' });
    },
  );
});
