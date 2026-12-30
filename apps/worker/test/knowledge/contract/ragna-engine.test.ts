import {
  db,
  getActiveKnowledgeIndexVersion,
  getTargetKnowledgeIndexVersion,
  listFileIdsInKnowledgeIndexVersion,
  promoteTargetKnowledgeIndexVersion,
} from '@repo/database';
import { knowledgeBase, knowledgeChunk, knowledgeFile } from '@repo/database/schema';
import type { KnowledgeEngine } from '@repo/knowledge';
import { buildIndexVersionId, createRagnaKnowledgeEngine } from '@repo/knowledge/engine/ragna';
import type { EmbeddingProfile } from '@repo/knowledge/engine/ragna';
import { seedAuthenticatedUser, truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { describeKnowledgeEngineContract } from './knowledge-engine-contract';
import type { ContractScope } from './knowledge-engine-contract';
import { FAKE_EMBEDDING_PROFILE, fakeEmbedder } from './fake-embedder';

async function createKnowledgeBase(existingWorkspaceId?: string): Promise<ContractScope> {
  const workspaceId = existingWorkspaceId ?? (await seedAuthenticatedUser()).workspaceId;
  const [created] = await db
    .insert(knowledgeBase)
    .values({ workspaceId, name: 'Contract test' })
    .returning({ id: knowledgeBase.id });
  if (!created) throw new Error('Failed to seed the knowledge base');
  return { workspaceId, knowledgeBaseId: created.id };
}

async function createKnowledgeFile({
  workspaceId,
  knowledgeBaseId,
}: ContractScope): Promise<string> {
  const [created] = await db
    .insert(knowledgeFile)
    .values({
      workspaceId,
      knowledgeBaseId,
      name: 'contract.md',
      storageKey: `contract/${crypto.randomUUID()}`,
      mimeType: 'text/markdown',
      fileSize: 1,
    })
    .returning({ id: knowledgeFile.id });
  if (!created) throw new Error('Failed to seed the knowledge file');
  return created.id;
}

describeKnowledgeEngineContract('ragna', {
  createEngine: () =>
    createRagnaKnowledgeEngine({ profile: FAKE_EMBEDDING_PROFILE, embedder: fakeEmbedder }),
  reset: async () => {
    await truncateAllTables();
  },
  createScope: createKnowledgeBase,
  createFileId: createKnowledgeFile,
});

describe('ragna engine index versions', () => {
  const nextProfile: EmbeddingProfile = { ...FAKE_EMBEDDING_PROFILE, model: 'fake-embedder-2' };

  beforeEach(async () => {
    await truncateAllTables();
  });

  async function chunkCountsByVersion(): Promise<Record<string, number>> {
    const chunks = await db
      .select({ indexVersion: knowledgeChunk.indexVersion })
      .from(knowledgeChunk);
    const counts: Record<string, number> = {};
    for (const { indexVersion } of chunks) counts[indexVersion] = (counts[indexVersion] ?? 0) + 1;
    return counts;
  }

  async function ingestRules(engine: KnowledgeEngine, scope: ContractScope, fileId: string) {
    const text = '# Rules\nThe lunch break lasts thirty minutes.';
    await engine.startIngest({
      workspaceId: scope.workspaceId,
      knowledgeBaseId: scope.knowledgeBaseId,
      fileId,
      name: 'rules.md',
      mimeType: 'text/markdown',
      readFile: async () => Buffer.from(text),
      readText: async () => text,
    });
  }

  test('search reads the active version while a target is built, then the promoted one', async () => {
    const scope = await createKnowledgeBase();
    const fileId = await createKnowledgeFile(scope);
    const current = createRagnaKnowledgeEngine({
      profile: FAKE_EMBEDDING_PROFILE,
      embedder: fakeEmbedder,
    });
    const next = createRagnaKnowledgeEngine({ profile: nextProfile, embedder: fakeEmbedder });
    const currentVersion = buildIndexVersionId(FAKE_EMBEDDING_PROFILE);
    const nextVersion = buildIndexVersionId(nextProfile);
    await ingestRules(current, scope, fileId);

    await ingestRules(next, scope, fileId);

    expect(await chunkCountsByVersion()).toEqual({ [currentVersion]: 1, [nextVersion]: 1 });
    const searchInput = {
      workspaceId: scope.workspaceId,
      knowledgeBaseIds: [scope.knowledgeBaseId],
      query: 'lunch break',
      limit: 8,
    };
    expect(await next.retrieve(searchInput)).toHaveLength(1);
    expect(await getActiveKnowledgeIndexVersion()).toMatchObject({ id: currentVersion });
    expect(await getTargetKnowledgeIndexVersion()).toMatchObject({ id: nextVersion });

    await promoteTargetKnowledgeIndexVersion();

    expect(await chunkCountsByVersion()).toEqual({ [nextVersion]: 1 });
    expect(await getActiveKnowledgeIndexVersion()).toMatchObject({ id: nextVersion });
    expect(await next.retrieve(searchInput)).toHaveLength(1);
    expect(await listFileIdsInKnowledgeIndexVersion({ indexVersion: nextVersion })).toEqual([
      fileId,
    ]);
  });
});
