import {
  createKnowledgeFiles,
  db,
  getActiveKnowledgeIndexVersion,
  getTargetKnowledgeIndexVersion,
  listFileIdsInKnowledgeIndexVersion,
  sql,
} from '@repo/database';
import { knowledgeChunk, knowledgeFile, knowledgeIndexVersion } from '@repo/database/schema';
import { reconcileKnowledgeBases, toKnowledgeIngestJob } from '@repo/knowledge';
import {
  buildIndexVersionId,
  createRagnaKnowledgeEngine,
  getConfiguredEmbeddingProfile,
  runKnowledgeIndexSwitch,
} from '@repo/knowledge/engine/ragna';
import type { Embedder, EmbeddingProfile } from '@repo/knowledge/engine/ragna';
import {
  SWITCH_KNOWLEDGE_INDEX_ATTEMPTS,
  SWITCH_KNOWLEDGE_INDEX_JOB,
  toSwitchJobId,
} from '@repo/queue';
import { enqueuedJobs, resetProviderMocks, truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { enqueueKnowledgeIndexSwitchIfNeeded } from '../../src/services/knowledge-index-switch.service';
import { processKnowledgeIndexSwitchJob } from '../../src/processors/knowledge-index-switch.processor';
import { seedAgentWithPendingDocument } from '../support/generation-fixtures';
import { buildJob } from '../support/job';
import { removeProviderKey } from '../support/provider-key';
import { FAKE_EMBEDDING_PROFILE, fakeEmbedder } from './contract/fake-embedder';

const NEXT_PROFILE: EmbeddingProfile = { ...FAKE_EMBEDDING_PROFILE, model: 'fake-embedder-2' };
const THIRD_PROFILE: EmbeddingProfile = { ...FAKE_EMBEDDING_PROFILE, model: 'fake-embedder-3' };
const OLD_VERSION = buildIndexVersionId(FAKE_EMBEDDING_PROFILE);
const NEXT_VERSION = buildIndexVersionId(NEXT_PROFILE);

interface SeededFile {
  id: string;
  knowledgeBaseId: string;
  workspaceId: string;
  text: string;
}

const FAILING_TEXT = 'lunch break 1 ';
const searchPhrase = 'lunch break';

function textOf(index: number): string {
  return `# Rules ${index}\nThe lunch break ${index} lasts thirty minutes.`;
}

/** Ready files with stored text, already indexed in the old version through the old engine. */
async function seedIndexedFiles(count: number): Promise<SeededFile[]> {
  const { agentId, document } = await seedAgentWithPendingDocument();
  const extra =
    count > 1
      ? await createKnowledgeFiles(
          Array.from({ length: count - 1 }, (_, index) => ({
            agentId,
            name: `extra-${index}.md`,
            storageKey: `agent-context/${crypto.randomUUID()}`,
            mimeType: 'text/markdown',
            fileSize: 10,
          })),
          toKnowledgeIngestJob,
        )
      : [];
  const files = [document, ...extra].map((file, index) => ({
    id: file.id,
    knowledgeBaseId: file.knowledgeBaseId,
    workspaceId: file.workspaceId,
    text: textOf(index),
  }));

  const oldEngine = createRagnaKnowledgeEngine({
    profile: FAKE_EMBEDDING_PROFILE,
    embedder: fakeEmbedder,
  });
  for (const file of files) {
    await db
      .update(knowledgeFile)
      .set({ status: 'ready', extractedText: file.text })
      .where(sql`${knowledgeFile.id} = ${file.id}`);
    await oldEngine.startIngest({
      workspaceId: file.workspaceId,
      knowledgeBaseId: file.knowledgeBaseId,
      fileId: file.id,
      name: 'rules.md',
      mimeType: 'text/markdown',
      readFile: async () => Buffer.from(file.text),
      readText: async () => file.text,
    });
  }
  return files;
}

async function chunkCountsByVersion(): Promise<Record<string, number>> {
  const rows = await db.select({ indexVersion: knowledgeChunk.indexVersion }).from(knowledgeChunk);
  const counts: Record<string, number> = {};
  for (const { indexVersion } of rows) counts[indexVersion] = (counts[indexVersion] ?? 0) + 1;
  return counts;
}

async function searchHitCount(file: SeededFile, profile: EmbeddingProfile): Promise<number> {
  const engine = createRagnaKnowledgeEngine({ profile, embedder: fakeEmbedder });
  const passages = await engine.retrieve({
    workspaceId: file.workspaceId,
    knowledgeBaseIds: [file.knowledgeBaseId],
    query: searchPhrase,
    limit: 20,
  });
  return passages.length;
}

function countingEmbedder(failOnText?: string): Embedder & { embeddedTexts: string[] } {
  const embeddedTexts: string[] = [];
  return {
    embeddedTexts,
    async embedTexts(texts) {
      if (failOnText && texts.some((text) => text.includes(failOnText))) {
        throw new Error('embedding provider down');
      }
      embeddedTexts.push(...texts);
      return fakeEmbedder.embedTexts(texts);
    },
    embedQuery: (text) => fakeEmbedder.embedQuery(text),
  };
}

describe('knowledge index switch', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('re-indexes every ready file into the configured version and promotes it', async () => {
    const files = await seedIndexedFiles(3);

    const result = await runKnowledgeIndexSwitch({
      profile: NEXT_PROFILE,
      embedder: fakeEmbedder,
    });

    expect(result).toMatchObject({ outcome: 'promoted', indexedFileCount: 3, failedFileCount: 0 });
    expect(await chunkCountsByVersion()).toEqual({ [NEXT_VERSION]: 3 });
    expect(await getActiveKnowledgeIndexVersion()).toMatchObject({ id: NEXT_VERSION });
    expect(await getTargetKnowledgeIndexVersion()).toBeNull();
    const rows = await db.select({ status: knowledgeFile.status }).from(knowledgeFile);
    expect(rows.map((row) => row.status)).toEqual(['ready', 'ready', 'ready']);
    expect(await searchHitCount(files[0]!, NEXT_PROFILE)).toBe(3);
  });

  test('the job fails for a retry when the embedding provider is not set up', async () => {
    await seedIndexedFiles(1);
    const secretSpy = removeProviderKey('OPENAI_API_KEY');
    const profile: EmbeddingProfile = { ...NEXT_PROFILE, id: 'openai' };
    const data = { indexVersionId: buildIndexVersionId(profile) };
    const job = buildJob({ name: SWITCH_KNOWLEDGE_INDEX_JOB, data });

    const run = processKnowledgeIndexSwitchJob(job, { profile }).finally(() =>
      secretSpy.mockRestore(),
    );

    await expect(run).rejects.toThrow('1 ready file(s) missing');
    expect(await getActiveKnowledgeIndexVersion()).toMatchObject({ id: OLD_VERSION });
  });

  test('files stay searchable in the old version while the switch is partly done', async () => {
    const files = await seedIndexedFiles(3);
    const failingSecondFile = countingEmbedder(FAILING_TEXT);

    const result = await runKnowledgeIndexSwitch({
      profile: NEXT_PROFILE,
      embedder: failingSecondFile,
    });

    expect(result).toMatchObject({
      outcome: 'incomplete',
      failedFileCount: 1,
      missingFileCount: 1,
    });
    expect(await getActiveKnowledgeIndexVersion()).toMatchObject({ id: OLD_VERSION });
    expect(await getTargetKnowledgeIndexVersion()).toMatchObject({ id: NEXT_VERSION });
    expect(await chunkCountsByVersion()).toEqual({ [OLD_VERSION]: 3, [NEXT_VERSION]: 2 });
    expect(await searchHitCount(files[0]!, FAKE_EMBEDDING_PROFILE)).toBe(3);
    const rows = await db.select({ status: knowledgeFile.status }).from(knowledgeFile);
    expect(rows.every((row) => row.status === 'ready')).toBe(true);
  });

  test('a later run resumes with the files the target still lacks and then promotes', async () => {
    await seedIndexedFiles(3);
    await runKnowledgeIndexSwitch({
      profile: NEXT_PROFILE,
      embedder: countingEmbedder(FAILING_TEXT),
    });
    const resumeEmbedder = countingEmbedder();

    const result = await runKnowledgeIndexSwitch({
      profile: NEXT_PROFILE,
      embedder: resumeEmbedder,
    });

    expect(result).toMatchObject({ outcome: 'promoted', indexedFileCount: 1 });
    expect(resumeEmbedder.embeddedTexts).toHaveLength(1);
    expect(await chunkCountsByVersion()).toEqual({ [NEXT_VERSION]: 3 });
  });

  test('skips a file that was replaced while it was being embedded', async () => {
    const [replaced, untouched] = await seedIndexedFiles(2);
    const replacingEmbedder: Embedder = {
      embedQuery: fakeEmbedder.embedQuery,
      async embedTexts(texts) {
        await db
          .update(knowledgeFile)
          .set({ status: 'pending', storageKey: `agent-context/${crypto.randomUUID()}` })
          .where(sql`${knowledgeFile.id} = ${replaced!.id}`);
        return fakeEmbedder.embedTexts(texts);
      },
    };

    const result = await runKnowledgeIndexSwitch({
      profile: NEXT_PROFILE,
      embedder: replacingEmbedder,
    });

    expect(result).toMatchObject({
      outcome: 'incomplete',
      failedFileCount: 0,
      inFlightFileCount: 1,
    });
    const targetFileIds = await listFileIdsInKnowledgeIndexVersion({ indexVersion: NEXT_VERSION });
    expect(targetFileIds).not.toContain(replaced!.id);
    expect(targetFileIds).toContain(untouched!.id);
  });

  test('a file whose embed outlives the deadline counts as missing', async () => {
    await seedIndexedFiles(2);
    const waitingEmbedder: Embedder = {
      embedQuery: fakeEmbedder.embedQuery,
      embedTexts: (texts, signal) =>
        texts.some((text) => text.includes(FAILING_TEXT))
          ? new Promise((_resolve, reject) => {
              signal?.addEventListener('abort', () => reject(signal.reason));
            })
          : fakeEmbedder.embedTexts(texts),
    };

    const result = await runKnowledgeIndexSwitch({
      profile: NEXT_PROFILE,
      embedder: waitingEmbedder,
      fileTimeoutMs: 20,
    });

    expect(result).toMatchObject({
      outcome: 'incomplete',
      indexedFileCount: 1,
      failedFileCount: 1,
      missingFileCount: 1,
    });
  });

  test('does not promote while a file is still pending or ingesting', async () => {
    const [file] = await seedIndexedFiles(2);
    await db
      .update(knowledgeFile)
      .set({ status: 'pending' })
      .where(sql`${knowledgeFile.id} = ${file!.id}`);

    const result = await runKnowledgeIndexSwitch({
      profile: NEXT_PROFILE,
      embedder: fakeEmbedder,
    });

    expect(result).toMatchObject({ outcome: 'incomplete', inFlightFileCount: 1 });
    expect(await getActiveKnowledgeIndexVersion()).toMatchObject({ id: OLD_VERSION });
  });

  test('does nothing when the configured version is already active', async () => {
    await seedIndexedFiles(1);
    const embedder = countingEmbedder();

    const result = await runKnowledgeIndexSwitch({
      profile: FAKE_EMBEDDING_PROFILE,
      embedder,
    });

    expect(result.outcome).toBe('nothing-to-switch');
    expect(embedder.embeddedTexts).toEqual([]);
    expect(await chunkCountsByVersion()).toEqual({ [OLD_VERSION]: 1 });
  });

  test('does nothing on a fresh installation without an active version', async () => {
    const result = await runKnowledgeIndexSwitch({
      profile: NEXT_PROFILE,
      embedder: fakeEmbedder,
    });

    expect(result.outcome).toBe('nothing-to-switch');
    expect(await getTargetKnowledgeIndexVersion()).toBeNull();
  });

  test('retires a target of an earlier profile and deletes its chunks', async () => {
    await seedIndexedFiles(2);
    await runKnowledgeIndexSwitch({
      profile: NEXT_PROFILE,
      embedder: countingEmbedder(FAILING_TEXT),
    });
    expect(await getTargetKnowledgeIndexVersion()).toMatchObject({ id: NEXT_VERSION });

    const result = await runKnowledgeIndexSwitch({
      profile: THIRD_PROFILE,
      embedder: fakeEmbedder,
    });

    expect(result.outcome).toBe('promoted');
    const [staleVersion] = await db
      .select()
      .from(knowledgeIndexVersion)
      .where(sql`${knowledgeIndexVersion.id} = ${NEXT_VERSION}`);
    expect(staleVersion?.state).toBe('retired');
    expect(await chunkCountsByVersion()).toEqual({ [buildIndexVersionId(THIRD_PROFILE)]: 2 });
  });
});

