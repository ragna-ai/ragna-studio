<script setup lang="ts">
import { Button } from '~/components/ui/button';
import EmailEmptyState from '~/features/email/components/EmailEmptyState.vue';
import { usePersonalWorkspace } from '~/features/workspace/composables/usePersonalWorkspace';
import { useWorkspaceScopeStore } from '~/features/workspace/stores/workspacescope.store';

/**
 * Renders the mail UI only while the private workspace is active.
 * Otherwise shows a hint with an explicit switch button (no auto-switch).
 */

// Composables
const { t } = useI18n();
const { selectWorkspace } = useWorkspaceScopeStore();
const { personalWorkspaceId, isPersonalActive, isLoading } =
  usePersonalWorkspace();

// Functions
function switchToPersonalWorkspace() {
  selectWorkspace(personalWorkspaceId.value);
}
</script>

<template>
  <slot v-if="isPersonalActive" />
  <EmailEmptyState
    v-else-if="!isLoading"
    class="max-w-md"
    icon="hugeicons:user-lock-01"
    heading-tag="h2"
    :title="t('email.privateWorkspace.title')"
    :description="t('email.privateWorkspace.description')"
  >
    <template v-if="personalWorkspaceId" #actions>
      <Button type="button" @click="switchToPersonalWorkspace">
        {{ t('email.privateWorkspace.switch') }}
      </Button>
    </template>
  </EmailEmptyState>
</template>
