import type { KnowledgeFileRemoval, OutboxJob } from '@repo/database';
import {
  buildIngestKnowledgeFileJob,
  buildRemoveKnowledgeFileJob,
  KNOWLEDGE_INGESTION_QUEUE,
  toOutboxJob,
} from '@repo/queue';

/** The outbox job that sends a file through ingestion. */
export function toKnowledgeIngestJob(file: { id: string }): OutboxJob {
  return toOutboxJob(KNOWLEDGE_INGESTION_QUEUE, buildIngestKnowledgeFileJob(file.id));
}

/** The outbox job that clears a deleted file from its engine. */
export function toKnowledgeRemoveJob(file: KnowledgeFileRemoval): OutboxJob {
  return toOutboxJob(
    KNOWLEDGE_INGESTION_QUEUE,
    buildRemoveKnowledgeFileJob({ fileId: file.id, knowledgeBaseId: file.knowledgeBaseId }),
  );
}
