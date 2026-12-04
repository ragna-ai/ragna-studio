/** Bump when the chunker output changes: it is part of the index version, so a bump re-indexes. */
export const CHUNKER_VERSION = 1;

const CHARS_PER_TOKEN = 4;
const MAX_CHUNK_TOKENS = 400;
const MAX_CHUNK_CHARS = MAX_CHUNK_TOKENS * CHARS_PER_TOKEN;
const OVERLAP_RATIO = 0.15;
const MAX_OVERLAP_CHARS = Math.round(MAX_CHUNK_CHARS * OVERLAP_RATIO);

const HEADING_LINE = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const FENCE_LINE = /^\s*(```|~~~)/;
const BLOCK_SEPARATOR = '\n\n';
const SENTENCE_BOUNDARY = /(?<=[.!?])\s+/;

export interface TextChunk {
  headingPath: string[];
  /** The plain passage, without its heading path. */
  content: string;
}

/** A piece of a section. `separator` is what joins it to the piece before it in a chunk. */
interface Unit {
  text: string;
  separator: string;
}

interface Section {
  headingPath: string[];
  lines: string[];
}

/** Splits Markdown into passages of about 400 tokens that each know the headings above them. */
export function chunkMarkdown(markdown: string): TextChunk[] {
  return splitIntoSections(markdown).flatMap((section) => {
    const units = splitIntoBlocks(section.lines).flatMap(blockToUnits);
    return mergeWithOverlap(units).map((content) => ({
      headingPath: section.headingPath,
      content,
    }));
  });
}

function splitIntoSections(markdown: string): Section[] {
  const sections: Section[] = [{ headingPath: [], lines: [] }];
  const path: string[] = [];
  let isInsideFence = false;

  for (const line of markdown.split(/\r?\n/)) {
    if (FENCE_LINE.test(line)) isInsideFence = !isInsideFence;
    const heading = isInsideFence ? null : HEADING_LINE.exec(line);
    if (!heading) {
      sections[sections.length - 1]?.lines.push(line);
      continue;
    }
    path.length = (heading[1]?.length ?? 1) - 1;
    path.push(heading[2] ?? '');
    sections.push({ headingPath: [...path], lines: [] });
  }

  return sections;
}

/** Paragraph-level blocks. A block holds no blank line, so a table stays one block. */
function splitIntoBlocks(lines: string[]): string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  let isInsideFence = false;

  function flush(): void {
    const block = current.join('\n').trim();
    if (block !== '') blocks.push(block);
    current = [];
  }

  for (const line of lines) {
    if (FENCE_LINE.test(line)) isInsideFence = !isInsideFence;
    if (line.trim() === '' && !isInsideFence) flush();
    else current.push(line);
  }
  flush();

  return blocks;
}

function blockToUnits(block: string): Unit[] {
  if (block.length <= MAX_CHUNK_CHARS) return [{ text: block, separator: BLOCK_SEPARATOR }];

  const lines = block.split('\n');
  const isTable = lines.length > 1 && lines.some((line) => line.startsWith('|'));
  const pieceSeparator = isTable ? '\n' : ' ';
  const pieces = (isTable ? lines : splitSentences(block)).flatMap(hardSplit);
  return pieces.map((text, index) => ({
    text,
    separator: index === 0 ? BLOCK_SEPARATOR : pieceSeparator,
  }));
}

function splitSentences(text: string): string[] {
  return text.split(SENTENCE_BOUNDARY).filter((sentence) => sentence !== '');
}

function hardSplit(text: string): string[] {
  const parts: string[] = [];
  for (let start = 0; start < text.length; start += MAX_CHUNK_CHARS) {
    parts.push(text.slice(start, start + MAX_CHUNK_CHARS));
  }
  return parts;
}

/** Packs units into chunks up to the size limit. Each chunk after the first repeats the last sentences of the one before. */
function mergeWithOverlap(units: Unit[]): string[] {
  const contents: string[] = [];

  for (const unit of units) {
    const current = contents[contents.length - 1];
    const fits =
      current !== undefined &&
      current.length + unit.separator.length + unit.text.length <= MAX_CHUNK_CHARS;
    if (fits) contents[contents.length - 1] = `${current}${unit.separator}${unit.text}`;
    else contents.push(unit.text);
  }

  return contents.map((content, index) => {
    const overlap = index === 0 ? '' : trailingSentences(contents[index - 1] ?? '');
    return overlap === '' ? content : `${overlap}\n${content}`;
  });
}

function trailingSentences(text: string): string {
  const kept: string[] = [];
  let length = 0;
  for (const sentence of splitSentences(text).reverse()) {
    if (length + sentence.length > MAX_OVERLAP_CHARS) break;
    kept.unshift(sentence);
    length += sentence.length + 1;
  }
  return kept.join(' ');
}
