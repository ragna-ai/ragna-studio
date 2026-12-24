<script setup lang="ts">
import type { CategoryNameProblem } from '~/features/email/lib/categories/category-name';

// Props
const props = defineProps<{ problem: CategoryNameProblem }>();

// Composables
const { t } = useI18n();

// Computed
const message = computed(() =>
  props.problem === 'empty'
    ? t('email.settings.categories.nameEmpty')
    : t('email.settings.categories.nameDuplicate'),
);
</script>

<template>
  <p role="alert" class="flex gap-1.5 text-small text-destructive">
    <Icon name="hugeicons:alert-02" class="mt-0.5 size-4 shrink-0" />
    {{ message }}
  </p>
</template>
