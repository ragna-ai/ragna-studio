// apps/worker/src/mail/email-classify.service.ts
//
// Classifies one newly-synced message into the account's category set and
// decides whether it should auto-draft.
// Best-effort by design: an LLM failure leaves the message uncategorized
// rather than failing the job, so a flaky classify call never blocks the
// sync pipeline behind it.

import { generateText, Output, z } from '@repo/ai';
import { getLanguageModel } from '@repo/ai-core';
import { config } from '@repo/config';
import type { EmailCategory, EmailMessageWithBody } from '@repo/database';
import {
  existsEmailAutoDraftSenderByEmail,
  getEmailAccountById,
  getEmailMessageWithBodyById,
  listEmailCategoriesByAccountId,
  updateEmailAccountSyncState,
  updateEmailMessageClassification,
} from '@repo/database';
import { logger } from '@repo/logger';
import { emailBodyToText } from '@repo/mail/content';
import { isMailAuthError } from '@repo/mail/provider';
import type { MailProvider } from '@repo/mail/provider';
import type { EmailClassifyJobData } from '@repo/queue';
import { EMAIL_DRAFT_JOB, emailDraftJobSchema, queue } from '@repo/queue';
import { getMailProviderForAccount } from './mail-provider';
import { ensureMessageBody } from './message-body';
import type { PersistedMessageBody } from './message-body';

const NO_MATCH = 'NONE';
const MAX_CLASSIFY_CHARS = 2000;

const CLASSIFY_SYSTEM_PROMPT = `You classify an email into exactly one category from a fixed list, for an inbox auto-categorization feature. Pick the single best-matching category by name. If none of the categories clearly fit, pick "${NO_MATCH}".`;

export async function classifyEmailMessage({
  accountId,
  messageId,
}: EmailClassifyJobData): Promise<void> {
  const message = await getEmailMessageWithBodyById({ id: messageId });
  if (!message) {
    logger.warn(`Email message ${messageId} not found, skipping classification`);
    return;
  }

  const account = await getEmailAccountById({ id: accountId });
  if (!account) {
    logger.warn(
      `Email account ${accountId} not found, skipping classification for message ${messageId}`,
    );
    return;
  }

  const provider = getMailProviderForAccount(account);
  const body = await ensureMessageBodyBestEffort({ provider, message, accountId });
  if (body === null) {
    // Mail auth failed: the account is now flagged reauth_required, and
    // there is no body to classify from. Same best-effort spirit as
    // classifyBestEffort's own catch.
    return;
  }
  const categories = await listEmailCategoriesByAccountId({ accountId });

  const text = emailBodyToText(body, { maxLength: MAX_CLASSIFY_CHARS });
  const category = await classifyBestEffort({ message, text, categories });
  const shouldAutoDraft = await resolvesToAutoDraft({ accountId, message, category });

  await updateEmailMessageClassification({
    id: message.id,
    categoryId: category?.id ?? null,
    needsReply: shouldAutoDraft,
  });

  if (!shouldAutoDraft) {
    return;
  }

  await queue.emailDraft().add(
    EMAIL_DRAFT_JOB,
    emailDraftJobSchema.parse({
      accountId,
      threadId: message.threadId,
      replyToMessageId: message.id,
    }),
  );
}

// null return means "nothing to classify from" - either a genuine mail auth
// failure (account flagged reauth_required, caller returns early) or,
// implicitly, never for any other error: anything else still throws and
// fails the job like before, since only a dead credential is safe to treat
// as "not this message's problem."
async function ensureMessageBodyBestEffort({
  provider,
  message,
  accountId,
}: {
  provider: MailProvider;
  message: EmailMessageWithBody;
  accountId: string;
}): Promise<PersistedMessageBody | null> {
  try {
    return await ensureMessageBody({ provider, message });
  } catch (error) {
    if (!isMailAuthError(error)) {
      throw error;
    }
    logger.warn(
      `Mail auth failed while classifying message ${message.id} for account ${accountId}, marking reauth_required`,
      error,
    );
    await updateEmailAccountSyncState({ id: accountId, syncState: 'reauth_required' });
    return null;
  }
}

async function resolvesToAutoDraft({
  accountId,
  message,
  category,
}: {
  accountId: string;
  message: EmailMessageWithBody;
  category: EmailCategory | undefined;
}): Promise<boolean> {
  if (category?.autoDraft) {
    return true;
  }

  return existsEmailAutoDraftSenderByEmail({ accountId, senderEmail: message.from.email });
}

async function classifyBestEffort({
  message,
  text,
  categories,
}: {
  message: EmailMessageWithBody;
  text: string | null;
  categories: EmailCategory[];
}): Promise<EmailCategory | undefined> {
  if (categories.length === 0) {
    return undefined;
  }

  try {
    const categoryId = await classifyWithModel({ message, text, categories });
    return categoryId ? categories.find((category) => category.id === categoryId) : undefined;
  } catch (error) {
    logger.error(
      `Email classification failed for message ${message.id}, leaving uncategorized`,
      error,
    );
    return undefined;
  }
}

async function classifyWithModel({
  message,
  text,
  categories,
}: {
  message: EmailMessageWithBody;
  text: string | null;
  categories: EmailCategory[];
}): Promise<string | null> {
  // A single already-truncated message (emailBodyToText applied
  // MAX_CLASSIFY_CHARS above) doesn't need formatThreadForPrompt's
  // multi-message budget/drop logic, which was throwing
  // MessageExceedsPromptBudgetError once its own header pushed the block
  // past MAX_CLASSIFY_CHARS again.
  const from = message.from.name
    ? `${message.from.name} <${message.from.email}>`
    : message.from.email;
  const subjectLine = message.subject ? `Subject: ${message.subject}\n` : '';
  const body = text ?? message.snippet ?? '';
  const excerpt = `From: ${from}\nDate: ${message.sentAt.toISOString()}\n${subjectLine}\n${body}`;

  const categoryList = categories
    .map((category) => `${category.name}: ${category.description}`)
    .join('\n');

  const categoryNames = [NO_MATCH, ...categories.map((category) => category.name)];

  const prompt = `<categories>\n${categoryList}\n</categories>\n\n<email>\n${excerpt}\n</email>`;

  logger.debug(`Classifying email message ${message.id} with prompt ${JSON.stringify(prompt)}`);

  const { output } = await generateText({
    model: getLanguageModel({
      provider: config.emailClassifyModelProvider,
      model: config.emailClassifyModel,
    }),
    instructions: CLASSIFY_SYSTEM_PROMPT,
    output: Output.object({
      schema: z.object({ category: z.enum(categoryNames) }),
    }),
    prompt,
  });

  logger.debug(
    `Email classification model response for message ${message.id}: "${output.category}"`,
  );
  if (output.category === NO_MATCH) {
    return null;
  }

  return categories.find((category) => category.name === output.category)?.id ?? null;
}
