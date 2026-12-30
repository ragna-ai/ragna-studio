// Without this, tests would add jobs to the Redis the dev worker polls.
import * as queuePackage from '@repo/queue';
import { mock } from 'bun:test';

type FakeJob = { id: string; name: string };

interface FakeJobScheduler {
  key: string;
}

function defaultQueueAddImpl(jobName: string): Promise<FakeJob> {
  return Promise.resolve({ id: `test-job-${crypto.randomUUID()}`, name: jobName });
}

export const queueAddMock =
  mock<(jobName: string, data: unknown, opts?: queuePackage.JobsOptions) => Promise<FakeJob>>(
    defaultQueueAddImpl,
  );

/** Seeding a user also enqueues a welcome email. */
export function enqueuedJobs(jobName: string) {
  return queueAddMock.mock.calls.filter(([name]) => name === jobName);
}

export interface FakeBulkJob {
  name: string;
  data: unknown;
  opts?: unknown;
}

function defaultQueueAddBulkImpl(jobs: FakeBulkJob[]) {
  return Promise.all(jobs.map((job) => defaultQueueAddImpl(job.name)));
}

export const queueAddBulkMock = mock(defaultQueueAddBulkImpl);

/** BullMQ's answer for an unknown job id. */
const UNKNOWN_JOB_STATE = 'unknown';

export const queueGetJobStateMock = mock((_jobId: string) => Promise.resolve(UNKNOWN_JOB_STATE));

function fakeQueue(name: string) {
  return {
    name,
    add: queueAddMock,
    addBulk: queueAddBulkMock,
    getJobState: queueGetJobStateMock,
  };
}

export const upsertQueueJobSchedulerMock = mock(() => Promise.resolve({}));
export const removeQueueJobSchedulerMock = mock(() => Promise.resolve(true));
export const getQueueJobSchedulersMock = mock(() => Promise.resolve<FakeJobScheduler[]>([]));

type CreateWorkerParams = Parameters<typeof queuePackage.createWorker>[0];
type AddCronJobParams = Parameters<typeof queuePackage.addCronJob>[0];

export interface RecordedWorker {
  name: CreateWorkerParams['name'];
  opts: CreateWorkerParams['opts'];
  processor: CreateWorkerParams['processor'];
}

export const recordedWorkers: RecordedWorker[] = [];
export const recordedCronJobs: AddCronJobParams[] = [];

export const createWorkerMock = mock((params: CreateWorkerParams) => {
  recordedWorkers.push({ name: params.name, opts: params.opts, processor: params.processor });
  return { name: params.name, on: () => undefined } as unknown as ReturnType<
    typeof queuePackage.createWorker
  >;
});

export const addCronJobMock = mock((params: AddCronJobParams) => {
  recordedCronJobs.push(params);
});

export function resetQueueMock(): void {
  recordedWorkers.length = 0;
  recordedCronJobs.length = 0;
  createWorkerMock.mockClear();
  addCronJobMock.mockClear();
  queueAddMock.mockReset();
  queueAddMock.mockImplementation(defaultQueueAddImpl);
  queueAddBulkMock.mockReset();
  queueAddBulkMock.mockImplementation(defaultQueueAddBulkImpl);
  queueGetJobStateMock.mockReset();
  queueGetJobStateMock.mockImplementation(() => Promise.resolve(UNKNOWN_JOB_STATE));
  upsertQueueJobSchedulerMock.mockClear();
  removeQueueJobSchedulerMock.mockClear();
  getQueueJobSchedulersMock.mockClear();
}

