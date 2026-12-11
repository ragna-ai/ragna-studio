<script setup lang="ts">
defineProps<{
  title: string | undefined | null;
  subtitle?: string;
}>();
</script>

<template>
  <header class="flex flex-col gap-1.5">
    <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
      <!-- Pages that show a breadcrumb trail (e.g. a detail page's parent
           list + its own name) pass #title to replace the plain <h1> with
           it, in place, so no extra bar/row is added. -->
      <slot name="title">
        <h1 class="min-w-0 text-title font-semibold">
          {{ title ?? '' }}
        </h1>
      </slot>
      <div class="flex shrink-0 gap-2">
        <slot name="button" />
      </div>
    </div>
    <p v-if="subtitle" class="max-w-prose text-body text-muted-foreground">
      {{ subtitle }}
    </p>
  </header>
</template>
