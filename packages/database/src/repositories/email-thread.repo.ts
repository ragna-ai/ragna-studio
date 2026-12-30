import { and, desc, eq, exists, gte, inArray, lte, notExists, sql } from 'drizzle-orm';
import { db } from '../db';
import type { EmailMessage, EmailMessageFolder, EmailThread } from '../schema';
import { emailMessage, emailThread } from '../schema';

export type { EmailParticipant, EmailThread, NewEmailThread } from '../schema';

export type EmailThreadWithMessages = EmailThread & { messages: EmailMessage[] };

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

// jsonb containment: true when labelId is one of the array elements.
function labelContainsCondition(labelId: string) {
  return sql`${emailMessage.labelIds} @> ${JSON.stringify([labelId])}::jsonb`;
}

/**
 * Thread-list query for the three-pane client.
 * category/label/starred/unread all live on email_messages, not the thread
 * row, so a filtered list means "threads with at least one matching
 * message" — expressed as EXISTS/NOT EXISTS subqueries rather than a join,
 * which would need a DISTINCT/GROUP BY to avoid one row per matching
 * message. Include and exclude are two independent subqueries (not one
 * per-message AND) so "has INBOX" and "has no TRASH/SPAM" don't have to be
 * true of the same message row.
 */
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

/** Plain lookup by the provider's own thread id. */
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

/**
 * Batch lookup by the provider's own thread ids, e.g. to hydrate a page of
 * search results back to our local thread rows in one query.
 */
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
