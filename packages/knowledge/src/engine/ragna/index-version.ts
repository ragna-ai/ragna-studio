import { ensureKnowledgeIndexVersion } from '@repo/database';
import { CHUNKER_VERSION } from './chunker';
import type { EmbeddingProfile } from './embedding-profiles';

export function buildIndexVersionId(profile: EmbeddingProfile): string {
  return `${profile.id}:${profile.model}:${profile.dimensions}:c${CHUNKER_VERSION}`;
}

/** Creates the version row when it is missing: active on a fresh install, target during a switch. */
export async function ensureIndexVersion(profile: EmbeddingProfile): Promise<string> {
  const version = await ensureKnowledgeIndexVersion(buildIndexVersionId(profile));
  return version.id;
}
