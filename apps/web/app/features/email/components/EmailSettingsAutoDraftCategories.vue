<script setup lang="ts">
import { Button } from '~/components/ui/button';
import { useGetEmailCategories } from '~/features/email/composables/useEmailCategoryApi';

// Composables
const { t } = useI18n();
const { data } = useGetEmailCategories();

// Computed
/** Empty while the categories load, so "None yet" never flashes. */
const summary = computed(() => {
  if (!data.value) return '';
  const names = data.value.categories
    .filter((category) => category.autoDraft)
    .map((category) => category.name);
  return names.join(', ') || t('email.settings.drafts.categories.none');
});
</script>

<template>
  <div>
    <p class="text-small font-medium">
      {{ t('email.settings.drafts.categories.label') }}
    </p>
    <div class="mt-1.5 flex items-center gap-2">
      <p class="min-w-0 flex-1 text-body wrap-break-word">{{ summary }}</p>
      <Button as-child variant="outline" size="sm">
        <NuxtLinkLocale to="/settings/mail/categories">
          {{ t('email.settings.drafts.categories.edit') }}
        </NuxtLinkLocale>
      </Button>
    </div>
  </div>
</template>
