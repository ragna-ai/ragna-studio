import { z } from 'zod';

export const INGEST_KNOWLEDGE_FILE_JOB = 'ingest-knowledge-file';
export const CHECK_KNOWLEDGE_INGEST_PROGRESS_JOB = 'check-knowledge-ingest-progress';
export const REMOVE_KNOWLEDGE_FILE_JOB = 'remove-knowledge-file';

/** How long to wait before asking an engine again whether a file is indexed. */
export const KNOWLEDGE_INGEST_PROGRESS_DELAY_MS = 15_000;

export const ingestKnowledgeFileJobSchema = z.object({
  fileId: z.uuidv7(),
});
export type IngestKnowledgeFileJobData = z.infer<typeof ingestKnowledgeFileJobSchema>;

export const checkKnowledgeIngestProgressJobSchema = ingestKnowledgeFileJobSchema;
export type CheckKnowledgeIngestProgressJobData = IngestKnowledgeFileJobData;

export const removeKnowledgeFileJobSchema = z.object({
  fileId: z.uuidv7(),
  knowledgeBaseId: z.uuidv7(),
});
export type RemoveKnowledgeFileJobData = z.infer<typeof removeKnowledgeFileJobSchema>;

/** An ingest reads the file's latest state, so one waiting job per file covers every later write. */
export function buildIngestKnowledgeFileJob(fileId: string) {
  return {
    name: INGEST_KNOWLEDGE_FILE_JOB,
    data: ingestKnowledgeFileJobSchema.parse({ fileId }),
    opts: { deduplication: { id: `ingest:${fileId}` } },
  };
}

export function buildCheckKnowledgeIngestProgressJob(fileId: string) {
  return {
    name: CHECK_KNOWLEDGE_INGEST_PROGRESS_JOB,
    data: checkKnowledgeIngestProgressJobSchema.parse({ fileId }),
    opts: {
      deduplication: { id: `ingest-progress:${fileId}` },
      delay: KNOWLEDGE_INGEST_PROGRESS_DELAY_MS,
    },
  };
}

/** The outbox entry id is the job id, so relaying the same entry twice queues one removal. */
export function buildRemoveKnowledgeFileJob({
  outboxEntryId,
  fileId,
  knowledgeBaseId,
}: {
  outboxEntryId: string;
  fileId: string;
  knowledgeBaseId: string;
}) {
  return {
    name: REMOVE_KNOWLEDGE_FILE_JOB,
    data: removeKnowledgeFileJobSchema.parse({ fileId, knowledgeBaseId }),
    opts: { jobId: `remove:${outboxEntryId}` },
  };
}
