import { estimateTokenCount } from '@repo/ai-core';
import { describe, expect, test } from 'bun:test';

describe('estimateTokenCount', () => {
  test('counts zero tokens for an empty text', async () => {
    expect(await estimateTokenCount('')).toBe(0);
  });

  test('counts a known sentence with the o200k_base encoding', async () => {
    expect(await estimateTokenCount('hello world')).toBe(2);
  });

  test('grows with the length of the text', async () => {
    const short = await estimateTokenCount('one two three');
    const long = await estimateTokenCount('one two three '.repeat(50));
    expect(long).toBeGreaterThan(short);
  });

  test('counts a special-token look-alike as plain text instead of throwing', async () => {
    expect(await estimateTokenCount('before <|endoftext|> after')).toBeGreaterThan(3);
  });
});
