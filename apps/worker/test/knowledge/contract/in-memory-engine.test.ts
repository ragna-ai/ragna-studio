import { createInMemoryKnowledgeEngine } from '@repo/knowledge/testing';
import { describeKnowledgeEngineContract } from './knowledge-engine-contract';

describeKnowledgeEngineContract('in-memory', {
  createEngine: createInMemoryKnowledgeEngine,
  reset: async () => {},
  createScope: async (workspaceId = crypto.randomUUID()) => ({
    workspaceId,
    knowledgeBaseId: crypto.randomUUID(),
  }),
  createFileId: async () => crypto.randomUUID(),
});
