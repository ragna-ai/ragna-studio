<script setup lang="ts">
import { Button } from '~/components/ui/button';
import type { AutosaveStatus } from '~/composables/autosave/autosave-queue';
import EmailCategoryNewBox from '~/features/email/components/EmailCategoryNewBox.vue';
import EmailCategoryRow from '~/features/email/components/EmailCategoryRow.vue';
import { useGetEmailCategories } from '~/features/email/composables/useEmailCategoryApi';
import { categorySaveState } from '~/features/email/lib/categories/category-save-state';
import type { CategorySaveState } from '~/features/email/lib/categories/category-save-state';

// Emits
const emit = defineEmits<{
  'save-state': [CategorySaveState | undefined];
  /** The new box was closed or the last category deleted. */
  'focus-add': [];
}>();

// Models
const isAdding = defineModel<boolean>('isAdding', { required: true });

// Refs
const saveStatuses = ref<Record<string, AutosaveStatus>>({});
const createdId = ref<string>();
const rootRef = useTemplateRef<HTMLDivElement>('rootRef');
let focusedBeforeUpdate: HTMLElement | null = null;

// Composables
const { t } = useI18n();
const { whenClosed } = useConfirmDialog();
const { data, errorUpdateCount, isFetching, refetch } = useGetEmailCategories();

// Computed
const categories = computed(() => data.value?.categories ?? []);
const saveState = computed(() =>
  categorySaveState(
    categories.value.map((category) => saveStatuses.value[category.id]),
  ),
);

// Not `isError`: a retry without data resets it, and the message has to stay meanwhile.
const hasLoadFailed = computed(() => !data.value && errorUpdateCount.value > 0);

// Functions
function namesExcept(categoryId: string): string[] {
  return categories.value
    .filter((category) => category.id !== categoryId)
    .map((category) => category.name);
}

function focusName(categoryId: string) {
  rootRef.value
    ?.querySelector<HTMLElement>(
      `[data-category-id="${categoryId}"] [data-slot="category-name"]`,
    )
    ?.focus();
}

function handleCancel() {
  isAdding.value = false;
  emit('focus-add');
}

function handleCreated(categoryId: string) {
  isAdding.value = false;
  createdId.value = categoryId;
}

/** To the next box, else the one before it, else "Add category". */
async function handleDeleted(categoryId: string) {
  const index = categories.value.findIndex(({ id }) => id === categoryId);
  const neighbour = categories.value[index + 1] ?? categories.value[index - 1];
  await whenClosed();
  if (neighbour) focusName(neighbour.id);
  else emit('focus-add');
}

// Hooks
watch(saveState, (state) => emit('save-state', state), { immediate: true });

// The new category's box only exists once the list has it.
watch(
  [createdId, categories],
  ([categoryId]) => {
    if (!categories.value.some(({ id }) => id === categoryId)) return;
    if (categoryId) focusName(categoryId);
    createdId.value = undefined;
  },
  { flush: 'post' },
);

// The list is sorted by name, and moving a box takes the focus out of it.
onBeforeUpdate(() => {
  const active = document.activeElement;
  focusedBeforeUpdate =
    active instanceof HTMLElement && rootRef.value?.contains(active)
      ? active
      : null;
});

onUpdated(() => {
  if (!focusedBeforeUpdate?.isConnected) return;
  if (document.activeElement === document.body) focusedBeforeUpdate.focus();
});
</script>

<template>
  <div ref="rootRef">
    <ul v-if="isAdding || categories.length > 0" class="flex flex-col gap-3">
      <EmailCategoryNewBox
        v-if="isAdding"
        :used-names="categories.map((category) => category.name)"
        @created="handleCreated"
        @cancel="handleCancel"
      />
      <EmailCategoryRow
        v-for="category in categories"
        :key="category.id"
        :category="category"
        :other-names="namesExcept(category.id)"
        @save-status="(status) => (saveStatuses[category.id] = status)"
        @deleted="handleDeleted(category.id)"
      />
    </ul>
    <p v-else-if="data" class="text-body text-muted-foreground">
      {{ t('email.settings.categories.empty') }}
    </p>
    <div v-else-if="hasLoadFailed" class="flex items-center gap-3">
      <p role="alert" class="text-body text-muted-foreground">
        {{ t('email.settings.categories.loadFailed') }}
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        :loading="isFetching"
        @click="refetch()"
      >
        {{ t('common.tryAgain') }}
      </Button>
    </div>
  </div>
</template>
