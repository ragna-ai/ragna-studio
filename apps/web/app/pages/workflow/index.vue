<script setup lang="ts">
import WorkflowCreateDialog from '~/features/workflow/components/WorkflowCreateDialog.vue';
import WorkflowDeleteDialog from '~/features/workflow/components/WorkflowDeleteDialog.vue';
import WorkflowDetailPanel from '~/features/workflow/components/panel/WorkflowDetailPanel.vue';
import WorkflowSidePanel from '~/features/workflow/components/panel/WorkflowSidePanel.vue';
import WorkflowManyTable from '~/features/workflow/components/WorkflowManyTable.vue';
import type { WorkflowListItem } from '~/features/workflow/types';
import { useDeleteWorkflow } from '~/features/workflow/composables/useWorkflowApi';
import useWorkflowList from '~/features/workflow/composables/useWorkflowList';

// Refs
const isCreateDialogOpen = ref(false);
const selectedWorkflowId = ref<string | null>(null);
const workflowToDelete = ref<WorkflowListItem | null>(null);
const isDeleteOpen = ref(false);

// Composables
const route = useRoute();
const router = useRouter();
const { page, limit, useGetAllWorkflows } = useWorkflowList();
const { data, error, isPending, refetch } = useGetAllWorkflows();
const { mutateAsync: deleteWorkflow } = useDeleteWorkflow();
const { t } = useI18n();

useHead({
  title: t('workflow.list.title'),
});

// Hooks
// `/workflow/create` redirects here with `?create=1`: open the dialog, then drop the flag.
onMounted(() => {
  if (route.query.create === undefined) {
    return;
  }
  isCreateDialogOpen.value = true;
  router.replace({ query: { ...route.query, create: undefined } });
});

// Computed
const meta = computed(() => data.value?.meta ?? { totalCount: 0 });
const hasNoWorkflowsAtAll = computed(() => data.value?.meta.totalCount === 0);
const selectedWorkflow = computed(
  () =>
    data.value?.workflows.find(({ id }) => id === selectedWorkflowId.value) ??
    null,
);
// Kept after closing so the panel keeps its content while it slides out.
const shownWorkflow = ref<WorkflowListItem | null>(null);
watch(selectedWorkflow, (workflow) => {
  if (workflow) {
    shownWorkflow.value = workflow;
  }
});

// Functions
function togglePreview(workflow: WorkflowListItem) {
  selectedWorkflowId.value =
    selectedWorkflowId.value === workflow.id ? null : workflow.id;
}

function requestDelete(workflow: WorkflowListItem) {
  workflowToDelete.value = workflow;
  isDeleteOpen.value = true;
}

async function deleteSelected() {
  const workflow = workflowToDelete.value;
  if (!workflow) {
    return;
  }
  await deleteWorkflow(workflow.id);
  if (selectedWorkflowId.value === workflow.id) {
    selectedWorkflowId.value = null;
  }
}
</script>

<template>
  <PagePanel>
    <SectionWrapper>
      <Heading>
        <template #top>
          <HeadingTitle
            :title="t('workflow.list.title')"
            :subtitle="t('workflow.list.subtitle')"
          >
            <template #button>
              <Button
                leading-icon="hugeicons:plus-sign"
                @click="isCreateDialogOpen = true"
              >
                {{ t('workflow.list.newWorkflow') }}
              </Button>
            </template>
          </HeadingTitle>
        </template>
      </Heading>
      <div class="px-page pt-6 pb-10">
        <ListErrorAlert
          v-if="error && !data"
          :title="t('workflow.list.loadError.title')"
          :description="t('workflow.list.loadError.description')"
          @retry="refetch()"
        />
        <Empty v-else-if="hasNoWorkflowsAtAll">
          <EmptyMedia variant="icon">
            <Icon name="hugeicons:flow-connection" />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>{{ t('workflow.list.empty') }}</EmptyTitle>
            <EmptyDescription>
              {{ t('workflow.list.emptyDescription') }}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              leading-icon="hugeicons:plus-sign"
              @click="isCreateDialogOpen = true"
            >
              {{ t('workflow.list.newWorkflow') }}
            </Button>
          </EmptyContent>
        </Empty>
        <template v-else>
          <WorkflowManyTable
            :workflows="data?.workflows ?? []"
            :is-loading="isPending"
            :selected-id="selectedWorkflowId"
            @toggle-preview="togglePreview"
            @delete-workflow="requestDelete"
          />
          <ListPagination
            v-if="!isPending && meta.totalCount > 0"
            v-model:page="page"
            v-model:limit="limit"
            :total-count="meta.totalCount"
            noun="workflow.list.count"
          />
        </template>
      </div>
    </SectionWrapper>
    <WorkflowCreateDialog v-model:open="isCreateDialogOpen" />
    <WorkflowSidePanel
      :open="selectedWorkflow !== null"
      :modal="false"
      @update:open="(isOpen) => !isOpen && (selectedWorkflowId = null)"
    >
      <WorkflowDetailPanel
        v-if="shownWorkflow"
        :workflow="shownWorkflow"
        @delete="requestDelete(shownWorkflow)"
      />
    </WorkflowSidePanel>
    <WorkflowDeleteDialog
      v-model:open="isDeleteOpen"
      :name="workflowToDelete?.name ?? ''"
      @confirm="deleteSelected"
    />
  </PagePanel>
</template>
