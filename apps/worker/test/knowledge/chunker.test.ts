import { CHUNKER_VERSION, chunkMarkdown } from '@repo/knowledge/engine/ragna';
import { describe, expect, test } from 'bun:test';

const MAX_CHUNK_CHARS = 2_000;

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
      sentences(30, 'Intro'),
      '## Setup',
      sentences(30, 'Setup'),
      '### Linux',
      sentences(30, 'Linux'),
      '## Usage',
      sentences(30, 'Usage'),
    ].join('\n\n');

    const chunks = chunkMarkdown(markdown);

    const paths = chunks.map((chunk) => chunk.headingPath);
    expect(paths).toContainEqual(['Guide']);
    expect(paths).toContainEqual(['Guide', 'Setup']);
    expect(paths).toContainEqual(['Guide', 'Setup', 'Linux']);
    expect(paths).toContainEqual(['Guide', 'Usage']);
    const linux = chunks.find((chunk) => chunk.headingPath.join('/') === 'Guide/Setup/Linux');
    expect(linux?.content.startsWith('Linux sentence number 0')).toBe(true);
  });

  test('strips a closing hash sequence from a heading', () => {
    const chunks = chunkMarkdown('# Setup #\nBody.');

    expect(chunks[0]?.headingPath).toEqual(['Setup']);
  });

  test('keeps a hash that is part of the heading text', () => {
    const chunks = chunkMarkdown('# C#\nBody.');

    expect(chunks[0]?.headingPath).toEqual(['C#']);
  });

  test('parses a heading line with a long run of spaces in linear time', () => {
    const line = `#${' '.repeat(50_000)}x${' '.repeat(50_000)}!`;
    const startedAt = performance.now();

    const chunks = chunkMarkdown(`${line}\nBody.`);

    expect(performance.now() - startedAt).toBeLessThan(2_000);
    expect(chunks.map((chunk) => chunk.content).join(' ')).toContain('Body.');
  });

  test('does not read a hash line inside a code fence as a heading', () => {
    const chunks = chunkMarkdown('# Title\n```\n# not a heading\n```\nAfter.');

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.content).toContain('# not a heading');
  });

  test('keeps a table that fits in one chunk', () => {
    const table = '| Code | Name |\n| - | - |\n| AB-1 | Alpha |\n| AB-2 | Beta |';

    const chunks = chunkMarkdown(`## Parts\nIntro.\n\n${table}\n\nOutro.`);

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.content).toContain(table);
  });

  test('repeats the header row when a long table is split', () => {
    const rows = Array.from(
      { length: 120 },
      (_, index) => `| AB-${index} | Part number ${index} |`,
    );

    const chunks = chunkMarkdown(`## Parts\n\n| Code | Name |\n| --- | --- |\n${rows.join('\n')}`);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.content).toContain('| Code | Name |');
    }
  });

  test('splits a long section into chunks within the size limit', () => {
    const paragraphs = Array.from({ length: 12 }, (_, index) => sentences(6, `P${index}`));

    const chunks = chunkMarkdown(`# Long\n${paragraphs.join('\n\n')}`);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
      expect(chunk.headingPath).toEqual(['Long']);
    }
  });

  test('splits a single run of text without sentence ends', () => {
    const chunks = chunkMarkdown('x'.repeat(5_000));

    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
    }
  });

  test('does not overlap across headings', () => {
    const chunks = chunkMarkdown('# A\nAlpha text.\n# B\nBeta text.');

    expect(chunks.map((chunk) => chunk.content)).toEqual(['Alpha text.', 'Beta text.']);
  });
});
