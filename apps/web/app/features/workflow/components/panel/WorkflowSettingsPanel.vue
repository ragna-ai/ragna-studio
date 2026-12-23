<script setup lang="ts">
import { WORKFLOW_DESCRIPTION_MAX_LENGTH } from '@repo/utils/field-schemas';
import SidePanelLayout from '~/components/side-panel/SidePanelLayout.vue';
import WorkflowSaveStatus from '~/features/workflow/components/WorkflowSaveStatus.vue';
import type { AutosaveStatus } from '~/composables/autosave/autosave-queue';
import WorkflowDeleteDialog from '~/features/workflow/components/WorkflowDeleteDialog.vue';

// Imports

interface Props {
  /** The last saved name; the panel's meta line shows it, not the draft. */
  savedName: string;
  saveState: AutosaveStatus;
  /** Why the draft isn't saved while `saveState` is `blocked`. */
  blockedDetail?: string;
  /** Counts the runs the delete dialog names; unknown until the runs are loaded. */
  runCount?: number;
  createdAt: string;
  updatedAt: string;
}

// Props
withDefaults(defineProps<Props>(), {
  runCount: undefined,
  blockedDetail: undefined,
});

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
const descriptionErrorId = useId();
const isDeleteOpen = ref(false);

// Composables
const { n, t } = useI18n();
const { formatShortDate, formatShortDateTime } = useDateTimeFormat();

// Computed
const isNameMissing = computed(() => name.value.trim() === '');
const isDescriptionTooLong = computed(
  () => description.value.trim().length > WORKFLOW_DESCRIPTION_MAX_LENGTH,
);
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
          :aria-invalid="isDescriptionTooLong"
          :aria-describedby="
            isDescriptionTooLong ? descriptionErrorId : undefined
          "
        />
        <p
          v-if="isDescriptionTooLong"
          :id="descriptionErrorId"
          class="text-small text-destructive"
        >
          {{
            t('common.maxLength', { max: n(WORKFLOW_DESCRIPTION_MAX_LENGTH) })
          }}
        </p>
        <p v-else class="text-small text-muted-foreground">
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
          :blocked-detail="blockedDetail"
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
