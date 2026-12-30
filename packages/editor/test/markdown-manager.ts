import { MarkdownManager } from '@tiptap/markdown';
import { createRichTextEditorExtensions } from '../src/kit';
import { EDITOR_PROFILES } from '../src/profiles';
import type { EditorProfileId } from '../src/profiles';
import { disableTextEscaping } from '../src/verbatim-markdown';
import type { TemplateInputOptions } from '../src/template-input';

/** Builds the manager the way `createRichTextEditor` does for a markdown profile, without a DOM. */
export function createMarkdownManager(
  profileId: EditorProfileId,
  templateInput?: TemplateInputOptions,
): MarkdownManager {
  const manager = new MarkdownManager({
    extensions: createRichTextEditorExtensions({ hasMarkdown: true, templateInput }),
  });
  const profile = EDITOR_PROFILES[profileId];
  if (profile.contentType === 'markdown' && profile.textEncoding === 'verbatim') {
    disableTextEscaping(manager);
  }
  return manager;
}
