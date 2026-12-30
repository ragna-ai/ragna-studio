import type {
  WorkflowAgentTraceStep,
  WorkflowDefinition,
  WorkflowRunStatus,
  WorkflowRunTrigger,
  WorkflowStepStatus,
} from '@repo/workflow';
import { sql } from 'drizzle-orm';
import { index, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { primaryIdColumn, timestamps } from './common.schema';
import { user } from './user.schema';
import { workspace } from './workspace.schema';

const emptyWorkflowDefinition = { nodes: [], edges: [] };

export const workflow = pgTable(
  'workflows',
  {
    id: primaryIdColumn,
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    // Draft graph.
    definition: jsonb('definition')
      .notNull()
      .$type<WorkflowDefinition>()
      .default(emptyWorkflowDefinition),
    // Used for execution. Null until published.
    publishedDefinition: jsonb('published_definition').$type<WorkflowDefinition>(),
    // Denormalised for queries; `published_definition` is the source of truth.
    scheduleCron: text('schedule_cron'),
    scheduleTimezone: text('schedule_timezone'),
    // Written on publish so "which workflows use this agent" is an indexed lookup.
    agentIds: text('agent_ids')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    ...timestamps,
  },
  (table) => [
    index('workflow_userId_idx').on(table.userId),
    index('workflow_workspaceId_idx').on(table.workspaceId),
    index('workflow_agentIds_idx').using('gin', table.agentIds),
  ],
);

export type Workflow = typeof workflow.$inferSelect;
export type NewWorkflow = typeof workflow.$inferInsert;

export const workflowRun = pgTable(
  'workflow_runs',
  {
    id: primaryIdColumn,
    workflowId: text('workflow_id')
      .notNull()
      .references(() => workflow.id, { onDelete: 'cascade' }),
    status: text('status').notNull().$type<WorkflowRunStatus>().default('pending'),
    triggeredBy: text('triggered_by').notNull().$type<WorkflowRunTrigger>().default('manual'),
    // Pays the credits and gets the chats and notifications.
    triggeredByUserId: text('triggered_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    // Snapshot, so later edits don't change past runs.
    definition: jsonb('definition').notNull().$type<WorkflowDefinition>(),
    input: text('input'),
    output: text('output'),
    error: text('error'),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
    ...timestamps,
  },
  (table) => [index('workflowRun_workflowId_idx').on(table.workflowId)],
);

export type WorkflowRun = typeof workflowRun.$inferSelect;
export type NewWorkflowRun = typeof workflowRun.$inferInsert;

export const workflowRunStep = pgTable(
  'workflow_run_steps',
  {
    id: primaryIdColumn,
    runId: text('run_id')
      .notNull()
      .references(() => workflowRun.id, { onDelete: 'cascade' }),
    nodeId: text('node_id').notNull(),
    status: text('status').notNull().$type<WorkflowStepStatus>().default('pending'),
    input: text('input'),
    output: text('output'),
    // Only agent and team nodes set this.
    trace: jsonb('trace').$type<WorkflowAgentTraceStep[]>(),
    error: text('error'),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
    ...timestamps,
  },
  (table) => [
    index('workflowRunStep_runId_idx').on(table.runId),
    uniqueIndex('workflowRunStep_runId_nodeId_idx').on(table.runId, table.nodeId),
  ],
);

export type WorkflowRunStep = typeof workflowRunStep.$inferSelect;
export type NewWorkflowRunStep = typeof workflowRunStep.$inferInsert;

export type WorkflowRunWithSteps = WorkflowRun & { steps: WorkflowRunStep[] };
export type WorkflowRunWithWorkflow = WorkflowRun & { workflow: Workflow };
