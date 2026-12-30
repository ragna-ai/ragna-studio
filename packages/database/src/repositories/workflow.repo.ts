import { getWorkflowAgentIds, type WorkflowDefinition } from '@repo/workflow';
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { db } from '../db';
import { ForeignReferenceError } from '../errors';
import type { Workflow } from '../schema';
import { agent, organization, user, workflow, workspace } from '../schema';
import { workspaceAccessCondition } from './workspace.repo';

export type { Workflow, NewWorkflow } from '../schema';

async function assertAgentsInWorkspace({
  definition,
  workspaceId,
}: {
  definition: WorkflowDefinition;
  workspaceId: string;
}): Promise<void> {
  const agentIds = getWorkflowAgentIds(definition);
  if (agentIds.length === 0) {
    return;
  }

  const foundAgents = await db
    .select({ id: agent.id })
    .from(agent)
    .where(and(inArray(agent.id, agentIds), eq(agent.workspaceId, workspaceId)));

  if (foundAgents.length === agentIds.length) {
    return;
  }

  const foundIds = new Set(foundAgents.map((foundAgent) => foundAgent.id));
  throw new ForeignReferenceError({
    resource: 'agent',
    ids: agentIds.filter((agentId) => !foundIds.has(agentId)),
  });
}

export async function createWorkflow(values: {
  userId: string;
  workspaceId: string;
  name: string;
  description?: string;
  definition: WorkflowDefinition;
}): Promise<Workflow> {
  await assertAgentsInWorkspace({
    definition: values.definition,
    workspaceId: values.workspaceId,
  });

  const [createdWorkflow] = await db.insert(workflow).values(values).returning();

  if (!createdWorkflow) {
    throw new Error('Failed to create workflow');
  }

  return createdWorkflow;
}

export async function updateWorkflow({
  workflowId,
  workspaceId,
  name,
  description,
  definition,
}: {
  workflowId: string;
  workspaceId: string;
  name?: string;
  description?: string;
  definition?: WorkflowDefinition;
}): Promise<Workflow | null> {
  if (definition) {
    await assertAgentsInWorkspace({ definition, workspaceId });
  }

  const [updatedWorkflow] = await db
    .update(workflow)
    .set({ name, description, definition })
    .where(and(eq(workflow.id, workflowId), eq(workflow.workspaceId, workspaceId)))
    .returning();

  return updatedWorkflow ?? null;
}

export async function getWorkflowById({
  workflowId,
  workspaceId,
}: {
  workflowId: string;
  workspaceId: string;
}): Promise<Workflow | null> {
  const workflowRecord = await db.query.workflow.findFirst({
    where: { id: workflowId, workspaceId },
  });

  return workflowRecord || null;
}

export interface WorkflowWithSchedulePaused extends Workflow {
  schedulePaused: boolean;
}

export async function getWorkflowWithSchedulePausedById({
  workflowId,
  workspaceId,
}: {
  workflowId: string;
  workspaceId: string;
}): Promise<WorkflowWithSchedulePaused | null> {
  const [row] = await db
    .select({ workflow, schedulePaused: schedulePausedSql() })
    .from(workflow)
    .innerJoin(workspace, eq(workspace.id, workflow.workspaceId))
    .innerJoin(organization, eq(organization.id, workspace.organizationId))
    .leftJoin(user, eq(user.id, workflow.userId))
    .where(and(eq(workflow.id, workflowId), eq(workflow.workspaceId, workspaceId)))
    .limit(1);

  return row ? { ...row.workflow, schedulePaused: row.schedulePaused } : null;
}

export async function getWorkflowCountByWorkspaceId({
  workspaceId,
}: {
  workspaceId: string;
}): Promise<number> {
  return db.$count(workflow, eq(workflow.workspaceId, workspaceId));
}

export async function getAllWorkflowsByWorkspaceId({
  workspaceId,
  limit,
  sort = 'desc',
  offset,
}: {
  workspaceId: string;
  limit?: number;
  sort?: 'asc' | 'desc';
  offset?: number;
}) {
  const query = db
    .select({
      id: workflow.id,
      name: workflow.name,
      description: workflow.description,
      publishedDefinition: workflow.publishedDefinition,
      scheduleCron: workflow.scheduleCron,
      scheduleTimezone: workflow.scheduleTimezone,
      schedulePaused: schedulePausedSql(),
      createdAt: workflow.createdAt,
      updatedAt: workflow.updatedAt,
    })
    .from(workflow)
    .innerJoin(workspace, eq(workspace.id, workflow.workspaceId))
    .innerJoin(organization, eq(organization.id, workspace.organizationId))
    .leftJoin(user, eq(user.id, workflow.userId))
    .where(eq(workflow.workspaceId, workspaceId))
    .orderBy(sort === 'asc' ? asc(workflow.createdAt) : desc(workflow.createdAt))
    .$dynamic();

  if (limit !== undefined) query.limit(limit);
  if (offset !== undefined) query.offset(offset);
  return query;
}

