import { config, KNOWLEDGE_ENGINE_IDS } from '@repo/config';
import * as z from 'zod';
import type { KnowledgeEngine } from './knowledge-engine.types';
import { createRagnaKnowledgeEngine } from './ragna';

export const knowledgeEngineIdSchema = z.enum(KNOWLEDGE_ENGINE_IDS);
export type KnowledgeEngineId = z.infer<typeof knowledgeEngineIdSchema>;

const ENGINE_FACTORIES: Record<KnowledgeEngineId, () => KnowledgeEngine> = {
  ragna: () => createRagnaKnowledgeEngine(),
};

/** One engine per installation today. A per-organization choice changes only this function. */
export function getKnowledgeEngine(_organizationId: string): KnowledgeEngine {
  return ENGINE_FACTORIES[knowledgeEngineIdSchema.parse(config.knowledgeEngine)]();
}
