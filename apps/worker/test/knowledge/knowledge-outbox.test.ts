import { db, getKnowledgeFileForIngestion, sql } from '@repo/database';
import { knowledgeFile, knowledgeOutbox } from '@repo/database/schema';
import { reconcileKnowledgeBases, relayKnowledgeOutbox } from '@repo/knowledge';
import { createInMemoryKnowledgeEngine } from '@repo/knowledge/testing';
import { queueAddBulkMock, resetProviderMocks, truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import {
  knowledgeOutboxRelayProcessor,
  knowledgeReconcileProcessor,
} from '../../src/crons/knowledge-outbox.cron';
import { seedAgentWithPendingDocument } from '../support/generation-fixtures';

function relayedJobs() {
  return queueAddBulkMock.mock.calls.flatMap(([jobs]) => jobs);
}

describe('knowledge outbox relay cron', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('relays an entry the first relay missed and counts both tries', async () => {
    const { document } = await seedAgentWithPendingDocument();
    queueAddBulkMock.mockImplementationOnce(() => Promise.reject(new Error('redis down')));
    await relayKnowledgeOutbox();
    const [stuck] = await db.select().from(knowledgeOutbox);
    expect(stuck?.processedAt).toBeNull();

    await knowledgeOutboxRelayProcessor();

    const [relayed] = await db.select().from(knowledgeOutbox);
    expect(relayed?.processedAt).not.toBeNull();
    expect(relayed?.attempts).toBe(2);
    const [lastRelayedJobs] = queueAddBulkMock.mock.calls.at(-1) ?? [[]];
    expect(lastRelayedJobs.map((job) => job.data)).toEqual([{ fileId: document.id }]);
  });

  test('does not relay an entry twice', async () => {
    await seedAgentWithPendingDocument();
    await knowledgeOutboxRelayProcessor();
    queueAddBulkMock.mockClear();

    await knowledgeOutboxRelayProcessor();

    expect(relayedJobs()).toEqual([]);
  });
});

describe('knowledge reconcile', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  async function seedFileWithStatus(status: 'ready' | 'pending') {
    const { document } = await seedAgentWithPendingDocument();
    await db
      .update(knowledgeFile)
      .set({ status, extractedText: 'Some text.', contentHash: 'abc', engineRef: document.id })
      .where(sql`${knowledgeFile.id} = ${document.id}`);
    return document;
  }

  test('a ready file the engine lost is queued for ingestion again', async () => {
    const document = await seedFileWithStatus('ready');
    await knowledgeOutboxRelayProcessor();
    queueAddBulkMock.mockClear();

    const result = await reconcileKnowledgeBases({
      getEngine: () => createInMemoryKnowledgeEngine(),
    });

    expect(result).toEqual({ reingestedFileCount: 1, removedFileCount: 0 });
    const file = await getKnowledgeFileForIngestion({ id: document.id });
    expect(file?.status).toBe('pending');
    expect(file?.contentHash).toBeNull();
    expect(relayedJobs().map((job) => job.data)).toEqual([{ fileId: document.id }]);
  });

  test('an indexed file without a file row is removed from the engine', async () => {
    const document = await seedFileWithStatus('ready');
    const engine = createInMemoryKnowledgeEngine();
    const orphanId = Bun.randomUUIDv7();
    await engine.startIngest({
      workspaceId: document.workspaceId,
      knowledgeBaseId: document.knowledgeBaseId,
      fileId: orphanId,
      name: 'orphan.txt',
      mimeType: 'text/plain',
      readFile: async () => Buffer.from('x'),
      readText: async () => 'Orphan text.',
    });

    const result = await reconcileKnowledgeBases({ getEngine: () => engine });

    expect(result.removedFileCount).toBe(1);
    expect((await engine.listIndexedFiles(document.knowledgeBaseId)).map((f) => f.fileId)).toEqual(
      [],
    );
  });

  test('an indexed file that is still pending is left alone', async () => {
    const document = await seedFileWithStatus('pending');
    const engine = createInMemoryKnowledgeEngine();
    await engine.startIngest({
      workspaceId: document.workspaceId,
      knowledgeBaseId: document.knowledgeBaseId,
      fileId: document.id,
      name: document.name,
      mimeType: document.mimeType,
      readFile: async () => Buffer.from('x'),
      readText: async () => 'Some text.',
    });

    const result = await reconcileKnowledgeBases({ getEngine: () => engine });

    expect(result).toEqual({ reingestedFileCount: 0, removedFileCount: 0 });
  });

  test('a knowledge base whose engine cannot be listed is skipped', async () => {
    await seedFileWithStatus('ready');
    const engine = {
      ...createInMemoryKnowledgeEngine(),
      listIndexedFiles: () => Promise.reject(new Error('vendor down')),
    };

    const result = await reconcileKnowledgeBases({ getEngine: () => engine });

    expect(result).toEqual({ reingestedFileCount: 0, removedFileCount: 0 });
  });

  test('the nightly cron runs without an error on an empty installation', async () => {
    await expect(knowledgeReconcileProcessor()).resolves.toBeUndefined();
  });
});
