<script setup lang="ts">
import { getWorkflowAgentIds } from '@repo/workflow';
import AgentMarkWithName from '~/features/agent/components/AgentMarkWithName.vue';
import { useGetAllAgents } from '~/features/agent/composables/useAgentApi';
import { usePrefetchWorkflow } from '~/features/workflow/composables/useWorkflowApi';
import {
  getNextRunAt,
  getPublishedTrigger,
  listAgentIds,
} from '~/features/workflow/lib/workflow-list-row';
import { describeTrigger } from '~/features/workflow/lib/trigger-words';
import type { WorkflowListItem } from '~/features/workflow/types';
import { cn } from '~/lib/utils';

interface Props {
  workflows: WorkflowListItem[];
  isLoading: boolean;
  /** The workflow whose detail panel is open. */
  selectedId?: string | null;
}

// Props
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  (e: 'toggle-preview', workflow: WorkflowListItem): void;
  (e: 'delete-workflow', workflow: WorkflowListItem): void;
}>();

// Composables
const { t } = useI18n();
const formatLocale = useFormatLocale();
const { formatShortDateTime } = useDateTimeFormat();
const { data: agentsData } = useGetAllAgents();
const prefetchWorkflow = usePrefetchWorkflow();

// Computed
const agentsById = computed(
  () =>
    new Map((agentsData.value?.agents ?? []).map((agent) => [agent.id, agent])),
);

const listedAgentsByWorkflowId = computed(
  () =>
    new Map(
      props.workflows.map((workflow) => {
        const { ids, hiddenCount } = listAgentIds(
          workflow.publishedDefinition
            ? getWorkflowAgentIds(workflow.publishedDefinition)
            : [],
        );
        return [
          workflow.id,
          {
            agents: ids.flatMap((id) => agentsById.value.get(id) ?? []),
            hiddenCount,
          },
        ];
      }),
    ),
);

// Functions
function workflowPath(workflow: WorkflowListItem): string {
  return `/workflow/${workflow.id}`;
}

function scheduleWords(workflow: WorkflowListItem): string {
  const trigger = getPublishedTrigger(workflow);
  if (!trigger) return t('workflow.list.notScheduled');
  return trigger.kind === 'manual'
    ? t('workflow.runs.trigger.manual')
    : describeTrigger(trigger, t, formatLocale.value);
}

function scheduleIcon(workflow: WorkflowListItem): string {
  const trigger = getPublishedTrigger(workflow);
  if (!trigger) return 'hugeicons:calendar-03';
  return trigger.kind === 'schedule' ? 'hugeicons:clock-01' : 'hugeicons:play';
}

function nextRunWords(workflow: WorkflowListItem): string {
  if (workflow.schedulePaused) return t('workflow.list.paused');
  const nextRunAt = getNextRunAt(workflow);
  return nextRunAt ? formatShortDateTime(nextRunAt.toISOString()) : '–';
}
</script>

<template>
  <ListTable>
    <TableHeader>
      <TableRow class="hover:bg-transparent">
        <TableHead>{{ t('workflow.list.columns.workflow') }}</TableHead>
        <TableHead class="w-32">{{ t('common.status') }}</TableHead>
        <TableHead class="w-56">{{
          t('workflow.list.columns.schedule')
        }}</TableHead>
        <TableHead class="w-44">{{
          t('workflow.list.columns.nextRun')
        }}</TableHead>
        <TableHead class="w-32">{{
          t('workflow.list.columns.agents')
        }}</TableHead>
        <TableHead class="w-10">
          <span class="sr-only">{{ t('common.actions') }}</span>
        </TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
      <ListSkeletonRows
        v-if="isLoading"
        :columns="['title', 'bar', 'bar', 'bar', 'bar', 'none']"
        tall
      />
      <template v-else>
        <TableRow
          v-for="workflow in workflows"
          :key="workflow.id"
          data-switches-panel
          :aria-selected="workflow.id === selectedId"
          :class="
            cn('group h-14', workflow.id === selectedId && 'bg-surface-subtle')
          "
        >
          <TableCell>
            <div class="flex items-center">
              <ListTitleCell
                class="flex-1"
                :title="workflow.name"
                :description="workflow.description ?? undefined"
                :to="workflowPath(workflow)"
                :prefetch="() => prefetchWorkflow(workflow.id)"
              >
                <template #lead>
                  <Icon
                    name="hugeicons:flow-connection"
                    class="size-4 text-icon"
                  />
                </template>
              </ListTitleCell>
              <TooltipProvider :delay-duration="300">
                <Tooltip>
                  <TooltipTrigger as-child>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      :aria-label="t('workflow.list.preview')"
                      :aria-expanded="workflow.id === selectedId"
                      :class="
                        cn(
                          'relative z-10 -mr-1 -ml-7 shrink-0 opacity-0 group-focus-within:ml-2 group-focus-within:opacity-100 group-hover:ml-2 group-hover:opacity-100 [@media(hover:none)]:ml-2 [@media(hover:none)]:opacity-100',
                          workflow.id === selectedId && 'ml-2 opacity-100',
                        )
                      "
                      @click="emit('toggle-preview', workflow)"
                    >
                      <Icon
                        name="hugeicons:square-arrow-out-up-right"
                        class="size-3.5"
                      />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {{ t('workflow.list.preview') }}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
          </TableCell>
          <TableCell>
            <Status
              :tone="workflow.publishedDefinition ? 'ok' : 'neutral'"
              :label="
                workflow.publishedDefinition
                  ? t('workflow.editor.status.active')
                  : t('workflow.list.status.draft')
              "
            />
          </TableCell>
          <TableCell>
            <div
              class="flex min-w-0 items-center gap-2"
              :class="{
                'text-muted-foreground': !workflow.publishedDefinition,
              }"
            >
              <Icon
                :name="scheduleIcon(workflow)"
                class="size-4 shrink-0 text-icon"
              />
              <span class="truncate text-small">{{
                scheduleWords(workflow)
              }}</span>
            </div>
          </TableCell>
          <TableCell class="text-small text-muted-foreground">
            <span class="truncate">{{ nextRunWords(workflow) }}</span>
          </TableCell>
          <TableCell>
            <div class="flex items-center gap-1">
              <AgentMarkWithName
                v-for="agent in listedAgentsByWorkflowId.get(workflow.id)
                  ?.agents"
                :key="agent.id"
                :agent-id="agent.id"
                :name="agent.name"
                :icon="agent.icon"
                :tone="agent.tone"
                :image-url="agent.imageUrl"
              />
              <span
                v-if="
                  (listedAgentsByWorkflowId.get(workflow.id)?.hiddenCount ??
                    0) > 0
                "
                class="text-caption text-muted-foreground"
              >
                +{{ listedAgentsByWorkflowId.get(workflow.id)?.hiddenCount }}
              </span>
            </div>
          </TableCell>
          <TableCell>
            <ListRowActions>
              <DropdownMenuItem as-child>
                <NuxtLinkLocale :to="workflowPath(workflow)">
                  <Icon name="hugeicons:pencil-edit-02" />
                  {{ t('common.edit') }}
                </NuxtLinkLocale>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                @click="emit('delete-workflow', workflow)"
              >
                <Icon name="hugeicons:delete-02" />
                {{ t('common.delete') }}
              </DropdownMenuItem>
            </ListRowActions>
          </TableCell>
        </TableRow>
      </template>
    </TableBody>
  </ListTable>
</template>
