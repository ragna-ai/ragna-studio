import type {
  WorkflowAgentTraceStep,
  WorkflowDefinition,
  WorkflowRunStatus,
  WorkflowRunTrigger,
  WorkflowStepStatus,
} from '@repo/workflow';
import { and, eq, lt, or } from 'drizzle-orm';
import { db } from '../db';
import type {
  WorkflowRun,
  WorkflowRunStep,
  WorkflowRunWithSteps,
  WorkflowRunWithWorkflow,
} from '../schema';
import { workflowRun, workflowRunStep } from '../schema';

export type {
  WorkflowRun,
  WorkflowRunStep,
  WorkflowRunWithSteps,
  WorkflowRunWithWorkflow,
} from '../schema';

export async function createWorkflowRun({
  workflowId,
  definition,
  input,
  triggeredBy,
  triggeredByUserId,
}: {
  workflowId: string;
  definition: WorkflowDefinition;
  input?: string;
  triggeredBy?: WorkflowRunTrigger;
  triggeredByUserId: string | null;
}): Promise<WorkflowRun> {
  const [createdRun] = await db
    .insert(workflowRun)
    .values({
      workflowId,
      definition,
      input,
      triggeredBy,
      triggeredByUserId,
    })
    .returning();

  if (!createdRun) {
    throw new Error('Failed to create workflow run');
  }

  return createdRun;
}

/** A workflow with an unfinished run skips the tick instead of stacking. */
export async function hasActiveRun({ workflowId }: { workflowId: string }): Promise<boolean> {
  const activeRun = await db.query.workflowRun.findFirst({
    where: { workflowId, status: { in: ['pending', 'running'] } },
    columns: { id: true },
  });

  return activeRun !== undefined;
}

export async function getRunById({
  runId,
  workflowId,
}: {
  runId: string;
  workflowId: string;
}): Promise<WorkflowRunWithSteps | null> {
  const runRecord = await db.query.workflowRun.findFirst({
    where: { id: runId, workflowId },
    with: {
      steps: true,
    },
  });

  return runRecord || null;
}

export type WorkflowRunListItem = Omit<WorkflowRun, 'definition'>;

/** Without the definition snapshot. */
export async function getRunsByWorkflowId({
  workflowId,
}: {
  workflowId: string;
}): Promise<WorkflowRunListItem[]> {
  const runs = await db.query.workflowRun.findMany({
    columns: { definition: false },
    where: { workflowId },
    orderBy: (t, { desc }) => desc(t.createdAt),
  });

  return runs;
}

/** No ownership check: the worker only has the run id from its queue job. */
export async function getRunForExecution({
  runId,
}: {
  runId: string;
}): Promise<WorkflowRunWithWorkflow | null> {
  const runRecord = await db.query.workflowRun.findFirst({
    where: { id: runId },
    with: {
      workflow: true,
    },
  });

  return runRecord || null;
}

/** Cheap read to detect a mid-run cancel between nodes. */
export async function getRunStatus({
  runId,
}: {
  runId: string;
}): Promise<WorkflowRunStatus | null> {
  const runRecord = await db.query.workflowRun.findFirst({
    where: { id: runId },
    columns: { status: true },
  });

  return runRecord?.status ?? null;
}

export async function updateRunStatus({
  runId,
  status,
  output,
  error,
  startedAt,
  finishedAt,
}: {
  runId: string;
  status: WorkflowRunStatus;
  output?: string;
  error?: string;
  startedAt?: Date;
  finishedAt?: Date;
}): Promise<WorkflowRun> {
  const [updatedRun] = await db
    .update(workflowRun)
    .set({ status, output, error, startedAt, finishedAt })
    .where(eq(workflowRun.id, runId))
    .returning();

  if (!updatedRun) {
    throw new Error('Failed to update workflow run status');
  }

  return updatedRun;
}

export async function upsertRunStep({
  runId,
  nodeId,
  status,
  input,
  output,
  trace,
  error,
  startedAt,
  finishedAt,
}: {
  runId: string;
  nodeId: string;
  status: WorkflowStepStatus;
  input?: string;
  output?: string;
  trace?: WorkflowAgentTraceStep[];
  error?: string;
  startedAt?: Date;
  finishedAt?: Date;
}): Promise<WorkflowRunStep> {
  const [upsertedStep] = await db
    .insert(workflowRunStep)
    .values({
      runId,
      nodeId,
      status,
      input,
      output,
      trace,
      error,
      startedAt,
      finishedAt,
    })
    .onConflictDoUpdate({
      target: [workflowRunStep.runId, workflowRunStep.nodeId],
      set: {
        status,
        input,
        output,
        trace,
        error,
        startedAt,
        finishedAt,
      },
    })
    .returning();

  if (!upsertedStep) {
    throw new Error('Failed to save workflow run step');
  }

  return upsertedStep;
}

/** The status check is in the where-clause, so a run that just finished is never overwritten. */
export async function failStaleRuns({
  pendingBefore,
  runningBefore,
}: {
  pendingBefore: Date;
  runningBefore: Date;
}): Promise<number> {
  const staleRuns = await db
    .update(workflowRun)
    .set({ status: 'failed', error: 'timed out', finishedAt: new Date() })
    .where(
      or(
        and(eq(workflowRun.status, 'pending'), lt(workflowRun.createdAt, pendingBefore)),
        and(eq(workflowRun.status, 'running'), lt(workflowRun.startedAt, runningBefore)),
      ),
    )
    .returning({ id: workflowRun.id });

  return staleRuns.length;
}

export async function getStepsByRunId({ runId }: { runId: string }): Promise<WorkflowRunStep[]> {
  const steps = await db.query.workflowRunStep.findMany({
    where: { runId },
    orderBy: (t, { asc }) => asc(t.createdAt),
  });

  return steps;
}
