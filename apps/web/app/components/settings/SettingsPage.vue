<script setup lang="ts">
interface SettingsPageProps {
  title: string;
  description: string;
}

defineProps<SettingsPageProps>();
</script>

<template>
  <div class="px-page pt-10 pb-10">
    <div class="max-w-160">
      <div class="relative">
        <h1 class="text-title font-semibold">{{ title }}</h1>
        <!-- Out of the flow, so the actions never move the title. -->
        <div class="absolute inset-y-0 right-0 flex items-center gap-3">
          <slot name="actions" />
        </div>
      </div>
      <p class="mt-1.5 text-body text-muted-foreground">{{ description }}</p>
      <div class="mt-8">
        <slot />
      </div>
    </div>
  </div>
</template>
