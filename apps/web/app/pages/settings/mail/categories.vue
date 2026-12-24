<script setup lang="ts">
import EmailCategoryHeaderActions from '~/features/email/components/EmailCategoryHeaderActions.vue';
import EmailSettingsCategories from '~/features/email/components/EmailSettingsCategories.vue';
import EmailSettingsPageShell from '~/features/email/components/EmailSettingsPageShell.vue';
import type { CategorySaveState } from '~/features/email/lib/categories/category-save-state';

definePageMeta({ layout: 'settings' });

// Refs
const isAdding = ref(false);
const saveState = ref<CategorySaveState>();
const actionsRef = useTemplateRef('actionsRef');

// Composables
const { t } = useI18n();
useHead({ title: t('email.settings.categories.title') });

// Functions
async function focusAddButton() {
  // The button is disabled until the box is gone.
  await nextTick();
  actionsRef.value?.focusAddButton();
}
</script>

<template>
  <EmailSettingsPageShell
    :title="t('email.settings.categories.title')"
    :description="t('email.settings.categories.description')"
  >
    <template #actions>
      <EmailCategoryHeaderActions
        ref="actionsRef"
        :save-state="saveState"
        :is-adding="isAdding"
        @add="isAdding = true"
      />
    </template>
    <EmailSettingsCategories
      v-model:is-adding="isAdding"
      @save-state="(state) => (saveState = state)"
      @focus-add="focusAddButton"
    />
  </EmailSettingsPageShell>
</template>
