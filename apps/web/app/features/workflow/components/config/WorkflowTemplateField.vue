<script setup lang="ts">
import { inputSourceLabel } from '~/features/workflow/lib/input-source-label';
import type { InputSource } from '~/features/workflow/lib/step-neighbours';
import {
  createTemplateEditor,
  EditorContent,
  getTemplate,
  insertTemplateInput,
  setTemplate,
  setTemplateInputLabel,
} from '@repo/editor';

// Imports

const INPUT_CHIP_CLASS =
  'inline-flex max-w-full items-center truncate rounded-sm bg-chip px-1.5 text-small align-baseline';

interface Props {
  /** Where the step input comes from, named in the chip. */
  inputSource: InputSource;
}

// Props
const props = defineProps<Props>();

// Refs
const template = defineModel<string>({ required: true });

// Composables
const { t } = useI18n();
const labelId = useId();

// Computed
const inputLabel = computed(() => inputSourceLabel(props.inputSource, t));

const editor = createTemplateEditor({
  content: template.value,
  inputLabel: inputLabel.value,
  inputChipClass: INPUT_CHIP_CLASS,
  attributes: {
    role: 'textbox',
    'aria-multiline': 'true',
    'aria-labelledby': labelId,
  },
  onUpdate: (value) => {
    template.value = value;
  },
});

// Hooks
watch(inputLabel, (label) => setTemplateInputLabel(editor, label));
watch(template, (value) => {
  if (value !== getTemplate(editor)) setTemplate(editor, value);
});
onBeforeUnmount(() => editor.destroy());
</script>

<template>
  <div class="flex flex-col gap-2">
    <Label :id="labelId">{{ t('workflow.transform.textLabel') }}</Label>
    <EditorContent
      :editor="editor"
      class="min-h-24 cursor-text rounded-md border border-input bg-background px-3 py-2 text-body shadow-xs focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 dark:bg-input/30 [&_.ProseMirror]:min-h-20 [&_.ProseMirror]:outline-none [&_.ProseMirror-selectednode]:ring-2 [&_.ProseMirror-selectednode]:ring-ring"
    />
    <Button
      class="self-start"
      variant="ghost"
      size="sm"
      leading-icon="hugeicons:plus-sign"
      @click="insertTemplateInput(editor)"
    >
      {{ t('workflow.transform.insertInput') }}
    </Button>
    <p class="text-small text-muted-foreground">
      {{ t('workflow.transform.hint') }}
    </p>
  </div>
</template>
