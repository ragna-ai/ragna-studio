<script setup lang="ts">
interface Props {
  crumbs: PageCrumb[];
  /** The centre is hidden while a panel covers the right of the page. */
  isCentreHidden: boolean;
}

// Props
defineProps<Props>();
</script>

<template>
  <header
    :aria-label="$t('nav.topBar.label')"
    class="grid h-topbar shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 px-topbar-x"
  >
    <div class="flex min-w-0 items-center gap-2">
      <NavSideToggle />
      <div class="h-4 w-px shrink-0 bg-border" aria-hidden="true" />
      <div class="ml-3 flex min-w-0 items-center">
        <NavBreadcrumb :crumbs="crumbs" />
      </div>
    </div>
    <div class="flex min-w-0 items-center justify-center gap-3">
      <slot v-if="!isCentreHidden" name="centre" />
    </div>
    <div class="flex items-center justify-end gap-2">
      <slot name="right" />
    </div>
  </header>
</template>
