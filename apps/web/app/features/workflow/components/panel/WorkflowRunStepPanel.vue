<script setup lang="ts">
import type { WorkflowNode } from '@repo/workflow';
import MessageResponse from '~/components/ai-elements/message/MessageResponse.vue';
import WorkflowRunStatusBadge from '~/features/workflow/components/WorkflowRunStatusBadge.vue';
import WorkflowRunToolCall from '~/features/workflow/components/panel/WorkflowRunToolCall.vue';
import WorkflowSidePanel from '~/features/workflow/components/panel/WorkflowSidePanel.vue';
import WorkflowStepMark from '~/features/workflow/components/panel/WorkflowStepMark.vue';
import { formatRunDuration } from '~/features/workflow/lib/format-run-duration';
import { describeRunError } from '~/features/workflow/lib/run-error-words';
import { describeTrigger } from '~/features/workflow/lib/trigger-words';
import { NODE_TYPE_LABEL_KEYS } from '~/features/workflow/types/node-data';
import type { WorkflowRunStep } from '~/features/workflow/types';

// Imports

interface Props {
  open: boolean;
  /** The run definition's nodes in canvas reading order; previous and next walk this list. */
  nodes: readonly WorkflowNode[];
  stepByNodeId: ReadonlyMap<string, WorkflowRunStep>;
  /** False while another panel takes this one's place. */
  animated: boolean;
}

const TEXT_FIELD_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

// Props
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  (e: 'close'): void;
}>();

// Refs
const nodeId = defineModel<string | null>('nodeId', { default: null });
// Kept while the panel slides out, so the content doesn't empty first.
const shownNodeId = ref<string | null>(nodeId.value);

// Composables
const { t } = useI18n();
const formatLocale = useFormatLocale();
const { copy: copyOutput, copied: isOutputCopied } = useClipboard();

// Computed
const node = computed(() =>
  props.nodes.find((candidate) => candidate.id === shownNodeId.value),
);
const step = computed(() =>
  node.value ? props.stepByNodeId.get(node.value.id) : undefined,
);
const nodeIndex = computed(() =>
  props.nodes.findIndex((candidate) => candidate.id === shownNodeId.value),
);
const previousId = computed(() => props.nodes[nodeIndex.value - 1]?.id);
const nextId = computed(() => props.nodes[nodeIndex.value + 1]?.id);

const title = computed(() => {
  const current = node.value;
  if (!current) return '';
  return current.type === 'trigger'
    ? describeTrigger(current.data.config, t, formatLocale.value)
    : current.data.label;
});
const meta = computed(() => {
  const current = node.value;
  if (!current) return '';
  const kind = t(NODE_TYPE_LABEL_KEYS[current.type]);
  if (current.type === 'trigger') return kind;
  const number = props.nodes
    .filter((candidate) => candidate.type !== 'trigger')
    .indexOf(current);
  return t('workflow.panel.stepMeta', { n: number + 1, kind });
});

const startedAt = computed(() => {
  if (!step.value?.startedAt) return null;
  return new Intl.DateTimeFormat(formatLocale.value, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(step.value.startedAt));
});
const duration = computed(() => {
  const { startedAt: start, finishedAt: finish } = step.value ?? {};
  if (!start || !finish) return null;
  return formatRunDuration(
    new Date(finish).getTime() - new Date(start).getTime(),
  );
});
const errorWords = computed(() =>
  step.value?.error ? describeRunError(step.value.error) : null,
);
const traceSteps = computed(() => step.value?.trace ?? []);

// Functions
function go(id: string | undefined) {
  if (id) nodeId.value = id;
}

function onKeydown(event: KeyboardEvent) {
  if (!props.open) return;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const target = event.target;
  if (target instanceof Element && target.closest(TEXT_FIELD_SELECTOR)) return;
  event.preventDefault();
  go(event.key === 'ArrowLeft' ? previousId.value : nextId.value);
}

// Hooks
watch(nodeId, (id) => {
  if (id !== null) shownNodeId.value = id;
});
useEventListener(document, 'keydown', onKeydown);
</script>

<template>
  <WorkflowSidePanel
    :open="open"
    :modal="false"
    :animated="animated"
    :title="title"
    @update:open="(isOpen) => !isOpen && emit('close')"
  >
    <template #header-start>
      <WorkflowStepMark v-if="node" :node="node" />
    </template>
    <template #meta>{{ meta }}</template>

    <p v-if="!step" class="text-small text-muted-foreground">
      {{ t('workflow.runStep.didNotRun') }}
    </p>
    <template v-else>
      <div class="flex items-center gap-3">
        <WorkflowRunStatusBadge :status="step.status" />
        <span v-if="startedAt" class="text-small text-muted-foreground">
          {{ t('workflow.runStep.startedAt', { time: startedAt }) }}
        </span>
        <span v-if="duration" class="ml-auto text-small text-muted-foreground">
          {{ duration }}
        </span>
      </div>

      <Alert v-if="errorWords" variant="destructive">
        <Icon data-slot="alert-icon" name="hugeicons:alert-circle" />
        <AlertTitle>{{ t(errorWords.titleKey) }}</AlertTitle>
        <AlertDescription>{{
          errorWords.descriptionKey
            ? t(errorWords.descriptionKey)
            : errorWords.rawMessage
        }}</AlertDescription>
      </Alert>

      <div v-if="step.input" class="flex flex-col gap-2">
        <Label>{{ t('common.input') }}</Label>
        <div
          class="max-h-[40vh] overflow-y-auto rounded-md border bg-surface-subtle px-3 py-2.5 text-small whitespace-pre-wrap"
        >
          {{ step.input }}
        </div>
      </div>

      <div v-if="step.output" class="flex flex-col gap-2">
        <div class="flex items-center justify-between">
          <Label>{{ t('common.output') }}</Label>
          <Button
            variant="ghost"
            size="icon-sm"
            :aria-label="t('workflow.runStep.copyOutput')"
            @click="copyOutput(step.output ?? '')"
          >
            <Icon
              :name="isOutputCopied ? 'hugeicons:tick-02' : 'hugeicons:copy-01'"
            />
          </Button>
        </div>
        <div
          class="max-h-[40vh] overflow-y-auto rounded-md border bg-surface-subtle px-3 py-2.5 text-small"
        >
          <MessageResponse :content="step.output" class="text-small" />
        </div>
      </div>

      <div v-if="traceSteps.length" class="flex flex-col gap-1">
        <Label>{{ t('workflow.runStep.agentDid') }}</Label>
        <template v-for="(traceStep, index) in traceSteps" :key="index">
          <p
            v-if="traceStep.text"
            class="text-small whitespace-pre-wrap text-muted-foreground"
          >
            {{ traceStep.text }}
          </p>
          <WorkflowRunToolCall
            v-for="(toolCall, callIndex) in traceStep.toolCalls"
            :key="`${index}-${callIndex}`"
            :tool-call="toolCall"
          />
        </template>
      </div>
    </template>

    <template #footer>
      <Button
        variant="ghost"
        leading-icon="hugeicons:arrow-left-01"
        :disabled="!previousId"
        @click="go(previousId)"
      >
        {{ t('workflow.runStep.previous') }}
      </Button>
      <Button
        class="ml-auto"
        variant="outline"
        trailing-icon="hugeicons:arrow-right-01"
        :disabled="!nextId"
        @click="go(nextId)"
      >
        {{ t('workflow.runStep.next') }}
      </Button>
    </template>
  </WorkflowSidePanel>
</template>
