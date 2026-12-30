import { and, asc, desc, eq, inArray, notExists, sql } from 'drizzle-orm';
import { db } from '../db';
import type { EmailMessage, EmailParticipant, EmailThread, NewEmailMessage } from '../schema';
import { emailMessage, emailThread } from '../schema';
import { chunkRows, dedupeKeepLast } from '../utils/batch-write';

type EmailTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

type SummarizedMessage = Pick<
  EmailMessage,
  'threadId' | 'from' | 'to' | 'cc' | 'subject' | 'snippet' | 'sentAt' | 'folder'
>;

interface EmailThreadSummaryUpdate {
  threadId: string;
  subject: string | null;
  snippet: string | null;
  lastMessageAt: Date;
  participants: EmailParticipant[];
}

export type NewEmailThreadMessage = Omit<NewEmailMessage, 'accountId' | 'threadId'>;

export interface SaveEmailThreadMessagesParams {
  accountId: string;
  providerThreadId: string;
  messages: NewEmailThreadMessage[];
}

export interface SavedEmailThreadMessages {
  thread: EmailThread;
  /** Only the messages of this call, in no guaranteed order: map them by `providerMessageId`. */
  messages: EmailMessage[];
}

/** Stored in place of an address when a message has no sender. */
const MISSING_SENDER_ADDRESSES = ['', 'unknown'];

/**
 * Stores messages of one thread and creates the thread when it's new. The
 * thread's subject, snippet, date and participants always come from all its
 * stored messages. An existing message keeps its category.
 */
export async function saveEmailThreadMessages({
  accountId,
  providerThreadId,
  messages,
}: SaveEmailThreadMessagesParams): Promise<SavedEmailThreadMessages> {
  if (messages.length === 0) {
    throw new Error('An email thread needs at least one message');
  }

  return db.transaction(async (tx) => {
    const threadId = await lockOrCreateThread(tx, { accountId, providerThreadId });
    const savedMessages = await upsertMessages(
      tx,
      messages.map((message) => ({ ...message, accountId, threadId })),
    );
    await refreshThreadSummaries(tx, [threadId]);

    const [thread] = await tx.select().from(emailThread).where(eq(emailThread.id, threadId));
    if (!thread) {
      throw new Error('Failed to save email thread');
    }

    return { thread, messages: savedMessages };
  });
}

/** Deletes messages, drops threads left without any and refreshes the other threads. */
export async function deleteEmailMessagesByProviderMessageIds({
  accountId,
  providerMessageIds,
}: {
  accountId: string;
  providerMessageIds: string[];
}): Promise<void> {
  if (providerMessageIds.length === 0) {
    return;
  }

  const isDeletedMessage = and(
    eq(emailMessage.accountId, accountId),
    inArray(emailMessage.providerMessageId, providerMessageIds),
  );

  await db.transaction(async (tx) => {
    // Threads first and in a fixed order, so parallel writers can't deadlock.
    const threads = await tx
      .select({ id: emailThread.id })
      .from(emailThread)
      .where(
        inArray(
          emailThread.id,
          tx.select({ id: emailMessage.threadId }).from(emailMessage).where(isDeletedMessage),
        ),
      )
      .orderBy(asc(emailThread.id))
      .for('update');
    const threadIds = threads.map((thread) => thread.id);

    await tx.delete(emailMessage).where(isDeletedMessage);
    await deleteThreadsWithoutMessages(tx, threadIds);
    await refreshThreadSummaries(tx, threadIds);
  });
}

/** The conflict update takes the row lock, so writers of one thread run one after the other. */
async function lockOrCreateThread(
  tx: EmailTransaction,
  { accountId, providerThreadId }: { accountId: string; providerThreadId: string },
): Promise<string> {
  const [thread] = await tx
    .insert(emailThread)
    .values({ accountId, providerThreadId })
    .onConflictDoUpdate({
      target: [emailThread.accountId, emailThread.providerThreadId],
      set: { updatedAt: sql`(CURRENT_TIMESTAMP)` },
    })
    .returning({ id: emailThread.id });

  if (!thread) {
    throw new Error('Failed to create email thread');
  }

  return thread.id;
}

