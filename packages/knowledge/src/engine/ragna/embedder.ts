export interface Embedder {
  embedTexts(texts: string[], signal?: AbortSignal): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
}

// ~20k tokens by the chars/4 estimate, under OpenAI's lowest-tier per-request token limit.
const MAX_CHARS_PER_BATCH = 80_000;

/** Groups texts into batches under the character budget. One oversized text gets its own batch. */
export function batchByCharBudget(texts: string[], maxCharsPerBatch: number): string[][] {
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
  if (currentBatch.length > 0) batches.push(currentBatch);

  return batches;
}

/** Batches run one after the other: the provider limit is per minute, and the SDK retries a 429 between batches. */
export async function embedInBatches(
  texts: string[],
  embedBatch: (batch: string[]) => Promise<number[][]>,
  signal?: AbortSignal,
): Promise<number[][]> {
  const embeddings: number[][] = [];
  for (const batch of batchByCharBudget(texts, MAX_CHARS_PER_BATCH)) {
    signal?.throwIfAborted();
    embeddings.push(...(await embedBatch(batch)));
  }
  return embeddings;
}
