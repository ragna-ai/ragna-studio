import type { WorkflowAgentTraceStep } from '@repo/workflow';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { agent, agentVersion } from './agent.schema';
import { primaryIdColumn, timestamps } from './common.schema';
import { media } from './media.schema';
import type { Media } from './media.schema';
import { user } from './user.schema';
import { workspace } from './workspace.schema';

export type TaskStatus = 'backlog' | 'todo' | 'in_progress' | 'in_review' | 'done' | 'canceled';
export type TaskPriority = 'none' | 'urgent' | 'high' | 'medium' | 'low';

// TASK

/**
 * Linear-style kanban card. One board per workspace: the
 * workspace *is* the board, so there is no separate board/column table.
 * Authorship: exactly one of createdByUserId / createdByAgentId is set, same
 * invariant as document.schema.ts. Both are set null on delete, not cascade:
 * a task is workspace-owned, so removing its creator must not take the task
 * with it.
 * Subtasks are one level deep (enforced in the service, not the schema):
 * deleting a parent sets `parentTaskId` to null on its subtasks instead of
 * deleting them, so they survive as top-level tasks.
 */
export const task = pgTable(
  'tasks',
  {
    id: primaryIdColumn,
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    // Per-workspace sequence, displayed as `TSK-<number>`. Computed in the
    // repo as max(number) + 1 for the workspace, inside a transaction.
    number: integer('number').notNull(),
    title: text('title').notNull(),
    titleVersion: integer('title_version').notNull().default(1),
    description: text('description').notNull().default(''),
    descriptionVersion: integer('description_version').notNull().default(1),
    status: text('status').notNull().$type<TaskStatus>().default('todo'),
    priority: text('priority').notNull().$type<TaskPriority>().default('none'),
    // Fractional-index rank within the status column.
    // Recomputed server-side on every move.
    sortOrder: text('sort_order').notNull(),
    dueDate: timestamp('due_date'),
    // Offset in days before dueDate the reminder fires, 0 = on the due date.
    // Meaningless without dueDate.
    remindDaysBeforeDue: integer('remind_days_before_due'),
    // Stamped by the reminder cron so a reminder fires exactly once. Cleared
    // whenever dueDate or remindDaysBeforeDue changes so the reminder re-arms.
    reminderSentAt: timestamp('reminder_sent_at'),
    // Nullable self-FK, set null on delete: a subtask survives its parent's
    // deletion as a top-level task. The AnyPgColumn return-type annotation
    // breaks the circular type reference (`task` referring to itself).
    parentTaskId: text('parent_task_id').references((): AnyPgColumn => task.id, {
      onDelete: 'set null',
    }),
    assignedAgentId: text('assigned_agent_id'),
    createdByUserId: text('created_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    createdByAgentId: text('created_by_agent_id').references(() => agent.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    index('task_workspaceId_idx').on(table.workspaceId),
    uniqueIndex('task_workspaceId_number_idx').on(table.workspaceId, table.number),
    unique('tasks_workspace_id_unique').on(table.workspaceId, table.id),
    foreignKey({
      columns: [table.workspaceId, table.assignedAgentId],
      foreignColumns: [agent.workspaceId, agent.id],
      name: 'tasks_assigned_agent_workspace_fk',
    }),
  ],
);

export type Task = typeof task.$inferSelect;
export type NewTask = typeof task.$inferInsert;

// TASK LABEL

/**
 * Workspace-scoped, colored labels attachable to tasks (many-to-many via
 * taskToTaskLabel below). Managed by humans; agents may only attach existing
 * ones.
 */
export const taskLabel = pgTable(
  'task_labels',
  {
    id: primaryIdColumn,
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color').notNull(),
    ...timestamps,
  },
  (table) => [
    index('taskLabel_workspaceId_idx').on(table.workspaceId),
    uniqueIndex('taskLabel_workspaceId_name_idx').on(table.workspaceId, table.name),
    unique('task_labels_workspace_id_unique').on(table.workspaceId, table.id),
  ],
);

export type TaskLabel = typeof taskLabel.$inferSelect;
export type NewTaskLabel = typeof taskLabel.$inferInsert;

// TASK <-> TASK LABEL

/**
 * Pure join table: deleting a label cascades its join rows only, it never
 * touches tasks. `workspaceId` is part of both composite FKs so a task can
 * only carry labels of its own workspace.
 */
export const taskToTaskLabel = pgTable(
  'tasks_to_task_labels',
  {
    workspaceId: text('workspace_id').notNull(),
    taskId: text('task_id').notNull(),
    taskLabelId: text('task_label_id').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.taskId, table.taskLabelId] }),
    foreignKey({
      columns: [table.workspaceId, table.taskId],
      foreignColumns: [task.workspaceId, task.id],
      name: 'tasks_to_task_labels_task_workspace_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.workspaceId, table.taskLabelId],
      foreignColumns: [taskLabel.workspaceId, taskLabel.id],
      name: 'tasks_to_task_labels_label_workspace_fk',
    }).onDelete('cascade'),
  ],
);

