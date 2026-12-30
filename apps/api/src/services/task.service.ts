import type {
  Task,
  TaskPriority,
  TaskStatus,
  TaskWithBoardInfo,
  TaskWithDetails,
} from '@repo/database';
import {
  createTask,
  deleteTask,
  getTaskById,
  listTasks,
  moveTask,
  updateTask,
} from '@repo/database';
import { logger } from '@repo/logger';
import { tryCatch } from '@repo/utils';
import {
  BadRequestException,
  EditConflictException,
  InternalServerErrorException,
  NotFoundException,
  TaskRunActiveException,
} from '../exceptions';
import { throwIfForeignReference } from '../utils/foreign-reference';

// Access is scoped by workspaceId, never userId.

/** 404 for a missing row. */
async function getTaskOrThrow({
  workspaceId,
  taskId,
  notFoundMessage = 'Task not found',
}: {
  workspaceId: string;
  taskId: string;
  notFoundMessage?: string;
}): Promise<TaskWithDetails> {
  const { error, data: taskRecord } = await tryCatch(() =>
    getTaskById({ id: taskId, workspaceId }),
  );

  if (error !== null) {
    logger.error('Failed to load task', error);
    throw new InternalServerErrorException('Failed to load task');
  }

  if (!taskRecord) {
    throw new NotFoundException(notFoundMessage);
  }

  return taskRecord;
}

// One-level subtask rule.
async function assertParentIsTopLevel({
  workspaceId,
  parentTaskId,
}: {
  workspaceId: string;
  parentTaskId: string;
}): Promise<void> {
  const parentTask = await getTaskOrThrow({
    workspaceId,
    taskId: parentTaskId,
    notFoundMessage: 'Parent task not found',
  });

  if (parentTask.parentTaskId !== null) {
    throw new BadRequestException(
      'A subtask cannot itself be a parent (subtasks are one level deep)',
    );
  }
}

/** Not paginated: a board needs every card. */
export async function listTasksForWorkspace({
  workspaceId,
  status,
  priority,
  taskLabelId,
}: {
  workspaceId: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  taskLabelId?: string;
}): Promise<TaskWithBoardInfo[]> {
  const { error, data: tasks } = await tryCatch(() =>
    listTasks({ workspaceId, status, priority, taskLabelId }),
  );

  if (error !== null || !tasks) {
    logger.error('Failed to list tasks', error);
    throw new InternalServerErrorException('Failed to list tasks');
  }

  return tasks;
}

export async function getTask({
  workspaceId,
  taskId,
}: {
  workspaceId: string;
  taskId: string;
}): Promise<TaskWithDetails> {
  return getTaskOrThrow({ workspaceId, taskId });
}

/** The server assigns `number` and appends to the column bottom. */
export async function createTaskForUser({
  workspaceId,
  userId,
  title,
  description,
  status,
  priority,
  dueDate,
  remindDaysBeforeDue,
  parentTaskId,
  assignedAgentId,
  labelIds,
}: {
  workspaceId: string;
  userId: string;
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: Date | null;
  remindDaysBeforeDue?: number | null;
  parentTaskId?: string | null;
  assignedAgentId?: string | null;
  labelIds?: string[];
}): Promise<Task> {
  const setsReminder = remindDaysBeforeDue !== undefined && remindDaysBeforeDue !== null;
  if (setsReminder && !dueDate) {
    throw new BadRequestException('remindDaysBeforeDue requires a due date');
  }

  if (parentTaskId) {
    await assertParentIsTopLevel({ workspaceId, parentTaskId });
  }

  const { error, data: createdTask } = await tryCatch(() =>
    createTask({
      workspaceId,
      title,
      description,
      status,
      priority,
      dueDate,
      remindDaysBeforeDue,
      parentTaskId,
      assignedAgentId,
      createdByUserId: userId,
      labelIds,
    }),
  );

  if (error !== null) {
    throwIfForeignReference(error);
  }

  if (error !== null || !createdTask) {
    logger.error('Failed to create task', error);
    throw new InternalServerErrorException('Failed to create task');
  }

  return createdTask;
}

