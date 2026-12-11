/**
 * Counts the tokens of `text` with the `o200k_base` encoding. Exact for OpenAI models, an
 * estimate for other vendors. The tokenizer loads on first use: its vocabulary is large and
 * most processes never need it.
 */
export async function estimateTokenCount(text: string): Promise<number> {
  const { countTokens } = await import('gpt-tokenizer/encoding/o200k_base');
  // An empty disallowed set counts special-token look-alikes in user text as plain text.
  return countTokens(text, { disallowedSpecial: new Set() });
}
