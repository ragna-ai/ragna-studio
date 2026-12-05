import { createHash } from 'node:crypto';
import { config } from '@repo/config';
import type { KnowledgeFileForIngestion, KnowledgeFileIngestState } from '@repo/database';
import {
  getKnowledgeFileForIngestion,
  sumReadyKnowledgeFileChars,
  updateKnowledgeFileIngestState,
} from '@repo/database';
import { logger } from '@repo/logger';
import { extractText, getMediaKindByMimeType } from '@repo/media';
import { buildCheckKnowledgeIngestProgressJob, queue } from '@repo/queue';
import { downloadObjectBuffer } from '@repo/storage';
import { signalWithTimeout, tryCatch } from '@repo/utils';
import { KNOWLEDGE_INGEST_TIMEOUT_MS } from '../deadline';
import { getKnowledgeEngine } from '../engine/knowledge-engine-registry';
import type { IngestProgress, KnowledgeEngine } from '../engine/knowledge-engine.types';
import { toKnowledgeIngestJob } from './knowledge-jobs';
import { MAX_KNOWLEDGE_BASE_CHARS, MAX_KNOWLEDGE_FILE_CHARS } from './knowledge-base.service';

const BUDGET_EXCEEDED_ERROR = 'agent context budget exceeded, remove or shrink other documents';
const NO_TEXT_FOUND_ERROR =
  'No extractable text was found in this file (it may be scanned or empty)';
const EXTRACTION_FAILED_ERROR = 'Failed to extract text from the file';
const ENGINE_FAILED_ERROR = 'Failed to generate embeddings for the document';

export interface EngineDeps {
  getEngine: (organizationId: string) => KnowledgeEngine;
}

export interface IngestOptions {
  /** The job's signal, e.g. worker shutdown. */
  signal?: AbortSignal;
  timeoutMs?: number;
}

export const defaultEngineDeps: EngineDeps = { getEngine: getKnowledgeEngine };

interface IngestedContent {
  extractedText: string;
  isTruncated: boolean;
  contentHash: string;
}