type UpdateTaskFields = {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  dueDate?: Date | null;
  remindDaysBeforeDue?: number | null;
  parentTaskId?: string | null;
  assignedAgentId?: string | null;
};

// A reminder needs the task to end up with a due date.
async function assertReminderHasDueDate({
  workspaceId,
  taskId,
  fields,
}: {
  workspaceId: string;
  taskId: string;
  fields: UpdateTaskFields;
}): Promise<void> {
  const setsReminder = 'remindDaysBeforeDue' in fields && fields.remindDaysBeforeDue !== null;
  const dueDateProvided = 'dueDate' in fields;
  if (!setsReminder || dueDateProvided) {
    return;
  }

  const existingTask = await getTaskOrThrow({ workspaceId, taskId });
  if (!existingTask.dueDate) {
    throw new BadRequestException('remindDaysBeforeDue requires a due date');
  }
}

// A task with subtasks can't become a subtask.
async function assertParentTaskChangeIsValid({
  workspaceId,
  taskId,
  fields,
}: {
  workspaceId: string;
  taskId: string;
  fields: UpdateTaskFields;
}): Promise<void> {
  if (!('parentTaskId' in fields) || !fields.parentTaskId) {
    return;
  }

  const existingTask = await getTaskOrThrow({ workspaceId, taskId });
  if (existingTask.subtasks.length > 0) {
    throw new BadRequestException('A task with subtasks cannot become a subtask');
  }

  await assertParentIsTopLevel({ workspaceId, parentTaskId: fields.parentTaskId });
}

/** Forward only sent keys: the repo tells "sent null" from "not sent". */
export async function updateTaskForUser({
  workspaceId,
  taskId,
  labelIds,
  ...fields
}: {
  workspaceId: string;
  taskId: string;
  labelIds?: string[];
  expectedTitleVersion?: number;
  expectedDescriptionVersion?: number;
} & UpdateTaskFields): Promise<Task> {
  await assertReminderHasDueDate({ workspaceId, taskId, fields });
  await assertParentTaskChangeIsValid({ workspaceId, taskId, fields });

  const { error, data: result } = await tryCatch(() =>
    updateTask({ id: taskId, workspaceId, labelIds, ...fields }),
  );

  if (error !== null) {
    throwIfForeignReference(error);
    logger.error('Failed to update task', error);
    throw new InternalServerErrorException('Failed to update task');
  }

  if (!result || result.status === 'not-found') {
    throw new NotFoundException('Task not found');
  }
  if (result.status === 'run-active') {
    throw new TaskRunActiveException();
  }
  if (result.status === 'conflict') {
    throw new EditConflictException(result.conflict);
  }

  return result.task;
}

// The repo throws a plain Error, so match by message.
function isInvalidAfterTaskIdError(error: Error): boolean {
  return error.message.includes('afterTaskId does not belong to the target');
}

/** The server computes the sortOrder. */
export async function moveTaskForUser({
  workspaceId,
  taskId,
  status,
  afterTaskId,
}: {
  workspaceId: string;
  taskId: string;
  status: TaskStatus;
  afterTaskId?: string | null;
}): Promise<Task> {
  const { error, data: result } = await tryCatch(() =>
    moveTask({ id: taskId, workspaceId, status, afterTaskId }),
  );

  if (error !== null) {
    if (isInvalidAfterTaskIdError(error)) {
      throw new BadRequestException('afterTaskId does not belong to the target status column');
    }

    logger.error('Failed to move task', error);
    throw new InternalServerErrorException('Failed to move task');
  }

  if (!result || result.status === 'not-found') {
    throw new NotFoundException('Task not found');
  }
  if (result.status === 'run-active') {
    throw new TaskRunActiveException();
  }

  return result.task;
}

/** Subtasks survive (FK set null). */
export async function deleteTaskForUser({
  workspaceId,
  taskId,
}: {
  workspaceId: string;
  taskId: string;
}): Promise<void> {
  await deleteTask({ id: taskId, workspaceId });
}