// Named explicitly, else TS can't name the bullmq types (TS2883).
type QueueMockOverrides = {
  queue: {
    email: () => ReturnType<typeof fakeQueue>;
    onboarding: () => ReturnType<typeof fakeQueue>;
    notification: () => ReturnType<typeof fakeQueue>;
    workflow: () => ReturnType<typeof fakeQueue>;
    workflowSchedules: () => ReturnType<typeof fakeQueue>;
    knowledgeIngestion: () => ReturnType<typeof fakeQueue>;
    knowledgeIndexSwitch: () => ReturnType<typeof fakeQueue>;
    agentImage: () => ReturnType<typeof fakeQueue>;
    genVideo: () => ReturnType<typeof fakeQueue>;
    genImages: () => ReturnType<typeof fakeQueue>;
    emailSync: () => ReturnType<typeof fakeQueue>;
    emailClassify: () => ReturnType<typeof fakeQueue>;
    emailDraft: () => ReturnType<typeof fakeQueue>;
    purge: () => ReturnType<typeof fakeQueue>;
    mediaTextExtraction: () => ReturnType<typeof fakeQueue>;
    taskRun: () => ReturnType<typeof fakeQueue>;
    visibleWatermark: () => ReturnType<typeof fakeQueue>;
  };
  upsertQueueJobScheduler: typeof upsertQueueJobSchedulerMock;
  removeQueueJobScheduler: typeof removeQueueJobSchedulerMock;
  getQueueJobSchedulers: typeof getQueueJobSchedulersMock;
  createWorker: typeof createWorkerMock;
  addCronJob: typeof addCronJobMock;
  relayOutbox: typeof queuePackage.relayOutbox;
};

/** Exported so the app can re-register it: the injected copy of this package resolves `@repo/queue` to another path. */
export const queueModuleMock: Omit<typeof queuePackage, keyof QueueMockOverrides> &
  QueueMockOverrides = {
  ...queuePackage,
  queue: {
    email: () => fakeQueue(queuePackage.EMAILS_QUEUE),
    onboarding: () => fakeQueue(queuePackage.ONBOARDINGS_QUEUE),
    notification: () => fakeQueue(queuePackage.NOTIFICATIONS_QUEUE),
    workflow: () => fakeQueue(queuePackage.WORKFLOWS_QUEUE),
    workflowSchedules: () => fakeQueue(queuePackage.WORKFLOW_SCHEDULES_QUEUE),
    knowledgeIngestion: () => fakeQueue(queuePackage.KNOWLEDGE_INGESTION_QUEUE),
    knowledgeIndexSwitch: () => fakeQueue(queuePackage.KNOWLEDGE_INDEX_SWITCH_QUEUE),
    agentImage: () => fakeQueue(queuePackage.AGENT_IMAGE_QUEUE),
    genVideo: () => fakeQueue(queuePackage.GEN_VIDEOS_QUEUE),
    genImages: () => fakeQueue(queuePackage.GEN_IMAGES_QUEUE),
    emailSync: () => fakeQueue(queuePackage.EMAIL_SYNC_QUEUE),
    emailClassify: () => fakeQueue(queuePackage.EMAIL_CLASSIFY_QUEUE),
    emailDraft: () => fakeQueue(queuePackage.EMAIL_DRAFT_QUEUE),
    purge: () => fakeQueue(queuePackage.PURGE_QUEUE),
    mediaTextExtraction: () => fakeQueue(queuePackage.MEDIA_TEXT_EXTRACTION_QUEUE),
    visibleWatermark: () => fakeQueue(queuePackage.VISIBLE_WATERMARK_QUEUE),
    taskRun: () => fakeQueue(queuePackage.TASK_RUNS_QUEUE),
  },
  upsertQueueJobScheduler: upsertQueueJobSchedulerMock,
  removeQueueJobScheduler: removeQueueJobSchedulerMock,
  getQueueJobSchedulers: getQueueJobSchedulersMock,
  createWorker: createWorkerMock,
  addCronJob: addCronJobMock,
  relayOutbox: queuePackage.createOutboxRelay({ getQueue: (name) => fakeQueue(name) }).relayOutbox,
};

mock.module('@repo/queue', () => queueModuleMock);
