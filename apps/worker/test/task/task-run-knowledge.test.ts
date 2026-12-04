import { db, sql } from '@repo/database';
import { knowledgeFile } from '@repo/database/schema';
import { RUN_TASK_JOB } from '@repo/queue';
import {
  languageModelGenerateMock,
  resetProviderMocks,
  scriptModelOutput,
  truncateAllTables,
} from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { processTaskRunJob } from '../../src/processors/task-run.processor';
import { buildJob } from '../support/job';
import { addReadyKnowledgeFile, loadRun, seedQueuedTaskRun } from '../support/task-run-fixtures';

const FINISH = { toolName: 'finishTaskRun', input: { outcome: 'completed', summary: 'Done.' } };
const SEARCH_MODE_TEXT = 'x'.repeat(31_000);

async function runToEnd(taskRunId: string): Promise<string> {
  scriptModelOutput({ toolCalls: [FINISH] });
  await processTaskRunJob(
    buildJob({ name: RUN_TASK_JOB, data: { taskRunId }, attempts: 3, attemptsMade: 2 }),
  );
  return JSON.stringify(languageModelGenerateMock.mock.calls);
}

describe('task run knowledge', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('a run reads only the files its approved version recorded', async () => {
    const seeded = await seedQueuedTaskRun({
      knowledgeFilesAtApproval: [{ name: 'approved.md', text: 'Approved words.' }],
    });
    await addReadyKnowledgeFile({
      workspaceId: seeded.workspaceId,
      agentId: seeded.agentId,
      name: 'later.md',
      text: 'Later words.',
    });

    const prompt = await runToEnd(seeded.runId);

    expect(prompt).toContain('approved.md');
    expect(prompt).not.toContain('later.md');
  });

  test('a run goes on without an approved file that was deleted since', async () => {
    const seeded = await seedQueuedTaskRun({
      knowledgeFilesAtApproval: [
        { name: 'kept.md', text: 'Kept words.' },
        { name: 'deleted.md', text: 'Deleted words.' },
      ],
    });
    await db.delete(knowledgeFile).where(sql`${knowledgeFile.name} = 'deleted.md'`);

    const prompt = await runToEnd(seeded.runId);

    expect(prompt).toContain('kept.md');
    expect(prompt).not.toContain('deleted.md');
    expect((await loadRun(seeded)).status).toBe('succeeded');
  });

  test('a run with approved files too large to inject gets the search tools', async () => {
    const seeded = await seedQueuedTaskRun({
      knowledgeFilesAtApproval: [{ name: 'big.md', text: SEARCH_MODE_TEXT }],
    });

    const prompt = await runToEnd(seeded.runId);

    expect(prompt).toContain('searchKnowledge');
    expect(prompt).toContain('readKnowledge');
  });
});
