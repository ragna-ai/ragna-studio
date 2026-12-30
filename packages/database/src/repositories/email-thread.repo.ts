import { and, desc, eq, exists, gte, inArray, lte, notExists, sql } from 'drizzle-orm';
import { db } from '../db';
import type { EmailMessage, EmailMessageFolder, EmailThread, NewEmailThread } from '../schema';
import { emailMessage, emailThread } from '../schema';

export type { EmailParticipant, EmailThread, NewEmailThread } from '../schema';

export type EmailThreadWithMessages = EmailThread & { messages: EmailMessage[] };

export async function upsertEmailThreadByProviderThreadId(
  values: NewEmailThread,
): Promise<EmailThread> {
  const [thread] = await db
    .insert(emailThread)
    .values(values)
    .onConflictDoUpdate({
      target: [emailThread.accountId, emailThread.providerThreadId],
      set: {
        subject: values.subject,
        snippet: values.snippet,
        lastMessageAt: values.lastMessageAt,
        participants: values.participants,
        updatedAt: sql`(CURRENT_TIMESTAMP)`,
      },
    })
    .returning();

  if (!thread) {
    throw new Error('Failed to upsert email thread');
  }

  return thread;
}

export interface ListEmailThreadsFilters {
  accountId: string;
  categoryId?: string;
  labelId?: string;
  folder?: EmailMessageFolder;
  excludeFolders?: EmailMessageFolder[];
  isStarred?: boolean;
  isUnread?: boolean;
  dateFrom?: Date;
  dateTo?: Date;
  limit: number;
  offset: number;
}

// jsonb containment: labelId is one of the array elements.
function labelContainsCondition(labelId: string) {
  return sql`${emailMessage.labelIds} @> ${JSON.stringify([labelId])}::jsonb`;
}

/** EXISTS instead of a join avoids one row per message. Include and exclude are separate so they may match different messages. */
export async function listEmailThreads({
  accountId,
  categoryId,
  labelId,
  folder,
  excludeFolders,
  isStarred,
  isUnread,
  dateFrom,
  dateTo,
  limit,
  offset,
}: ListEmailThreadsFilters): Promise<EmailThread[]> {
  const hasIncludeFilter =
    categoryId !== undefined ||
    labelId !== undefined ||
    folder !== undefined ||
    isStarred !== undefined ||
    isUnread !== undefined;

  const conditions = [eq(emailThread.accountId, accountId)];

  if (hasIncludeFilter) {
    const messageConditions = [eq(emailMessage.threadId, emailThread.id)];

    if (categoryId !== undefined) {
      messageConditions.push(eq(emailMessage.categoryId, categoryId));
    }
    if (isStarred !== undefined) {
      messageConditions.push(eq(emailMessage.isStarred, isStarred));
    }
    if (isUnread !== undefined) {
      messageConditions.push(eq(emailMessage.isUnread, isUnread));
    }
    if (labelId !== undefined) {
      messageConditions.push(labelContainsCondition(labelId));
    }
    if (folder !== undefined) {
      messageConditions.push(eq(emailMessage.folder, folder));
    }

    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(emailMessage)
          .where(and(...messageConditions)),
      ),
    );
  }

  if (dateFrom) {
    conditions.push(gte(emailThread.lastMessageAt, dateFrom));
  }
  if (dateTo) {
    conditions.push(lte(emailThread.lastMessageAt, dateTo));
  }

  if (excludeFolders && excludeFolders.length > 0) {
    conditions.push(
      notExists(
        db
          .select({ one: sql`1` })
          .from(emailMessage)
          .where(
            and(
              eq(emailMessage.threadId, emailThread.id),
              inArray(emailMessage.folder, excludeFolders),
            ),
          ),
      ),
    );
  }

  return db
    .select()
    .from(emailThread)
    .where(and(...conditions))
    .orderBy(desc(emailThread.lastMessageAt))
    .limit(limit)
    .offset(offset);
}

export async function getEmailThreadById({
  id,
  accountId,
}: {
  id: string;
  accountId: string;
}): Promise<EmailThreadWithMessages | null> {
  const found = await db.query.emailThread.findFirst({
    where: { id, accountId },
    with: { messages: { orderBy: (t, { asc }) => asc(t.sentAt) } },
  });

  return found ?? null;
}

export async function getEmailThreadByProviderThreadId({
  accountId,
  providerThreadId,
}: {
  accountId: string;
  providerThreadId: string;
}): Promise<EmailThread | null> {
  const found = await db.query.emailThread.findFirst({
    where: { accountId, providerThreadId },
  });

  return found ?? null;
}

export async function getEmailThreadsByProviderThreadIds({
  accountId,
  providerThreadIds,
}: {
  accountId: string;
  providerThreadIds: string[];
}): Promise<EmailThread[]> {
  if (providerThreadIds.length === 0) {
    return [];
  }

  return db.query.emailThread.findMany({
    where: { accountId, providerThreadId: { in: providerThreadIds } },
  });
}

export async function deleteEmailThreadsIfEmpty({ ids }: { ids: string[] }): Promise<void> {
  if (ids.length === 0) {
    return;
  }

  await db.delete(emailThread).where(
    and(
      inArray(emailThread.id, ids),
      notExists(
        db
          .select({ one: sql`1` })
          .from(emailMessage)
          .where(eq(emailMessage.threadId, emailThread.id)),
      ),
    ),
  );
}
