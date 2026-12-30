import {
  filterExistingKnowledgeFileIds,
  getTargetKnowledgeIndexVersion,
  listKnowledgeBasesWithOrganizationId,
  listReadyKnowledgeFileRefs,
  listStuckKnowledgeFileRefs,
  queueKnowledgeFilesForReingestion,
} from '@repo/database';
import type { KnowledgeBaseFileRef } from '@repo/database';
import { relayOutbox } from '@repo/queue';
import type { IndexedFile } from '../engine/knowledge-engine.types';
import { logger } from '@repo/logger';
import { tryCatch } from '@repo/utils';
import { toKnowledgeIngestJob } from './knowledge-jobs';
import { defaultEngineDeps } from './ingestion.service';
import type { EngineDeps } from './ingestion.service';

export interface ReconcileResult {
  reingestedFileCount: number;
  removedFileCount: number;
}

const STUCK_FILE_AFTER_MS = 60 * 60_000;

/**
 * Re-ingests ready files an engine lost and files stuck in `pending` or `ingesting` for over an
 * hour, and removes index entries without a file. A knowledge base whose engine can't be listed
 * is skipped, never treated as empty. While an index switch runs, only the stuck files are swept:
 * files added since then are indexed in the target only and would look lost.
 */
export async function reconcileKnowledgeBases(
  deps: EngineDeps = defaultEngineDeps,
): Promise<ReconcileResult> {
  const isSwitching = (await getTargetKnowledgeIndexVersion()) !== null;
  if (isSwitching) logger.info('Knowledge reconcile skips the engine check: an index switch runs');

  const engineResult = isSwitching
    ? { missingFiles: [], removedFileCount: 0 }
    : await checkEngineIndex(deps);
  const stuckFiles = await listStuckKnowledgeFileRefs({
    before: new Date(Date.now() - STUCK_FILE_AFTER_MS),
  });

  const filesById = new Map(
    [...engineResult.missingFiles, ...stuckFiles].map((file) => [file.id, file]),
  );
  const filesToQueue = [...filesById.values()];
  await queueKnowledgeFilesForReingestion({
    files: filesToQueue,
    toIngestJob: toKnowledgeIngestJob,
  });
  await relayOutbox();

  return {
    reingestedFileCount: filesToQueue.length,
    removedFileCount: engineResult.removedFileCount,
  };
}

interface EngineCheckResult {
  missingFiles: KnowledgeBaseFileRef[];
  removedFileCount: number;
}

/** Ready files the engine lacks, and the removal of indexed files without a file row. */
async function checkEngineIndex(deps: EngineDeps): Promise<EngineCheckResult> {
  const bases = await listKnowledgeBasesWithOrganizationId();
  const readyFiles = await listReadyKnowledgeFileRefs();

  const indexedByBase = new Map<string, IndexedFile[]>();
  for (const base of bases) {
    const { error, data: indexed } = await tryCatch(() =>
      deps.getEngine(base.organizationId).listIndexedFiles(base.id),
    );
    if (error !== null || indexed === null) {
      logger.error(`Failed to list indexed files of knowledge base ${base.id}`, error);
      continue;
    }
    indexedByBase.set(base.id, indexed);
  }

  const indexedFileIdsByBase = new Map(
    [...indexedByBase].map(([baseId, indexed]) => [
      baseId,
      new Set(indexed.map((file) => file.fileId)),
    ]),
  );
  const missingFiles = readyFiles.filter((file) => {
    const indexedFileIds = indexedFileIdsByBase.get(file.knowledgeBaseId);
    return indexedFileIds !== undefined && !indexedFileIds.has(file.id);
  });

  const allIndexed = [...indexedByBase].flatMap(([baseId, indexed]) =>
    indexed.map((file) => ({ ...file, baseId })),
  );
  const existingFileIds = new Set(
    await filterExistingKnowledgeFileIds({ ids: allIndexed.map((file) => file.fileId) }),
  );
  const unknownFiles = allIndexed.filter((file) => !existingFileIds.has(file.fileId));

  const organizationIdByBase = new Map(bases.map((base) => [base.id, base.organizationId]));
  let removedFileCount = 0;
  for (const unknown of unknownFiles) {
    const organizationId = organizationIdByBase.get(unknown.baseId) ?? '';
    const { error } = await tryCatch(() =>
      deps.getEngine(organizationId).removeFile(unknown.engineRef),
    );
    if (error !== null) {
      logger.error(`Failed to remove unknown indexed file ${unknown.fileId}`, error);
      continue;
    }
    removedFileCount += 1;
  }

  return { missingFiles, removedFileCount };
}
