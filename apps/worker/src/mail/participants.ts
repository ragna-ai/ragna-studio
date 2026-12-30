// apps/worker/src/mail/participants.ts

import type { EmailParticipant } from '@repo/database';
import type { MailAddress } from '@repo/mail/provider';

function toEmailParticipant(address: MailAddress): EmailParticipant {
  return { name: address.name ?? null, email: address.address };
}

// Providers always set a From header in practice; this only satisfies the
// provider type's null case at the type level.
const UNKNOWN_SENDER: EmailParticipant = { name: null, email: 'unknown' };

export function fromParticipant(address: MailAddress | null): EmailParticipant {
  return address ? toEmailParticipant(address) : UNKNOWN_SENDER;
}

export function toParticipants(addresses: MailAddress[]): EmailParticipant[] {
  return addresses.map(toEmailParticipant);
}

/**
 * The reverse mapping: @repo/mail/content's formatThreadForPrompt takes
 * `from` as a MailAddress (the provider's own address shape), not our
 * stored EmailParticipant, so classify/draft need this to build prompt
 * input from a DB row.
 */
export function toMailAddress(participant: EmailParticipant): MailAddress {
  return { name: participant.name ?? undefined, address: participant.email };
}
