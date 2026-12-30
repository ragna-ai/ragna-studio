import type {
  BlockType,
  Editor,
  EditorProfile,
  EditorProfileId,
  SlashCommandId,
  TextFormat,
} from '@repo/editor';
import type { Ref, ShallowRef } from 'vue';

export interface SlashMenuState {
  query: string;
  clientRect: () => DOMRect | null;
  select: (id: SlashCommandId) => void;
}

export type SlashKeyHandler = (event: KeyboardEvent) => boolean;

export interface RichTextEditorController {
  editor: ShallowRef<Editor | undefined>;
  profile: EditorProfile;
  getContent: () => string;
  setContent: (content: string) => void;
  getText: () => string;
  focusEnd: () => void;

  formatText: (format: TextFormat) => boolean;
  setBlockType: (type: BlockType) => boolean;
  activeBlockType: () => BlockType | 'mixed';
  setHorizontalRule: () => boolean;

  isInTable: () => boolean;
  insertTable: () => boolean;
  addRowBefore: () => boolean;
  addRowAfter: () => boolean;
  deleteRow: () => boolean;
  addColumnBefore: () => boolean;
  addColumnAfter: () => boolean;
  deleteColumn: () => boolean;
  deleteTable: () => boolean;

  getLink: () => string;
  setLink: (url: string) => boolean;
  unsetLink: () => boolean;
  insertImage: (url: string) => boolean;

  isLinkFormOpen: Ref<boolean>;
  isImageFormOpen: Ref<boolean>;
  slashMenu: Readonly<ShallowRef<SlashMenuState | null>>;
  setSlashKeyHandler: (handler: SlashKeyHandler | null) => void;
}

export interface UseRichTextEditorOptions {
  content: string;
  profile: EditorProfileId;
  placeholder?: string;
  autofocus?: 'start' | 'end';
  attributes?: Record<string, string>;
  onUpdate?: (value: string) => void;
  templateInput?: { label: string; chipClass: string };
}
