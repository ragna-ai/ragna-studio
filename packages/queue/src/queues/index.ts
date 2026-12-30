import {
  AGENT_IMAGE_QUEUE,
  EMAIL_CLASSIFY_QUEUE,
  EMAIL_DRAFT_QUEUE,
  EMAIL_SYNC_QUEUE,
  EMAILS_QUEUE,
  GEN_IMAGES_QUEUE,
  GEN_VIDEOS_QUEUE,
  KNOWLEDGE_INDEX_SWITCH_QUEUE,
  KNOWLEDGE_INGESTION_QUEUE,
  MEDIA_TEXT_EXTRACTION_QUEUE,
  NOTIFICATIONS_QUEUE,
  ONBOARDINGS_QUEUE,
  PURGE_QUEUE,
  TASK_RUNS_QUEUE,
  VISIBLE_WATERMARK_QUEUE,
  WORKFLOW_SCHEDULES_QUEUE,
  WORKFLOWS_QUEUE,
} from '../constants';
import type { QueueOptions } from 'bullmq';
import { getOrCreateQueue } from '../services/bullmq.service';

// With a custom jobId, a re-add is a no-op while the old job exists, so a kept failed job wedges retries.
const dedupedJobQueueOpts: Omit<QueueOptions, 'connection'> = {
  defaultJobOptions: { removeOnComplete: true, removeOnFail: true },
};

// A retry repeats the whole run, so only runs that haven't written yet are retried.
const taskRunQueueOpts: Omit<QueueOptions, 'connection'> = {
  defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 30_000 } },
};

export const queue = {
  email: () => getOrCreateQueue({ name: EMAILS_QUEUE }),
  onboarding: () => getOrCreateQueue({ name: ONBOARDINGS_QUEUE }),
  notification: () => getOrCreateQueue({ name: NOTIFICATIONS_QUEUE }),
  workflow: () => getOrCreateQueue({ name: WORKFLOWS_QUEUE }),
  workflowSchedules: () => getOrCreateQueue({ name: WORKFLOW_SCHEDULES_QUEUE }),
  knowledgeIngestion: () => getOrCreateQueue({ name: KNOWLEDGE_INGESTION_QUEUE }),
  knowledgeIndexSwitch: () => getOrCreateQueue({ name: KNOWLEDGE_INDEX_SWITCH_QUEUE }),
  agentImage: () => getOrCreateQueue({ name: AGENT_IMAGE_QUEUE }),
  genVideo: () => getOrCreateQueue({ name: GEN_VIDEOS_QUEUE }),
  genImages: () => getOrCreateQueue({ name: GEN_IMAGES_QUEUE }),
  emailSync: () => getOrCreateQueue({ name: EMAIL_SYNC_QUEUE, opts: dedupedJobQueueOpts }),
  emailClassify: () => getOrCreateQueue({ name: EMAIL_CLASSIFY_QUEUE, opts: dedupedJobQueueOpts }),
  emailDraft: () => getOrCreateQueue({ name: EMAIL_DRAFT_QUEUE, opts: dedupedJobQueueOpts }),
  purge: () => getOrCreateQueue({ name: PURGE_QUEUE }),
  mediaTextExtraction: () =>
    getOrCreateQueue({ name: MEDIA_TEXT_EXTRACTION_QUEUE, opts: dedupedJobQueueOpts }),
  visibleWatermark: () => getOrCreateQueue({ name: VISIBLE_WATERMARK_QUEUE }),
  taskRun: () => getOrCreateQueue({ name: TASK_RUNS_QUEUE, opts: taskRunQueueOpts }),
} as const;
