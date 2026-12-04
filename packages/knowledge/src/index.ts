export type {
  EngineFileRef,
  IndexedFile,
  IngestInput,
  IngestProgress,
  KnowledgeEngine,
  KnowledgePassage,
  ReadPassagesInput,
  RetrieveInput,
} from './engine/knowledge-engine.types';
export {
  getKnowledgeEngine,
  knowledgeEngineIdSchema,
  type KnowledgeEngineId,
} from './engine/knowledge-engine-registry';
export {
  readKnowledgePassages,
  retrieveKnowledge,
  type KnowledgeScope,
  type KnowledgeSearchPassage,
  type ReadKnowledgePassagesInput,
  type RetrieveKnowledgeInput,
} from './core/retrieval.service';
export {
  MAX_FILES_PER_KNOWLEDGE_BASE,
  hasRoomForKnowledgeFiles,
} from './core/knowledge-base.service';
export {
  addKnowledgeFiles,
  deleteKnowledgeFile,
  reingestKnowledgeFile,
  type ReingestKnowledgeFileInput,
} from './core/file.service';
export {
  checkKnowledgeIngestProgress,
  ingestKnowledgeFile,
  removeKnowledgeFileFromEngine,
  type EngineDeps,
  type IngestOptions,
} from './core/ingestion.service';
export { toKnowledgeIngestJob, toKnowledgeRemoveJob } from './core/knowledge-jobs';
export { KNOWLEDGE_INGEST_TIMEOUT_MS } from './deadline';
export { reconcileKnowledgeBases, type ReconcileResult } from './core/reconcile.service';
