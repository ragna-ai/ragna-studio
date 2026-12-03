<script setup lang="ts">
import { WORKFLOW_PROMPT_MAX_LENGTH } from '@repo/workflow';
import type { WorkflowNode } from '@repo/workflow';
import MarkdownEditorField from '~/components/editor/MarkdownEditorField.vue';
import WorkflowFieldError from '~/features/workflow/components/WorkflowFieldError.vue';
import WorkflowAgentSelect from '~/features/workflow/components/panel/WorkflowAgentSelect.vue';
import WorkflowTemplateHint from '~/features/workflow/components/WorkflowTemplateHint.vue';
import { findFieldIssue } from '~/features/workflow/lib/validate-draft';
import { NODE_TYPE_LABEL_KEYS } from '~/features/workflow/types/node-data';
import type { WorkflowFieldIssue } from '~/features/workflow/types/validation';

// Props
// The panel only renders this form when node.type === 'agent', so the
// narrowed node (and therefore its config) is guaranteed to be AgentConfig.
defineProps<{
  node: Extract<WorkflowNode, { type: 'agent' }>;
  issues: readonly WorkflowFieldIssue[];
}>();

// Composables
const { t } = useI18n();
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-6">
    <div class="space-y-2">
      <Label class="block">{{ t(NODE_TYPE_LABEL_KEYS.agent) }}</Label>
      <WorkflowAgentSelect
        v-model="node.data.config.agentId"
        field="agentId"
        :issues="issues"
      />
    </div>

    <div class="flex min-h-80 flex-col">
      <MarkdownEditorField
        v-model="node.data.config.prompt"
        aria-labelledby="workflow-prompt-label"
        :invalid="!!findFieldIssue(issues, 'prompt')"
        :max-length="WORKFLOW_PROMPT_MAX_LENGTH"
        class="min-h-60"
      >
        <template #label>
          <Label id="workflow-prompt-label" class="block">{{
            t('workflow.agentConfig.instruction')
          }}</Label>
        </template>
      </MarkdownEditorField>
      <WorkflowFieldError :issues="issues" field="prompt" />
      <WorkflowTemplateHint class="mt-1" />
    </div>
  </div>
</template>
