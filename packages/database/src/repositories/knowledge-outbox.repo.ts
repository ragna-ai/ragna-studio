import { asc, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../db';
import type { KnowledgeOutboxEntry, KnowledgeOutboxKind } from '../schema';
import { knowledgeOutbox } from '../schema';

export type { KnowledgeOutboxEntry } from '../schema';

export type KnowledgeOutboxTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface NewKnowledgeOutboxEntry {
  kind: KnowledgeOutboxKind;
  fileId: string;
  knowledgeBaseId: string;
}

/** Writes outbox entries inside the transaction that changes the files they name. */
export async function insertKnowledgeOutboxEntries(
  tx: KnowledgeOutboxTransaction,
  entries: NewKnowledgeOutboxEntry[],
): Promise<void> {
  if (entries.length === 0) return;
  await tx.insert(knowledgeOutbox).values(entries);
}

/** Oldest entries first, so a long backlog drains in the order it was written. */
export async function listUnprocessedKnowledgeOutboxEntries({
  limit,
}: {
  limit: number;
}): Promise<KnowledgeOutboxEntry[]> {
  return db
    .select()
    .from(knowledgeOutbox)
    .where(isNull(knowledgeOutbox.processedAt))
    .orderBy(asc(knowledgeOutbox.createdAt))
    .limit(limit);
}

export async function incrementKnowledgeOutboxAttempts({ ids }: { ids: string[] }): Promise<void> {
  if (ids.length === 0) return;
  await db
    .update(knowledgeOutbox)
    .set({ attempts: sql`${knowledgeOutbox.attempts} + 1` })
    .where(inArray(knowledgeOutbox.id, ids));
}

export async function markKnowledgeOutboxEntriesProcessed({
  ids,
}: {
  ids: string[];
}): Promise<void> {
  if (ids.length === 0) return;
  await db
    .update(knowledgeOutbox)
    .set({ processedAt: new Date() })
    .where(inArray(knowledgeOutbox.id, ids));
}