describe('knowledge reconcile during an index switch', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('leaves files that exist only in the target alone', async () => {
    const [file] = await seedIndexedFiles(1);
    const nextEngine = createRagnaKnowledgeEngine({
      profile: NEXT_PROFILE,
      embedder: fakeEmbedder,
    });
    const uploaded = await seedAgentWithPendingDocument();
    await db
      .update(knowledgeFile)
      .set({ status: 'ready', extractedText: textOf(9) })
      .where(sql`${knowledgeFile.id} = ${uploaded.document.id}`);
    await nextEngine.startIngest({
      workspaceId: uploaded.document.workspaceId,
      knowledgeBaseId: uploaded.document.knowledgeBaseId,
      fileId: uploaded.document.id,
      name: 'new.md',
      mimeType: 'text/markdown',
      readFile: async () => Buffer.from(textOf(9)),
      readText: async () => textOf(9),
    });
    expect(await getTargetKnowledgeIndexVersion()).toMatchObject({ id: NEXT_VERSION });
    const engine = createRagnaKnowledgeEngine({
      profile: FAKE_EMBEDDING_PROFILE,
      embedder: fakeEmbedder,
    });

    const result = await reconcileKnowledgeBases({ getEngine: () => engine });

    expect(result).toEqual({ reingestedFileCount: 0, removedFileCount: 0 });
    const rows = await db
      .select({ id: knowledgeFile.id, status: knowledgeFile.status })
      .from(knowledgeFile)
      .where(sql`${knowledgeFile.id} in (${file!.id}, ${uploaded.document.id})`);
    expect(rows.every((row) => row.status === 'ready')).toBe(true);
  });
});

