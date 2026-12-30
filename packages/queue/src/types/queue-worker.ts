import type { Worker } from 'bullmq';

/** Job data stays unknown until the processor parses it. */
export type QueueWorker = Worker<unknown, unknown>;
