// Only for the intermediate Gmail draft body; the final send uses Tiptap HTML. Don't unify the two.

import { marked } from 'marked';

export function markdownToHtml(markdown: string): string {
  return marked.parse(markdown, { async: false });
}
