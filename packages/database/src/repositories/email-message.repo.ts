import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db';
import type {
  EmailMessage,
  EmailMessageBody,
  EmailMessageFolder,
  NewEmailMessage,
} from '../schema';
import { emailMessage } from '../schema';
import { chunkRows, dedupeKeepLast } from '../utils/batch-write';

export type { EmailMessage, EmailMessageFolder, NewEmailMessage } from '../schema';

export type EmailMessageWithBody = EmailMessage & { body: EmailMessageBody | null };

/** categoryId is left out of the conflict `set` so a re-sync never clears a classification. */
export async function upsertEmailMessageByProviderMessageId(
  values: NewEmailMessage,
): Promise<EmailMessage> {
  const [upserted] = await db
    .insert(emailMessage)
    .values(values)
    .onConflictDoUpdate({
      target: [emailMessage.accountId, emailMessage.providerMessageId],
      set: {
        threadId: values.threadId,
        from: values.from,
        to: values.to,
        cc: values.cc,
        subject: values.subject,
        snippet: values.snippet,
        sentAt: values.sentAt,
        isUnread: values.isUnread,
        isStarred: values.isStarred,
        folder: values.folder,
        labelIds: values.labelIds,
        updatedAt: sql`(CURRENT_TIMESTAMP)`,
      },
    })
    .returning();

  if (!upserted) {
    throw new Error('Failed to upsert email message');
  }

  return upserted;
}

/** Repeated keys keep the last one. Rows come back unordered. */
export async function upsertEmailMessagesByProviderMessageId(
  values: NewEmailMessage[],
): Promise<EmailMessage[]> {
  const rows = dedupeKeepLast(values, (row) => `${row.accountId}:${row.providerMessageId}`);
  const upserted: EmailMessage[] = [];

  for (const chunk of chunkRows(rows)) {
    const written = await db
      .insert(emailMessage)
      .values(chunk)
      .onConflictDoUpdate({
        target: [emailMessage.accountId, emailMessage.providerMessageId],
        set: {
          threadId: sql`excluded.thread_id`,
          from: sql`excluded."from"`,
          to: sql`excluded."to"`,
          cc: sql`excluded.cc`,
          subject: sql`excluded.subject`,
          snippet: sql`excluded.snippet`,
          sentAt: sql`excluded.sent_at`,
          isUnread: sql`excluded.is_unread`,
          isStarred: sql`excluded.is_starred`,
          folder: sql`excluded.folder`,
          labelIds: sql`excluded.label_ids`,
          updatedAt: sql`(CURRENT_TIMESTAMP)`,
        },
      })
      .returning();
    upserted.push(...written);
  }

  return upserted;
}

export async function getEmailMessageById({ id }: { id: string }): Promise<EmailMessage | null> {
  const found = await db.query.emailMessage.findFirst({ where: { id } });

  return found ?? null;
}

export async function getEmailMessageWithBodyById({
  id,
}: {
  id: string;
}): Promise<EmailMessageWithBody | null> {
  const found = await db.query.emailMessage.findFirst({
    where: { id },
    with: { body: true },
  });

  return found ?? null;
}

export async function listEmailMessagesByThreadId({
  threadId,
}: {
  threadId: string;
}): Promise<EmailMessageWithBody[]> {
  return db.query.emailMessage.findMany({
    where: { threadId },
    with: { body: true },
    orderBy: (t, { asc }) => asc(t.sentAt),
  });
}

/** Without bodies. */
export async function listEmailMessagesByThreadIds({
  threadIds,
}: {
  threadIds: string[];
}): Promise<EmailMessage[]> {
  if (threadIds.length === 0) {
    return [];
  }

  return db.query.emailMessage.findMany({
    where: { threadId: { in: threadIds } },
    orderBy: (t, { asc }) => asc(t.sentAt),
  });
}

export async function findEmailMessagesByProviderIds({
  accountId,
  providerMessageIds,
}: {
  accountId: string;
  providerMessageIds: string[];
}): Promise<EmailMessage[]> {
  if (providerMessageIds.length === 0) {
    return [];
  }

  return db.query.emailMessage.findMany({
    where: { accountId, providerMessageId: { in: providerMessageIds } },
  });
}

type UpdateEmailMessageFlagsFields = Partial<
  Pick<NewEmailMessage, 'isUnread' | 'isStarred' | 'folder' | 'labelIds'>
>;

/** Flag changes never need the full message payload. */
export async function updateEmailMessageFlags({
  id,
  ...fields
}: { id: string } & UpdateEmailMessageFlagsFields): Promise<EmailMessage | null> {
  const [updated] = await db
    .update(emailMessage)
    .set(fields)
    .where(eq(emailMessage.id, id))
    .returning();

  return updated ?? null;
}

export interface EmailMessageFlagsUpdate {
  id: string;
  isUnread: boolean;
  isStarred: boolean;
  folder: EmailMessageFolder;
  labelIds: string[];
}

export async function updateEmailMessagesFlags({
  updates,
}: {
  updates: EmailMessageFlagsUpdate[];
}): Promise<void> {
  // UPDATE ... FROM picks an arbitrary row for a repeated id, so keep the latest.
  const latestUpdates = dedupeKeepLast(updates, (update) => update.id);

  for (const chunk of chunkRows(latestUpdates)) {
    const rows = sql.join(
      chunk.map(
        (update) =>
          sql`(${update.id}, ${update.isUnread}::boolean, ${update.isStarred}::boolean, ${update.folder}, ${JSON.stringify(update.labelIds)}::jsonb)`,
      ),
      sql`, `,
    );

    await db.execute(sql`
      UPDATE ${emailMessage}
      SET is_unread = v.is_unread,
          is_starred = v.is_starred,
          folder = v.folder,
          label_ids = v.label_ids
      FROM (VALUES ${rows}) AS v(id, is_unread, is_starred, folder, label_ids)
      WHERE ${emailMessage.id} = v.id
    `);
  }
}

export async function setEmailMessageCategory({
  id,
  categoryId,
}: {
  id: string;
  categoryId: string | null;
}): Promise<EmailMessage | null> {
  const [updated] = await db
    .update(emailMessage)
    .set({ categoryId })
    .where(eq(emailMessage.id, id))
    .returning();

  return updated ?? null;
}

export async function setEmailMessageNeedsReply({
  id,
  needsReply,
}: {
  id: string;
  needsReply: boolean;
}): Promise<EmailMessage | null> {
  const [updated] = await db
    .update(emailMessage)
    .set({ needsReply })
    .where(eq(emailMessage.id, id))
    .returning();

  return updated ?? null;
}

/** One round trip for the classifier, which decides both. */
export async function updateEmailMessageClassification({
  id,
  categoryId,
  needsReply,
}: {
  id: string;
  categoryId: string | null;
  needsReply: boolean;
}): Promise<EmailMessage> {
  const [updated] = await db
    .update(emailMessage)
    .set({ categoryId, needsReply })
    .where(eq(emailMessage.id, id))
    .returning();

  if (!updated) {
    throw new Error('Failed to update email message classification');
  }

  return updated;
}

/** Bodies cascade. Returns the rows so callers can drop emptied threads. */
export async function deleteEmailMessagesByProviderMessageIds({
  accountId,
  providerMessageIds,
}: {
  accountId: string;
  providerMessageIds: string[];
}): Promise<EmailMessage[]> {
  if (providerMessageIds.length === 0) {
    return [];
  }

  return db
    .delete(emailMessage)
    .where(
      and(
        eq(emailMessage.accountId, accountId),
        inArray(emailMessage.providerMessageId, providerMessageIds),
      ),
    )
    .returning();
}
