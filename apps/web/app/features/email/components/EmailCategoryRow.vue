<script setup lang="ts">
import { Switch } from '~/components/ui/switch';
import { Textarea } from '~/components/ui/textarea';
import {
  useAutosaveEmailCategoryDescription,
  useDeleteEmailCategory,
  useUpdateEmailCategory,
} from '~/features/email/composables/useEmailCategoryApi';
import type { EmailCategory } from '~/features/email/types';
import { useAutosave } from '~/composables/autosave/useAutosave';

// Props
const props = defineProps<{ category: EmailCategory }>();

// Refs
const description = ref(props.category.description);

// Composables
const { t } = useI18n();
const { confirm } = useConfirmDialog();
const { mutate: updateCategory } = useUpdateEmailCategory();
const { mutateAsync: saveDescription } = useAutosaveEmailCategoryDescription(
  toRef(() => props.category.id),
);
const { mutateAsync: deleteCategory } = useDeleteEmailCategory();
const { markChanged, discardAndStop } = useAutosave({
  getValue: () => description.value,
  save: (value) =>
    saveDescription({ categoryId: props.category.id, description: value }),
});

// Functions
function handleDescriptionInput(value: string) {
  description.value = value;
  markChanged();
}

async function handleDelete() {
  const confirmed = await confirm({
    title: t('email.settings.categories.deleteConfirmTitle'),
    message: t('email.settings.categories.deleteConfirmMessage', {
      name: props.category.name,
    }),
    confirmLabel: t('common.delete'),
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
}
</script>

<template>
  <li class="space-y-2 rounded-md border p-3">
    <div class="flex items-center gap-2">
      <span
        class="size-3 shrink-0 rounded-full"
        :style="{ backgroundColor: category.color }"
      />
      <span class="flex-1 text-sm font-medium">{{ category.name }}</span>
      <div class="flex items-center gap-2">
        <Switch
          :id="`autodraft-${category.id}`"
          :model-value="category.autoDraft"
          @update:model-value="
            (value) =>
              updateCategory({ categoryId: category.id, autoDraft: value })
          "
        />
        <Label :for="`autodraft-${category.id}`" class="text-xs">
          {{ t('email.settings.categories.autoDraft') }}
        </Label>
      </div>
      <Button
        variant="ghost"
        size="icon"
        :aria-label="t('common.delete')"
        @click="handleDelete"
      >
        <Icon name="hugeicons:delete-02" class="text-destructive" />
      </Button>
    </div>
    <Textarea
      :model-value="description"
      :placeholder="t('email.settings.categories.descriptionPlaceholder')"
      rows="2"
      class="text-sm"
      @update:model-value="(value) => handleDescriptionInput(String(value))"
    />
  </li>
</template>
