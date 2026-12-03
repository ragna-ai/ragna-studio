<script setup lang="ts">
import SidePanelLayout from '~/components/side-panel/SidePanelLayout.vue';
import WorkflowSaveStatus from '~/features/workflow/components/WorkflowSaveStatus.vue';
import type { WorkflowSaveState } from '~/features/workflow/composables/useWorkflowAutosave';
import WorkflowDeleteDialog from '~/features/workflow/components/WorkflowDeleteDialog.vue';

// Imports

interface Props {
  /** The last saved name; the panel's meta line shows it, not the draft. */
  savedName: string;
  saveState: WorkflowSaveState;
  /** Counts the runs the delete dialog names; unknown until the runs are loaded. */
  runCount?: number;
  createdAt: string;
  updatedAt: string;
}

// Props
defineProps<Props>();

// Emits
const emit = defineEmits<{
  (e: 'delete'): void;
  (e: 'retry'): void;
}>();

// Refs
const name = defineModel<string>('name', { required: true });
const description = defineModel<string>('description', { required: true });
const nameFieldId = useId();
const descriptionFieldId = useId();
const isDeleteOpen = ref(false);

// Composables
const { t } = useI18n();
const { formatShortDate, formatShortDateTime } = useDateTimeFormat();

// Computed
const isNameMissing = computed(() => name.value.trim() === '');
</script>

<template>
  <SidePanelLayout :title="t('workflow.editor.settingsTitle')">
    <template #meta>{{ savedName }}</template>

    <div class="flex flex-col gap-6">
      <div class="space-y-2">
        <Label :for="nameFieldId">{{ t('common.name') }}</Label>
        <Input
          :id="nameFieldId"
          v-model="name"
          autocomplete="off"
          :aria-invalid="isNameMissing"
        />
        <p v-if="isNameMissing" class="text-small text-destructive">
          {{ t('common.nameRequired') }}
        </p>
      </div>
      <div class="space-y-2">
        <Label :for="descriptionFieldId">{{ t('common.description') }}</Label>
        <Textarea
          :id="descriptionFieldId"
          v-model="description"
          class="h-20 resize-none"
          :placeholder="t('common.descriptionPlaceholder')"
        />
        <p class="text-small text-muted-foreground">
          {{ t('workflow.settings.descriptionHint') }}
        </p>
      </div>
      <p class="text-small text-muted-foreground">
        {{
          t('workflow.settings.dates', {
            created: formatShortDate(createdAt),
            changed: formatShortDateTime(updatedAt),
          })
        }}
      </p>
    </div>

    <template #footer>
      <Button
        variant="ghost"
        leading-icon="hugeicons:delete-02"
        @click="isDeleteOpen = true"
      >
        {{ t('workflow.settings.delete') }}
      </Button>
      <div class="ml-auto">
        <WorkflowSaveStatus
          :state="saveState"
          :has-unpublished-changes="false"
          :steps-needing-attention="0"
          :blocked-detail="t('common.nameRequired')"
          always-show-text
          @retry="emit('retry')"
        />
      </div>
    </template>
  </SidePanelLayout>
  <WorkflowDeleteDialog
    v-model:open="isDeleteOpen"
    :name="savedName"
    :run-count="runCount"
    @confirm="emit('delete')"
  />
</template>
