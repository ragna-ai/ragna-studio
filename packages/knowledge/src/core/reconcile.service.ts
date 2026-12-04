import {
  filterExistingKnowledgeFileIds,
  listKnowledgeBasesWithOrganizationId,
  listReadyKnowledgeFileRefs,
  queueKnowledgeFilesForReingestion,
} from '@repo/database';
import type { IndexedFile } from '../engine/knowledge-engine.types';
import { logger } from '@repo/logger';
import { tryCatch } from '@repo/utils';
import { defaultEngineDeps, type EngineDeps } from './ingestion.service';
import { relayKnowledgeOutbox } from './outbox.service';

export interface ReconcileResult {
  reingestedFileCount: number;
  removedFileCount: number;
}

/**
 * Compares the ready files with what each engine has indexed. A ready file the engine lacks is
 * ingested again. An indexed file with no file row is removed from the engine. A knowledge base
 * whose engine can't be listed is skipped, never treated as empty.
 */
export async function reconcileKnowledgeBases(
  deps: EngineDeps = defaultEngineDeps,
): Promise<ReconcileResult> {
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

  await queueKnowledgeFilesForReingestion({ files: missingFiles });
  await relayKnowledgeOutbox();

  return { reingestedFileCount: missingFiles.length, removedFileCount };
}