export async function deleteWorkflowById({
  workflowId,
  workspaceId,
}: {
  workflowId: string;
  workspaceId: string;
}): Promise<void> {
  await db
    .delete(workflow)
    .where(and(eq(workflow.id, workflowId), eq(workflow.workspaceId, workspaceId)));
}

export async function publishWorkflow({
  workflowId,
  workspaceId,
  scheduleCron,
  scheduleTimezone,
}: {
  workflowId: string;
  workspaceId: string;
  scheduleCron?: string | null;
  scheduleTimezone?: string | null;
}): Promise<Workflow | null> {
  const existingWorkflow = await getWorkflowById({ workflowId, workspaceId });

  if (!existingWorkflow) {
    return null;
  }

  const [publishedWorkflow] = await db
    .update(workflow)
    .set({
      publishedDefinition: existingWorkflow.definition,
      agentIds: getWorkflowAgentIds(existingWorkflow.definition),
      scheduleCron: scheduleCron ?? null,
      scheduleTimezone: scheduleTimezone ?? null,
    })
    .where(and(eq(workflow.id, workflowId), eq(workflow.workspaceId, workspaceId)))
    .returning();

  return publishedWorkflow ?? null;
}

export type ScheduledWorkflow = {
  id: string;
  scheduleCron: string;
  scheduleTimezone: string | null;
};

export async function getScheduledWorkflows(): Promise<ScheduledWorkflow[]> {
  const workflows = await db.query.workflow.findMany({
    columns: {
      id: true,
      scheduleCron: true,
      scheduleTimezone: true,
    },
    where: { scheduleCron: { isNotNull: true } },
  });

  // The column type stays nullable despite the `isNotNull` filter.
  return workflows.flatMap((workflowRow) =>
    workflowRow.scheduleCron
      ? [
          {
            id: workflowRow.id,
            scheduleCron: workflowRow.scheduleCron,
            scheduleTimezone: workflowRow.scheduleTimezone,
          },
        ]
      : [],
  );
}

/** No ownership check: the id comes from the queue job's scheduler. */
export async function getWorkflowForScheduledRun({
  workflowId,
}: {
  workflowId: string;
}): Promise<Workflow | null> {
  const workflowRecord = await db.query.workflow.findFirst({
    where: { id: workflowId },
  });

  return workflowRecord || null;
}

/** Schedule ticks must not run then. */
export async function isWorkflowOrganizationDeleted({
  workflowId,
}: {
  workflowId: string;
}): Promise<boolean> {
  const [row] = await db
    .select({ deletedAt: organization.deletedAt })
    .from(workflow)
    .innerJoin(workspace, eq(workspace.id, workflow.workspaceId))
    .innerJoin(organization, eq(organization.id, workspace.organizationId))
    .where(eq(workflow.id, workflowId))
    .limit(1);

  return Boolean(row?.deletedAt);
}

/** The outer query must join `workflows`, `users`, `workspaces` and `organizations`, so Drizzle keeps column qualifiers. */
function authorCanRunSql(): SQL<boolean> {
  return sql<boolean>`(${isNotNull(workflow.userId)} and ${isNull(user.deletedAt)} and ${workspaceAccessCondition({ userId: workflow.userId })})`;
}

function schedulePausedSql(): SQL<boolean> {
  return sql<boolean>`(${isNotNull(workflow.scheduleCron)} and not ${authorCanRunSql()})`;
}

/** Null pauses the schedule. */
export async function resolveScheduledRunUserId({
  workflowId,
}: {
  workflowId: string;
}): Promise<string | null> {
  const [row] = await db
    .select({ authorId: workflow.userId, authorCanRun: authorCanRunSql() })
    .from(workflow)
    .innerJoin(workspace, eq(workspace.id, workflow.workspaceId))
    .innerJoin(organization, eq(organization.id, workspace.organizationId))
    .leftJoin(user, eq(user.id, workflow.userId))
    .where(eq(workflow.id, workflowId))
    .limit(1);

  return row?.authorCanRun ? row.authorId : null;
}
