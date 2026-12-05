import {
  createAgent,
  createKnowledgeFiles,
  createGenImageRecords,
  createGenVideoRecord,
} from '@repo/database';
import type { KnowledgeFile, GenImage, GenVideo } from '@repo/database';
import { toKnowledgeIngestJob } from '@repo/knowledge';
import { seedAuthenticatedUser, seedTokenPricedAiModel } from '@repo/testing';

export interface SeedGenImageBatchParams {
  count?: number;
  withAuthor?: boolean;
  provider?: string;
  resolution?: GenImage['resolution'];
  aspectRatio?: GenImage['aspectRatio'];
  seed?: number;
  negativePrompt?: string;
  visibleWatermark?: boolean;
}

export interface SeedGenImageBatchResult {
  userId: string;
  workspaceId: string;
  rows: GenImage[];
}

export async function seedGenImageBatch({
  count = 2,
  withAuthor = true,
  provider = 'bfl',
  resolution,
  aspectRatio,
  seed,
  negativePrompt,
  visibleWatermark,
}: SeedGenImageBatchParams = {}): Promise<SeedGenImageBatchResult> {
  const { userId, workspaceId } = await seedAuthenticatedUser();
  const records = Array.from({ length: count }, () => ({
    userId: withAuthor ? userId : null,
    workspaceId,
    prompt: 'a red bicycle',
    provider,
    model: 'flux-3-image',
    resolution,
    aspectRatio,
    seed,
    negativePrompt,
    visibleWatermark,
  }));
  const rows = await createGenImageRecords(records);
  return { userId, workspaceId, rows };
}

export interface SeedGenVideoParams {
  withAuthor?: boolean;
  visibleWatermark?: boolean;
  isDraft?: boolean;
  status?: GenVideo['status'];
  provider?: string;
  model?: string;
  aspectRatio?: GenVideo['aspectRatio'];
  resolution?: GenVideo['resolution'];
  seed?: number;
  negativePrompt?: string;
  draftCacheKey?: string;
  parentGenVideoId?: string;
}

export interface SeedGenVideoResult {
  userId: string;
  workspaceId: string;
  row: GenVideo;
}

export async function seedGenVideo({
  withAuthor = true,
  visibleWatermark,
  isDraft,
  status,
  provider = 'bfl',
  model = 'flux-3-video',
  aspectRatio,
  resolution,
  seed,
  negativePrompt,
  draftCacheKey,
  parentGenVideoId,
}: SeedGenVideoParams = {}): Promise<SeedGenVideoResult> {
  const { userId, workspaceId } = await seedAuthenticatedUser();
  const row = await createGenVideoRecord({
    userId: withAuthor ? userId : null,
    workspaceId,
    prompt: 'a drone shot over a city',
    provider,
    model,
    aspectRatio,
    resolution,
    seed,
    negativePrompt,
    draftCacheKey,
    parentGenVideoId,
    visibleWatermark,
    isDraft,
    status,
  });
  return { userId, workspaceId, row };
}

export interface SeedContextDocumentParams {
  mimeType?: string;
  fileSize?: number;
}

export interface SeedContextDocumentResult {
  agentId: string;
  document: KnowledgeFile;
}

export async function seedAgentWithPendingDocument({
  mimeType = 'text/plain',
  fileSize = 100,
}: SeedContextDocumentParams = {}): Promise<SeedContextDocumentResult> {
  const { userId, workspaceId } = await seedAuthenticatedUser();
  const { aiModelId } = await seedTokenPricedAiModel();
  const agent = await createAgent({
    userId,
    workspaceId,
    name: 'Support bot',
    aiModelId,
    systemPrompt: 'You are helpful.',
  });
  const [document] = await createKnowledgeFiles(
    [
      {
        agentId: agent.id,
        name: 'notes.txt',
        storageKey: `agent-context/${crypto.randomUUID()}`,
        mimeType,
        fileSize,
      },
    ],
    toKnowledgeIngestJob,
  );
  if (!document) throw new Error('Failed to seed agent context document');
  return { agentId: agent.id, document };
}

export interface SeedReadyDocumentParams {
  agentId: string;
  extractedTextLength: number;
}

export async function seedReadyDocument({
  agentId,
  extractedTextLength,
}: SeedReadyDocumentParams): Promise<void> {
  await createKnowledgeFiles(
    [
      {
        agentId,
        name: 'existing.txt',
        storageKey: `agent-context/${crypto.randomUUID()}`,
        mimeType: 'text/plain',
        fileSize: extractedTextLength,
        status: 'ready',
        extractedText: 'x'.repeat(extractedTextLength),
      },
    ],
    toKnowledgeIngestJob,
  );
}
