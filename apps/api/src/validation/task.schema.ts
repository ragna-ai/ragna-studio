import { MAX_TASK_COMMENT_BODY_LENGTH } from '@repo/database';
import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import { TASK_DESCRIPTION_MAX_LENGTH } from '@repo/utils/field-schemas';
import { myzValidator } from '../utils/validator-wrapper';
import { expectedTextVersionSchema, isSentWithItsText } from './text-version.schema';

const taskStatus = z.enum(['backlog', 'todo', 'in_progress', 'in_review', 'done', 'canceled']);
const taskPriority = z.enum(['none', 'urgent', 'high', 'medium', 'low']);

export const validTaskIdParam = myzValidator(
  'param',
  z.object({
    taskId: primaryIdSchema,
  }),
);

export const validTaskAttachmentParams = myzValidator(
  'param',
  z.object({
    taskId: primaryIdSchema,
    attachmentId: primaryIdSchema,
  }),
);

export const validTaskCommentParams = myzValidator(
  'param',
  z.object({
    taskId: primaryIdSchema,
    commentId: primaryIdSchema,
  }),
);

export const validTaskRunParams = myzValidator(
  'param',
  z.object({
    taskId: primaryIdSchema,
    taskRunId: primaryIdSchema,
  }),
);

export const validStartTaskRunBody = myzValidator(
  'json',
  z.object({
    agentId: primaryIdSchema.optional(),
  }),
);

export const validTaskCommentBody = myzValidator(
  'json',
  z.object({
    body: z.string().min(1).max(MAX_TASK_COMMENT_BODY_LENGTH),
  }),
);

/** Unpaginated: a board needs every card. */
export const validTaskListQuery = myzValidator(
  'query',
  z.object({
    status: taskStatus.optional(),
    priority: taskPriority.optional(),
    taskLabelId: primaryIdSchema.optional(),
  }),
);

/** workspaceId comes from the path. status/sortOrder are server-computed. */
export const validCreateTaskBody = myzValidator(
  'json',
  z.object({
    title: z.string().min(1).max(255),
    description: z.string().max(TASK_DESCRIPTION_MAX_LENGTH).optional(),
    status: taskStatus.optional(),
    priority: taskPriority.optional(),
    dueDate: z.coerce.date().nullish(),
    remindDaysBeforeDue: z.number().int().min(0).nullish(),
    parentTaskId: primaryIdSchema.nullish(),
    assignedAgentId: primaryIdSchema.nullish(),
    labelIds: z.array(primaryIdSchema).optional(),
  }),
);

/** status and sortOrder only change through /move. */
export const validUpdateTaskBody = myzValidator(
  'json',
  z
    .object({
      title: z.string().min(1).max(255).optional(),
      description: z.string().max(TASK_DESCRIPTION_MAX_LENGTH).optional(),
      priority: taskPriority.optional(),
      dueDate: z.coerce.date().nullish(),
      remindDaysBeforeDue: z.number().int().min(0).nullish(),
      parentTaskId: primaryIdSchema.nullish(),
      assignedAgentId: primaryIdSchema.nullish(),
      labelIds: z.array(primaryIdSchema).optional(),
      expectedTitleVersion: expectedTextVersionSchema,
      expectedDescriptionVersion: expectedTextVersionSchema,
    })
    .refine(...isSentWithItsText('title', 'expectedTitleVersion'))
    .refine(...isSentWithItsText('description', 'expectedDescriptionVersion')),
);

export const validMoveTaskBody = myzValidator(
  'json',
  z.object({
    status: taskStatus,
    // Omitted means top of the column.
    afterTaskId: primaryIdSchema.nullish(),
  }),
);
