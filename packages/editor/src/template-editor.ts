import type { Editor as CoreEditor } from '@tiptap/core';
import { Editor } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import {
  parseTemplate,
  serializeTemplate,
  TEMPLATE_INPUT_LABEL_META,
  TemplateInput,
} from './template-input';

export interface CreateTemplateEditorOptions {
  content: string;
  inputLabel: string;
  inputChipClass: string;
  placeholder?: string;
  /** E.g. `aria-labelledby`. */
  attributes?: Record<string, string>;
  onUpdate?: (template: string) => void;
}

/** Plain text only: one paragraph per line, the step input as a chip. */
export function createTemplateEditor(options: CreateTemplateEditorOptions): Editor {
  return new Editor({
    content: parseTemplate(options.content),
    editorProps: { attributes: options.attributes },
    extensions: [
      StarterKit.configure({
        blockquote: false,
        bold: false,
        bulletList: false,
        code: false,
        codeBlock: false,
        dropcursor: false,
        hardBreak: false,
        heading: false,
        horizontalRule: false,
        italic: false,
        link: false,
        listItem: false,
        listKeymap: false,
        orderedList: false,
        strike: false,
        trailingNode: false,
        underline: false,
      }),
      Placeholder.configure({ placeholder: options.placeholder ?? '' }),
      TemplateInput.configure({ chipClass: options.inputChipClass, label: options.inputLabel }),
    ],
    onUpdate: ({ editor }) => options.onUpdate?.(getTemplate(editor)),
  });
}

export function getTemplate(editor: CoreEditor): string {
  return serializeTemplate(editor.getJSON());
}

export function setTemplate(editor: Editor, template: string): void {
  editor.commands.setContent(parseTemplate(template), { emitUpdate: false });
}

export function insertTemplateInput(editor: Editor): void {
  editor.chain().focus().insertContent({ type: 'templateInput' }).run();
}

export function setTemplateInputLabel(editor: Editor, label: string): void {
  editor.storage.templateInput.label = label;
  editor.view.dispatch(editor.state.tr.setMeta(TEMPLATE_INPUT_LABEL_META, label));
}
