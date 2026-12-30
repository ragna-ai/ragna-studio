import { Editor } from '@tiptap/vue-3';
import { createRichTextEditorExtensions } from './kit';
import { getEditorProfile, type EditorProfileId } from './profiles';
import type { SlashCommandHandlers } from './slash-command';
import type { TemplateInputOptions } from './template-input';
import { getEnabledRuleExtensions } from './typing-rules';
import { disableTextEscaping } from './verbatim-markdown';

export type ContentType = 'markdown' | 'html';

export interface CreateRichTextEditorOptions {
  /** 'html' profiles have no `getMarkdown()`, and every `setContent()` needs `contentType: 'html'` (default is 'json'). */
  profile: EditorProfileId;
  content?: string;
  placeholder?: string;
  autofocus?: 'start' | 'end';
  onUpdate?: (value: string) => void;
  slashCommand?: SlashCommandHandlers;
  onLinkShortcut?: () => void;
  /** E.g. `aria-labelledby`. */
  attributes?: Record<string, string>;
  /** Written back as `{{input}}`. */
  templateInput?: TemplateInputOptions;
}

export function createRichTextEditor(options: CreateRichTextEditorOptions): Editor {
  const profile = getEditorProfile(options.profile);
  const hasMarkdown = profile.contentType === 'markdown';
  const extensions = createRichTextEditorExtensions({
    placeholder: options.placeholder,
    hasMarkdown,
    smartTypography: profile.smartTypography,
    slashCommand: options.slashCommand,
    onLinkShortcut: options.onLinkShortcut,
    templateInput: options.templateInput,
  });
  const enabledRules = getEnabledRuleExtensions(extensions, profile.markShortcuts);
  const editor = new Editor({
    content: options.content ?? '',
    contentType: profile.contentType,
    autofocus: options.autofocus ?? false,
    editorProps: { attributes: options.attributes },
    enableInputRules: enabledRules,
    enablePasteRules: enabledRules,
    extensions,
    onUpdate: ({ editor }) => {
      options.onUpdate?.(hasMarkdown ? editor.getMarkdown() : editor.getHTML());
    },
  });
  if (
    profile.contentType === 'markdown' &&
    profile.textEncoding === 'verbatim' &&
    editor.markdown
  ) {
    disableTextEscaping(editor.markdown);
  }
  return editor;
}

export function getEditorContent(editor: Editor, contentType: ContentType): string {
  return contentType === 'markdown' ? editor.getMarkdown() : editor.getHTML();
}

/** No `onUpdate`. `contentType` must be passed again, it defaults to 'json' on every call. */
export function setEditorContent(editor: Editor, content: string, contentType: ContentType): void {
  editor.commands.setContent(content, { contentType, emitUpdate: false });
}

export function getEditorText(editor: Editor): string {
  return editor.getText();
}