function hashBytes(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

async function extractMarkdown(file: KnowledgeFileForIngestion, buffer: Buffer): Promise<string> {
  const kind = getMediaKindByMimeType(file.mimeType);
  if (!kind) {
    throw new Error(`No media kind registered for mime type "${file.mimeType}"`);
  }
  return extractText({ buffer, kind });
}

async function writeState(
  file: KnowledgeFileForIngestion,
  state: KnowledgeFileIngestState,
): Promise<boolean> {
  return updateKnowledgeFileIngestState({
    id: file.id,
    storageKey: file.storageKey,
    state,
    ingestJob: toKnowledgeIngestJob(file),
  });
}

function markFailed(file: KnowledgeFileForIngestion, errorMessage: string): Promise<boolean> {
  return writeState(file, { status: 'failed', errorMessage });
}

/** The engine failed or is in an unknown state: forget the hash so the next run re-indexes. */
function markEngineFailed(file: KnowledgeFileForIngestion, errorMessage: string): Promise<boolean> {
  return writeState(file, { status: 'failed', errorMessage, contentHash: null });
}

/** Writes what the engine reported. A running file waits for a delayed progress check. */
async function recordProgress({
  file,
  progress,
  content,
}: {
  file: KnowledgeFileForIngestion;
  progress: IngestProgress;
  content?: IngestedContent;
}): Promise<void> {
  if (progress.state === 'failed') {
    await markEngineFailed(file, progress.reason);
    return;
  }

  const recorded = await writeState(file, {
    status: progress.state === 'done' ? 'ready' : 'ingesting',
    errorMessage: null,
    engine: config.knowledgeEngine,
    engineRef: progress.engineRef,
    extractedText: content?.extractedText,
    isTruncated: content?.isTruncated,
    contentHash: content?.contentHash,
  });

  if (recorded && progress.state === 'running') {
    const { name, data, opts } = buildCheckKnowledgeIngestProgressJob(file.id);
    await queue.knowledgeIngestion().add(name, data, opts);
  }
}

function isUnchanged(file: KnowledgeFileForIngestion, contentHash: string): boolean {
  return file.contentHash === contentHash && file.engineRef !== null && file.extractedText !== null;
}

/**
 * Ingests one file and moves it to a terminal status ('ready' or 'failed'), or to 'ingesting'
 * while a hosted engine is still working. Every failure is written to the row, never thrown, so a
 * bad file doesn't retry forever: the user retries it explicitly.
 */
export async function ingestKnowledgeFile(
  fileId: string,
  deps: EngineDeps = defaultEngineDeps,
  { signal, timeoutMs }: IngestOptions = {},
): Promise<void> {
  const file = await getKnowledgeFileForIngestion({ id: fileId });
  if (!file) {
    logger.warn(`Knowledge file ${fileId} not found, skipping ingestion`);
    return;
  }

  const { error: extractError, data: extracted } = await tryCatch(async () => {
    const { buffer } = await downloadObjectBuffer(config.s3DocumentsBucketName, file.storageKey);
    return { buffer, text: await extractMarkdown(file, buffer) };
  });

  if (extractError !== null || extracted === null) {
    logger.error(`Failed to extract text for knowledge file ${fileId}`, extractError);
    await markFailed(file, EXTRACTION_FAILED_ERROR);
    return;
  }

  const { buffer, text } = extracted;
  const contentHash = hashBytes(buffer);

  if (isUnchanged(file, contentHash)) {
    await writeState(file, { status: 'ready', errorMessage: null });
    return;
  }

  if (text.trim().length === 0) {
    await markFailed(file, NO_TEXT_FOUND_ERROR);
    return;
  }

  const isTruncated = text.length > MAX_KNOWLEDGE_FILE_CHARS;
  const extractedText = isTruncated ? text.slice(0, MAX_KNOWLEDGE_FILE_CHARS) : text;

  const otherReadyChars = await sumReadyKnowledgeFileChars({
    knowledgeBaseId: file.knowledgeBaseId,
    excludeFileId: file.id,
  });

  // Never silently truncate to fit the budget: the user removes or shrinks other files and retries.
  if (otherReadyChars + extractedText.length > MAX_KNOWLEDGE_BASE_CHARS) {
    await markFailed(file, BUDGET_EXCEEDED_ERROR);
    return;
  }

  const wasMarked = await writeState(file, { status: 'ingesting', errorMessage: null });
  if (!wasMarked) return;

  const { error: engineError, data: progress } = await tryCatch(() =>
    deps.getEngine(file.organizationId).startIngest({
      workspaceId: file.workspaceId,
      knowledgeBaseId: file.knowledgeBaseId,
      fileId: file.id,
      name: file.name,
      mimeType: file.mimeType,
      readFile: async () => buffer,
      readText: async () => extractedText,
      signal: signalWithTimeout(signal, timeoutMs ?? KNOWLEDGE_INGEST_TIMEOUT_MS),
    }),
  );

  if (engineError !== null || progress === null) {
    logger.error(`Engine failed to ingest knowledge file ${fileId}`, engineError);
    await markEngineFailed(file, ENGINE_FAILED_ERROR);
    return;
  }

  await recordProgress({ file, progress, content: { extractedText, isTruncated, contentHash } });
}

/** Asks the engine again about a file it is still indexing. */
export async function checkKnowledgeIngestProgress(
  fileId: string,
  deps: EngineDeps = defaultEngineDeps,
): Promise<void> {
  const file = await getKnowledgeFileForIngestion({ id: fileId });
  if (!file || file.status !== 'ingesting' || file.engineRef === null) return;

  const engineRef = file.engineRef;
  const { error, data: progress } = await tryCatch(() =>
    deps.getEngine(file.organizationId).getIngestProgress(engineRef),
  );

  if (error !== null || progress === null) {
    logger.error(`Engine failed to report progress for knowledge file ${fileId}`, error);
    await markEngineFailed(file, ENGINE_FAILED_ERROR);
    return;
  }

  await recordProgress({ file, progress });
}

// The knowledge base may be gone by now, so the engine can't be picked by organization.
// There is one engine per installation today.
const ENGINE_FOR_REMOVAL_ORGANIZATION_ID = '';

/** Removes a deleted file from the engine's index. A file the engine doesn't know is fine. */
export async function removeKnowledgeFileFromEngine(
  { fileId, knowledgeBaseId }: { fileId: string; knowledgeBaseId: string },
  deps: EngineDeps = defaultEngineDeps,
): Promise<void> {
  const engine = deps.getEngine(ENGINE_FOR_REMOVAL_ORGANIZATION_ID);
  const indexedFiles = await engine.listIndexedFiles(knowledgeBaseId);
  const indexedFile = indexedFiles.find((indexed) => indexed.fileId === fileId);
  if (!indexedFile) return;

  await engine.removeFile(indexedFile.engineRef);
}
