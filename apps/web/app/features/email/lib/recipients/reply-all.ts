import type { EmailMessageDetail } from '~/features/email/types';

/** Whether Reply all reaches anyone a plain reply to the message would not. */
export function canReplyAll(
  message: Pick<EmailMessageDetail, 'from' | 'to' | 'cc'>,
  ownEmail: string,
): boolean {
  const own = ownEmail.toLowerCase();
  const sender = message.from.email.toLowerCase();
  const others = new Set(
    [...message.to, ...message.cc]
      .map(({ email }) => email.toLowerCase())
      .filter((email) => email !== own && email !== sender),
  );
  // The user's own message needs two: one person alone is no "all".
  return others.size >= (sender === own ? 2 : 1);
}
