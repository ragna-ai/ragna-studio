<script setup lang="ts">
import EmailPrivateWorkspaceGate from '~/features/email/components/EmailPrivateWorkspaceGate.vue';
</script>

<template>
  <PagePanel fill>
    <!-- An empty slot would make PagePanel fall back to its own top bar. -->
    <template #header><span hidden /></template>
    <EmailPrivateWorkspaceGate>
      <slot />
    </EmailPrivateWorkspaceGate>
  </PagePanel>
</template>
