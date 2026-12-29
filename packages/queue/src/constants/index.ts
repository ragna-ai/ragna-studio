import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

export const CRON_QUEUE_NAME = '__cron__';
export const ONBOARDINGS_QUEUE = 'onboardings-queue';
export const EMAILS_QUEUE = 'emails-queue';
export const NOTIFICATIONS_QUEUE = 'notifications-queue';
export const WORKFLOWS_QUEUE = 'workflows-queue';
export const WORKFLOW_SCHEDULES_QUEUE = 'workflow-schedules-queue';
export const KNOWLEDGE_INGESTION_QUEUE = 'knowledge-ingestion-queue';
export const KNOWLEDGE_INDEX_SWITCH_QUEUE = 'knowledge-index-switch-queue';
export const AGENT_IMAGE_QUEUE = 'agent-image-queue';
export const GEN_VIDEOS_QUEUE = 'gen-videos-queue';
export const GEN_IMAGES_QUEUE = 'gen-images-queue';
export const EMAIL_SYNC_QUEUE = 'email-sync-queue';
export const EMAIL_CLASSIFY_QUEUE = 'email-classify-queue';
export const EMAIL_DRAFT_QUEUE = 'email-draft-queue';
export const PURGE_QUEUE = 'purge-queue';
export const VISIBLE_WATERMARK_QUEUE = 'visible-watermark';
export const MEDIA_TEXT_EXTRACTION_QUEUE = 'media-text-extraction-queue';
export const TASK_RUNS_QUEUE = 'task-runs-queue';

export const QUEUE_NAMES = [
  ONBOARDINGS_QUEUE,
  EMAILS_QUEUE,
  NOTIFICATIONS_QUEUE,
  WORKFLOWS_QUEUE,
  WORKFLOW_SCHEDULES_QUEUE,
  KNOWLEDGE_INGESTION_QUEUE,
  KNOWLEDGE_INDEX_SWITCH_QUEUE,
  AGENT_IMAGE_QUEUE,
  GEN_VIDEOS_QUEUE,
  GEN_IMAGES_QUEUE,
  EMAIL_SYNC_QUEUE,
  EMAIL_CLASSIFY_QUEUE,
  EMAIL_DRAFT_QUEUE,
  PURGE_QUEUE,
  VISIBLE_WATERMARK_QUEUE,
  MEDIA_TEXT_EXTRACTION_QUEUE,
  TASK_RUNS_QUEUE,
] as const;
export type QueueName = (typeof QUEUE_NAMES)[number];

/**
 * The set of notification kinds and the data payload each one carries. This is
 * the single source of truth: adding a new notification scenario is one entry
 * here plus a matching builder in the worker's notification registry. Nothing
 * else in the stack (schema, API, web) needs to change.
 */
export const notificationDataSchemas = {
  // `workflowName` is snapshotted at emit time so the presenter can interpolate
  // it without a lookup, and it reflects the name as it was when the run ran.
  workflow_run_succeeded: z.object({
    workflowId: primaryIdSchema,
    runId: primaryIdSchema,
    workflowName: z.string().trim().min(1),
    workspaceId: primaryIdSchema,
  }),
  workflow_run_failed: z.object({
    workflowId: primaryIdSchema,
    runId: primaryIdSchema,
    workflowName: z.string().trim().min(1),
    workspaceId: primaryIdSchema,
  }),
  task_reminder_due: z.object({
    taskId: primaryIdSchema,
    workspaceId: primaryIdSchema,
    taskNumber: z.number(),
    taskTitle: z.string().trim().min(1),
  }),
  // `prompt` is snapshotted at emit time so the presenter can render without
  // a lookup; truncate it for display in the presenter, not here.
  video_generation_succeeded: z.object({
    genVideoId: primaryIdSchema,
    workspaceId: primaryIdSchema,
    prompt: z.string().trim().min(1),
  }),
  video_generation_failed: z.object({
    genVideoId: primaryIdSchema,
    workspaceId: primaryIdSchema,
    prompt: z.string().trim().min(1),
  }),
  // One notification per batch:
  // genImageIds carries every row the job filled in, so the
  // presenter can link straight to the library without a lookup.
  image_generation_succeeded: z.object({
    genImageIds: z.array(primaryIdSchema),
    workspaceId: primaryIdSchema,
    prompt: z.string().trim().min(1),
  }),
  image_generation_failed: z.object({
    genImageIds: z.array(primaryIdSchema),
    workspaceId: primaryIdSchema,
    prompt: z.string().trim().min(1),
  }),
  integration_needs_reauth: z.object({
    connectionId: primaryIdSchema,
    provider: z.enum(['google', 'microsoft', 'linkedin']),
  }),
} as const;

export type NotificationDataMap = {
  [T in keyof typeof notificationDataSchemas]: z.infer<(typeof notificationDataSchemas)[T]>;
};

export type NotificationType = keyof NotificationDataMap;

/** The payload for a given type, or the union across all types when unspecified. */
export type NotificationData<T extends NotificationType = NotificationType> =
  NotificationDataMap[T];
