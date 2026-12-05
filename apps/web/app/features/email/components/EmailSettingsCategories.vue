<script setup lang="ts">
import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '~/components/ui/card';
import EmailCategoryRow from '~/features/email/components/EmailCategoryRow.vue';
import {
  useCreateEmailCategory,
  useGetEmailCategories,
} from '~/features/email/composables/useEmailCategoryApi';

const DEFAULT_COLOR = '#78716c';

// Composables
const { t } = useI18n();
const { data } = useGetEmailCategories();
const { mutate: createCategory, isPending: isCreating } =
  useCreateEmailCategory();

// Refs
const newName = ref('');
const newColor = ref(DEFAULT_COLOR);

// Computed
const categories = computed(() => data.value?.categories ?? []);

// Functions
function handleCreate() {
  const name = newName.value.trim();
  if (!name) return;
  createCategory(
    { name, color: newColor.value },
    { onSuccess: () => (newName.value = '') },
  );
}
</script>

<template>
  <SettingsCard class="mx-auto w-full max-w-2xl">
    <CardHeader>
      <CardTitle>{{ t('email.settings.categories.title') }}</CardTitle>
      <CardDescription>{{
        t('email.settings.categories.subtitle')
      }}</CardDescription>
    </CardHeader>
    <CardContent class="space-y-4">
      <form class="flex items-center gap-2" @submit.prevent="handleCreate">
        <input
          v-model="newColor"
          type="color"
          class="h-9 w-10 shrink-0 cursor-pointer rounded-md border border-input"
          :aria-label="t('email.settings.categories.colorLabel')"
        />
        <Input
          v-model="newName"
          class="flex-1"
          :placeholder="t('email.settings.categories.namePlaceholder')"
          autocomplete="off"
        />
        <Button type="submit" size="icon" :disabled="isCreating">
          <Spinner v-if="isCreating" />
          <Icon v-else name="hugeicons:add-01" />
        </Button>
      </form>

      <Separator v-if="categories.length > 0" />

      <ul v-if="categories.length > 0" class="space-y-4">
        <EmailCategoryRow
          v-for="category in categories"
          :key="category.id"
          :category="category"
        />
      </ul>
      <p v-else class="text-sm text-muted-foreground">
        {{ t('email.settings.categories.empty') }}
      </p>
    </CardContent>
  </SettingsCard>
</template>
