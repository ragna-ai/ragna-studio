<script setup lang="ts">
import type { WorkflowSaveState } from '~/features/workflow/composables/useWorkflowAutosave';

// Imports

interface Props {
  state: WorkflowSaveState;
  hasUnpublishedChanges: boolean;
  /** Steps with a problem; the steps are not saved while there are any. */
  stepsNeedingAttention: number;
}

// Props
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  (e: 'retry'): void;
  (e: 'show-invalid-step'): void;
}>();

// Composables
const { t } = useI18n();

// Computed
const label = computed(() => {
  switch (props.state) {
    case 'saving':
      return t('workflow.editor.saving');
    case 'failed':
      return t('workflow.editor.notSaved');
    case 'blocked':
      return props.stepsNeedingAttention > 0
        ? t(
            'workflow.editor.notSavedStepsNeedAttention',
            { count: props.stepsNeedingAttention },
            props.stepsNeedingAttention,
          )
        : t('workflow.editor.notSavedWorkflowNeedsAttention');
    case 'saved':
      return props.hasUnpublishedChanges
        ? t('workflow.editor.unpublishedChanges')
        : t('workflow.editor.saved');
  }
});
const iconName = computed(() => {
  if (props.state === 'saving') {
    return 'hugeicons:loading-03';
  }
  if (props.state === 'saved' && !props.hasUnpublishedChanges) {
    return 'hugeicons:tick-02';
  }
  return 'hugeicons:alert-02';
});
const toneClass = computed(() => {
  if (props.state === 'failed') {
    return 'text-status-danger-fg';
  }
  if (props.state === 'blocked' || props.hasUnpublishedChanges) {
    return 'text-status-warn-fg';
  }
  return 'text-muted-foreground';
});
// Under lg the bar keeps the icon; the tooltip carries the text.
const textClass = 'truncate max-lg:sr-only';
</script>

<template>
  <TooltipProvider>
    <div class="flex min-w-0 items-center gap-2">
      <Tooltip>
        <TooltipTrigger as-child>
          <Button
            v-if="state === 'blocked'"
            variant="ghost"
            size="sm"
            class="h-auto min-w-0 gap-1 px-0 text-caption font-normal hover:bg-transparent"
            :class="toneClass"
            :aria-label="label"
            @click="emit('show-invalid-step')"
          >
            <Icon :name="iconName" class="size-3.5 shrink-0" />
            <span :class="textClass">{{ label }}</span>
          </Button>
          <span
            v-else
            class="flex min-w-0 items-center gap-1 text-caption"
            :class="toneClass"
            :role="state === 'saving' ? 'status' : undefined"
            :aria-label="label"
          >
            <Icon :name="iconName" class="size-3.5 shrink-0" />
            <span :class="textClass">{{ label }}</span>
          </span>
        </TooltipTrigger>
        <TooltipContent>{{ label }}</TooltipContent>
      </Tooltip>
      <Button
        v-if="state === 'failed'"
        variant="link"
        size="sm"
        class="h-auto shrink-0 px-0 text-caption"
        @click="emit('retry')"
      >
        {{ t('workflow.editor.retry') }}
      </Button>
    </div>
  </TooltipProvider>
</template>
