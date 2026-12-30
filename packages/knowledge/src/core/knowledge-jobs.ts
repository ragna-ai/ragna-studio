import type { KnowledgeFileRemoval, OutboxJob } from '@repo/database';
import {
  buildIngestKnowledgeFileJob,
  buildRemoveKnowledgeFileJob,
  KNOWLEDGE_INGESTION_QUEUE,
  toOutboxJob,
} from '@repo/queue';

export function toKnowledgeIngestJob(file: { id: string }): OutboxJob {
  return toOutboxJob(KNOWLEDGE_INGESTION_QUEUE, buildIngestKnowledgeFileJob(file.id));
}

export function toKnowledgeRemoveJob(file: KnowledgeFileRemoval): OutboxJob {
  return toOutboxJob(
    KNOWLEDGE_INGESTION_QUEUE,
    buildRemoveKnowledgeFileJob({ fileId: file.id, knowledgeBaseId: file.knowledgeBaseId }),
  );
}
