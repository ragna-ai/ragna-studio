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
      <h1 class="text-title font-semibold">{{ title }}</h1>
      <p class="mt-1.5 text-body text-muted-foreground">{{ description }}</p>
      <div class="mt-8">
        <slot />
      </div>
    </div>
  </div>
</template>
