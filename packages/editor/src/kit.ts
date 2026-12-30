import { Extension, type AnyExtension } from '@tiptap/core';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import { TableKit } from '@tiptap/extension-table';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import Typography from '@tiptap/extension-typography';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import { common, createLowlight } from 'lowlight';
import { LegacyMarks } from './legacy-marks';
import { TemplateInput, type TemplateInputOptions } from './template-input';
import { SlashCommand, type SlashCommandHandlers } from './slash-command';

export interface RichTextEditorKitOptions {
  placeholder?: string;
  hasMarkdown?: boolean;
  /** Default true. Off keeps typed text as is (no `--` to dash). */
  smartTypography?: boolean;
  slashCommand?: SlashCommandHandlers;
  onLinkShortcut?: () => void;
  /** Off by default. */
  templateInput?: TemplateInputOptions;
}

const lowlight = createLowlight(common);

/** Link's paste rule auto-links words like "linear.app" or "B.Sc" and has no off switch, so drop it. */
const LinkWithoutPasteRule = Link.extend({
  addPasteRules() {
    return [];
  },
});

function createLinkShortcut(onLinkShortcut: () => void) {
  return Extension.create({
    name: 'linkShortcut',
    addKeyboardShortcuts() {
      return {
        'Mod-k': () => {
          onLinkShortcut();
          return true;
        },
      };
    },
  });
}

/** CommonMark and GFM only, so content survives a markdown round-trip. */
export function createRichTextEditorExtensions(
  options: RichTextEditorKitOptions = {},
): AnyExtension[] {
  return [
    StarterKit.configure({
      codeBlock: false,
      heading: { levels: [1, 2, 3, 4] },
      link: false,
      underline: false,
    }),
    Placeholder.configure({
      placeholder: options.placeholder ?? '',
    }),
    LinkWithoutPasteRule.configure({
      openOnClick: false,
      autolink: false,
      linkOnPaste: false,
    }),
    Image,
    CodeBlockLowlight.configure({ lowlight }),
    ...((options.smartTypography ?? true) ? [Typography] : []),
    TaskList,
    TaskItem,
    TableKit.configure({
      table: { resizable: false },
    }),
    LegacyMarks,
    ...(options.templateInput ? [TemplateInput.configure(options.templateInput)] : []),
    ...(options.hasMarkdown ? [Markdown] : []),
    ...(options.slashCommand ? [SlashCommand.configure({ handlers: options.slashCommand })] : []),
    ...(options.onLinkShortcut ? [createLinkShortcut(options.onLinkShortcut)] : []),
  ];
}
