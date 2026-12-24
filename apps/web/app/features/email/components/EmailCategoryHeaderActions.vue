<script setup lang="ts">
import { Button } from '~/components/ui/button';
import { useGetEmailCategories } from '~/features/email/composables/useEmailCategoryApi';
import type { CategorySaveState } from '~/features/email/lib/categories/category-save-state';

// Props
const props = defineProps<{
  saveState: CategorySaveState | undefined;
  isAdding: boolean;
}>();

// Emits
const emit = defineEmits<{ add: [] }>();

// Refs
const rootRef = useTemplateRef<HTMLDivElement>('rootRef');

// Composables
const { t } = useI18n();
// A new name is checked against the list, so adding waits for it.
const { data } = useGetEmailCategories();

// Functions
function focusAddButton() {
  rootRef.value?.querySelector('button')?.focus();
}

defineExpose({ focusAddButton });
</script>

<template>
  <div ref="rootRef" class="flex items-center gap-3">
    <div role="status" class="text-caption text-muted-foreground">
      <span v-if="props.saveState === 'saving'">
        {{ t('email.settings.categories.saving') }}
      </span>
      <span
        v-else-if="props.saveState === 'saved'"
        class="flex items-center gap-1"
      >
        <Icon name="hugeicons:checkmark-circle-02" class="size-3.5 shrink-0" />
        {{ t('common.saveStatus.saved') }}
      </span>
    </div>
    <Button
      type="button"
      variant="outline"
      leading-icon="hugeicons:plus-sign"
      :disabled="props.isAdding || !data"
      @click="emit('add')"
    >
      {{ t('email.settings.categories.add') }}
    </Button>
  </div>
</template>
