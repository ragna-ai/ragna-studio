import {
  approveAgent,
  createTaskLabel,
  createTaskRun,
  db,
  getTaskById,
  markTaskReminderSent,
} from '@repo/database';
import { agent } from '@repo/database/schema';
import { seedAuthenticatedUser, seedTokenPricedAiModel, truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { app } from '../../src/app';

// Plain CRUD + the documented business rules for
// /workspace/:workspaceId/task.
// Auth/authorization are covered exhaustively in
// test/auth/; this file only checks the task feature's own behavior.

const taskShape = {
  id: z.string(),
  workspaceId: z.string(),
  number: z.number(),
  title: z.string(),
  titleVersion: z.number(),
  description: z.string(),
  descriptionVersion: z.number(),
  status: z.enum(['backlog', 'todo', 'in_progress', 'in_review', 'done', 'canceled']),
  priority: z.enum(['none', 'urgent', 'high', 'medium', 'low']),
  sortOrder: z.string(),
  dueDate: z.string().nullable(),
  remindDaysBeforeDue: z.number().nullable(),
  parentTaskId: z.string().nullable(),
  assignedAgentId: z.string().nullable(),
  createdByUserId: z.string().nullable(),
  createdByAgentId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
};

const taskSchema = z.strictObject(taskShape);

const taskRelationsShape = {
  labels: z.array(
    z.strictObject({
      id: z.string(),
      workspaceId: z.string(),
      name: z.string(),
      color: z.string(),
      createdAt: z.string(),
      updatedAt: z.string(),
    }),
  ),
  activeRun: z.strictObject({ id: z.string(), status: z.enum(['queued', 'running']) }).nullable(),
  assignedAgent: z.strictObject({ id: z.string(), name: z.string() }).nullable(),
};

const boardTaskSchema = z.strictObject({
  ...taskShape,
  ...taskRelationsShape,
  subtaskCount: z.number(),
  subtaskDoneCount: z.number(),
});

const detailTaskSchema = z.strictObject({
  ...taskShape,
  ...taskRelationsShape,
  subtasks: z.array(taskSchema),
});

const taskListResponseSchema = z.strictObject({ tasks: z.array(boardTaskSchema) });
const taskResponseSchema = z.strictObject({ task: taskSchema });
const taskDetailResponseSchema = z.strictObject({ task: detailTaskSchema });

/** A task with a label, a subtask, an assigned agent and a queued run, so no nested field is empty. */
async function seedTaskWithRelations() {
  const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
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

  const label = await createTaskLabel({ workspaceId, name: 'Bug', color: '#ff0000' });
  const { task } = await createTask(cookieHeader, workspaceId, {
    title: 'Parent',
    assignedAgentId: assignee.id,
    labelIds: [label.id],
  });
  await createTask(cookieHeader, workspaceId, { title: 'Child', parentTaskId: task.id });
  const started = await createTaskRun({
    workspaceId,
    taskId: task.id,
    agentId: assignee.id,
    agentVersionId: approval.version.id,
    startedByUserId: userId,
  });
  if (started.status !== 'created') throw new Error(`run not created: ${started.status}`);

  return {
    workspaceId,
    cookieHeader,
    taskId: task.id,
    labelId: label.id,
    activeRun: { id: started.run.id, status: 'queued' as const },
    assignedAgent: { id: assignee.id, name: 'Helper' },
  };
}

async function createTask(
  cookieHeader: string,
  workspaceId: string,
  body: Record<string, unknown> = { title: 'A task' },
) {
  const response = await app.request(`/workspace/${workspaceId}/task`, {
    method: 'POST',
    headers: { cookie: cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, task: taskResponseSchema.parse(await response.json()).task };
}

describe('GET /workspace/:workspaceId/task', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('starts empty for a new workspace', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();

    const response = await app.request(`/workspace/${workspaceId}/task`, {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = taskListResponseSchema.parse(await response.json());
    expect(body.tasks).toEqual([]);
  });

  test('filters by status and priority', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    await createTask(cookieHeader, workspaceId, {
      title: 'Backlog low',
      status: 'backlog',
      priority: 'low',
    });
    await createTask(cookieHeader, workspaceId, {
      title: 'Todo urgent',
      status: 'todo',
      priority: 'urgent',
    });

    const response = await app.request(`/workspace/${workspaceId}/task?status=backlog`, {
      headers: { cookie: cookieHeader },
    });
    const body = taskListResponseSchema.parse(await response.json());
    expect(body.tasks.map((task) => task.title)).toEqual(['Backlog low']);

    const priorityResponse = await app.request(`/workspace/${workspaceId}/task?priority=urgent`, {
      headers: { cookie: cookieHeader },
    });
    const priorityBody = taskListResponseSchema.parse(await priorityResponse.json());
    expect(priorityBody.tasks.map((task) => task.title)).toEqual(['Todo urgent']);
  });

  test('returns each task with its labels, active run, agent and subtask counts', async () => {
    const seeded = await seedTaskWithRelations();

    const response = await app.request(`/workspace/${seeded.workspaceId}/task`, {
      headers: { cookie: seeded.cookieHeader },
    });
    const body = taskListResponseSchema.parse(await response.json());
    const listed = body.tasks.find((task) => task.id === seeded.taskId);

    expect(listed?.labels.map((label) => label.id)).toEqual([seeded.labelId]);
    expect(listed?.activeRun).toEqual(seeded.activeRun);
    expect(listed?.assignedAgent).toEqual(seeded.assignedAgent);
    expect([listed?.subtaskCount, listed?.subtaskDoneCount]).toEqual([1, 0]);
  });
});

describe('POST /workspace/:workspaceId/task', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('creates a task with defaulted status and priority', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();

    const { status, task } = await createTask(cookieHeader, workspaceId, {
      title: 'Ship the release',
    });

    expect(status).toBe(StatusCodes.CREATED);
    expect(task.title).toBe('Ship the release');
    expect(task.status).toBe('todo');
    expect(task.priority).toBe('none');
    expect(task.workspaceId).toBe(workspaceId);
  });

  test('rejects remindDaysBeforeDue without a dueDate', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();

    const response = await app.request(`/workspace/${workspaceId}/task`, {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Needs a due date', remindDaysBeforeDue: 1 }),
    });

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
  });

  test('rejects a subtask of a subtask (one level deep)', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { task: parent } = await createTask(cookieHeader, workspaceId, { title: 'Parent' });
    const { task: child } = await createTask(cookieHeader, workspaceId, {
      title: 'Child',
      parentTaskId: parent.id,
    });

    const response = await app.request(`/workspace/${workspaceId}/task`, {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Grandchild', parentTaskId: child.id }),
    });

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
  });
});