describe('knowledge index switch on worker start', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('queues one job with a job id derived from the configured version', async () => {
    await db.insert(knowledgeIndexVersion).values({ id: 'legacy', state: 'active' });
    const configuredVersion = buildIndexVersionId(getConfiguredEmbeddingProfile());

    await enqueueKnowledgeIndexSwitchIfNeeded();
    await enqueueKnowledgeIndexSwitchIfNeeded();

    const jobs = enqueuedJobs(SWITCH_KNOWLEDGE_INDEX_JOB);
    const expectedOpts = {
      jobId: toSwitchJobId(configuredVersion),
      attempts: SWITCH_KNOWLEDGE_INDEX_ATTEMPTS,
      backoff: { type: 'exponential', delay: 60_000 },
      removeOnComplete: true,
      removeOnFail: true,
    };
    expect(jobs.map(([, data, opts]) => [data, opts])).toEqual([
      [{ indexVersionId: configuredVersion }, expectedOpts],
      [{ indexVersionId: configuredVersion }, expectedOpts],
    ]);
  });

  test('queues nothing when the configured version is already active', async () => {
    const configuredVersion = buildIndexVersionId(getConfiguredEmbeddingProfile());
    await db.insert(knowledgeIndexVersion).values({ id: configuredVersion, state: 'active' });

    const isQueued = await enqueueKnowledgeIndexSwitchIfNeeded();

    expect(isQueued).toBe(false);
    expect(enqueuedJobs(SWITCH_KNOWLEDGE_INDEX_JOB)).toEqual([]);
  });
});

