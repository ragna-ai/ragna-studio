import { db, deleteAgentById, sql } from '@repo/database';
import { jobOutbox, knowledgeFile } from '@repo/database/schema';
import { ingestKnowledgeFile, toKnowledgeRemoveJob } from '@repo/knowledge';
import type { EngineDeps, KnowledgeEngine } from '@repo/knowledge';
import { createRagnaKnowledgeEngine } from '@repo/knowledge/engine/ragna';
import type { Embedder } from '@repo/knowledge/engine/ragna';
import { createInMemoryKnowledgeEngine } from '@repo/knowledge/testing';
import {
  buildCheckKnowledgeIngestProgressJob,
  buildIngestKnowledgeFileJob,
  buildRemoveKnowledgeFileJob,
  buildSwitchKnowledgeIndexJob,
  CHECK_KNOWLEDGE_INGEST_PROGRESS_JOB,
  INGEST_KNOWLEDGE_FILE_JOB,
  KNOWLEDGE_INGEST_PROGRESS_DELAY_MS,
  relayOutbox,
  REMOVE_KNOWLEDGE_FILE_JOB,
} from '@repo/queue';
import {
  downloadObjectBufferMock,
  embeddingModelEmbedMock,
  enqueuedJobs,
  queueAddBulkMock,
  resetProviderMocks,
  truncateAllTables,
} from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { processKnowledgeIngestionJob } from '../../src/processors/knowledge-ingestion.processor';
import { seedAgentWithPendingDocument, seedReadyDocument } from '../support/generation-fixtures';
import { buildJob } from '../support/job';
import { removeProviderKey } from '../support/provider-key';
import { FAKE_EMBEDDING_PROFILE, fakeEmbedder } from './contract/fake-embedder';

const MAX_FILE_CHARS = 500_000;
const MAX_KNOWLEDGE_BASE_CHARS = 5_000_000;

function depsFor(engine: KnowledgeEngine): EngineDeps {
  return { getEngine: () => engine };
}

function scriptDownload(content: string): void {
  downloadObjectBufferMock.mockImplementationOnce(() =>
    Promise.resolve({ buffer: Buffer.from(content), contentType: 'text/plain' }),
  );
}

function runIngest(fileId: string, engine: KnowledgeEngine) {
  return processKnowledgeIngestionJob(
    buildJob({ name: INGEST_KNOWLEDGE_FILE_JOB, data: { fileId } }),
    depsFor(engine),
  );
}

function runProgressCheck(fileId: string, engine: KnowledgeEngine) {
  return processKnowledgeIngestionJob(
    buildJob({ name: CHECK_KNOWLEDGE_INGEST_PROGRESS_JOB, data: { fileId } }),
    depsFor(engine),
  );
}

async function loadFile(fileId: string) {
  const [file] = await db
    .select()
    .from(knowledgeFile)
    .where(sql`${knowledgeFile.id} = ${fileId}`);
  return file;
}

/** An engine whose calls are counted, so a test can tell whether the engine was reached. */
function countingEngine(overrides: Partial<KnowledgeEngine> = {}) {
  const inMemory = createInMemoryKnowledgeEngine();
  const calls = { startIngest: 0 };
  const engine: KnowledgeEngine = {
    ...inMemory,
    startIngest: (input) => {
      calls.startIngest += 1;
      return inMemory.startIngest(input);
    },
    ...overrides,
  };
  return { engine, calls };
}

