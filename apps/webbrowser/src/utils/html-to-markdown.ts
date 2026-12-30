import { htmlToMarkdown } from 'mdream';

export const MAX_MARKDOWN_LENGTH = 10_000;

/** Inline base64 images would fill the length budget. */
const EXCLUDED_SELECTORS = ['img[src^="data:"]'];

export interface PageMarkdown {
  markdown: string;
  /** True when cut off at `MAX_MARKDOWN_LENGTH`. */
  truncated: boolean;
}

export function toMarkdown(bodyHtml: string): PageMarkdown {
  const markdown = htmlToMarkdown(bodyHtml, { filter: { exclude: EXCLUDED_SELECTORS } });
  const truncated = markdown.length > MAX_MARKDOWN_LENGTH;
  const capped = truncated ? markdown.slice(0, MAX_MARKDOWN_LENGTH) : markdown;
  return { markdown: capped.replace(/^\s*[\r\n]/gm, ''), truncated };
}
