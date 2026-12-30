import { chunkdown } from 'chunkdown';

/** Part of the index version: bump when chunker output changes, which re-indexes. */
export const CHUNKER_VERSION = 2;

/** Counted without Markdown syntax: about 1,600 raw characters (400 tokens). */
const CHUNK_SIZE = 1_200;
const MAX_OVERFLOW_RATIO = 1.5;
const MAX_RAW_CHUNK_CHARS = 8_000;

const HEADING_PREFIX = /^#{1,6} /;
const FENCE_LINE = /^\s*(```|~~~)/;
const MARKDOWN_ESCAPE = /\\([!-/:-@[-`{-~])/g;

const splitter = chunkdown({
  chunkSize: CHUNK_SIZE,
  maxOverflowRatio: MAX_OVERFLOW_RATIO,
  maxRawSize: MAX_RAW_CHUNK_CHARS,
  rules: { word: { split: 'allow-split' } },
});

export interface TextChunk {
  headingPath: string[];
  content: string;
}

interface HeadingCrumb {
  text: string;
  depth: number;
}

export function chunkMarkdown(markdown: string): TextChunk[] {
  return splitter.split(markdown).chunks.flatMap(({ text, breadcrumbs }) => {
    const path: HeadingCrumb[] = [...breadcrumbs];
    return splitAtHeadings(text, path);
  });
}

/** chunkdown packs small sections together, so split at headings first. */
function splitAtHeadings(text: string, path: HeadingCrumb[]): TextChunk[] {
  const chunks: TextChunk[] = [];
  let lines: string[] = [];
  let isInsideFence = false;

  function flush(): void {
    const content = lines.join('\n').trim();
    lines = [];
    if (content === '') return;
    chunks.push({ headingPath: path.map((crumb) => crumb.text), content });
  }

  for (const line of text.split('\n')) {
    if (FENCE_LINE.test(line)) isInsideFence = !isInsideFence;
    const prefix = isInsideFence ? null : HEADING_PREFIX.exec(line);
    if (!prefix) {
      lines.push(line);
      continue;
    }
    flush();
    const depth = prefix[0].length - 1;
    while (path.length > 0 && (path[path.length - 1]?.depth ?? 0) >= depth) path.pop();
    path.push({ text: line.slice(prefix[0].length).replace(MARKDOWN_ESCAPE, '$1').trim(), depth });
  }
  flush();

  return chunks;
}
