<script setup lang="ts">
import { WORKFLOW_RUN_INPUT_MAX_LENGTH } from '@repo/utils/field-schemas';
import { useCreateWorkflowRun } from '~/features/workflow/composables/useWorkflowApi';
import type { Workflow } from '~/features/workflow/types';

// Imports

interface Props {
  workflow: Workflow;
  hasUnpublishedChanges: boolean;
  /** Saves and publishes the draft. Resolves false when that did not happen. */
  publishDraft: () => Promise<boolean>;
}

// Props
const props = defineProps<Props>();

// Refs
const open = defineModel<boolean>('open', { default: false });
const input = ref('');
const isPublishing = ref(false);
const inputErrorId = useId();

// Composables
const { mutateAsync: createRun, isPending: isCreatingRun } =
  useCreateWorkflowRun(() => props.workflow.id);
const { n, t } = useI18n();

// Computed
const isPublished = computed(() => props.workflow.publishedDefinition !== null);
const isBusy = computed(() => isPublishing.value || isCreatingRun.value);
// Trimmed, like the value that is sent.
const isInputTooLong = computed(
  () => input.value.trim().length > WORKFLOW_RUN_INPUT_MAX_LENGTH,
);
const isRunDisabled = computed(() => isBusy.value || isInputTooLong.value);

// Functions
async function startRun() {
  const response = await createRun(input.value.trim() || undefined);
  open.value = false;
  input.value = '';
  await navigateTo(`/workflow/${props.workflow.id}/run/${response.run.id}`);
}

async function handleRun() {
  try {
    await startRun();
  } catch {
    // createRun's onError already surfaced a toast; keep the dialog open.
  }
}

async function handlePublishAndRun() {
  isPublishing.value = true;
  try {
    const isPublishedNow = await props.publishDraft();
    if (!isPublishedNow) {
      // A blocked publish selects the invalid step behind the dialog.
      open.value = false;
      return;
    }
  } finally {
    isPublishing.value = false;
  }
  await handleRun();
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="gap-4" :show-close-button="hasUnpublishedChanges">
      <DialogHeader>
        <DialogTitle>{{ t('workflow.runDialog.title') }}</DialogTitle>
        <DialogDescription>
          {{ t('workflow.runDialog.subtitle') }}
        </DialogDescription>
      </DialogHeader>

      <Alert v-if="hasUnpublishedChanges" variant="warning">
        <Icon data-slot="alert-icon" name="hugeicons:alert-02" />
        <AlertTitle>{{ t('workflow.editor.unpublishedChanges') }}</AlertTitle>
        <AlertDescription>
          {{
            isPublished
              ? t('workflow.runDialog.unpublishedChangesPublished')
              : t('workflow.runDialog.unpublishedChangesUnpublished')
          }}
        </AlertDescription>
      </Alert>

      <div class="flex flex-col gap-1.5">
        <Label for="workflow-run-input" class="leading-5">{{
          t('workflow.runDialog.inputLabel')
        }}</Label>
        <Textarea
          id="workflow-run-input"
          v-model="input"
          class="h-28 resize-none"
          :aria-invalid="isInputTooLong"
          :aria-describedby="isInputTooLong ? inputErrorId : undefined"
        />
        <p
          v-if="isInputTooLong"
          :id="inputErrorId"
          role="alert"
          class="text-small text-destructive"
        >
          {{ t('common.maxLength', { max: n(WORKFLOW_RUN_INPUT_MAX_LENGTH) }) }}
        </p>
        <p v-else class="text-small text-muted-foreground">
          {{ t('workflow.runDialog.inputHint') }}
        </p>
      </div>

      <DialogFooter>
        <template v-if="hasUnpublishedChanges">
          <Button
            v-if="isPublished"
            variant="outline"
            :disabled="isRunDisabled"
            @click="handleRun"
          >
            {{ t('workflow.runDialog.runPublished') }}
          </Button>
          <Button
            :disabled="isRunDisabled"
            :loading="isBusy"
            @click="handlePublishAndRun"
          >
            {{ t('workflow.runDialog.publishAndRun') }}
          </Button>
        </template>
        <template v-else>
          <Button variant="outline" @click="open = false">
            {{ t('common.cancel') }}
          </Button>
          <Button
            :disabled="isRunDisabled"
            :loading="isBusy"
            @click="handleRun"
          >
            {{ t('common.run') }}
          </Button>
        </template>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
