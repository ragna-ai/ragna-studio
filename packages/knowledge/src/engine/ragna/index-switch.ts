import {
  countInFlightKnowledgeFiles,
  countReadyKnowledgeFilesMissingFromIndexVersion,
  getActiveKnowledgeIndexVersion,
  getTargetKnowledgeIndexVersion,
  listReadyKnowledgeFilesMissingFromIndexVersion,
  promoteTargetKnowledgeIndexVersion,
  retireStaleTargetKnowledgeIndexVersions,
} from '@repo/database';
import { logger } from '@repo/logger';
import { signalWithTimeout, tryCatch } from '@repo/utils';
import { KNOWLEDGE_INGEST_TIMEOUT_MS } from '../../deadline';
import type { Embedder } from './embedder';
import { createProfileEmbedder, getConfiguredEmbeddingProfile } from './embedding-profiles';
import type { EmbeddingProfile } from './embedding-profiles';
import { createFileIndexer } from './file-indexer';
import { buildIndexVersionId, ensureIndexVersion } from './index-version';

const FILES_PER_BATCH = 20;

export interface KnowledgeIndexSwitchOptions {
  /** Defaults to the configured profile. */
  profile?: EmbeddingProfile;
  /** Defaults to the profile's provider. Tests inject their own. */
  embedder?: Embedder;
  /** The job's signal, e.g. worker shutdown. */
  signal?: AbortSignal;
  /** Per file, defaults to the ingestion deadline. */
  fileTimeoutMs?: number;
}

export interface KnowledgeIndexSwitchResult {
  /** `promoted`: the configured version is active. `incomplete`: files are missing or in flight, a later run continues. */
  outcome: 'nothing-to-switch' | 'promoted' | 'incomplete';
  indexedFileCount: number;
  failedFileCount: number;
  missingFileCount: number;
  inFlightFileCount: number;
}

/** True when the configured profile's index version is not the one search reads, or a stale target exists. */
export async function isKnowledgeIndexSwitchNeeded(
  options: KnowledgeIndexSwitchOptions = {},
): Promise<boolean> {
  const configuredVersionId = buildIndexVersionId(
    options.profile ?? getConfiguredEmbeddingProfile(),
  );
  const active = await getActiveKnowledgeIndexVersion();
  const target = await getTargetKnowledgeIndexVersion();
  if (target && target.id !== configuredVersionId) return true;
  return active !== null && active.id !== configuredVersionId;
}

/** The version id the switch builds. The job carries it so a profile change enqueues a new job. */
export function getConfiguredIndexVersionId(options: KnowledgeIndexSwitchOptions = {}): string {
  return buildIndexVersionId(options.profile ?? getConfiguredEmbeddingProfile());
}

/**
 * Builds the configured index version beside the active one from each ready file's stored text,
 * then promotes it. Search keeps reading the active version until then and files never leave
 * `ready`. Safe to run again: files that already have rows in the target are skipped. Promotion
 * needs every ready file covered and no file in flight, else the run reports `incomplete`.
 */
export async function runKnowledgeIndexSwitch(
  options: KnowledgeIndexSwitchOptions = {},
): Promise<KnowledgeIndexSwitchResult> {
  const profile = options.profile ?? getConfiguredEmbeddingProfile();
  const targetVersionId = buildIndexVersionId(profile);

  const retiredIds = await retireStaleTargetKnowledgeIndexVersions(targetVersionId);
  if (retiredIds.length > 0) {
    logger.info(`Knowledge index switch retired stale target version(s) ${retiredIds.join(', ')}`);
  }

  const active = await getActiveKnowledgeIndexVersion();
  if (!active || active.id === targetVersionId) {
    return { ...emptyResult, outcome: 'nothing-to-switch' };
  }

  let embedder = options.embedder;
  const fileIndexer = createFileIndexer(
    profile,
    () => (embedder ??= createProfileEmbedder(profile)),
  );
  await ensureIndexVersion(profile);

  let indexedFileCount = 0;
  let failedFileCount = 0;
  let afterFileId: string | undefined;
  while (true) {
    const files = await listReadyKnowledgeFilesMissingFromIndexVersion({
      indexVersion: targetVersionId,
      afterFileId,
      limit: FILES_PER_BATCH,
    });
    const lastFile = files.at(-1);
    if (!lastFile) break;
    afterFileId = lastFile.id;

    for (const file of files) {
      options.signal?.throwIfAborted();
      const { error, data: isWritten } = await tryCatch(() =>
        fileIndexer.indexFileText({
          fileId: file.id,
          knowledgeBaseId: file.knowledgeBaseId,
          indexVersion: targetVersionId,
          text: file.extractedText,
          onlyIfReadyWithStorageKey: file.storageKey,
          signal: signalWithTimeout(
            options.signal,
            options.fileTimeoutMs ?? KNOWLEDGE_INGEST_TIMEOUT_MS,
          ),
        }),
      );
      if (error !== null) {
        failedFileCount += 1;
        logger.error(`Knowledge index switch failed to index file ${file.id}`, error);
        continue;
      }
      if (isWritten) indexedFileCount += 1;
    }
  }

  const missingFileCount = await countReadyKnowledgeFilesMissingFromIndexVersion({
    indexVersion: targetVersionId,
  });
  const inFlightFileCount = await countInFlightKnowledgeFiles();
  const counts = { indexedFileCount, failedFileCount, missingFileCount, inFlightFileCount };

  if (missingFileCount > 0 || inFlightFileCount > 0) {
    logger.warn(
      `Knowledge index switch to ${targetVersionId} is incomplete: ${missingFileCount} ready file(s) missing, ${inFlightFileCount} in flight`,
    );
    return { outcome: 'incomplete', ...counts };
  }

  await promoteTargetKnowledgeIndexVersion();
  logger.info(`Knowledge index switch promoted ${targetVersionId} (${indexedFileCount} file(s))`);
  return { outcome: 'promoted', ...counts };
}

const emptyResult = {
  indexedFileCount: 0,
  failedFileCount: 0,
  missingFileCount: 0,
  inFlightFileCount: 0,
};
