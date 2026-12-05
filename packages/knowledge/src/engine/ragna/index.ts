export { CHUNKER_VERSION, chunkMarkdown, type TextChunk } from './chunker';
export type { Embedder } from './embedder';
export {
  createProfileEmbedder,
  embeddingProfileIdSchema,
  getConfiguredEmbeddingProfile,
  type EmbeddingProfile,
  type EmbeddingProfileId,
} from './embedding-profiles';
export {
  getConfiguredIndexVersionId,
  isKnowledgeIndexSwitchNeeded,
  runKnowledgeIndexSwitch,
  type KnowledgeIndexSwitchOptions,
  type KnowledgeIndexSwitchResult,
} from './index-switch';
export { buildIndexVersionId, ensureIndexVersion } from './index-version';
export {
  createRagnaKnowledgeEngine,
  type RagnaKnowledgeEngineOptions,
} from './ragna-knowledge-engine';
