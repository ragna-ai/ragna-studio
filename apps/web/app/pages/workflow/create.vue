<script setup lang="ts">
// Bookmarks of the old create page open the list with the dialog.
await navigateTo(
  { path: '/workflow', query: { create: '1' } },
  { replace: true },
);
</script>

<template>
  <div />
</template>
