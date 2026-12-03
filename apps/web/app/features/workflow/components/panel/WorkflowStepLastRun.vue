<script setup lang="ts">
import type { WorkflowStepStatus } from '@repo/workflow';
import MessageResponse from '~/components/ai-elements/message/MessageResponse.vue';
import type { BadgeVariants } from '~/components/ui/badge';
import Spinner from '~/components/ui/spinner/Spinner.vue';
import type { WorkflowRunStep } from '~/features/workflow/types';

// Imports

interface Props {
  step: WorkflowRunStep | undefined;
  isLoading: boolean;
}

// Props
defineProps<Props>();

const BADGE_VARIANT: Record<WorkflowStepStatus, BadgeVariants['variant']> = {
  pending: 'neutral',
  running: 'agent',
  completed: 'success',
  failed: 'danger',
  skipped: 'neutral',
};

const STATUSES_WITH_DOT: readonly WorkflowStepStatus[] = [
  'completed',
  'failed',
];

// Composables
const { formatShortDateTime } = useDateTimeFormat();
const { t } = useI18n();
</script>

<template>
  <p v-if="isLoading" class="text-small text-muted-foreground">
    {{ t('workflow.panel.lastRun.loading') }}
  </p>
  <p v-else-if="!step" class="text-small text-muted-foreground">
    {{ t('workflow.panel.lastRun.didNotRun') }}
  </p>
  <template v-else>
    <div class="flex items-center gap-3">
      <Badge :variant="BADGE_VARIANT[step.status]">
        <span
          v-if="STATUSES_WITH_DOT.includes(step.status)"
          class="size-1.5 rounded-full bg-current"
          aria-hidden="true"
        />
        <Spinner v-if="step.status === 'running'" class="size-3" />
        {{ t(`workflow.status.${step.status}`) }}
      </Badge>
      <span v-if="step.startedAt" class="text-small text-muted-foreground">
        {{
          t('workflow.panel.lastRun.startedAt', {
            time: formatShortDateTime(step.startedAt),
          })
        }}
      </span>
    </div>

    <Alert v-if="step.error" variant="destructive">
      <AlertDescription>{{ step.error }}</AlertDescription>
    </Alert>

    <div v-if="step.output" class="space-y-2">
      <Label>{{ t('workflow.panel.lastRun.output') }}</Label>
      <div
        class="max-h-[40vh] overflow-y-auto rounded-md border bg-surface-subtle px-3 py-2.5 text-small"
      >
        <MessageResponse :content="step.output" class="text-small" />
      </div>
    </div>
  </template>
</template>
