<script setup lang="ts">
import { splitFileName } from '~/features/email/lib/file-name';

// Props
const props = defineProps<{ name: string }>();

// Computed
const parts = computed(() => splitFileName(props.name));
</script>

<template>
  <span class="relative flex min-w-0">
    <span class="sr-only" v-text="props.name" />
    <span
      aria-hidden="true"
      class="overflow-hidden text-ellipsis whitespace-pre"
      v-text="parts.stem"
    />
    <span
      aria-hidden="true"
      class="shrink-0 whitespace-pre"
      v-text="parts.extension"
    />
  </span>
</template>
