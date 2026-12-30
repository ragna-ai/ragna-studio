// The one lazy-persist path for bodies.

import type { EmailMessageWithBody } from '@repo/database';
import { upsertEmailMessageBody } from '@repo/database';
import type { MailBody, MailProvider } from '@repo/mail/provider';

export interface PersistedMessageBody {
  textBody: string | null;
  htmlBody: string | null;
}

export function toPersistedBody(body: MailBody): PersistedMessageBody {
  return { textBody: body.text, htmlBody: body.html };
}

/** Callers already join the body, so no extra query. */
export async function ensureMessageBody({
  provider,
  message,
}: {
  provider: MailProvider;
  message: EmailMessageWithBody;
}): Promise<PersistedMessageBody> {
  if (message.body) {
    return { textBody: message.body.textBody, htmlBody: message.body.htmlBody };
  }

  const full = await provider.fetchMessage(message.providerMessageId, 'full');
  return persistMessageBody({ messageId: message.id, body: full.body });
}

export async function persistMessageBody({
  messageId,
  body,
}: {
  messageId: string;
  body: MailBody;
}): Promise<PersistedMessageBody> {
  const persisted = toPersistedBody(body);
  await upsertEmailMessageBody({
    messageId,
    textBody: persisted.textBody,
    htmlBody: persisted.htmlBody,
  });
  return persisted;
}