describe('knowledge index switch job', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  const switchJob = (attemptsMade = 0) =>
    buildJob({
      name: SWITCH_KNOWLEDGE_INDEX_JOB,
      data: { indexVersionId: NEXT_VERSION },
      attempts: SWITCH_KNOWLEDGE_INDEX_ATTEMPTS,
      attemptsMade,
    });
  const options = { profile: NEXT_PROFILE, embedder: fakeEmbedder };

  test('throws while an upload is in flight so the job is retried, then promotes on the retry', async () => {
    const [file] = await seedIndexedFiles(1);
    const upload = await seedAgentWithPendingDocument();

    await expect(processKnowledgeIndexSwitchJob(switchJob(), options)).rejects.toThrow(
      'incomplete',
    );
    expect(await getActiveKnowledgeIndexVersion()).toMatchObject({ id: OLD_VERSION });

    await db
      .update(knowledgeFile)
      .set({ status: 'ready', extractedText: textOf(7) })
      .where(sql`${knowledgeFile.id} = ${upload.document.id}`);
    await expect(processKnowledgeIndexSwitchJob(switchJob(1), options)).resolves.toEqual({
      success: true,
    });

    expect(await getActiveKnowledgeIndexVersion()).toMatchObject({ id: NEXT_VERSION });
    expect(await searchHitCount(file!, NEXT_PROFILE)).toBeGreaterThan(0);
  });

  test('a run with nothing to switch completes', async () => {
    await expect(processKnowledgeIndexSwitchJob(switchJob(), options)).resolves.toEqual({
      success: true,
    });
  });
});

