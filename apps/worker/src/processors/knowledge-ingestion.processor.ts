import {
  checkKnowledgeIngestProgress,
  ingestKnowledgeFile,
  removeKnowledgeFileFromEngine,
} from '@repo/knowledge';
import type { EngineDeps } from '@repo/knowledge';
import { logger } from '@repo/logger';
import type { ProcessorJob, ProcessorSuccess, QueueWorker } from '@repo/queue';
import {
  CHECK_KNOWLEDGE_INGEST_PROGRESS_JOB,
  checkKnowledgeIngestProgressJobSchema,
  createWorker,
  INGEST_KNOWLEDGE_FILE_JOB,
  ingestKnowledgeFileJobSchema,
  KNOWLEDGE_INGESTION_QUEUE,
  REMOVE_KNOWLEDGE_FILE_JOB,
  removeKnowledgeFileJobSchema,
} from '@repo/queue';

export async function processKnowledgeIngestionJob(
  job: ProcessorJob,
  deps?: EngineDeps,
  signal?: AbortSignal,
): Promise<ProcessorSuccess> {
  logger.info(`Processing knowledge ingestion jobId: ${job.id} name: ${job.name}`);

  switch (job.name) {
    case INGEST_KNOWLEDGE_FILE_JOB: {
      const { fileId } = ingestKnowledgeFileJobSchema.parse(job.data);
      await ingestKnowledgeFile(fileId, deps, { signal });
      break;
    }
    case CHECK_KNOWLEDGE_INGEST_PROGRESS_JOB: {
      const { fileId } = checkKnowledgeIngestProgressJobSchema.parse(job.data);
      await checkKnowledgeIngestProgress(fileId, deps);
      break;
    }
    case REMOVE_KNOWLEDGE_FILE_JOB: {
      await removeKnowledgeFileFromEngine(removeKnowledgeFileJobSchema.parse(job.data), deps);
      break;
    }
    default: {
      throw new Error(`Unknown knowledge ingestion job: ${job.name}`);
    }
  }

  logger.info(`Completed knowledge ingestion jobId: ${job.id} name: ${job.name}`);
  return { success: true };
}

export function registerKnowledgeIngestionJobProcessor(): QueueWorker {
  const knowledgeIngestionWorker = createWorker({
    name: KNOWLEDGE_INGESTION_QUEUE,
    processor: (job, _token, signal) => processKnowledgeIngestionJob(job, undefined, signal),
  });

  knowledgeIngestionWorker.on('ready', () => {
    logger.info('Knowledge ingestion processor is ready and listening for jobs');
  });

  return knowledgeIngestionWorker;
}
