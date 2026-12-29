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

// WORKFLOW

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
    // Draft graph, edited on the canvas.
    definition: jsonb('definition')
      .notNull()
      .$type<WorkflowDefinition>()
      .default(emptyWorkflowDefinition),
    // Snapshot used for execution. Null until the workflow is published.
    publishedDefinition: jsonb('published_definition').$type<WorkflowDefinition>(),
    // Denormalized from the published trigger config for reconciliation
    // queries and list-view display. Null when unpublished or manual-triggered;
    // `published_definition` stays the semantic source of truth.
    scheduleCron: text('schedule_cron'),
    scheduleTimezone: text('schedule_timezone'),
    // Ids of the agents in `publishedDefinition`, written on publish. Lets "which workflows use
    // this agent" be an indexed lookup instead of a JSON walk.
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

// WORKFLOW RUN

export const workflowRun = pgTable(
  'workflow_runs',
  {
    id: primaryIdColumn,
    workflowId: text('workflow_id')
      .notNull()
      .references(() => workflow.id, { onDelete: 'cascade' }),
    status: text('status').notNull().$type<WorkflowRunStatus>().default('pending'),
    // Origin of the run: a manual run-endpoint call or a schedule tick.
    triggeredBy: text('triggered_by').notNull().$type<WorkflowRunTrigger>().default('manual'),
    // The user whose credits, chats and notifications this run uses.
    triggeredByUserId: text('triggered_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    // Snapshot of the published definition at enqueue time, so later edits
    // to the workflow don't change how a past run is displayed or replayed.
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

// WORKFLOW RUN STEP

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
    // Only nodes that run a referenced agent's tool loop populate this (the
    // agent node's agentId path, the team node); every other node type
    // leaves it null.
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
