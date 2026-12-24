<script setup lang="ts">
defineProps<{ crumbs?: PageCrumb[] }>();
</script>

<template>
  <header
    :aria-label="$t('nav.topBar.label')"
    class="flex h-topbar shrink-0 items-center gap-2 px-topbar-x"
    :class="{ 'pl-page': !$slots.left }"
  >
    <div v-if="$slots.left" class="flex shrink-0 items-center gap-2">
      <slot name="left" />
    </div>
    <div class="flex min-w-0 items-center" :class="{ 'ml-3': $slots.left }">
      <slot>
        <NavBreadcrumb :crumbs="crumbs" />
      </slot>
    </div>
    <div class="ml-auto flex shrink-0 items-center gap-2">
      <slot name="right" />
    </div>
  </header>
</template>
