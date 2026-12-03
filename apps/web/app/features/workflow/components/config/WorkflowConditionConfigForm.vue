<script setup lang="ts">
import { inputSourceLabel } from '~/features/workflow/lib/input-source-label';
import type { InputSource } from '~/features/workflow/lib/step-neighbours';
import type { WorkflowNode } from '@repo/workflow';
import {
  CONDITION_OPERATOR_ORDER,
  CONDITION_OPERATOR_WORD_KEYS,
  operatorNeedsValue,
} from '~/features/workflow/lib/condition-words';
import type { BranchTargets } from '~/features/workflow/lib/step-neighbours';

// Imports

const INPUT_PLACEHOLDER = '{{input}}';
const TARGET_SEPARATOR = ', ';

interface Props {
  /** The panel only renders this form for a condition, so the config is a ConditionConfig. */
  node: Extract<WorkflowNode, { type: 'condition' }>;
  /** The name of the step before this one. Without it the chip reads "Input". */
  inputSource: InputSource;
  branchTargets: BranchTargets;
}

// Props
const props = defineProps<Props>();

// Composables
const { t } = useI18n();
const valueId = useId();

// Computed
// Older workflows may check other text; it stays as it is, read-only.
const usesStepInput = computed(
  () => props.node.data.config.left === INPUT_PLACEHOLDER,
);
const inputLabel = computed(() => inputSourceLabel(props.inputSource, t));
const needsValue = computed(() =>
  operatorNeedsValue(props.node.data.config.operator),
);
const branches = computed(() => [
  {
    key: 'yes',
    label: t('workflow.conditionConfig.yes'),
    steps: props.branchTargets.yes,
  },
  {
    key: 'no',
    label: t('workflow.conditionConfig.no'),
    steps: props.branchTargets.no,
  },
]);

// Functions
function describeBranch(steps: readonly string[]) {
  return steps.length > 0
    ? t('workflow.conditionConfig.continueWith', {
        steps: steps.join(TARGET_SEPARATOR),
      })
    : t('workflow.conditionConfig.runEnds');
}
</script>

<template>
  <div class="flex flex-col gap-6 *:shrink-0">
    <div class="space-y-2">
      <Label>{{ t('workflow.conditionConfig.check') }}</Label>
      <div
        class="flex h-9 items-center rounded-md border bg-surface-subtle px-1.5 text-body"
        data-testid="condition-check"
      >
        <span
          v-if="usesStepInput"
          :title="inputLabel"
          class="inline-flex min-w-0 items-center rounded-sm bg-chip px-1.5 text-small"
          ><span class="truncate">{{ inputLabel }}</span></span
        >
        <span v-else class="truncate">{{ node.data.config.left }}</span>
      </div>
      <p class="text-small text-muted-foreground">
        {{ t('workflow.conditionConfig.checkHint') }}
      </p>
    </div>

    <div class="space-y-2">
      <Label>{{ t('workflow.conditionConfig.condition') }}</Label>
      <Select v-model="node.data.config.operator">
        <SelectTrigger
          class="w-full"
          :aria-label="t('workflow.conditionConfig.condition')"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem
            v-for="operator in CONDITION_OPERATOR_ORDER"
            :key="operator"
            :value="operator"
          >
            {{ t(CONDITION_OPERATOR_WORD_KEYS[operator]) }}
          </SelectItem>
        </SelectContent>
      </Select>
    </div>

    <div v-if="needsValue" class="space-y-2">
      <Label :for="valueId">{{ t('workflow.conditionConfig.value') }}</Label>
      <Input
        :id="valueId"
        v-model="node.data.config.right"
        :placeholder="t('workflow.conditionConfig.valuePlaceholder')"
      />
    </div>

    <div class="space-y-2">
      <Label>{{ t('workflow.conditionConfig.then') }}</Label>
      <ul class="flex flex-col gap-2">
        <li
          v-for="branch in branches"
          :key="branch.key"
          class="flex items-center gap-2 text-body"
        >
          <Badge variant="neutral">{{ branch.label }}</Badge>
          <span :data-testid="`condition-then-${branch.key}`">{{
            describeBranch(branch.steps)
          }}</span>
        </li>
      </ul>
    </div>
  </div>
</template>
