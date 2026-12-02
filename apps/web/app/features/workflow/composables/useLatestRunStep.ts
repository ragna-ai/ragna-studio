import type { WorkflowRunStep } from '~/features/workflow/types';
import {
  useGetWorkflowRun,
  useGetWorkflowRuns,
} from '~/features/workflow/composables/useWorkflowApi';

export interface LatestRunStep {
  /** This node's step in the workflow's latest run; undefined when there is no run or the step didn't run. */
  step: ComputedRef<WorkflowRunStep | undefined>;
  isLoading: ComputedRef<boolean>;
}

/** The latest run of a workflow, narrowed to one node's step. */
export function useLatestRunStep(
  workflowId: MaybeRefOrGetter<string>,
  nodeId: MaybeRefOrGetter<string>,
): LatestRunStep {
  const { data: runsData, isLoading: isLoadingRuns } =
    useGetWorkflowRuns(workflowId);
  const latestRunId = computed(() => runsData.value?.runs[0]?.id ?? '');
  const { data: runData, isLoading: isLoadingRun } = useGetWorkflowRun(
    workflowId,
    latestRunId,
  );

  const step = computed(() =>
    runData.value?.run.steps.find(
      (candidate) => candidate.nodeId === toValue(nodeId),
    ),
  );
  const isLoading = computed(() => isLoadingRuns.value || isLoadingRun.value);

  return { step, isLoading };
}