describe('ingestion', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('extracts the text, indexes it in the engine and marks the file ready', async () => {
    const { document } = await seedAgentWithPendingDocument();
    scriptDownload('Alpha paragraph.\n\nBeta paragraph.');
    const engine = createInMemoryKnowledgeEngine();

    const result = await runIngest(document.id, engine);

    const updated = await loadFile(document.id);
    expect(result).toEqual({ success: true });
    expect(updated?.status).toBe('ready');
    expect(updated?.extractedText).toContain('Alpha paragraph.');
    expect(updated?.isTruncated).toBe(false);
    expect(updated?.errorMessage).toBeNull();
    expect(updated?.engine).toBe('ragna');
    expect(updated?.engineRef).toBe(document.id);
    expect(updated?.contentHash).toHaveLength(64);
    expect(await engine.listIndexedFiles(document.knowledgeBaseId)).toEqual([
      { fileId: document.id, engineRef: document.id },
    ]);
  });

  test('a missing file completes without touching storage', async () => {
    const result = await runIngest(Bun.randomUUIDv7(), createInMemoryKnowledgeEngine());

    expect(result).toEqual({ success: true });
    expect(downloadObjectBufferMock).not.toHaveBeenCalled();
  });

  test('whitespace-only text fails with the no-text error and skips the engine', async () => {
    const { document } = await seedAgentWithPendingDocument();
    scriptDownload('   \n\n  ');
    const { engine, calls } = countingEngine();

    await runIngest(document.id, engine);

    const updated = await loadFile(document.id);
    expect(updated?.status).toBe('failed');
    expect(updated?.errorMessage).toContain('No extractable text');
    expect(calls.startIngest).toBe(0);
  });

  test('marks the file failed when the embedding provider is not set up', async () => {
    const { document } = await seedAgentWithPendingDocument();
    scriptDownload('Alpha paragraph.');
    const secretSpy = removeProviderKey('OPENAI_API_KEY');

    await runIngest(document.id, createRagnaKnowledgeEngine()).finally(() =>
      secretSpy.mockRestore(),
    );

    const updated = await loadFile(document.id);
    expect(updated?.status).toBe('failed');
    expect(updated?.errorMessage).toContain('OPENAI_API_KEY');
    expect(embeddingModelEmbedMock).not.toHaveBeenCalled();
  });

  test('a download failure fails with the extraction error', async () => {
    const { document } = await seedAgentWithPendingDocument();
    downloadObjectBufferMock.mockImplementationOnce(() =>
      Promise.reject(new Error('storage down')),
    );

    await runIngest(document.id, createInMemoryKnowledgeEngine());

    const updated = await loadFile(document.id);
    expect(updated?.status).toBe('failed');
    expect(updated?.errorMessage).toBe('Failed to extract text from the file');
  });

  test('unreadable file bytes fail with the extraction error', async () => {
    const { document } = await seedAgentWithPendingDocument({ mimeType: 'application/pdf' });
    scriptDownload('this is not a pdf');

    await runIngest(document.id, createInMemoryKnowledgeEngine());

    const updated = await loadFile(document.id);
    expect(updated?.status).toBe('failed');
    expect(updated?.errorMessage).toBe('Failed to extract text from the file');
  });

  test('an engine that throws fails the file with the indexing error', async () => {
    const { document } = await seedAgentWithPendingDocument();
    scriptDownload('Some real text.');
    const { engine } = countingEngine({
      startIngest: () => Promise.reject(new Error('embedding provider down')),
    });

    await runIngest(document.id, engine);

    const updated = await loadFile(document.id);
    expect(updated?.status).toBe('failed');
    expect(updated?.errorMessage).toBe('Failed to generate embeddings for the document');
    expect(updated?.contentHash).toBeNull();
  });

  test('an engine that reports a failure stores its reason on the file', async () => {
    const { document } = await seedAgentWithPendingDocument();
    scriptDownload('Some real text.');
    const { engine } = countingEngine({
      startIngest: () => Promise.resolve({ state: 'failed', reason: 'unsupported language' }),
    });

    await runIngest(document.id, engine);

    const updated = await loadFile(document.id);
    expect(updated?.status).toBe('failed');
    expect(updated?.errorMessage).toBe('unsupported language');
  });

  test('text over the per-file limit is truncated and flagged', async () => {
    const { document } = await seedAgentWithPendingDocument();
    scriptDownload('y'.repeat(MAX_FILE_CHARS + 100));

    await runIngest(document.id, createInMemoryKnowledgeEngine());

    const updated = await loadFile(document.id);
    expect(updated?.status).toBe('ready');
    expect(updated?.isTruncated).toBe(true);
    expect(updated?.extractedText).toHaveLength(MAX_FILE_CHARS);
  });

  test('a file that exceeds the knowledge base budget fails and skips the engine', async () => {
    const { agentId, document } = await seedAgentWithPendingDocument();
    await seedReadyDocument({ agentId, extractedTextLength: MAX_KNOWLEDGE_BASE_CHARS - 5 });
    scriptDownload('more than five characters');
    const { engine, calls } = countingEngine();

    await runIngest(document.id, engine);

    const updated = await loadFile(document.id);
    expect(updated?.status).toBe('failed');
    expect(updated?.errorMessage).toContain('agent context budget exceeded');
    expect(calls.startIngest).toBe(0);
  });

  test('a retry with unchanged bytes skips the engine and marks the file ready', async () => {
    const { document } = await seedAgentWithPendingDocument();
    const { engine, calls } = countingEngine();
    scriptDownload('Same bytes.');
    await runIngest(document.id, engine);
    await db
      .update(knowledgeFile)
      .set({ status: 'pending' })
      .where(sql`${knowledgeFile.id} = ${document.id}`);
    scriptDownload('Same bytes.');

    await runIngest(document.id, engine);

    expect((await loadFile(document.id))?.status).toBe('ready');
    expect(calls.startIngest).toBe(1);
  });

  test('a replace with different bytes goes to the engine again', async () => {
    const { document } = await seedAgentWithPendingDocument();
    const { engine, calls } = countingEngine();
    scriptDownload('First bytes.');
    await runIngest(document.id, engine);
    await db
      .update(knowledgeFile)
      .set({ status: 'pending' })
      .where(sql`${knowledgeFile.id} = ${document.id}`);
    scriptDownload('Other bytes.');

    await runIngest(document.id, engine);

    expect(calls.startIngest).toBe(2);
    expect((await loadFile(document.id))?.extractedText).toBe('Other bytes.');
  });

  test('a file replaced while it was ingesting stays pending and gets a new outbox entry', async () => {
    const { document } = await seedAgentWithPendingDocument();
    scriptDownload('Old bytes.');
    const inMemory = createInMemoryKnowledgeEngine();
    const { engine } = countingEngine({
      startIngest: async (input) => {
        await db
          .update(knowledgeFile)
          .set({ storageKey: 'agents/replacement', status: 'pending' })
          .where(sql`${knowledgeFile.id} = ${document.id}`);
        return inMemory.startIngest(input);
      },
    });
    const entriesBefore = await db.select().from(jobOutbox);

    await runIngest(document.id, engine);

    expect((await loadFile(document.id))?.status).toBe('pending');
    const entriesAfter = await db.select().from(jobOutbox);
    expect(entriesAfter).toHaveLength(entriesBefore.length + 1);
  });

  test('a file that failed before the upgrade is ingested when retried', async () => {
    const { document } = await seedAgentWithPendingDocument();
    await db
      .update(knowledgeFile)
      .set({ status: 'failed', errorMessage: 'Failed to generate embeddings for the document' })
      .where(sql`${knowledgeFile.id} = ${document.id}`);
    scriptDownload('Retry me.');

    await runIngest(document.id, createInMemoryKnowledgeEngine());

    const updated = await loadFile(document.id);
    expect(updated?.status).toBe('ready');
    expect(updated?.errorMessage).toBeNull();
  });

  test('unknown job name throws', async () => {
    const job = buildJob({ name: 'not-a-real-job', data: {} });

    await expect(processKnowledgeIngestionJob(job)).rejects.toThrow(
      'Unknown knowledge ingestion job',
    );
  });
});

