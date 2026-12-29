<script setup lang="ts">
interface BrandLogoProps {
  textVisible?: boolean;
}

withDefaults(defineProps<BrandLogoProps>(), { textVisible: true });
</script>

<template>
  <NuxtLinkLocale
    to="/"
    class="flex h-8 items-center gap-2"
    :class="textVisible ? 'pl-2' : 'justify-center'"
    aria-label="RAGNA Studio"
  >
    <img src="/favicon.png" alt="" class="size-5 shrink-0" />
    <span v-if="textVisible" class="truncate text-sm font-semibold">
      RAGNA Studio
    </span>
  </NuxtLinkLocale>
</template>
