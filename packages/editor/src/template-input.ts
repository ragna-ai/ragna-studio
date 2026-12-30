import { Node, nodeInputRule } from '@tiptap/core';
import type { JSONContent } from '@tiptap/core';

/** How the step input is written in a template string. */
export const TEMPLATE_INPUT_PLACEHOLDER = '{{input}}';

const INPUT_PLACEHOLDER_PATTERN = /(\{\{\s*input\s*\}\})/;
const LINE_BREAK_PATTERN = /\r?\n/;
const INPUT_PLACEHOLDER_START = /^\{\{\s*input\s*\}\}/;
const TYPED_PLACEHOLDER = /\{\{input\}\}$/;
const NODE_NAME = 'templateInput';
const LABEL_META = 'templateInputLabel';

export interface TemplateInputOptions {
  /** Classes of the chip, so the package holds no design tokens. */
  chipClass: string;
  /** The text of the chip until `setTemplateInputLabel` changes it. */
  label: string;
}

interface TemplateInputStorage {
  label: string;
}

declare module '@tiptap/core' {
  interface Storage {
    templateInput: TemplateInputStorage;
  }
}

/**
 * The step input as an inline chip. It is one atom: the cursor skips over it
 * and Backspace removes it whole.
 */
export const TemplateInput = Node.create<TemplateInputOptions, TemplateInputStorage>({
  name: NODE_NAME,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addOptions() {
    return { chipClass: '', label: 'Input' };
  },

  addStorage() {
    return { label: this.options.label };
  },

  parseHTML() {
    return [{ tag: 'span[data-template-input]' }];
  },

  markdownTokenName: NODE_NAME,

  markdownTokenizer: {
    name: NODE_NAME,
    level: 'inline',
    start: (src: string) => src.indexOf('{{'),
    tokenize: (src: string) => {
      const match = INPUT_PLACEHOLDER_START.exec(src);
      return match ? { type: NODE_NAME, raw: match[0] } : undefined;
    },
  },

  parseMarkdown: () => ({ type: NODE_NAME }),

  renderMarkdown: () => TEMPLATE_INPUT_PLACEHOLDER,

  addInputRules() {
    return [nodeInputRule({ find: TYPED_PLACEHOLDER, type: this.type })];
  },

  renderHTML() {
    return [
      'span',
      { 'data-template-input': '', class: this.options.chipClass },
      this.storage.label,
    ];
  },

  addNodeView() {
    return ({ editor }) => {
      const dom = document.createElement('span');
      dom.dataset.templateInput = '';
      dom.className = this.options.chipClass;
      dom.contentEditable = 'false';
      const showLabel = () => {
        dom.textContent = this.storage.label;
        dom.title = this.storage.label;
      };
      showLabel();
      const onTransaction = ({
        transaction,
      }: {
        transaction: { getMeta(key: string): unknown };
      }) => {
        if (transaction.getMeta(LABEL_META) !== undefined) showLabel();
      };
      editor.on('transaction', onTransaction);
      return { dom, destroy: () => editor.off('transaction', onTransaction) };
    };
  },
});

/** Template string to document: one paragraph per line, the input as a chip. */
export function parseTemplate(template: string): JSONContent {
  const lines = template.split(LINE_BREAK_PATTERN);
  return {
    type: 'doc',
    content: lines.map((line) => {
      const content = line
        .split(INPUT_PLACEHOLDER_PATTERN)
        .filter((part) => part !== '')
        .map((part): JSONContent =>
          INPUT_PLACEHOLDER_PATTERN.test(part) ? { type: NODE_NAME } : { type: 'text', text: part },
        );
      return content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };
    }),
  };
}

function serializeInline(node: JSONContent): string {
  if (node.type === NODE_NAME) return TEMPLATE_INPUT_PLACEHOLDER;
  return node.text ?? '';
}

/** Document to template string: lines joined by `\n`, chips written as `{{input}}`. */
export function serializeTemplate(doc: JSONContent): string {
  return (doc.content ?? [])
    .map((paragraph) => (paragraph.content ?? []).map(serializeInline).join(''))
    .join('\n');
}

export { LABEL_META as TEMPLATE_INPUT_LABEL_META };
