<script setup lang="ts">
defineProps<{
  title: string | undefined | null;
  subtitle?: string;
}>();
</script>

<template>
  <header
    class="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 md:flex-nowrap"
  >
    <div class="flex min-w-0 flex-1 flex-col gap-1.5">
      <!-- min-h-8 matches the button height, so title and buttons share a centre line. -->
      <div class="flex min-h-8 items-center">
        <!-- Pages that show a breadcrumb trail (e.g. a detail page's parent
             list + its own name) pass #title to replace the plain <h1> with
             it, in place, so no extra bar/row is added. -->
        <slot name="title">
          <h1 class="min-w-0 text-title font-semibold">
            {{ title ?? '' }}
          </h1>
        </slot>
      </div>
      <p v-if="subtitle" class="max-w-prose text-body text-muted-foreground">
        {{ subtitle }}
      </p>
    </div>
    <div class="flex shrink-0 gap-2">
      <slot name="button" />
    </div>
  </header>
</template>
