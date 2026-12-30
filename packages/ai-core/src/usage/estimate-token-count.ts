/** Exact for OpenAI models, an estimate for others. The large vocabulary loads lazily. */
export async function estimateTokenCount(text: string): Promise<number> {
  const { countTokens } = await import('gpt-tokenizer/encoding/o200k_base');
  // An empty disallowed set counts special-token look-alikes in user text as plain text.
  return countTokens(text, { disallowedSpecial: new Set() });
}
