import type {
  Workflow,
  WorkflowRun,
  WorkflowRunListItem,
  WorkflowRunWithSteps,
  WorkflowWithSchedulePaused,
} from '@repo/database';
import {
  createWorkflow,
  createWorkflowRun,
  deleteWorkflowById,
  getAllWorkflowsByWorkspaceId,
  getRunById,
  getRunsByWorkflowId,
  getWorkflowById,
  getWorkflowCountByWorkspaceId,
  getWorkflowWithSchedulePausedById,
  publishWorkflow,
  updateRunStatus,
  updateWorkflow,
} from '@repo/database';
import { logger } from '@repo/logger';
import {
  queue,
  removeQueueJobScheduler,
  upsertQueueJobScheduler,
  WORKFLOW_RUN_JOB,
  WORKFLOW_SCHEDULE_TICK_JOB,
  WORKFLOW_SCHEDULES_QUEUE,
  workflowRunJobSchema,
  workflowScheduleTickJobSchema,
} from '@repo/queue';
import { tryCatch } from '@repo/utils';
import type { WorkflowDefinition, WorkflowGraphIssue } from '@repo/workflow';
import { getScheduleFromDefinition, validateWorkflowDefinition } from '@repo/workflow';
import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '../exceptions';
import { throwIfForeignReference } from '../utils/foreign-reference';

async function loadOwnedWorkflow({
  workspaceId,
  workflowId,
}: {
  workspaceId: string;
  workflowId: string;
}): Promise<Workflow> {
  const { error, data: workflowRecord } = await tryCatch(() =>
    getWorkflowById({ workflowId, workspaceId }),
  );

  if (error !== null) {
    logger.error('Failed to load workflow', error);
    throw new InternalServerErrorException('Failed to load workflow');
  }

  if (!workflowRecord) {
    throw new NotFoundException('Workflow not found');
  }

  return workflowRecord;
}

async function loadOwnedRun({
  workflowId,
  runId,
}: {
  workflowId: string;
  runId: string;
}): Promise<WorkflowRunWithSteps> {
  const { error, data: run } = await tryCatch(() => getRunById({ runId, workflowId }));

  if (error !== null) {
    logger.error('Failed to load workflow run', error);
    throw new InternalServerErrorException('Failed to load workflow run');
  }

  if (!run) {
    throw new NotFoundException('Workflow run not found');
  }

  return run;
}

export interface ListWorkflowsResult {
  workflows: Awaited<ReturnType<typeof getAllWorkflowsByWorkspaceId>>;
  meta: { totalCount: number };
}

export async function listWorkflows({
  workspaceId,
  page,
  limit,
  sort,
}: {
  workspaceId: string;
  page: number;
  limit: number;
  sort: 'asc' | 'desc';
}): Promise<ListWorkflowsResult> {
  const offset = (page - 1) * limit;

  const { error: countError, data: totalCount } = await tryCatch(() =>
    getWorkflowCountByWorkspaceId({ workspaceId }),
  );

  if (countError !== null) {
    logger.error('Failed to count workflows', countError);
    throw new InternalServerErrorException('Failed to list workflows');
  }

  const { error, data: workflows } = await tryCatch(() =>
    getAllWorkflowsByWorkspaceId({ workspaceId, limit, sort, offset }),
  );

  if (error !== null || !workflows) {
    logger.error('Failed to list workflows', error);
    throw new InternalServerErrorException('Failed to list workflows');
  }

  return { workflows, meta: { totalCount: totalCount ?? 0 } };
}

export async function createWorkflowForUser({
  workspaceId,
  userId,
  name,
  description,
  definition,
}: {
  workspaceId: string;
  userId: string;
  name: string;
  description?: string;
  definition: WorkflowDefinition;
}): Promise<Workflow> {
  const { error, data: workflowRecord } = await tryCatch(() =>
    createWorkflow({ userId, workspaceId, name, description, definition }),
  );

  throwIfForeignReference(error);

  if (error !== null || !workflowRecord) {
    logger.error('Failed to create workflow', error);
    throw new InternalServerErrorException('Failed to create workflow');
  }

  return workflowRecord;
}

