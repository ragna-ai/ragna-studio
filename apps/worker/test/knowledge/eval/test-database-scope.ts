import { db } from '@repo/database';
import { knowledgeBase, knowledgeFile } from '@repo/database/schema';
import { acquireTestSuiteLock, seedAuthenticatedUser, truncateAllTables } from '@repo/testing';

export interface EvalScope {
  workspaceId: string;
  knowledgeBaseId: string;
  /** Creates the file row an engine that keeps chunks in Postgres refers to. */
  createFileId(name: string): Promise<string>;
  cleanup(): Promise<void>;
}

/** A workspace and knowledge base in the test database. Cleanup wipes it, so only the test database may be connected. */
export async function createTestDatabaseScope(): Promise<EvalScope> {
  await acquireTestSuiteLock();
  await truncateAllTables();
  const { workspaceId } = await seedAuthenticatedUser();
  const [created] = await db
    .insert(knowledgeBase)
    .values({ workspaceId, name: 'Retrieval eval' })
    .returning({ id: knowledgeBase.id });
  if (!created) throw new Error('Failed to seed the eval knowledge base');
  const knowledgeBaseId = created.id;

  return {
    workspaceId,
    knowledgeBaseId,
    async createFileId(name) {
      const [file] = await db
        .insert(knowledgeFile)
        .values({
          workspaceId,
          knowledgeBaseId,
          name,
          storageKey: `eval/${crypto.randomUUID()}`,
          mimeType: 'text/markdown',
          fileSize: 1,
        })
        .returning({ id: knowledgeFile.id });
      if (!file) throw new Error(`Failed to seed the file row of ${name}`);
      return file.id;
    },
    async cleanup() {
      await truncateAllTables();
    },
  };
}