describe('GET /workspace/:workspaceId/task/:taskId', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('returns the task with its labels, active run, agent and subtasks', async () => {
    const seeded = await seedTaskWithRelations();

    const response = await app.request(`/workspace/${seeded.workspaceId}/task/${seeded.taskId}`, {
      headers: { cookie: seeded.cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);
    const { task } = taskDetailResponseSchema.parse(await response.json());
    expect(task.labels.map((label) => label.id)).toEqual([seeded.labelId]);
    expect(task.activeRun).toEqual(seeded.activeRun);
    expect(task.assignedAgent).toEqual(seeded.assignedAgent);
    expect(task.subtasks.map((subtask) => subtask.title)).toEqual(['Child']);
  });

  test('404s for a task id that does not exist', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { task } = await createTask(cookieHeader, workspaceId);
    await app.request(`/workspace/${workspaceId}/task/${task.id}`, {
      method: 'DELETE',
      headers: { cookie: cookieHeader },
    });

    const response = await app.request(`/workspace/${workspaceId}/task/${task.id}`, {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
  });
});

describe('PATCH /workspace/:workspaceId/task/:taskId', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('applies a partial update', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { task } = await createTask(cookieHeader, workspaceId, {
      title: 'Original',
      priority: 'low',
    });

    const response = await app.request(`/workspace/${workspaceId}/task/${task.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ priority: 'high' }),
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = taskResponseSchema.parse(await response.json());
    expect(body.task.priority).toBe('high');
    expect(body.task.title).toBe('Original');
  });
});

describe('reminder re-arm on PATCH', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  async function patchRemindedTask(body: Record<string, unknown>) {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { task } = await createTask(cookieHeader, workspaceId, {
      title: 'Report',
      dueDate: '2030-01-10T00:00:00.000Z',
      remindDaysBeforeDue: 2,
    });
    await markTaskReminderSent({ id: task.id });

    const response = await app.request(`/workspace/${workspaceId}/task/${task.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(StatusCodes.OK);
    return getTaskById({ id: task.id, workspaceId });
  }

  test('a new due date clears the sent reminder', async () => {
    const stored = await patchRemindedTask({ dueDate: '2030-02-10T00:00:00.000Z' });

    expect(stored?.reminderSentAt).toBeNull();
  });

  test('a new reminder offset clears the sent reminder', async () => {
    const stored = await patchRemindedTask({ remindDaysBeforeDue: 5 });

    expect(stored?.reminderSentAt).toBeNull();
  });

  test('a new title keeps the sent reminder', async () => {
    const stored = await patchRemindedTask({ title: 'Final report' });

    expect(stored?.reminderSentAt).toBeInstanceOf(Date);
  });
});

describe('DELETE /workspace/:workspaceId/task/:taskId', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('deleting a parent leaves its subtask as top-level', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { task: parent } = await createTask(cookieHeader, workspaceId, { title: 'Parent' });
    const { task: child } = await createTask(cookieHeader, workspaceId, {
      title: 'Child',
      parentTaskId: parent.id,
    });

    const deleteResponse = await app.request(`/workspace/${workspaceId}/task/${parent.id}`, {
      method: 'DELETE',
      headers: { cookie: cookieHeader },
    });
    expect(deleteResponse.status).toBe(StatusCodes.NO_CONTENT);
    expect(await deleteResponse.text()).toBe('');

    const getChildResponse = await app.request(`/workspace/${workspaceId}/task/${child.id}`, {
      headers: { cookie: cookieHeader },
    });
    const body = taskDetailResponseSchema.parse(await getChildResponse.json());
    expect(body.task.parentTaskId).toBeNull();
  });
});

describe('POST /workspace/:workspaceId/task/:taskId/move', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('moves a task into a different status column', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { task } = await createTask(cookieHeader, workspaceId, {
      title: 'Move me',
      status: 'todo',
    });

    const response = await app.request(`/workspace/${workspaceId}/task/${task.id}/move`, {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'in_progress' }),
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = taskResponseSchema.parse(await response.json());
    expect(body.task.status).toBe('in_progress');
  });
});
