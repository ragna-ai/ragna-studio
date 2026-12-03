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
  /** The template string, with `{{input}}` for the step input. */
  content: string;
  /** Text of the chip, e.g. "Input: Summarize". */
  inputLabel: string;
  /** Classes of the chip. */
  inputChipClass: string;
  placeholder?: string;
  /** Attributes set once on the editable element, e.g. `aria-labelledby`. */
  attributes?: Record<string, string>;
  onUpdate?: (template: string) => void;
}

/**
 * A plain-text editor for a template: no formatting, one paragraph per line,
 * and the step input as a chip. Stored and emitted as a plain string.
 */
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

/** Replaces the content without firing `onUpdate`. */
export function setTemplate(editor: Editor, template: string): void {
  editor.commands.setContent(parseTemplate(template), { emitUpdate: false });
}

/** Puts the input chip at the cursor, or over the selection. */
export function insertTemplateInput(editor: Editor): void {
  editor.chain().focus().insertContent({ type: 'templateInput' }).run();
}

/** Changes the text of every chip in the editor. */
export function setTemplateInputLabel(editor: Editor, label: string): void {
  editor.storage.templateInput.label = label;
  editor.view.dispatch(editor.state.tr.setMeta(TEMPLATE_INPUT_LABEL_META, label));
}
