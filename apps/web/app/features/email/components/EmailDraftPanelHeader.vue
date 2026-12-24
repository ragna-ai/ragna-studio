<template>
  <div
    class="flex h-11 shrink-0 items-center gap-2 border-b bg-background px-4 text-small"
  >
    <div class="flex min-w-0 flex-1 items-center gap-2">
      <slot />
    </div>
    <div v-if="$slots.status" class="shrink-0">
      <slot name="status" />
    </div>
  </div>
</template>
