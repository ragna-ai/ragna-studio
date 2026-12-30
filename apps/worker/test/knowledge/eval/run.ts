import { embedQuery, embedTexts } from '@repo/ai';
import { config } from '@repo/config';
import type { KnowledgeEngine } from '@repo/knowledge';
import { createRagnaKnowledgeEngine } from '@repo/knowledge/engine/ragna';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { compareReports } from './compare';
import { createCachedEmbedder } from './embedding-cache';
import type { Embedder } from './embedding-cache';
import { loadEvalInputs } from './corpus';
import { RETRIEVE_LIMIT } from './eval.types';
import type { EvalInputs, EvalReport } from './eval.types';
import { formatComparison, formatMisses, formatSummaryTable } from './format-report';
import { LEGACY_EMBEDDING_MODEL_ID, LEGACY_ENGINE_ID, createLegacyEngine } from './legacy-engine';
import { buildReport, scoreQuestion } from './metrics';
import { languagePairOf } from './spans';
import { createTestDatabaseScope } from './test-database-scope';
import type { EvalScope } from './test-database-scope';

interface EngineChoice {
  embeddingModelId: string;
  create: (embedder: Embedder) => KnowledgeEngine;
  /** The engine keeps its index in the test database: run needs real workspace and file rows. */
  needsTestDatabase?: boolean;
}

const CACHE_FILE = join(import.meta.dir, '.cache', 'embeddings.jsonl');

const ENGINES: Record<string, EngineChoice> = {
  [LEGACY_ENGINE_ID]: { embeddingModelId: LEGACY_EMBEDDING_MODEL_ID, create: createLegacyEngine },
  ragna: {
    embeddingModelId: LEGACY_EMBEDDING_MODEL_ID,
    create: (embedder) => createRagnaKnowledgeEngine({ embedder }),
    needsTestDatabase: true,
  },
};

async function runQuestions(
  engineId: string,
  engine: KnowledgeEngine,
  inputs: EvalInputs,
  embeddingModelId: string,
  scope: EvalScope | null,
): Promise<EvalReport> {
  const workspaceId = scope?.workspaceId ?? randomUUID();
  const knowledgeBaseId = scope?.knowledgeBaseId ?? randomUUID();

  for (const document of inputs.documents) {
    const fileId = scope ? await scope.createFileId(document.file) : randomUUID();
    const progress = await engine.startIngest({
      workspaceId,
      knowledgeBaseId,
      fileId,
      name: document.file,
      mimeType: 'text/markdown',
      readFile: async () => Buffer.from(document.text, 'utf8'),
      readText: async () => document.text,
    });
    if (progress.state !== 'done') {
      throw new Error(`Ingest of ${document.file} did not finish: ${JSON.stringify(progress)}`);
    }
  }

  const results = [];
  for (const question of inputs.questions) {
    const passages = await engine.retrieve({
      workspaceId,
      knowledgeBaseIds: [knowledgeBaseId],
      query: question.question,
      limit: RETRIEVE_LIMIT,
    });
    results.push(
      scoreQuestion(
        question,
        passages.map((passage) => passage.content),
        languagePairOf(question, inputs.documents),
      ),
    );
  }

  return buildReport({ engineId, embeddingModelId, inputsHash: inputs.inputsHash, results });
}

/** pnpm runs scripts from apps/worker, so relative paths are resolved from where the command was typed. */
function fromInvocationDirectory(path: string): string {
  return resolve(process.env.INIT_CWD ?? process.cwd(), path);
}

async function readReport(path: string): Promise<EvalReport> {
  const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));
  if (!isEvalReport(parsed)) throw new Error(`${path} is not an eval report`);
  return parsed;
}

function isEvalReport(value: unknown): value is EvalReport {
  return (
    typeof value === 'object' &&
    value !== null &&
    'inputsHash' in value &&
    typeof value.inputsHash === 'string' &&
    'questions' in value &&
    Array.isArray(value.questions)
  );
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      engine: { type: 'string', default: LEGACY_ENGINE_ID },
      out: { type: 'string' },
      compare: { type: 'string' },
      'no-cache': { type: 'boolean', default: false },
    },
  });

  const engineChoice = ENGINES[values.engine];
  if (!engineChoice) {
    throw new Error(`Unknown engine "${values.engine}". Known: ${Object.keys(ENGINES).join(', ')}`);
  }
  if (config.getSecret('OPENAI_API_KEY').trim() === '') {
    throw new Error(
      'OPENAI_API_KEY is empty. The eval calls the real embedding API: set it in .env.',
    );
  }

  const inputs = await loadEvalInputs(import.meta.dir);
  const embedder = await createCachedEmbedder({
    modelId: engineChoice.embeddingModelId,
    cacheFile: CACHE_FILE,
    inner: { embedTexts, embedQuery },
    enabled: !values['no-cache'],
  });
  const scope = engineChoice.needsTestDatabase ? await createTestDatabaseScope() : null;
  let report: EvalReport;
  try {
    report = await runQuestions(
      values.engine,
      engineChoice.create(embedder),
      inputs,
      engineChoice.embeddingModelId,
      scope,
    );
  } finally {
    await scope?.cleanup();
  }

  const corpusChars = inputs.documents.reduce((total, document) => total + document.text.length, 0);
  console.log(`corpus: ${inputs.documents.length} documents, ${corpusChars} characters\n`);
  console.log(formatSummaryTable(report));
  console.log(`\n${formatMisses(report, inputs.questions)}`);

  if (values.out) {
    await writeFile(fromInvocationDirectory(values.out), `${JSON.stringify(report, null, 2)}\n`);
    console.log(`\nReport written to ${values.out}`);
  }
  if (values.compare) {
    const reference = await readReport(fromInvocationDirectory(values.compare));
    console.log(
      `\nCompared with ${values.compare}:\n${formatComparison(compareReports(reference, report))}`,
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
