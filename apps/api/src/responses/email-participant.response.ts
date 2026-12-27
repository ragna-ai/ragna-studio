import type { EmailParticipant } from '@repo/database';

export interface EmailParticipantDto {
  name: string | null;
  email: string;
}

export function toEmailParticipantDto(participant: EmailParticipant): EmailParticipantDto {
  return { name: participant.name, email: participant.email };
}