export type TaskToTaskLabel = typeof taskToTaskLabel.$inferSelect;
export type NewTaskToTaskLabel = typeof taskToTaskLabel.$inferInsert;

// TASK ATTACHMENT

/**
 * Links a task to a media row, same shape as media.schema.ts's
 * chatAttachment. Deleting a task cascades
 * its attachment rows; the media row itself is only removed once its
 * reference count across every link table drops to zero, driven explicitly
 * by media.service.ts (apps/api). mediaId has no onDelete action on
 * purpose: a media row must never be deleted while an attachment still
 * points at it.
 */
export const taskAttachment = pgTable(
  'task_attachments',
  {
    id: primaryIdColumn,
    taskId: text('task_id')
      .notNull()
      .references(() => task.id, { onDelete: 'cascade' }),
    mediaId: text('media_id')
      .notNull()
      .references(() => media.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('taskAttachment_taskId_idx').on(table.taskId),
    index('taskAttachment_mediaId_idx').on(table.mediaId),
  ],
);

export type TaskAttachment = typeof taskAttachment.$inferSelect;
export type NewTaskAttachment = typeof taskAttachment.$inferInsert;

export type TaskAttachmentWithMedia = TaskAttachment & { media: Media };

/** Media row without the extracted text, which can be 100,000 characters per file. */
export type TaskAttachmentWithMediaSummary = TaskAttachment & {
  media: Omit<Media, 'extractedText'>;
};

// TASK RUN

export const taskRunStatuses = ['queued', 'running', 'succeeded', 'failed', 'canceled'] as const;
export type TaskRunStatus = (typeof taskRunStatuses)[number];
export const taskRunStatusEnum = pgEnum('task_run_status', taskRunStatuses);

export const taskRunActiveStatuses = [
  'queued',
  'running',
] as const satisfies readonly TaskRunStatus[];

export const taskRunOutcomes = ['completed', 'needs_input'] as const;
export type TaskRunOutcome = (typeof taskRunOutcomes)[number];

export interface TaskRunUsage {
  inputTokens: number;
  outputTokens: number;
  credits: number;
}

/**
 * One attempt of an agent to work a task. At most one run per task is active (queued or running),
 * enforced by a partial unique index. agentId has no onDelete action: set null on a composite FK
 * would null workspaceId too, so deleteAgentById clears it explicitly. A run outlives its agent
 * and keeps the version it ran.
 */
export const taskRun = pgTable(
  'task_runs',
  {
    id: primaryIdColumn,
    workspaceId: text('workspace_id').notNull(),
    taskId: text('task_id').notNull(),
    agentId: text('agent_id'),
    startedByUserId: text('started_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    status: taskRunStatusEnum('status').notNull().default('queued'),
    outcome: text('outcome').$type<TaskRunOutcome>(),
    // Restored on failure or stop. Only applied while the task is still in progress.
    previousTaskStatus: text('previous_task_status').notNull().$type<TaskStatus>(),
    agentVersionId: text('agent_version_id').notNull(),
    trace: jsonb('trace').notNull().$type<WorkflowAgentTraceStep[]>().default([]),
    // Null means no tool call has written anything yet, so a retry is safe.
    firstWriteAt: timestamp('first_write_at', { precision: 3 }),
    usage: jsonb('usage').notNull().$type<TaskRunUsage>().default({
      inputTokens: 0,
      outputTokens: 0,
      credits: 0,
    }),
    error: text('error'),
    attempt: integer('attempt').notNull().default(0),
    createdAt: timestamps.createdAt,
    startedAt: timestamp('started_at', { precision: 3 }),
    finishedAt: timestamp('finished_at', { precision: 3 }),
  },
  (table) => [
    uniqueIndex('taskRun_taskId_active_idx')
      .on(table.taskId)
      .where(sql`${table.status} in ('queued', 'running')`),
    index('taskRun_workspaceId_status_idx').on(table.workspaceId, table.status),
    index('taskRun_taskId_createdAt_idx').on(table.taskId, table.createdAt),
    unique('task_runs_workspace_id_unique').on(table.workspaceId, table.id),
    foreignKey({
      columns: [table.workspaceId, table.taskId],
      foreignColumns: [task.workspaceId, task.id],
      name: 'task_runs_task_workspace_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.workspaceId, table.agentId],
      foreignColumns: [agent.workspaceId, agent.id],
      name: 'task_runs_agent_workspace_fk',
    }),
    foreignKey({
      columns: [table.workspaceId, table.agentVersionId],
      foreignColumns: [agentVersion.workspaceId, agentVersion.id],
      name: 'task_runs_agent_version_workspace_fk',
    }),
  ],
);

export type TaskRun = typeof taskRun.$inferSelect;
export type NewTaskRun = typeof taskRun.$inferInsert;

// TASK COMMENT

export const taskCommentAuthorKinds = ['user', 'agent'] as const;
export type TaskCommentAuthorKind = (typeof taskCommentAuthorKinds)[number];
export const taskCommentAuthorKindEnum = pgEnum('task_comment_author_kind', taskCommentAuthorKinds);

/**
 * A markdown note on a task, written by a user or an agent. `authorKind` outlives the author:
 * purge and agent deletion null the id, and the kind still says "deleted user" vs "deleted agent".
 * authorAgentId has no onDelete action: set null on a composite FK would null workspaceId too, so
 * deleteAgentById clears it explicitly. Length limits are checked by the API.
 */
export const taskComment = pgTable(
  'task_comments',
  {
    id: primaryIdColumn,
    workspaceId: text('workspace_id').notNull(),
    taskId: text('task_id').notNull(),
    authorKind: taskCommentAuthorKindEnum('author_kind').notNull(),
    authorUserId: text('author_user_id').references(() => user.id, { onDelete: 'set null' }),
    authorAgentId: text('author_agent_id'),
    // The run that wrote the comment. Null for chat and user comments.
    taskRunId: text('task_run_id').references(() => taskRun.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    editedAt: timestamp('edited_at', { precision: 3 }),
    ...timestamps,
  },
  (table) => [
    index('taskComment_taskId_createdAt_idx').on(table.taskId, table.createdAt),
    index('taskComment_taskRunId_idx').on(table.taskRunId),
    foreignKey({
      columns: [table.workspaceId, table.taskId],
      foreignColumns: [task.workspaceId, task.id],
      name: 'task_comments_task_workspace_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.workspaceId, table.authorAgentId],
      foreignColumns: [agent.workspaceId, agent.id],
      name: 'task_comments_author_agent_workspace_fk',
    }),
    check(
      'taskComment_author_kind_check',
      sql`(${table.authorKind} = 'user' AND ${table.authorAgentId} IS NULL) OR (${table.authorKind} = 'agent' AND ${table.authorUserId} IS NULL)`,
    ),
  ],
);

export type TaskComment = typeof taskComment.$inferSelect;
export type NewTaskComment = typeof taskComment.$inferInsert;
