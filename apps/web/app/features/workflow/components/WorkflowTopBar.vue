<script setup lang="ts">
interface Props {
  crumbs: PageCrumb[];
}

// Props
defineProps<Props>();
</script>

<template>
  <header
    :aria-label="$t('nav.topBar.label')"
    class="grid h-topbar shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b pr-4 pl-page"
  >
    <div class="flex min-w-0 items-center gap-2">
      <NavBreadcrumb :crumbs="crumbs" />
    </div>
    <div class="flex min-w-0 items-center justify-center gap-3">
      <slot name="centre" />
    </div>
    <div class="flex items-center justify-end gap-2">
      <slot name="right" />
    </div>
  </header>
</template>
