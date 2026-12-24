import type { EmailParticipant } from '~/features/email/types';

/** Display names by lower-cased address. */
export type ParticipantNames = ReadonlyMap<string, string>;

export function collectParticipantNames(
  participants: EmailParticipant[],
): ParticipantNames {
  const names = new Map<string, string>();
  for (const { email, name } of participants) {
    if (name) names.set(email.toLowerCase(), name);
  }
  return names;
}

export function participantNameOf(
  names: ParticipantNames,
  address: string,
): string | null {
  return names.get(address.toLowerCase()) ?? null;
}

export function toNamedParticipants(
  addresses: string[],
  names: ParticipantNames,
): EmailParticipant[] {
  return addresses.map((email) => ({
    email,
    name: participantNameOf(names, email),
  }));
}
