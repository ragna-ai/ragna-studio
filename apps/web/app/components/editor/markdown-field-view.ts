import type { ViewOption } from '~/components/ViewSwitcher.vue';

export type MarkdownFieldView = 'formatted' | 'raw';

export const MARKDOWN_FIELD_VIEWS: readonly ViewOption<MarkdownFieldView>[] = [
  { value: 'formatted', labelKey: 'editor.field.markdown' },
  { value: 'raw', labelKey: 'editor.field.raw' },
];

export function useMarkdownFieldView() {
  return useLocalStorage<MarkdownFieldView>('markdown-field:view', 'formatted');
}
