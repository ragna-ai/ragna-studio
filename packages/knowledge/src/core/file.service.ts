import type { KnowledgeFile, NewAgentKnowledgeFile } from '@repo/database';
import {
  createKnowledgeFiles,
  deleteKnowledgeFileById,
  resetKnowledgeFileForIngestion,
} from '@repo/database';
import { relayOutbox } from '@repo/queue';
import { toKnowledgeIngestJob, toKnowledgeRemoveJob } from './knowledge-jobs';

/** Stores new files as 'pending' and queues their ingestion. */
export async function addKnowledgeFiles(
  records: NewAgentKnowledgeFile[],
): Promise<KnowledgeFile[]> {
  const files = await createKnowledgeFiles(records, toKnowledgeIngestJob);
  await relayOutbox();
  return files;
}

export interface ReingestKnowledgeFileInput {
  id: string;
  agentId: string;
  /** Set when the user replaces the bytes. A retry leaves the stored file as it is. */
  replacement?: { storageKey: string; mimeType: string; fileSize: number };
}

/** Sends a file through ingestion again, after a replace or a retry. Null when the file is gone. */
export async function reingestKnowledgeFile({
  id,
  agentId,
  replacement,
}: ReingestKnowledgeFileInput): Promise<KnowledgeFile | null> {
  const file = await resetKnowledgeFileForIngestion({
    id,
    agentId,
    toIngestJob: toKnowledgeIngestJob,
    storageKey: replacement?.storageKey,
    mimeType: replacement?.mimeType,
    fileSize: replacement?.fileSize,
  });
  await relayOutbox();
  return file;
}

/** Deletes a file and queues the removal of its engine index entry. */
export async function deleteKnowledgeFile({
  id,
  agentId,
}: {
  id: string;
  agentId: string;
}): Promise<void> {
  await deleteKnowledgeFileById({ id, agentId, toRemoveJob: toKnowledgeRemoveJob });
  await relayOutbox();
}
