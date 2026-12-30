import type { EmailParticipant } from '@repo/database';
import type { MailAddress, MailMessageMetadata } from '@repo/mail/provider';

export interface ThreadSummary {
  subject: string | null;
  snippet: string | null;
  lastMessageAt: Date;
  participants: EmailParticipant[];
}

function toEmailParticipant(address: MailAddress): EmailParticipant {
  return { name: address.name ?? null, email: address.address };
}

// Only satisfies the type's null case.
const UNKNOWN_SENDER: EmailParticipant = { name: null, email: 'unknown' };

export function fromParticipant(address: MailAddress | null): EmailParticipant {
  return address ? toEmailParticipant(address) : UNKNOWN_SENDER;
}

export function toParticipants(addresses: MailAddress[]): EmailParticipant[] {
  return addresses.map(toEmailParticipant);
}

/** For formatThreadForPrompt. */
export function toMailAddress(participant: EmailParticipant): MailAddress {
  return { name: participant.name ?? undefined, address: participant.email };
}

// Keeps the first-seen display name.
function collectParticipants(messages: MailMessageMetadata[]): EmailParticipant[] {
  const byEmail = new Map<string, EmailParticipant>();

  for (const message of messages) {
    const addresses = [message.from, ...message.to, ...message.cc].filter(
      (address): address is MailAddress => address !== null,
    );

    for (const address of addresses) {
      const key = address.address.toLowerCase();
      if (!byEmail.has(key)) {
        byEmail.set(key, toEmailParticipant(address));
      }
    }
  }

  return [...byEmail.values()];
}

/** Subject and snippet come from the latest message, participants from all. */
export function summarizeThread(messages: MailMessageMetadata[]): ThreadSummary {
  const latest = messages.reduce((newest, message) =>
    message.date > newest.date ? message : newest,
  );

  return {
    subject: latest.subject,
    snippet: latest.snippet,
    lastMessageAt: latest.date,
    participants: collectParticipants(messages),
  };
}
