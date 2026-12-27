import type { AgentMarkMedia } from '@repo/database';
import { toPublicMediaUrl } from '@repo/storage';

/** The mark fields every payload that names an agent carries. Null means "not set". */
export interface AgentMarkDto {
  icon: string | null;
  tone: string | null;
  imageUrl: string | null;
}

export interface AgentMarkSource extends AgentMarkMedia {
  icon: string | null;
  tone: string | null;
}

export function toAgentMarkDto({ icon, tone, imageMedia }: AgentMarkSource): AgentMarkDto {
  return {
    icon,
    tone,
    imageUrl: imageMedia ? toPublicMediaUrl(imageMedia.storageKey) : null,
  };
}
