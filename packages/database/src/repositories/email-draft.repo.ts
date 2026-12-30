import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db';
import type { EmailDraft, EmailDraftStatus, NewEmailDraft } from '../schema';
import { emailDraft } from '../schema';

export type {
  EmailDraft,
  EmailDraftAttachment,
  EmailDraftKind,
  EmailDraftOrigin,
  EmailDraftStatus,
  NewEmailDraft,
} from '../schema';

// Excludes discarded and sent drafts.
const NON_TERMINAL_STATUSES: EmailDraftStatus[] = ['generating', 'ready'];

export async function createEmailDraft(values: NewEmailDraft): Promise<EmailDraft> {
  const [created] = await db.insert(emailDraft).values(values).returning();

  if (!created) {
    throw new Error('Failed to create email draft');
  }

  return created;
}

export async function getEmailDraftById({
  id,
  accountId,
}: {
  id: string;
  accountId: string;
}): Promise<EmailDraft | null> {
  const found = await db.query.emailDraft.findFirst({ where: { id, accountId } });

  return found ?? null;
}

export async function getEmailDraftByProviderDraftId({
  providerDraftId,
  accountId,
}: {
  providerDraftId: string;
  accountId: string;
}): Promise<EmailDraft | null> {
  const found = await db.query.emailDraft.findFirst({ where: { providerDraftId, accountId } });

  return found ?? null;
}

type UpdateEmailDraftFields = Partial<
  Pick<
    NewEmailDraft,
    | 'content'
    | 'text'
    | 'quotedHtml'
    | 'quotedText'
    | 'status'
    | 'to'
    | 'cc'
    | 'bcc'
    | 'subject'
    | 'providerDraftId'
    | 'attachments'
    | 'removedAttachments'
    | 'attachmentsSyncedAt'
  >
>;

export async function updateEmailDraft({
  id,
  accountId,
  ...fields
}: { id: string; accountId: string } & UpdateEmailDraftFields): Promise<EmailDraft | null> {
  const [updated] = await db
    .update(emailDraft)
    .set(fields)
    .where(and(eq(emailDraft.id, id), eq(emailDraft.accountId, accountId)))
    .returning();

  return updated ?? null;
}

/** `kind: 'new'` drafts have no threadId, so they never match. */
export async function listEmailDraftsByThreadId({
  threadId,
  accountId,
}: {
  threadId: string;
  accountId: string;
}): Promise<EmailDraft[]> {
  return db.query.emailDraft.findMany({
    where: { threadId, accountId },
    orderBy: (t, { desc }) => desc(t.createdAt),
  });
}

export async function listEmailDraftsByAccountId({
  accountId,
  statuses = NON_TERMINAL_STATUSES,
}: {
  accountId: string;
  statuses?: EmailDraftStatus[];
}): Promise<EmailDraft[]> {
  return db.query.emailDraft.findMany({
    where: { accountId, status: { in: statuses } },
    orderBy: (t, { desc }) => desc(t.createdAt),
  });
}

/** Defaults to 'generating' only. */
export async function listPendingEmailDraftsByAccountId({
  accountId,
  statuses = ['generating'],
}: {
  accountId: string;
  statuses?: EmailDraftStatus[];
}): Promise<EmailDraft[]> {
  return db.query.emailDraft.findMany({
    where: { accountId, status: { in: statuses } },
    orderBy: (t, { asc }) => asc(t.createdAt),
  });
}

/** Never pushed to Gmail, so deleting locally is enough. */
export async function listEmptyStaleEmailDrafts({
  accountId,
  olderThan,
}: {
  accountId: string;
  olderThan: Date;
}): Promise<EmailDraft[]> {
  return db.query.emailDraft.findMany({
    where: {
      accountId,
      providerDraftId: { isNull: true },
      content: '',
      updatedAt: { lt: olderThan },
      // Bound as query parameters.
      RAW: (table) =>
        sql`${table.to} = '[]'::jsonb AND ${table.cc} = '[]'::jsonb AND ${table.bcc} = '[]'::jsonb`,
    },
  });
}

export async function deleteEmailDraft({
  id,
  accountId,
}: {
  id: string;
  accountId: string;
}): Promise<void> {
  await db
    .delete(emailDraft)
    .where(and(eq(emailDraft.id, id), eq(emailDraft.accountId, accountId)));
}
