<script setup lang="ts">
import { Button } from '~/components/ui/button';
import { Textarea } from '~/components/ui/textarea';
import type { AutosaveStatus } from '~/composables/autosave/autosave-queue';
import { autosaveKeys } from '~/composables/autosave/autosave-keys';
import { useAutosave } from '~/composables/autosave/useAutosave';
import EmailCategoryColorPicker from '~/features/email/components/EmailCategoryColorPicker.vue';
import EmailCategoryDraftSwitch from '~/features/email/components/EmailCategoryDraftSwitch.vue';
import EmailCategoryName from '~/features/email/components/EmailCategoryName.vue';
import EmailCategoryNameProblem from '~/features/email/components/EmailCategoryNameProblem.vue';
import {
  useAutosaveEmailCategoryDescription,
  useDeleteEmailCategory,
  useUpdateEmailCategory,
} from '~/features/email/composables/useEmailCategoryApi';
import type { CategoryNameProblem } from '~/features/email/lib/categories/category-name';
import type { EmailCategory } from '~/features/email/types';

// Props
const props = defineProps<{
  category: EmailCategory;
  /** The names of the other categories. */
  otherNames: readonly string[];
}>();

// Emits
const emit = defineEmits<{
  'save-status': [AutosaveStatus];
  deleted: [];
}>();

// Refs
const nameProblem = ref<CategoryNameProblem | null>(null);

// Composables
const { t } = useI18n();
const nameErrorId = useId();
const { confirm } = useConfirmDialog();
const { mutate: updateCategory } = useUpdateEmailCategory(props.category.id);
const { mutateAsync: saveDescription } = useAutosaveEmailCategoryDescription(
  toRef(() => props.category.id),
);
const { mutateAsync: deleteCategory } = useDeleteEmailCategory();
const { restoredValue, status, markChanged, saveNow, discardAndStop } =
  useAutosave<string>({
    autosaveKey: autosaveKeys.emailCategoryDescription(props.category.id),
    getItemName: () => props.category.name,
    getValue: () => description.value,
    save: (value) =>
      saveDescription({ categoryId: props.category.id, description: value }),
  });

const description: Ref<string> = ref(
  restoredValue ?? props.category.description,
);

// Functions
function handleDescriptionInput(value: string) {
  description.value = value;
  markChanged();
}

async function handleDelete() {
  const confirmed = await confirm({
    title: t('email.settings.categories.deleteConfirmTitle', {
      name: props.category.name,
    }),
    message: t('email.settings.categories.deleteConfirmMessage'),
    confirmLabel: t('email.settings.categories.deleteConfirm'),
    cancelLabel: t('common.cancel'),
    variant: 'destructive',
  });
  if (!confirmed) return;
  try {
    await deleteCategory(props.category.id);
  } catch {
    // The mutation already surfaced a toast; the row keeps saving.
    return;
  }
  discardAndStop();
  emit('deleted');
}

// Hooks
watch(
  status,
  (next, previous) => {
    // A fresh autosave reads "saved" although nothing was saved yet.
    if (previous === undefined && next === 'saved') return;
    emit('save-status', next);
  },
  { immediate: true },
);
</script>

<template>
  <li
    :data-category-id="props.category.id"
    class="rounded-lg border bg-background p-3.75"
  >
    <div class="flex h-7 items-center gap-2">
      <div class="flex min-w-0 flex-1 items-center gap-1">
        <EmailCategoryColorPicker
          :color="props.category.color"
          :label="
            t('email.settings.categories.changeColorOf', {
              name: props.category.name,
            })
          "
          @select="(color) => updateCategory({ color })"
        />
        <EmailCategoryName
          v-model:problem="nameProblem"
          :name="props.category.name"
          :other-names="props.otherNames"
          :error-id="nameErrorId"
          @rename="(name) => updateCategory({ name })"
        />
      </div>
      <EmailCategoryDraftSwitch
        :model-value="props.category.autoDraft"
        :aria-name="
          t('email.settings.categories.draftRepliesFor', {
            name: props.category.name,
          })
        "
        @update:model-value="(autoDraft) => updateCategory({ autoDraft })"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        class="text-icon"
        :aria-label="
          t('email.settings.categories.delete', { name: props.category.name })
        "
        @click="handleDelete"
      >
        <Icon name="hugeicons:delete-02" />
      </Button>
    </div>
    <EmailCategoryNameProblem
      v-if="nameProblem"
      :id="nameErrorId"
      :problem="nameProblem"
      class="mt-1.5 pl-8"
    />
    <Textarea
      :model-value="description"
      :placeholder="t('email.settings.categories.descriptionPlaceholder')"
      :aria-label="
        t('email.settings.categories.descriptionOf', {
          name: props.category.name,
        })
      "
      class="mt-3"
      @update:model-value="(value) => handleDescriptionInput(String(value))"
    />
    <Button
      v-if="status === 'failed'"
      variant="link"
      size="sm"
      class="mt-2 h-auto gap-1 px-0 text-caption text-destructive"
      @click="saveNow"
    >
      <Icon name="hugeicons:alert-circle" class="size-3.5" />
      {{ t('common.saveStatus.failed') }}
    </Button>
  </li>
</template>
