// The shared queue mock lacks the email queues. Approximates BullMQ's jobId dedupe.
import { EMAIL_CLASSIFY_QUEUE, EMAIL_DRAFT_QUEUE, EMAIL_SYNC_QUEUE } from '@repo/queue';
import { queueModuleMock } from '@repo/testing';
import { mock } from 'bun:test';

interface FakeJob {
  id: string;
  name: string;
}

interface FakeAddOptions {
  jobId?: string;
}

const pendingJobIdsByQueue = new Map<string, Set<string>>();

function emailQueueAddImpl(queueName: string) {
  return (jobName: string, _data: unknown, opts?: FakeAddOptions): Promise<FakeJob> => {
    const jobId = opts?.jobId;

    if (jobId === undefined) {
      return Promise.resolve({ id: `test-job-${crypto.randomUUID()}`, name: jobName });
    }

    const pending = pendingJobIdsByQueue.get(queueName) ?? new Set<string>();
    pending.add(jobId);
    pendingJobIdsByQueue.set(queueName, pending);

    return Promise.resolve({ id: jobId, name: jobName });
  };
}

export const emailSyncAddMock = mock(emailQueueAddImpl(EMAIL_SYNC_QUEUE));
export const emailClassifyAddMock = mock(emailQueueAddImpl(EMAIL_CLASSIFY_QUEUE));
export const emailDraftAddMock = mock(emailQueueAddImpl(EMAIL_DRAFT_QUEUE));

export function getPendingEmailJobCount(queueName: string): number {
  return pendingJobIdsByQueue.get(queueName)?.size ?? 0;
}

/** Frees the jobId, as a finished job would. */
export function completeEmailQueueJob(queueName: string, jobId: string): void {
  pendingJobIdsByQueue.get(queueName)?.delete(jobId);
}

export function resetEmailQueueMock(): void {
  emailSyncAddMock.mockClear();
  emailClassifyAddMock.mockClear();
  emailDraftAddMock.mockClear();
  pendingJobIdsByQueue.clear();
}

function fakeEmailQueue(name: string, addMock: typeof emailSyncAddMock) {
  return { name, add: addMock };
}

export const emailQueueModuleMock = {
  ...queueModuleMock,
  queue: {
    ...queueModuleMock.queue,
    emailSync: () => fakeEmailQueue(EMAIL_SYNC_QUEUE, emailSyncAddMock),
    emailClassify: () => fakeEmailQueue(EMAIL_CLASSIFY_QUEUE, emailClassifyAddMock),
    emailDraft: () => fakeEmailQueue(EMAIL_DRAFT_QUEUE, emailDraftAddMock),
  },
};

mock.module('@repo/queue', () => emailQueueModuleMock);
