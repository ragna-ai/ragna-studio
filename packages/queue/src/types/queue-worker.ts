import type { Worker } from 'bullmq';

/** A BullMQ worker whose job data is unknown until the processor parses it. */
export type QueueWorker = Worker<unknown, unknown>;
