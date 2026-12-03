<script setup lang="ts">
import { inputSourceLabel } from '~/features/workflow/lib/input-source-label';
import type { InputSource } from '~/features/workflow/lib/step-neighbours';
import { WORKFLOW_PROMPT_MAX_LENGTH } from '@repo/workflow';
import type { WorkflowNode } from '@repo/workflow';
import MarkdownEditorField from '~/components/editor/MarkdownEditorField.vue';
import WorkflowFieldError from '~/features/workflow/components/WorkflowFieldError.vue';
import WorkflowAgentTools from '~/features/workflow/components/panel/WorkflowAgentTools.vue';
import WorkflowAgentSelect from '~/features/workflow/components/panel/WorkflowAgentSelect.vue';
import { findFieldIssue } from '~/features/workflow/lib/validate-draft';
import { NODE_TYPE_LABEL_KEYS } from '~/features/workflow/types/node-data';
import type { WorkflowFieldIssue } from '~/features/workflow/types/validation';

// Props
// The panel only renders this form when node.type === 'agent', so the
// narrowed node (and therefore its config) is guaranteed to be AgentConfig.
const props = defineProps<{
  node: Extract<WorkflowNode, { type: 'agent' }>;
  issues: readonly WorkflowFieldIssue[];
  /** Where the step input comes from, named in the input chip. */
  inputSource: InputSource;
}>();

// Composables
const { t } = useI18n();

// Computed
const inputLabel = computed(() => inputSourceLabel(props.inputSource, t));
</script>

<template>
  <div class="flex flex-col gap-6 *:shrink-0">
    <div class="space-y-2">
      <Label class="block text-small">{{
        t(NODE_TYPE_LABEL_KEYS.agent)
      }}</Label>
      <WorkflowAgentSelect
        v-model="node.data.config.agentId"
        field="agentId"
        :issues="issues"
      />
    </div>

    <WorkflowAgentTools
      v-if="node.data.config.agentId"
      :agent-id="node.data.config.agentId"
    />

    <div class="flex min-h-32 flex-col">
      <MarkdownEditorField
        v-model="node.data.config.prompt"
        aria-labelledby="workflow-prompt-label"
        :invalid="!!findFieldIssue(issues, 'prompt')"
        :max-length="WORKFLOW_PROMPT_MAX_LENGTH"
        :input-label="inputLabel"
        :placeholder="t('workflow.agentConfig.placeholder')"
        class="min-h-32"
      >
        <template #label>
          <Label id="workflow-prompt-label" class="block text-small">{{
            t('workflow.agentConfig.instruction')
          }}</Label>
        </template>
      </MarkdownEditorField>
      <WorkflowFieldError :issues="issues" field="prompt" />
    </div>
  </div>
</template>
