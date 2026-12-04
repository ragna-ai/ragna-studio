import { CHUNKER_VERSION, chunkMarkdown } from '@repo/knowledge/engine/ragna';
import { describe, expect, test } from 'bun:test';

const MAX_CHUNK_CHARS = 1_600;
const MAX_OVERLAP_CHARS = 240;

function sentences(count: number, prefix: string): string {
  return Array.from(
    { length: count },
    (_, index) => `${prefix} sentence number ${index} says something specific.`,
  ).join(' ');
}

describe('chunkMarkdown', () => {
  test('exposes a chunker version', () => {
    expect(CHUNKER_VERSION).toBeGreaterThan(0);
  });

  test('returns no chunks for empty text', () => {
    expect(chunkMarkdown('  \n\n ')).toEqual([]);
  });

  test('keeps text without headings under an empty heading path', () => {
    const chunks = chunkMarkdown('First paragraph.\n\nSecond paragraph.');

    expect(chunks).toEqual([{ headingPath: [], content: 'First paragraph.\n\nSecond paragraph.' }]);
  });

  test('carries the heading path of nested headings', () => {
    const markdown = [
      '# Guide',
      'Intro text.',
      '## Setup',
      'Install it.',
      '### Linux',
      'Use apt.',
      '## Usage',
      'Run it.',
    ].join('\n');

    const chunks = chunkMarkdown(markdown);

    expect(chunks.map((chunk) => chunk.headingPath)).toEqual([
      ['Guide'],
      ['Guide', 'Setup'],
      ['Guide', 'Setup', 'Linux'],
      ['Guide', 'Usage'],
    ]);
    expect(chunks[2]?.content).toBe('Use apt.');
  });

  test('does not read a hash line inside a code fence as a heading', () => {
    const chunks = chunkMarkdown('# Title\n```\n# not a heading\n```\nAfter.');

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.content).toContain('# not a heading');
  });

  test('keeps a table that fits in one chunk', () => {
    const table = '| Code | Name |\n| --- | --- |\n| AB-1 | Alpha |\n| AB-2 | Beta |';

    const chunks = chunkMarkdown(`## Parts\nIntro.\n\n${table}\n\nOutro.`);

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.content).toContain(table);
  });

  test('splits a long section into chunks within the size limit', () => {
    const paragraphs = Array.from({ length: 12 }, (_, index) => sentences(6, `P${index}`));

    const chunks = chunkMarkdown(`# Long\n${paragraphs.join('\n\n')}`);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS + MAX_OVERLAP_CHARS);
      expect(chunk.headingPath).toEqual(['Long']);
    }
  });

  test('starts the next chunk with whole sentences of the previous one', () => {
    const chunks = chunkMarkdown(`# Long\n${sentences(60, 'Q')}`);

    expect(chunks.length).toBeGreaterThan(1);
    const [first, second] = chunks;
    const overlap = second?.content.split('\n')[0] ?? '';
    expect(overlap.length).toBeGreaterThan(0);
    expect(overlap.length).toBeLessThanOrEqual(MAX_OVERLAP_CHARS);
    expect(first?.content.endsWith(overlap)).toBe(true);
    expect(overlap.startsWith('Q sentence number')).toBe(true);
  });

  test('hard splits a single run of text without sentence ends', () => {
    const chunks = chunkMarkdown('x'.repeat(5_000));

    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS + MAX_OVERLAP_CHARS);
    }
  });

  test('does not overlap across headings', () => {
    const chunks = chunkMarkdown('# A\nAlpha text.\n# B\nBeta text.');

    expect(chunks.map((chunk) => chunk.content)).toEqual(['Alpha text.', 'Beta text.']);
  });
});
