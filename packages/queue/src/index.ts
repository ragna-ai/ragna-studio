// packages/queue/src/index.ts

export { UnrecoverableError } from 'bullmq';
export type { JobsOptions, Worker } from 'bullmq';
export * from './types/processor-job';
export * from './types/queue-worker';
export * from './constants';
export * from './dtos';
export * from './outbox';
export * from './queues';
export * from './services/bullmq.service';
export * from './services/notification.service';
