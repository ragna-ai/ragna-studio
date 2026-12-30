import { readKnowledgePassages, retrieveKnowledge } from '@repo/knowledge';
import type { KnowledgeEngine, KnowledgeScope, KnowledgeSearchPassage } from '@repo/knowledge';
import * as z from 'zod';
import type { AnyToolDefinition, ToolDefinition } from './tool-definition';

const MAX_PASSAGES_EACH_SIDE = 3;
const KNOWLEDGE_OUTPUT_MAX_CHARACTERS = 30_000;
const NOT_AVAILABLE_MESSAGE = 'That document is not available.';

const knowledgePassageSchema = z.strictObject({
  fileId: z.string(),
  fileName: z.string(),
  headingPath: z.array(z.string()),
  position: z.number(),
  content: z.string(),
});

const knowledgeOutputSchema = z.strictObject({
  passages: z.array(knowledgePassageSchema),
  message: z.string().optional(),
  truncated: z.boolean(),
});

type KnowledgeOutput = z.infer<typeof knowledgeOutputSchema>;

const searchKnowledgeInputSchema = z.object({
  query: z
    .string()
    .min(1)
    .describe('What to look for in your documents. Use the words a passage would contain.'),
});

const readKnowledgeInputSchema = z.object({
  fileId: z.string().describe('The file id of a passage a search returned.'),
  position: z.number().int().min(0).describe('The position of the passage to read around.'),
  before: z
    .number()
    .int()
    .min(0)
    .max(MAX_PASSAGES_EACH_SIDE)
    .describe(`How many passages before it to include, up to ${MAX_PASSAGES_EACH_SIDE}.`),
  after: z
    .number()
    .int()
    .min(0)
    .max(MAX_PASSAGES_EACH_SIDE)
    .describe(`How many passages after it to include, up to ${MAX_PASSAGES_EACH_SIDE}.`),
});

export interface KnowledgeToolOptions {
  scope: KnowledgeScope;
  /** Defaults to the installation's engine. Tests pass an in-memory one. */
  engine?: KnowledgeEngine;
}

/** Keeps passages until their text passes the cap, so one call never floods the context. */
function toKnowledgeOutput(passages: KnowledgeSearchPassage[], message?: string): KnowledgeOutput {
  const kept: KnowledgeSearchPassage[] = [];
  let characters = 0;
  for (const passage of passages) {
    characters += passage.content.length;
    if (characters > KNOWLEDGE_OUTPUT_MAX_CHARACTERS && kept.length > 0) break;
    kept.push(passage);
  }
  const hasCutPassage = kept.some(
    (passage) => passage.content.length > KNOWLEDGE_OUTPUT_MAX_CHARACTERS,
  );
  const cutPassages = kept.map((passage) => ({
    ...passage,
    content: passage.content.slice(0, KNOWLEDGE_OUTPUT_MAX_CHARACTERS),
  }));
  return {
    passages: cutPassages.map(toOutputPassage),
    message,
    truncated: kept.length < passages.length || hasCutPassage,
  };
}

function toOutputPassage(passage: KnowledgeSearchPassage): KnowledgeOutput['passages'][number] {
  return {
    fileId: passage.fileId,
    fileName: passage.fileName,
    headingPath: passage.headingPath,
    position: passage.position,
    content: passage.content,
  };
}

export function knowledgeToolDefinitions({
  scope,
  engine,
}: KnowledgeToolOptions): AnyToolDefinition[] {
  const searchKnowledge: ToolDefinition<
    typeof searchKnowledgeInputSchema,
    typeof knowledgeOutputSchema
  > = {
    name: 'searchKnowledge',
    description:
      'Search your documents for passages relevant to a query. Each passage names its document and heading path. Cite them in your answer. Use readKnowledge to read around a passage.',
    inputSchema: searchKnowledgeInputSchema,
    outputSchema: knowledgeOutputSchema,
    access: 'read',
    execute: async ({ query }) => {
      const passages = await retrieveKnowledge({ scope, query, engine });
      return toKnowledgeOutput(passages);
    },
  };

  const readKnowledge: ToolDefinition<
    typeof readKnowledgeInputSchema,
    typeof knowledgeOutputSchema
  > = {
    name: 'readKnowledge',
    description:
      'Read the passages around one passage of a document, for example to see what comes before or after a search hit.',
    inputSchema: readKnowledgeInputSchema,
    outputSchema: knowledgeOutputSchema,
    access: 'read',
    execute: async ({ fileId, position, before, after }) => {
      const passages = await readKnowledgePassages({
        scope,
        fileId,
        position,
        before,
        after,
        engine,
      });
      if (passages.length === 0) return toKnowledgeOutput([], NOT_AVAILABLE_MESSAGE);
      return toKnowledgeOutput(passages);
    },
  };

  return [searchKnowledge, readKnowledge];
}
