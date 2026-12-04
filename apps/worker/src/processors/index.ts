import { logger } from '@repo/logger';
import { registerAgentImageJobProcessor } from './agent-image.processor';
import { registerSendEmailJobProcessor } from './email.processor';
import { registerEmailClassifyJobProcessor } from './email-classify.processor';
import { registerEmailDraftJobProcessor } from './email-draft.processor';
import { registerEmailSyncJobProcessor } from './email-sync.processor';
import { registerGenImagesJobProcessor } from './gen-images.processor';
import { registerGenVideoJobProcessor } from './gen-video.processor';
import { registerKnowledgeIndexSwitchJobProcessor } from './knowledge-index-switch.processor';
import { registerKnowledgeIngestionJobProcessor } from './knowledge-ingestion.processor';
import { registerMediaTextExtractionJobProcessor } from './media-text-extraction.processor';
import { registerNotificationJobProcessor } from './notification.processor';
import { registerPurgeJobProcessor } from './purge.processor';
import { registerTaskRunJobProcessor } from './task-run.processor';
import { registerVisibleWatermarkJobProcessor } from './visible-watermark.processor';
import { registerWorkflowScheduleJobProcessor } from './workflow-schedule.processor';
import { registerWorkflowJobProcessor } from './workflow.processor';

export function registerJobProcessors() {
  logger.info('Registering job processors...');

  registerNotificationJobProcessor();
  registerSendEmailJobProcessor();
  registerWorkflowJobProcessor();
  registerWorkflowScheduleJobProcessor();
  registerKnowledgeIngestionJobProcessor();
  registerKnowledgeIndexSwitchJobProcessor();
  registerAgentImageJobProcessor();
  registerGenVideoJobProcessor();
  registerGenImagesJobProcessor();
  registerEmailSyncJobProcessor();
  registerEmailClassifyJobProcessor();
  registerEmailDraftJobProcessor();
  registerPurgeJobProcessor();
  registerVisibleWatermarkJobProcessor();
  registerMediaTextExtractionJobProcessor();
  registerTaskRunJobProcessor();
}
