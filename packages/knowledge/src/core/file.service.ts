import type { KnowledgeFile, NewAgentKnowledgeFile } from '@repo/database';
import {
  createKnowledgeFiles,
  deleteKnowledgeFileById,
  resetKnowledgeFileForIngestion,
} from '@repo/database';
import { relayOutbox } from '@repo/queue';
import { toKnowledgeIngestJob, toKnowledgeRemoveJob } from './knowledge-jobs';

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
  /** A retry leaves the stored file as is. */
  replacement?: { storageKey: string; mimeType: string; fileSize: number };
}

/** Null when the file is gone. */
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
