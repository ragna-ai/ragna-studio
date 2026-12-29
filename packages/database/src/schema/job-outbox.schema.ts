import { sql } from 'drizzle-orm';
import { index, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { primaryIdColumn, timestamps } from './common.schema';

// JOB OUTBOX

/**
 * BullMQ jobs written in the same transaction as the change that needs them. A relay sends them
 * to Redis afterwards. No foreign keys: a job may outlive the rows it names.
 */
export const jobOutbox = pgTable(
  'job_outbox',
  {
    id: primaryIdColumn,
    queue: text('queue').notNull(),
    jobName: text('job_name').notNull(),
    data: jsonb('data').notNull().$type<unknown>(),
    opts: jsonb('opts').notNull().$type<Record<string, unknown>>().default({}),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    availableAt: timestamp('available_at', { precision: 3 }).defaultNow().notNull(),
    sentAt: timestamp('sent_at', { precision: 3 }),
    createdAt: timestamps.createdAt,
  },
  (table) => [
    index('jobOutbox_unsent_idx')
      .on(table.id)
      .where(sql`${table.sentAt} is null`),
  ],
);

export type JobOutboxRow = typeof jobOutbox.$inferSelect;
export type NewJobOutboxRow = typeof jobOutbox.$inferInsert;
