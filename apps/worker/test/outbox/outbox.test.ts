import { db, sql } from '@repo/database';
import { jobOutbox } from '@repo/database/schema';
import * as queuePackage from '@repo/queue';
import {
  cleanupJobOutbox,
  EMAILS_QUEUE,
  enqueueInTx,
  OUTBOX_QUEUES,
  QUEUE_NAMES,
  relayOutbox,
} from '@repo/queue';
import {
  queueAddBulkMock,
  queueAddMock,
  resetProviderMocks,
  truncateAllTables,
} from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';

async function loadRows() {
  return db.select().from(jobOutbox).orderBy(jobOutbox.id);
}

async function enqueueJob(name: string, opts: queuePackage.JobsOptions = {}) {
  await db.transaction((tx) => enqueueInTx(tx, EMAILS_QUEUE, { name, data: { name }, opts }));
}

function bulkJobs() {
  return queueAddBulkMock.mock.calls.flatMap(([jobs]) => jobs);
}

describe('job outbox write', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('a rolled back transaction leaves no row', async () => {
    const rolledBack = db.transaction(async (tx) => {
      await enqueueInTx(tx, EMAILS_QUEUE, { name: 'welcome', data: {} });
      throw new Error('caller failed');
    });

    await expect(rolledBack).rejects.toThrow('caller failed');
    expect(await loadRows()).toEqual([]);
  });

  test('a committed transaction stores the job as the builder returned it', async () => {
    await enqueueJob('welcome', { delay: 5 });

    const [row] = await loadRows();
    expect(row).toMatchObject({
      queue: EMAILS_QUEUE,
      jobName: 'welcome',
      data: { name: 'welcome' },
      opts: { delay: 5 },
      attempts: 0,
      sentAt: null,
    });
  });
});

describe('job outbox relay', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('sends a row with a job id taken from the row and marks it sent', async () => {
    await enqueueJob('welcome');
    const [row] = await loadRows();

    const result = await relayOutbox();

    expect(result).toEqual({ sentCount: 1, failedCount: 0 });
    expect(bulkJobs()).toEqual([
      { name: 'welcome', data: { name: 'welcome' }, opts: { jobId: `outbox-${row?.id}` } },
    ]);
    expect((await loadRows())[0]?.sentAt).not.toBeNull();
    expect(row?.id).not.toContain(':');
  });

  test('keeps the job id the job brought', async () => {
    await enqueueJob('welcome', { jobId: 'welcome-user-1' });

    await relayOutbox();

    expect(bulkJobs()[0]?.opts).toEqual({ jobId: 'welcome-user-1' });
  });

  test('does not send a row twice', async () => {
    await enqueueJob('welcome');
    await relayOutbox();
    queueAddBulkMock.mockClear();

    const result = await relayOutbox();

    expect(result).toEqual({ sentCount: 0, failedCount: 0 });
    expect(bulkJobs()).toEqual([]);
  });

  test('two relays at once send each row once', async () => {
    for (const name of ['a', 'b', 'c', 'd', 'e']) await enqueueJob(name);
    queueAddBulkMock.mockImplementation(async (jobs) => {
      await Bun.sleep(50);
      return jobs.map((job) => ({ id: job.name, name: job.name }));
    });

    await Promise.all([relayOutbox(), relayOutbox()]);

    expect(
      bulkJobs()
        .map((job) => job.name)
        .sort(),
    ).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  test('a failing row does not block the others and waits with a backoff', async () => {
    await enqueueJob('good');
    await enqueueJob('bad');
    queueAddBulkMock.mockImplementationOnce(() => Promise.reject(new Error('bulk failed')));
    queueAddMock.mockImplementation((name) =>
      name === 'bad'
        ? Promise.reject(new Error('Custom Id cannot contain :'))
        : Promise.resolve({ id: name, name }),
    );

    const result = await relayOutbox();

    expect(result).toEqual({ sentCount: 1, failedCount: 1 });
    const rows = await loadRows();
    const good = rows.find((row) => row.jobName === 'good');
    const bad = rows.find((row) => row.jobName === 'bad');
    expect(good?.sentAt).not.toBeNull();
    expect(bad).toMatchObject({
      sentAt: null,
      attempts: 1,
      lastError: 'Custom Id cannot contain :',
    });
    expect(bad?.availableAt.getTime()).toBeGreaterThan(Date.now());

    queueAddBulkMock.mockClear();
    expect(await relayOutbox()).toEqual({ sentCount: 0, failedCount: 0 });
    expect(bulkJobs()).toEqual([]);
  });

  test('a row for an unknown queue is a poison row that does not stop the rest', async () => {
    await enqueueJob('good');
    await db.execute(
      sql`INSERT INTO job_outbox (id, queue, job_name, data) VALUES ('poison-1', 'no-such-queue', 'x', '{}')`,
    );

    const result = await relayOutbox();

    expect(result).toEqual({ sentCount: 1, failedCount: 1 });
    const poison = (await loadRows()).find((row) => row.id === 'poison-1');
    expect(poison).toMatchObject({ attempts: 1, lastError: 'Unknown queue no-such-queue' });
  });

  test('a row is left alone after its last attempt', async () => {
    await enqueueJob('bad');
    queueAddBulkMock.mockImplementation(() => Promise.reject(new Error('always fails')));
    queueAddMock.mockImplementation(() => Promise.reject(new Error('always fails')));
    await db.execute(sql`UPDATE job_outbox SET attempts = 9`);

    await relayOutbox();

    expect((await loadRows())[0]?.attempts).toBe(10);
    await db.execute(sql`UPDATE job_outbox SET available_at = now() - interval '1 hour'`);
    queueAddMock.mockClear();

    const result = await relayOutbox();

    expect(result).toEqual({ sentCount: 0, failedCount: 0 });
    expect(queueAddMock).not.toHaveBeenCalled();
  });
});

describe('job outbox cleanup', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('deletes sent rows older than seven days and nothing else', async () => {
    await enqueueJob('old-sent');
    await enqueueJob('recent-sent');
    await enqueueJob('old-unsent');
    await db.execute(
      sql`UPDATE job_outbox SET sent_at = now() - interval '8 days' WHERE job_name = 'old-sent'`,
    );
    await db.execute(
      sql`UPDATE job_outbox SET sent_at = now() - interval '1 day' WHERE job_name = 'recent-sent'`,
    );
    await db.execute(
      sql`UPDATE job_outbox SET created_at = now() - interval '30 days' WHERE job_name = 'old-unsent'`,
    );

    const deletedCount = await cleanupJobOutbox();

    expect(deletedCount).toBe(1);
    expect((await loadRows()).map((row) => row.jobName).sort()).toEqual([
      'old-unsent',
      'recent-sent',
    ]);
  });
});

describe('job outbox queues', () => {
  test('every queue name constant is listed and has a relay entry', () => {
    const constantValues = Object.entries(queuePackage)
      .filter(([key, value]) => key.endsWith('_QUEUE') && typeof value === 'string')
      .map(([, value]) => value);

    const listedNames: string[] = [...QUEUE_NAMES];
    expect(listedNames.sort()).toEqual(constantValues.map(String).sort());
    expect(Object.keys(OUTBOX_QUEUES).sort()).toEqual(listedNames);
  });
});
