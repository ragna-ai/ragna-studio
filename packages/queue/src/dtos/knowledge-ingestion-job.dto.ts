import { createHash } from 'node:crypto';
import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

export const INGEST_KNOWLEDGE_FILE_JOB = 'ingest-knowledge-file';
export const CHECK_KNOWLEDGE_INGEST_PROGRESS_JOB = 'check-knowledge-ingest-progress';
export const REMOVE_KNOWLEDGE_FILE_JOB = 'remove-knowledge-file';
export const SWITCH_KNOWLEDGE_INDEX_JOB = 'switch-knowledge-index';

/** How long to wait before asking an engine again whether a file is indexed. */
export const KNOWLEDGE_INGEST_PROGRESS_DELAY_MS = 15_000;

export const ingestKnowledgeFileJobSchema = z.object({
  fileId: primaryIdSchema,
});
export type IngestKnowledgeFileJobData = z.infer<typeof ingestKnowledgeFileJobSchema>;

export const checkKnowledgeIngestProgressJobSchema = ingestKnowledgeFileJobSchema;
export type CheckKnowledgeIngestProgressJobData = IngestKnowledgeFileJobData;

export const removeKnowledgeFileJobSchema = z.object({
  fileId: primaryIdSchema,
  knowledgeBaseId: primaryIdSchema,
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

export function buildRemoveKnowledgeFileJob({
  fileId,
  knowledgeBaseId,
}: {
  fileId: string;
  knowledgeBaseId: string;
}) {
  return {
    name: REMOVE_KNOWLEDGE_FILE_JOB,
    data: removeKnowledgeFileJobSchema.parse({ fileId, knowledgeBaseId }),
  };
}

export const switchKnowledgeIndexJobSchema = z.object({
  indexVersionId: z.string().min(1),
});
export type SwitchKnowledgeIndexJobData = z.infer<typeof switchKnowledgeIndexJobSchema>;

/** About 17 hours of retries in total: they cover uploads in flight and provider rate limits. */
export const SWITCH_KNOWLEDGE_INDEX_ATTEMPTS = 10;
const SWITCH_KNOWLEDGE_INDEX_BACKOFF_MS = 60_000;

/** BullMQ rejects colons in job ids, so the version id is hashed. */
export function toSwitchJobId(indexVersionId: string): string {
  return `reindex-${createHash('sha256').update(indexVersionId).digest('hex').slice(0, 12)}`;
}

/** One job per target version, whatever the replica count. Done or exhausted jobs are removed. */
export function buildSwitchKnowledgeIndexJob(indexVersionId: string) {
  return {
    name: SWITCH_KNOWLEDGE_INDEX_JOB,
    data: switchKnowledgeIndexJobSchema.parse({ indexVersionId }),
    opts: {
      jobId: toSwitchJobId(indexVersionId),
      attempts: SWITCH_KNOWLEDGE_INDEX_ATTEMPTS,
      backoff: { type: 'exponential', delay: SWITCH_KNOWLEDGE_INDEX_BACKOFF_MS },
      removeOnComplete: true,
      removeOnFail: true,
    },
  };
}
