<script setup lang="ts">
import { Input } from '~/components/ui/input';
import {
  CATEGORY_NAME_MAX_LENGTH,
  findCategoryNameProblem,
} from '~/features/email/lib/categories/category-name';
import type { CategoryNameProblem } from '~/features/email/lib/categories/category-name';

// Props
const props = defineProps<{
  name: string;
  /** The names of the other categories. */
  otherNames: readonly string[];
  errorId: string;
}>();

// Emits
const emit = defineEmits<{ rename: [name: string] }>();

// Models
const problem = defineModel<CategoryNameProblem | null>('problem', {
  required: true,
});

// Refs
const draft = ref('');
const formRef = useTemplateRef<HTMLFormElement>('formRef');
const buttonRef = useTemplateRef<HTMLButtonElement>('buttonRef');

// Composables
const { t } = useI18n();
const { isEditing, open, close, commit } = useInlineEdit({
  editorRef: formRef,
  submit,
  onEscape: () => {
    problem.value = null;
    void focusButton();
  },
});

// Functions
function submit() {
  const next = draft.value.trim();
  const isKept = next === '' || next === props.name;
  // The model still reads the old value until the parent has updated.
  const found = isKept ? null : findCategoryNameProblem(next, props.otherNames);
  problem.value = found;
  if (found) return;
  close();
  if (!isKept) emit('rename', next);
}

async function startEditing() {
  draft.value = props.name;
  problem.value = null;
  await open();
  await nextTick();
  formRef.value?.querySelector('input')?.select();
}

async function focusButton() {
  await nextTick();
  buttonRef.value?.focus();
}

function handleEnter() {
  commit();
  if (!isEditing.value) void focusButton();
}

function handleInput(value: string | number) {
  draft.value = String(value);
  problem.value = null;
}
</script>

<template>
  <form
    v-if="isEditing"
    ref="formRef"
    class="w-60 min-w-0"
    @submit.prevent="handleEnter"
  >
    <Input
      size="sm"
      autocomplete="off"
      :maxlength="CATEGORY_NAME_MAX_LENGTH"
      :aria-label="t('email.settings.categories.rename', { name: props.name })"
      :aria-invalid="problem ? true : undefined"
      :aria-describedby="problem ? props.errorId : undefined"
      :model-value="draft"
      @update:model-value="handleInput"
      @blur="commit"
    />
  </form>
  <button
    v-else
    ref="buttonRef"
    type="button"
    data-slot="category-name"
    class="min-w-0 truncate rounded-sm text-left text-body font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    :aria-label="t('email.settings.categories.rename', { name: props.name })"
    @click="startEditing"
  >
    {{ props.name }}
  </button>
</template>