export async function getWorkflowForWorkspace({
  workspaceId,
  workflowId,
}: {
  workspaceId: string;
  workflowId: string;
}): Promise<WorkflowWithSchedulePaused> {
  const { error, data: workflowRecord } = await tryCatch(() =>
    getWorkflowWithSchedulePausedById({ workflowId, workspaceId }),
  );

  if (error !== null) {
    logger.error('Failed to load workflow', error);
    throw new InternalServerErrorException('Failed to load workflow');
  }

  if (!workflowRecord) {
    throw new NotFoundException('Workflow not found');
  }

  return workflowRecord;
}

/** Name, description and definition. */
export async function updateWorkflowForWorkspace({
  workspaceId,
  workflowId,
  name,
  description,
  definition,
}: {
  workspaceId: string;
  workflowId: string;
  name?: string;
  description?: string;
  definition?: WorkflowDefinition;
}): Promise<Workflow> {
  const { error, data: workflowRecord } = await tryCatch(() =>
    updateWorkflow({ workflowId, workspaceId, name, description, definition }),
  );

  throwIfForeignReference(error);

  if (error !== null) {
    logger.error('Failed to update workflow', error);
    throw new InternalServerErrorException('Failed to update workflow');
  }

  if (!workflowRecord) {
    throw new NotFoundException('Workflow not found');
  }

  return workflowRecord;
}

/** Idempotent. An orphaned scheduler is cleaned up by the worker, so that failure must not fail the delete. */
export async function deleteWorkflowForWorkspace({
  workspaceId,
  workflowId,
}: {
  workspaceId: string;
  workflowId: string;
}): Promise<void> {
  await deleteWorkflowById({ workflowId, workspaceId });

  const { error: schedulerError } = await tryCatch(() =>
    removeQueueJobScheduler({ queueName: WORKFLOW_SCHEDULES_QUEUE, schedulerId: workflowId }),
  );

  if (schedulerError !== null) {
    logger.error('Failed to remove workflow schedule after delete', schedulerError);
  }
}

export type PublishWorkflowResult =
  | { published: true; workflow: Workflow }
  | { published: false; issues: WorkflowGraphIssue[] };

/** An invalid definition returns `published: false` with issues instead of throwing. */
export async function publishWorkflowForWorkspace({
  workspaceId,
  workflowId,
}: {
  workspaceId: string;
  workflowId: string;
}): Promise<PublishWorkflowResult> {
  const workflowRecord = await loadOwnedWorkflow({ workspaceId, workflowId });

  const validation = validateWorkflowDefinition(workflowRecord.definition);

  if (!validation.valid) {
    return { published: false, issues: validation.issues };
  }

  const schedule = getScheduleFromDefinition(workflowRecord.definition);

  const { error, data: publishedWorkflow } = await tryCatch(() =>
    publishWorkflow({
      workflowId,
      workspaceId,
      scheduleCron: schedule?.cron ?? null,
      scheduleTimezone: schedule?.timezone ?? null,
    }),
  );

  if (error !== null || !publishedWorkflow) {
    logger.error('Failed to publish workflow', error);
    throw new InternalServerErrorException('Failed to publish workflow');
  }

  // A sync failure is a 500 with no rollback: publish is retryable and the worker reconciles drift.
  const { error: schedulerError } = await tryCatch(async () => {
    if (!schedule) {
      return removeQueueJobScheduler({
        queueName: WORKFLOW_SCHEDULES_QUEUE,
        schedulerId: workflowId,
      });
    }

    return upsertQueueJobScheduler({
      queueName: WORKFLOW_SCHEDULES_QUEUE,
      schedulerId: workflowId,
      repeat: { pattern: schedule.cron, tz: schedule.timezone },
      job: {
        name: WORKFLOW_SCHEDULE_TICK_JOB,
        data: workflowScheduleTickJobSchema.parse({ workflowId }),
        opts: { attempts: 1, removeOnComplete: true, removeOnFail: { age: 24 * 3600 } },
      },
    });
  });

  if (schedulerError !== null) {
    logger.error('Failed to sync workflow schedule after publish', schedulerError);
    throw new InternalServerErrorException('Failed to sync workflow schedule');
  }

  return { published: true, workflow: publishedWorkflow };
}

