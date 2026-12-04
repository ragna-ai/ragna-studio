import {
  incrementKnowledgeOutboxAttempts,
  listUnprocessedKnowledgeOutboxEntries,
  markKnowledgeOutboxEntriesProcessed,
  type KnowledgeOutboxEntry,
} from '@repo/database';
import { logger } from '@repo/logger';
import { buildIngestKnowledgeFileJob, buildRemoveKnowledgeFileJob, queue } from '@repo/queue';
import { tryCatch } from '@repo/utils';

const RELAY_BATCH_SIZE = 200;

function toIngestionJob(entry: KnowledgeOutboxEntry) {
  if (entry.kind === 'ingest') {
    return buildIngestKnowledgeFileJob(entry.fileId);
  }
  return buildRemoveKnowledgeFileJob({
    outboxEntryId: entry.id,
    fileId: entry.fileId,
    knowledgeBaseId: entry.knowledgeBaseId,
  });
}

/**
 * Turns unprocessed outbox entries into jobs, then marks them processed. Never throws: a failed
 * relay is logged and its entries stay unprocessed for the next run. Queuing twice is harmless,
 * since ingest jobs are deduplicated per file and remove jobs per entry.
 * Returns how many entries were relayed.
 */
export async function relayKnowledgeOutbox(): Promise<number> {
  const { error, data: relayedCount } = await tryCatch(async () => {
    const entries = await listUnprocessedKnowledgeOutboxEntries({ limit: RELAY_BATCH_SIZE });
    if (entries.length === 0) return 0;

    const ids = entries.map((entry) => entry.id);
    await incrementKnowledgeOutboxAttempts({ ids });
    await queue.knowledgeIngestion().addBulk(entries.map(toIngestionJob));
    await markKnowledgeOutboxEntriesProcessed({ ids });
    return entries.length;
  });

  if (error !== null) {
    logger.error('Failed to relay the knowledge outbox', error);
    return 0;
  }
  return relayedCount ?? 0;
}