describe('ingestion with an engine that works in the background', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  function runningEngine(progress: Awaited<ReturnType<KnowledgeEngine['getIngestProgress']>>) {
    return countingEngine({
      startIngest: () => Promise.resolve({ state: 'running', engineRef: 'vendor-ref' }),
      getIngestProgress: () => Promise.resolve(progress),
    }).engine;
  }

  test('a running file stays ingesting and a delayed progress check is queued', async () => {
    const { document } = await seedAgentWithPendingDocument();
    scriptDownload('Vendor text.');

    await runIngest(document.id, runningEngine({ state: 'running', engineRef: 'vendor-ref' }));

    const updated = await loadFile(document.id);
    expect(updated?.status).toBe('ingesting');
    expect(updated?.engineRef).toBe('vendor-ref');
    expect(updated?.extractedText).toBe('Vendor text.');
    const [[, data, opts]] = enqueuedJobs(CHECK_KNOWLEDGE_INGEST_PROGRESS_JOB);
    expect(data).toEqual({ fileId: document.id });
    expect(opts).toEqual({
      deduplication: { id: `ingest-progress:${document.id}` },
      delay: KNOWLEDGE_INGEST_PROGRESS_DELAY_MS,
    });
  });

  test('the progress check marks the file ready once the engine is done', async () => {
    const { document } = await seedAgentWithPendingDocument();
    scriptDownload('Vendor text.');
    await runIngest(document.id, runningEngine({ state: 'running', engineRef: 'vendor-ref' }));

    await runProgressCheck(document.id, runningEngine({ state: 'done', engineRef: 'vendor-ref' }));

    expect((await loadFile(document.id))?.status).toBe('ready');
  });

  test('the progress check queues another check while the engine is still running', async () => {
    const { document } = await seedAgentWithPendingDocument();
    scriptDownload('Vendor text.');
    const engine = runningEngine({ state: 'running', engineRef: 'vendor-ref' });
    await runIngest(document.id, engine);

    await runProgressCheck(document.id, engine);

    expect((await loadFile(document.id))?.status).toBe('ingesting');
    expect(enqueuedJobs(CHECK_KNOWLEDGE_INGEST_PROGRESS_JOB)).toHaveLength(2);
  });

  test('the progress check fails the file with the engine reason', async () => {
    const { document } = await seedAgentWithPendingDocument();
    scriptDownload('Vendor text.');
    await runIngest(document.id, runningEngine({ state: 'running', engineRef: 'vendor-ref' }));

    await runProgressCheck(
      document.id,
      runningEngine({ state: 'failed', reason: 'quota reached' }),
    );

    const updated = await loadFile(document.id);
    expect(updated?.status).toBe('failed');
    expect(updated?.errorMessage).toBe('quota reached');
  });

  test('a progress check for a file that is not ingesting does nothing', async () => {
    const { document } = await seedAgentWithPendingDocument();
    const { engine } = countingEngine({
      getIngestProgress: () => Promise.reject(new Error('should not be asked')),
    });

    await runProgressCheck(document.id, engine);

    expect((await loadFile(document.id))?.status).toBe('pending');
  });
});

