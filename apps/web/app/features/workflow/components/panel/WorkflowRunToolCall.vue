<script setup lang="ts">
import type { WorkflowToolCall } from '@repo/workflow';
import { Tool, ToolContent } from '~/components/ai-elements/tool';
import {
  formatDurationMs,
  humanizeToolName,
} from '~/features/workflow/lib/format-trace';

// Imports

interface Props {
  toolCall: WorkflowToolCall;
}

// Props
const props = defineProps<Props>();

// Composables
const { t, te } = useI18n();

// Computed
const isFailed = computed(() => !!props.toolCall.error);
const name = computed(() => {
  const key = `agent.tool.${props.toolCall.toolName}.label`;
  return te(key) ? t(key) : humanizeToolName(props.toolCall.toolName);
});
const input = computed(() => formatValue(props.toolCall.input));
const output = computed(() =>
  props.toolCall.output === undefined || props.toolCall.output === null
    ? null
    : formatValue(props.toolCall.output),
);

// Functions
// Tool input and output are opaque JSON from the AI SDK.
function formatValue(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}
</script>

<template>
  <Tool>
    <CollapsibleTrigger
      class="flex w-fit max-w-full items-center gap-2 py-1 text-left text-small"
    >
      <Icon
        :name="
          isFailed ? 'hugeicons:alert-circle' : 'hugeicons:checkmark-circle-02'
        "
        :class="
          isFailed ? 'size-4 text-status-danger' : 'size-4 text-status-ok'
        "
        role="img"
        :aria-label="
          isFailed
            ? t('workflow.runStep.toolFailed')
            : t('workflow.runStep.toolDone')
        "
      />
      <span
        :class="
          isFailed
            ? 'min-w-0 truncate'
            : 'min-w-0 truncate text-muted-foreground'
        "
        >{{ name }}</span
      >
      <span
        v-if="toolCall.durationMs !== undefined"
        class="text-caption text-muted-foreground"
      >
        {{ formatDurationMs(toolCall.durationMs) }}
      </span>
      <Icon
        name="hugeicons:arrow-down-01"
        class="size-3.5 shrink-0 text-icon transition-transform group-data-[state=open]:rotate-180"
      />
    </CollapsibleTrigger>
    <ToolContent class="mt-1 flex flex-col gap-3 bg-transparent p-3">
      <div class="flex flex-col gap-1">
        <span class="text-caption text-muted-foreground">{{
          t('common.input')
        }}</span>
        <pre
          class="max-h-48 overflow-auto rounded-md border bg-surface-subtle px-3 py-2.5 text-small whitespace-pre-wrap"
          >{{ input }}</pre>
      </div>
      <div v-if="output" class="flex flex-col gap-1">
        <span class="text-caption text-muted-foreground">{{
          t('common.output')
        }}</span>
        <pre
          class="max-h-48 overflow-auto rounded-md border bg-surface-subtle px-3 py-2.5 text-small whitespace-pre-wrap"
          >{{ output }}</pre>
      </div>
      <div v-if="toolCall.error" class="flex flex-col gap-1">
        <span class="text-caption text-status-danger-fg">{{
          t('common.error')
        }}</span>
        <pre
          class="max-h-48 overflow-auto rounded-md border bg-status-danger-bg px-3 py-2.5 text-small whitespace-pre-wrap"
          >{{ toolCall.error }}</pre>
      </div>
      <div v-if="toolCall.calls?.length" class="flex flex-col gap-2">
        <WorkflowRunToolCall
          v-for="(nested, index) in toolCall.calls"
          :key="index"
          :tool-call="nested"
        />
      </div>
    </ToolContent>
  </Tool>
</template>
