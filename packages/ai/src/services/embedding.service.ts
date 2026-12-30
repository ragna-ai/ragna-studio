import { embed, embedMany } from 'ai';
import { getEmbeddingModel } from '@repo/ai-core';

/** Constants, not per-agent config: a model change means a full re-embed by backfill script. */
export const EMBEDDING_PROVIDER = 'openai';
export const EMBEDDING_MODEL_ID = 'text-embedding-3-small';
export const EMBEDDING_DIMENSIONS = 1536;

// About 20k tokens, safely under OpenAI's lowest-tier 40k TPM limit.
const EMBEDDING_MAX_CHARS_PER_BATCH = 80_000;

export async function embedQuery(text: string): Promise<number[]> {
  const { embedding } = await embed({
    model: getEmbeddingModel({ provider: EMBEDDING_PROVIDER, model: EMBEDDING_MODEL_ID }),
    value: text,
  });

  return embedding;
}

/** Batches run sequentially because OpenAI's TPM limit is per minute. */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  const batches = batchByCharBudget(texts, EMBEDDING_MAX_CHARS_PER_BATCH);
  const model = getEmbeddingModel({ provider: EMBEDDING_PROVIDER, model: EMBEDDING_MODEL_ID });

  const embeddings: number[][] = [];
  for (const batch of batches) {
    const result = await embedMany({ model, values: batch });
    embeddings.push(...result.embeddings);
  }

  return embeddings;
}

function batchByCharBudget(texts: string[], maxCharsPerBatch: number): string[][] {
  const batches: string[][] = [];
  let currentBatch: string[] = [];
  let currentChars = 0;

  for (const text of texts) {
    const wouldOverflow = currentBatch.length > 0 && currentChars + text.length > maxCharsPerBatch;

    if (wouldOverflow) {
      batches.push(currentBatch);
      currentBatch = [];
      currentChars = 0;
    }

    currentBatch.push(text);
    currentChars += text.length;
  }

  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }

  return batches;
}
