import {
  createWorkflowRun,
  getWorkflowForScheduledRun,
  hasActiveRun,
  isWorkflowOrganizationDeleted,
  resolveScheduledRunUserId,
  updateRunStatus,
} from '@repo/database';
import { logger } from '@repo/logger';
import type { ProcessorJob, QueueWorker } from '@repo/queue';
import {
  createWorker,
  queue,
  removeQueueJobScheduler,
  WORKFLOW_RUN_JOB,
  WORKFLOW_SCHEDULE_TICK_JOB,
  WORKFLOW_SCHEDULES_QUEUE,
  workflowRunJobSchema,
  workflowScheduleTickJobSchema,
} from '@repo/queue';

export function registerWorkflowScheduleJobProcessor(): QueueWorker {
  const scheduleWorker = createWorker({
    name: WORKFLOW_SCHEDULES_QUEUE,
    processor: processWorkflowScheduleJob,
  });

  scheduleWorker.on('ready', () => {
    logger.info('Workflow schedule processor is ready and listening for jobs');
  });

  return scheduleWorker;
}

export async function processWorkflowScheduleJob(job: ProcessorJob): Promise<void> {
  logger.info(`Processing workflow schedule jobId: ${job.id} name: ${job.name}`);

  switch (job.name) {
    case WORKFLOW_SCHEDULE_TICK_JOB: {
      const { workflowId } = workflowScheduleTickJobSchema.parse(job.data);
      await processScheduleTick({ workflowId });
      break;
    }
    default: {
      throw new Error(`Unknown workflow schedule job: ${job.name}`);
    }
  }

  logger.info(`Completed workflow schedule jobId: ${job.id} name: ${job.name}`);
}

// A scheduled run is created like a manual one.
async function processScheduleTick({ workflowId }: { workflowId: string }): Promise<void> {
  const workflow = await getWorkflowForScheduledRun({ workflowId });

  // Self-heals schedulers of deleted or unscheduled workflows.
  if (!workflow || !workflow.scheduleCron || !workflow.publishedDefinition) {
    logger.info(`Workflow ${workflowId} has no active schedule, removing its job scheduler`);
    await removeQueueJobScheduler({
      queueName: WORKFLOW_SCHEDULES_QUEUE,
      schedulerId: workflowId,
    });
    return;
  }

  // Keep the scheduler so a restore resumes the schedule.
  if (await isWorkflowOrganizationDeleted({ workflowId })) {
    logger.info(`Workflow ${workflowId} belongs to a deleted organization, skipping this tick`);
    return;
  }

  // Skip rather than stack.
  if (await hasActiveRun({ workflowId })) {
    logger.info(`Workflow ${workflowId} already has an active run, skipping this tick`);
    return;
  }

  const runUserId = await resolveScheduledRunUserId({ workflowId });
  if (!runUserId) {
    logger.info(`Workflow ${workflowId} schedule paused: its author can no longer run it`);
    return;
  }

  const run = await createWorkflowRun({
    workflowId,
    definition: workflow.publishedDefinition,
    triggeredBy: 'schedule',
    triggeredByUserId: runUserId,
  });

  try {
    await queue.workflow().add(WORKFLOW_RUN_JOB, workflowRunJobSchema.parse({ runId: run.id }), {
      attempts: 3,
    });
  } catch (error) {
    logger.error(`Failed to enqueue scheduled workflow run ${run.id}:`, error);

    // Best-effort: else the run stays 'pending' with no job.
    try {
      await updateRunStatus({
        runId: run.id,
        status: 'failed',
        error: 'Failed to enqueue workflow run',
        finishedAt: new Date(),
      });
    } catch (markError) {
      logger.error(`Failed to mark scheduled workflow run ${run.id} as failed:`, markError);
    }

    throw error;
  }
}
