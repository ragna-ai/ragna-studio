import type { MarkdownManager } from '@tiptap/markdown';

/** Tiptap's method is private with no off switch, so it is replaced on the instance. */
export function disableTextEscaping(manager: MarkdownManager): void {
  manager['encodeTextForMarkdown'] = (text: string) => text;
}
