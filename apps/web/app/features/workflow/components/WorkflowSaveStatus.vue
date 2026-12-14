<script setup lang="ts">
import type { AutosaveStatus } from '~/composables/autosave/autosave-queue';

// Imports

interface Props {
  state: AutosaveStatus;
  hasUnpublishedChanges: boolean;
  /** Steps with a problem; the steps are not saved while there are any. */
  stepsNeedingAttention: number;
  /** Explains a `blocked` state that isn't about steps, e.g. an empty name. */
  blockedDetail?: string;
  /** Keep the text next to the icon at every width. The top bar drops it when space is short. */
  alwaysShowText?: boolean;
}

// Props
const props = withDefaults(defineProps<Props>(), {
  blockedDetail: undefined,
  alwaysShowText: false,
});

// Emits
const emit = defineEmits<{
  (e: 'retry'): void;
  (e: 'show-invalid-step'): void;
}>();

// Composables
const { t } = useI18n();

// Computed
const detail = computed(
  () =>
    props.blockedDetail ??
    (props.stepsNeedingAttention > 0
      ? t(
          'workflow.editor.stepsNeedAttention',
          { count: props.stepsNeedingAttention },
          props.stepsNeedingAttention,
        )
      : t('workflow.editor.workflowNeedsAttention')),
);
// The bar shows the short text; the tooltip and the accessible name carry the rest.
const label = computed(() => {
  switch (props.state) {
    case 'saving':
      return t('workflow.editor.saving');
    case 'failed':
    case 'blocked':
      return t('workflow.editor.notSaved');
    case 'saved':
      return props.hasUnpublishedChanges
        ? t('workflow.editor.unpublishedChanges')
        : t('workflow.editor.saved');
  }
});
const tooltipText = computed(() =>
  props.state === 'blocked' ? detail.value : label.value,
);
const accessibleName = computed(() =>
  props.state === 'blocked'
    ? `${t('workflow.editor.notSaved')}: ${detail.value}`
    : label.value,
);
const iconName = computed(() => {
  if (props.state === 'saving') {
    return 'hugeicons:loading-03';
  }
  if (props.state === 'saved' && !props.hasUnpublishedChanges) {
    return 'hugeicons:checkmark-circle-02';
  }
  if (props.state === 'failed') {
    return 'hugeicons:alert-circle';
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
// One threshold for every label, sized for the longest (German) one: the text shows in full or
// drops to the icon, never an ellipsis. The tooltip keeps the text. The pill is the container
// (see WorkflowCanvasSummary).
const textClass = computed(() =>
  props.alwaysShowText
    ? 'truncate'
    : 'whitespace-nowrap max-lg:sr-only @max-[17.5rem]/pill:sr-only',
);
</script>

<template>
  <TooltipProvider>
    <div class="flex min-w-0 items-center gap-2">
      <!-- Remount when the trigger element changes, or the tooltip stays anchored to the removed one. -->
      <Tooltip :key="state === 'blocked' ? 'button' : 'text'">
        <TooltipTrigger as-child>
          <Button
            v-if="state === 'blocked'"
            variant="ghost"
            size="sm"
            class="h-auto min-w-0 gap-1 px-0 text-caption font-normal hover:bg-transparent"
            :class="toneClass"
            :aria-label="accessibleName"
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
            :aria-label="accessibleName"
          >
            <Icon :name="iconName" class="size-3.5 shrink-0" />
            <span :class="textClass">{{ label }}</span>
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom" :side-offset="4">{{
          tooltipText
        }}</TooltipContent>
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