describe('removal from the engine', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  async function ingestAndDeleteAgent() {
    const { agentId, document } = await seedAgentWithPendingDocument();
    const [agentRow] = await db.query.agent.findMany({ where: { id: agentId } });
    scriptDownload('Indexed text.');
    const engine = createInMemoryKnowledgeEngine();
    await runIngest(document.id, engine);
    await deleteAgentById({
      agentId,
      workspaceId: agentRow?.workspaceId ?? '',
      toKnowledgeRemoveJob,
    });
    return { document, engine };
  }

  test('deleting an agent leaves a remove entry per file and the remove job clears the engine', async () => {
    const { document, engine } = await ingestAndDeleteAgent();
    queueAddBulkMock.mockClear();

    await relayOutbox();
    const removeJobs = queueAddBulkMock.mock.calls
      .flatMap(([jobs]) => jobs)
      .filter((job) => job.name === REMOVE_KNOWLEDGE_FILE_JOB);
    expect(removeJobs).toHaveLength(1);
    await processKnowledgeIngestionJob(
      buildJob({ name: REMOVE_KNOWLEDGE_FILE_JOB, data: removeJobs[0]?.data }),
      depsFor(engine),
    );

    expect(await engine.listIndexedFiles(document.knowledgeBaseId)).toEqual([]);
  });

  test('removing a file the engine does not know succeeds', async () => {
    const result = await processKnowledgeIngestionJob(
      buildJob({
        name: REMOVE_KNOWLEDGE_FILE_JOB,
        data: { fileId: Bun.randomUUIDv7(), knowledgeBaseId: Bun.randomUUIDv7() },
      }),
      depsFor(createInMemoryKnowledgeEngine()),
    );

    expect(result).toEqual({ success: true });
  });
});

describe('knowledge job ids', () => {
  test('no custom job id contains a colon, which BullMQ rejects', () => {
    const jobs = [
      buildIngestKnowledgeFileJob(Bun.randomUUIDv7()),
      buildCheckKnowledgeIngestProgressJob(Bun.randomUUIDv7()),
      buildRemoveKnowledgeFileJob({
        fileId: Bun.randomUUIDv7(),
        knowledgeBaseId: Bun.randomUUIDv7(),
      }),
      buildSwitchKnowledgeIndexJob('openai:text-embedding-3-small:1536:c2'),
    ];

    const customJobIds = jobs.flatMap((job) =>
      'opts' in job && 'jobId' in job.opts ? [job.opts.jobId] : [],
    );

    expect(customJobIds).toHaveLength(1);
    for (const jobId of customJobIds) expect(jobId).not.toContain(':');
  });
});

describe('ingestion deadline', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  const waitingEmbedder: Embedder = {
    embedQuery: fakeEmbedder.embedQuery,
    embedTexts: (_texts, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason));
      }),
  };

  test('an embed that outlives the deadline marks the file failed and forgets its hash', async () => {
    const { document } = await seedAgentWithPendingDocument();
    scriptDownload('# Rules\nThe lunch break lasts thirty minutes.');
    const engine = createRagnaKnowledgeEngine({
      profile: FAKE_EMBEDDING_PROFILE,
      embedder: waitingEmbedder,
    });

    await ingestKnowledgeFile(document.id, depsFor(engine), { timeoutMs: 20 });

    const file = await loadFile(document.id);
    expect(file?.status).toBe('failed');
    expect(file?.contentHash).toBeNull();
  });
});