export type StartWorkflowRunResult =
  | { started: true; run: WorkflowRun }
  | { started: false; issues: WorkflowGraphIssue[] };

/** An invalid definition is a returned result, not a thrown exception. */
export async function startWorkflowRun({
  workspaceId,
  userId,
  workflowId,
  input,
}: {
  workspaceId: string;
  userId: string;
  workflowId: string;
  input?: string;
}): Promise<StartWorkflowRunResult> {
  const { publishedDefinition } = await loadOwnedWorkflow({ workspaceId, workflowId });

  if (!publishedDefinition) {
    throw new BadRequestException('Workflow is not published');
  }

  const validation = validateWorkflowDefinition(publishedDefinition);

  if (!validation.valid) {
    return { started: false, issues: validation.issues };
  }

  const { error, data: run } = await tryCatch(() =>
    createWorkflowRun({
      workflowId,
      definition: publishedDefinition,
      input,
      triggeredByUserId: userId,
    }),
  );

  if (error !== null || !run) {
    logger.error('Failed to create workflow run', error);
    throw new InternalServerErrorException('Failed to create workflow run');
  }

  const { error: enqueueError } = await tryCatch(() =>
    queue.workflow().add(WORKFLOW_RUN_JOB, workflowRunJobSchema.parse({ runId: run.id }), {
      attempts: 3,
    }),
  );

  if (enqueueError !== null) {
    logger.error('Failed to enqueue workflow run', enqueueError);

    // Best-effort: else the run stays 'pending' with no job.
    await tryCatch(() =>
      updateRunStatus({
        runId: run.id,
        status: 'failed',
        error: 'Failed to enqueue workflow run',
        finishedAt: new Date(),
      }),
    );

    throw new InternalServerErrorException('Failed to enqueue workflow run');
  }

  return { started: true, run };
}

/** Unpaginated: runs per workflow are bounded. */
export async function listWorkflowRuns({
  workspaceId,
  workflowId,
}: {
  workspaceId: string;
  workflowId: string;
}): Promise<WorkflowRunListItem[]> {
  await loadOwnedWorkflow({ workspaceId, workflowId });

  const { error, data: runs } = await tryCatch(() => getRunsByWorkflowId({ workflowId }));

  if (error !== null || !runs) {
    logger.error('Failed to list workflow runs', error);
    throw new InternalServerErrorException('Failed to list workflow runs');
  }

  return runs;
}

export async function getWorkflowRun({
  workspaceId,
  workflowId,
  runId,
}: {
  workspaceId: string;
  workflowId: string;
  runId: string;
}): Promise<WorkflowRunWithSteps> {
  await loadOwnedWorkflow({ workspaceId, workflowId });
  return loadOwnedRun({ workflowId, runId });
}

export async function cancelWorkflowRun({
  workspaceId,
  workflowId,
  runId,
}: {
  workspaceId: string;
  workflowId: string;
  runId: string;
}): Promise<WorkflowRunWithSteps> {
  await loadOwnedWorkflow({ workspaceId, workflowId });
  const run = await loadOwnedRun({ workflowId, runId });

  if (run.status !== 'pending' && run.status !== 'running') {
    throw new BadRequestException(`Workflow run cannot be cancelled while ${run.status}`);
  }

  const { error: cancelError } = await tryCatch(() =>
    updateRunStatus({ runId, status: 'cancelled', finishedAt: new Date() }),
  );

  if (cancelError !== null) {
    logger.error('Failed to cancel workflow run', cancelError);
    throw new InternalServerErrorException('Failed to cancel workflow run');
  }

  // With steps, to match getWorkflowRun.
  return loadOwnedRun({ workflowId, runId });
}