describe('knowledge reconcile of stuck files', () => {
  const HOUR_MS = 60 * 60_000;

  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  async function seedFile(status: 'pending' | 'ingesting', ageMs: number) {
    const { document } = await seedAgentWithPendingDocument();
    await db
      .update(knowledgeFile)
      .set({ status, updatedAt: new Date(Date.now() - ageMs) })
      .where(sql`${knowledgeFile.id} = ${document.id}`);
    return document.id;
  }

  async function statusOf(fileId: string) {
    const [file] = await db
      .select({ status: knowledgeFile.status, updatedAt: knowledgeFile.updatedAt })
      .from(knowledgeFile)
      .where(sql`${knowledgeFile.id} = ${fileId}`);
    return file;
  }

  const engine = () =>
    createRagnaKnowledgeEngine({ profile: FAKE_EMBEDDING_PROFILE, embedder: fakeEmbedder });

  test('queues an old pending and an old ingesting file again, not a fresh one', async () => {
    const oldPending = await seedFile('pending', 2 * HOUR_MS);
    const oldIngesting = await seedFile('ingesting', 2 * HOUR_MS);
    const fresh = await seedFile('ingesting', 1000);
    const result = await reconcileKnowledgeBases({ getEngine: engine });

    expect(result.reingestedFileCount).toBe(2);
    expect((await statusOf(oldPending))?.status).toBe('pending');
    expect((await statusOf(oldIngesting))?.status).toBe('pending');
    expect((await statusOf(fresh))?.status).toBe('ingesting');
  });

  test('also sweeps while an index switch is running', async () => {
    await seedIndexedFiles(1);
    await runKnowledgeIndexSwitch({
      profile: NEXT_PROFILE,
      embedder: countingEmbedder('lunch'),
    });
    await seedFile('pending', 2 * HOUR_MS);

    const result = await reconcileKnowledgeBases({ getEngine: engine });

    expect(await getTargetKnowledgeIndexVersion()).not.toBeNull();
    expect(result).toEqual({ reingestedFileCount: 1, removedFileCount: 0 });
  });
});
