<script setup lang="ts">
import EmailPrivateWorkspaceGate from '~/features/email/components/EmailPrivateWorkspaceGate.vue';
import { useGetEmailAccount } from '~/features/email/composables/useEmailAccountApi';
import { usePersonalWorkspace } from '~/features/workspace/composables/usePersonalWorkspace';

// Composables
const { isPersonalActive } = usePersonalWorkspace();
const { data } = useGetEmailAccount({ enabled: isPersonalActive });

// Computed
// Connected mail draws a header per pane; every other state keeps the top bar.
const hasMailPanes = computed(
  () => isPersonalActive.value && data.value?.connected === true,
);
</script>

<template>
  <PagePanel :fill="hasMailPanes">
    <template #header>
      <NavTopBar v-if="!hasMailPanes" />
      <!-- An empty slot would make PagePanel fall back to its own top bar. -->
      <span v-else hidden />
    </template>
    <EmailPrivateWorkspaceGate>
      <slot />
    </EmailPrivateWorkspaceGate>
  </PagePanel>
</template>
