import { getRunForExecution, getRunStatus, updateRunStatus } from '@repo/database';
import { logger } from '@repo/logger';
import type { ProcessorJob, ProcessorSuccess, QueueWorker } from '@repo/queue';
import {
  createWorker,
  enqueueNotification,
  WORKFLOW_RUN_JOB,
  workflowRunJobSchema,
  WORKFLOWS_QUEUE,
} from '@repo/queue';
import type { WorkflowRunStatus } from '@repo/workflow';
import { executeWorkflowRun } from '../workflow/engine';

const TERMINAL_RUN_STATUSES: ReadonlySet<WorkflowRunStatus> = new Set([
  'completed',
  'failed',
  'cancelled',
]);

// Inline video renders take minutes, past the default lock.
const LOCK_DURATION_MS = 10 * 60 * 1000;

export function registerWorkflowJobProcessor(): QueueWorker {
  const workflowWorker = createWorker({
    name: WORKFLOWS_QUEUE,
    opts: {
      lockDuration: LOCK_DURATION_MS,
    },
    processor: processWorkflowJob,
  });

  workflowWorker.on('ready', () => {
    logger.info('Workflow processor is ready and listening for jobs');
  });

  return workflowWorker;
}

export async function processWorkflowJob(job: ProcessorJob): Promise<ProcessorSuccess> {
  logger.info(`Processing workflow jobId: ${job.id} name: ${job.name}`);

  switch (job.name) {
    case WORKFLOW_RUN_JOB: {
      const { runId } = workflowRunJobSchema.parse(job.data);

      // The engine leaves the run 'running' for retries; mark it failed only on the last attempt.
      try {
        await executeWorkflowRun({ runId });
        await notifyRunFinished({ runId });
      } catch (error) {
        const attempts = job.opts.attempts ?? 1;
        const isFinalAttempt = job.attemptsMade + 1 >= attempts;

        if (isFinalAttempt) {
          // Mark failed first so the notification reads status 'failed'.
          await markRunFailedBestEffort({ runId, error });
          await notifyRunFinished({ runId });
        }

        throw error;
      }
      break;
    }
    default: {
      throw new Error(`Unknown workflow job: ${job.name}`);
    }
  }

  logger.info(`Completed workflow jobId: ${job.id} name: ${job.name}`);
  return { success: true };
}

// Never mask the job error or overwrite a terminal status.
async function markRunFailedBestEffort({
  runId,
  error,
}: {
  runId: string;
  error: unknown;
}): Promise<void> {
  try {
    const status = await getRunStatus({ runId });
    if (status && TERMINAL_RUN_STATUSES.has(status)) {
      return;
    }

    const message = error instanceof Error ? error.message : String(error);
    await updateRunStatus({ runId, status: 'failed', error: message, finishedAt: new Date() });
  } catch (markError) {
    logger.error(`Failed to mark workflow run ${runId} as failed after final attempt:`, markError);
  }
}

async function notifyRunFinished({ runId }: { runId: string }): Promise<void> {
  try {
    const run = await getRunForExecution({ runId });
    if (!run) {
      logger.error(`Workflow run ${runId} not found, skipping notification`);
      return;
    }

    const userId = run.triggeredByUserId;
    if (!userId) {
      logger.info(`Workflow run ${runId} has no user, skipping notification`);
      return;
    }

    const data = {
      workflowId: run.workflowId,
      runId: run.id,
      workflowName: run.workflow.name,
      workspaceId: run.workflow.workspaceId,
    };

    switch (run.status) {
      case 'completed':
        await enqueueNotification({ userId, type: 'workflow_run_succeeded', data });
        break;
      case 'failed':
        await enqueueNotification({ userId, type: 'workflow_run_failed', data });
        break;
      default:
        // A user who cancelled already knows.
        logger.info(`Workflow run ${runId} has no notification type, skipping notification`);
    }
  } catch (error) {
    logger.error(`Failed to enqueue notification for workflow run ${runId}:`, error);
  }
}
