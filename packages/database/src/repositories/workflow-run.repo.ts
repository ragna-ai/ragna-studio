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

/**
 * Overlap guard for the schedule tick processor: a workflow with an
 * unfinished run (pending or running) skips this tick rather than stacking.
 */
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

/** A workflow's runs without their definition snapshot, newest first. */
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

/**
 * No ownership check: called by the worker, which only has the run id from
 * the queue job. The run row carries the user it executes as.
 */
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

/**
 * Cheap status-only read, used by the engine to detect a mid-flight cancel
 * between node executions without paying for the full run + workflow join.
 */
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

/**
 * Sweeper for runs a crashed/dropped job left stuck: 'pending' past
 * `pendingBefore` or 'running' past `runningBefore` are marked 'failed'. The
 * status check lives in the where-clause (not read-then-write), so a run
 * that reached a terminal status between the sweep query and this update is
 * never overwritten. Returns the number of runs marked, for logging.
 */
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
