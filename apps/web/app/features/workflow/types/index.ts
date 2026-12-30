import type {
  WorkflowAgentTraceStep,
  WorkflowDefinition,
  WorkflowRunStatus,
  WorkflowRunTrigger,
  WorkflowStepStatus,
} from '@repo/workflow';

export interface Workflow {
  id: string;
  name: string;
  description?: string | null;
  definition: WorkflowDefinition;
  publishedDefinition: WorkflowDefinition | null;
  /** From the published trigger config; null when unpublished or manual. */
  scheduleCron: string | null;
  scheduleTimezone: string | null;
  /** True when the schedule has a cron but its author can no longer run it. */
  schedulePaused: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowResponse {
  workflow: Workflow;
}

/** The API leaves the draft definition out. */
export type WorkflowListItem = Omit<Workflow, 'definition'>;

export interface WorkflowManyResponse {
  workflows: WorkflowListItem[];
  meta: {
    totalCount: number;
  };
}

export type CreateWorkflowRequest = {
  name: string;
  description?: string;
  definition: WorkflowDefinition;
};

export type UpdateWorkflowRequest = {
  name?: string;
  description?: string;
  definition?: WorkflowDefinition;
};

export interface WorkflowRunStep {
  nodeId: string;
  status: WorkflowStepStatus;
  input: string | null;
  output: string | null;
  /** Only set for agent and team nodes. */
  trace: WorkflowAgentTraceStep[] | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface WorkflowRun {
  id: string;
  workflowId: string;
  status: WorkflowRunStatus;
  triggeredBy: WorkflowRunTrigger;
  definition: WorkflowDefinition;
  input: string | null;
  output: string | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  steps: WorkflowRunStep[];
}

export type WorkflowRunListItem = Omit<WorkflowRun, 'definition' | 'steps'>;

export interface WorkflowRunResponse {
  run: WorkflowRun;
}

export interface WorkflowRunManyResponse {
  runs: WorkflowRunListItem[];
}

/** Body of a 400 from POST .../workflow/:workflowId/publish. */
export interface WorkflowValidationErrorBody {
  error: string;
  errors: string[];
}
