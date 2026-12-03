<script setup lang="ts">
import { WORKFLOW_PROMPT_MAX_LENGTH } from '@repo/workflow';
import type { WorkflowNode } from '@repo/workflow';
import { Trash2Icon } from '@lucide/vue';
import MarkdownEditorField from '~/components/editor/MarkdownEditorField.vue';
import { useGetAllAgents } from '~/features/agent/composables/useAgentApi';
import WorkflowAgentSelect from '~/features/workflow/components/panel/WorkflowAgentSelect.vue';
import WorkflowFieldError from '~/features/workflow/components/WorkflowFieldError.vue';
import WorkflowTemplateHint from '~/features/workflow/components/WorkflowTemplateHint.vue';
import { getAgentSlotLabel } from '~/features/workflow/lib/agent-slot';
import { findFieldIssue } from '~/features/workflow/lib/validate-draft';
import { NODE_TYPE_LABEL_KEYS } from '~/features/workflow/types/node-data';
import type { WorkflowFieldIssue } from '~/features/workflow/types/validation';

// Imports

const MIN_MEMBERS = 1;
const MAX_MEMBERS = 5;

// Props
// The panel only renders this form when node.type === 'team', so the
// narrowed node (and therefore its config) is guaranteed to be TeamConfig.
const props = defineProps<{
  node: Extract<WorkflowNode, { type: 'team' }>;
  issues: readonly WorkflowFieldIssue[];
}>();

// Composables
const { data: agentsData } = useGetAllAgents();
const { t } = useI18n();

// Computed
const members = computed(() => props.node.data.config.members);
const canAddMember = computed(() => members.value.length < MAX_MEMBERS);
const canRemoveMember = computed(() => members.value.length > MIN_MEMBERS);

// Functions

function memberLabel(agentId: string) {
  return getAgentSlotLabel(agentId, agentsData.value, t);
}

function addMember() {
  if (!canAddMember.value) return;
  members.value.push({ agentId: '', role: '' });
}

function removeMember(index: number) {
  if (!canRemoveMember.value) return;
  members.value.splice(index, 1);
}
</script>

<template>
  <div class="flex flex-col gap-6 *:shrink-0">
    <Tabs model-value="delegate" class="gap-2">
      <Label>{{ t('workflow.teamConfig.mode') }}</Label>
      <TabsList class="h-8 w-full">
        <TabsTrigger value="delegate" class="flex-1">
          {{ t('workflow.teamConfig.modeDelegate') }}
        </TabsTrigger>
        <TabsTrigger value="roundRobin" disabled class="flex-1 gap-2">
          {{ t('workflow.teamConfig.modeRoundRobin') }}
          <Badge variant="neutral">{{ t('workflow.teamConfig.soon') }}</Badge>
        </TabsTrigger>
      </TabsList>
    </Tabs>

    <section class="flex flex-col gap-4 *:shrink-0">
      <div>
        <h3 class="text-sm font-semibold">
          {{ t('workflow.teamConfig.lead') }}
        </h3>
        <p class="text-xs text-muted-foreground">
          {{ t('workflow.teamConfig.leadIntro') }}
        </p>
      </div>

      <div>
        <Label class="mb-2 block text-sm font-medium">{{
          t(NODE_TYPE_LABEL_KEYS.agent)
        }}</Label>
        <WorkflowAgentSelect
          v-model="node.data.config.leadAgentId"
          field="leadAgentId"
          :issues="issues"
        />
      </div>

      <div class="flex min-h-32 flex-col">
        <MarkdownEditorField
          v-model="node.data.config.prompt"
          aria-labelledby="workflow-prompt-label"
          :invalid="!!findFieldIssue(issues, 'prompt')"
          :max-length="WORKFLOW_PROMPT_MAX_LENGTH"
          class="min-h-32"
        >
          <template #label>
            <Label
              id="workflow-prompt-label"
              class="block text-sm font-medium"
              >{{ t('common.prompt') }}</Label
            >
          </template>
        </MarkdownEditorField>
        <WorkflowFieldError :issues="issues" field="prompt" />
        <WorkflowTemplateHint class="mt-1" />
      </div>
    </section>

    <section>
      <div class="mb-2 flex items-center justify-between">
        <h3 class="text-sm font-semibold">
          {{
            t('workflow.teamConfig.membersWithCount', {
              count: members.length,
              max: MAX_MEMBERS,
            })
          }}
        </h3>
        <Button
          variant="outline"
          size="sm"
          leading-icon="hugeicons:add-01"
          :disabled="!canAddMember"
          @click="addMember"
        >
          {{ t('workflow.teamConfig.addMember') }}
        </Button>
      </div>

      <TooltipProvider>
        <div class="space-y-3">
          <div
            v-for="(member, index) in members"
            :key="index"
            class="space-y-3 rounded-md border p-3"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="truncate text-sm font-medium">{{
                memberLabel(member.agentId)
              }}</span>
              <Tooltip>
                <TooltipTrigger as-child>
                  <span>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      :aria-label="t('workflow.teamConfig.removeMember')"
                      :disabled="!canRemoveMember"
                      @click="removeMember(index)"
                    >
                      <Trash2Icon
                        class="size-3.5 stroke-1.5 text-destructive"
                      />
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent v-if="!canRemoveMember">
                  {{ t('workflow.teamConfig.removeDisabledReason') }}
                </TooltipContent>
              </Tooltip>
            </div>

            <div>
              <WorkflowAgentSelect
                v-model="member.agentId"
                :field="`members.${index}.agentId`"
                :issues="issues"
              />
            </div>

            <div>
              <Label class="mb-2 block text-sm font-medium">{{
                t('workflow.teamConfig.roleLabel')
              }}</Label>
              <Input
                v-model="member.role"
                :placeholder="t('workflow.teamConfig.rolePlaceholder')"
              />
              <p class="mt-1 text-xs text-muted-foreground">
                {{ t('workflow.teamConfig.roleHint') }}
              </p>
            </div>
          </div>
        </div>
      </TooltipProvider>
    </section>
  </div>
</template>
