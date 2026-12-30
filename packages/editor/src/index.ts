export type { AnyExtension, JSONContent } from '@tiptap/core';
// apps/web has no direct @tiptap dependency.
export { Editor, EditorContent } from '@tiptap/vue-3';
export { BubbleMenu } from '@tiptap/vue-3/menus';

export * from './commands';
export * from './kit';
export * from './profiles';
export * from './rich-text-editor';
export * from './slash-command';
export * from './template-editor';
export * from './template-input';
export * from './verbatim-markdown';