/**
 * categoryId is left out of the conflict `set`: the classifier owns it, and
 * syncing a message again must not clear it.
 */
async function upsertMessages(
  tx: EmailTransaction,
  values: NewEmailMessage[],
): Promise<EmailMessage[]> {
  const rows = dedupeKeepLast(values, (row) => row.providerMessageId);
  const upserted: EmailMessage[] = [];

  for (const chunk of chunkRows(rows)) {
    const written = await tx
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

async function deleteThreadsWithoutMessages(
  tx: EmailTransaction,
  threadIds: string[],
): Promise<void> {
  await tx.delete(emailThread).where(
    and(
      inArray(emailThread.id, threadIds),
      notExists(
        tx
          .select({ one: sql`1` })
          .from(emailMessage)
          .where(eq(emailMessage.threadId, emailThread.id)),
      ),
    ),
  );
}

async function refreshThreadSummaries(tx: EmailTransaction, threadIds: string[]): Promise<void> {
  const messages = await tx
    .select({
      threadId: emailMessage.threadId,
      from: emailMessage.from,
      to: emailMessage.to,
      cc: emailMessage.cc,
      subject: emailMessage.subject,
      snippet: emailMessage.snippet,
      sentAt: emailMessage.sentAt,
      folder: emailMessage.folder,
    })
    .from(emailMessage)
    .where(inArray(emailMessage.threadId, threadIds))
    .orderBy(desc(emailMessage.sentAt), desc(emailMessage.id));

  for (const chunk of chunkRows(summarizeThreads(messages))) {
    const rows = sql.join(
      chunk.map(
        (summary) =>
          sql`(${summary.threadId}, ${summary.subject}::text, ${summary.snippet}::text, ${summary.lastMessageAt.toISOString()}::timestamp, ${JSON.stringify(summary.participants)}::jsonb)`,
      ),
      sql`, `,
    );

    await tx.execute(sql`
      UPDATE ${emailThread}
      SET subject = v.subject,
          snippet = v.snippet,
          last_message_at = v.last_message_at,
          participants = v.participants,
          updated_at = CURRENT_TIMESTAMP
      FROM (VALUES ${rows}) AS v(id, subject, snippet, last_message_at, participants)
      WHERE ${emailThread.id} = v.id
    `);
  }
}

/** Expects the messages newest first. */
function summarizeThreads(messages: SummarizedMessage[]): EmailThreadSummaryUpdate[] {
  const messagesByThreadId = new Map<string, SummarizedMessage[]>();
  for (const message of messages) {
    const threadMessages = messagesByThreadId.get(message.threadId) ?? [];
    threadMessages.push(message);
    messagesByThreadId.set(message.threadId, threadMessages);
  }

  return [...messagesByThreadId.values()].flatMap(summarizeThread);
}

/** Drafts count only in a thread that has nothing else. */
function summarizeThread(messages: SummarizedMessage[]): EmailThreadSummaryUpdate[] {
  const sentOrReceived = messages.filter((message) => message.folder !== 'draft');
  const counted = sentOrReceived.length > 0 ? sentOrReceived : messages;
  const newest = counted.at(0);
  if (!newest) {
    return [];
  }

  return [
    {
      threadId: newest.threadId,
      subject: newest.subject,
      snippet: newest.snippet,
      lastMessageAt: newest.sentAt,
      participants: collectParticipants(counted),
    },
  ];
}

/** Each address once, in the order of the messages: the list names the first one. */
function collectParticipants(messages: SummarizedMessage[]): EmailParticipant[] {
  const byAddress = new Map<string, EmailParticipant>();

  for (const message of messages) {
    for (const participant of [message.from, ...message.to, ...(message.cc ?? [])]) {
      const address = participant.email.toLowerCase();
      if (MISSING_SENDER_ADDRESSES.includes(address) || byAddress.has(address)) continue;
      byAddress.set(address, participant);
    }
  }

  return [...byAddress.values()];
}
