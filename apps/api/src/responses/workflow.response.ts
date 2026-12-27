import type {
  Workflow,
  WorkflowRun,
  WorkflowRunListItem,
  WorkflowRunStep,
  WorkflowRunWithSteps,
  WorkflowWithSchedulePaused,
} from '@repo/database';
import type {
  WorkflowAgentTraceStep,
  WorkflowDefinition,
  WorkflowRunStatus,
  WorkflowRunTrigger,
  WorkflowStepStatus,
} from '@repo/workflow';
import type { ListWorkflowsResult } from '../services/workflow.service';

interface WorkflowDto {
  id: string;
  userId: string | null;
  workspaceId: string;
  name: string;
  description: string | null;
  definition: WorkflowDefinition;
  publishedDefinition: WorkflowDefinition | null;
  scheduleCron: string | null;
  scheduleTimezone: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface WorkflowDetailDto extends WorkflowDto {
  schedulePaused: boolean;
}

interface WorkflowListItemDto {
  id: string;
  name: string;
  description: string | null;
  publishedDefinition: WorkflowDefinition | null;
  scheduleCron: string | null;
  scheduleTimezone: string | null;
  schedulePaused: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface WorkflowRunListItemDto {
  id: string;
  workflowId: string;
  status: WorkflowRunStatus;
  triggeredBy: WorkflowRunTrigger;
  triggeredByUserId: string | null;
  input: string | null;
  output: string | null;
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface WorkflowRunDto extends WorkflowRunListItemDto {
  definition: WorkflowDefinition;
}

interface WorkflowRunStepDto {
  id: string;
  runId: string;
  nodeId: string;
  status: WorkflowStepStatus;
  input: string | null;
  output: string | null;
  trace: WorkflowAgentTraceStep[] | null;
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface WorkflowRunDetailDto extends WorkflowRunDto {
  steps: WorkflowRunStepDto[];
}

function toWorkflowDto(workflow: Workflow): WorkflowDto {
  return {
    id: workflow.id,
    userId: workflow.userId,
    workspaceId: workflow.workspaceId,
    name: workflow.name,
    description: workflow.description,
    definition: workflow.definition,
    publishedDefinition: workflow.publishedDefinition,
    scheduleCron: workflow.scheduleCron,
    scheduleTimezone: workflow.scheduleTimezone,
    createdAt: workflow.createdAt,
    updatedAt: workflow.updatedAt,
  };
}

function toWorkflowDetailDto(workflow: WorkflowWithSchedulePaused): WorkflowDetailDto {
  return { ...toWorkflowDto(workflow), schedulePaused: workflow.schedulePaused };
}

function toWorkflowListItemDto(
  workflow: ListWorkflowsResult['workflows'][number],
): WorkflowListItemDto {
  return {
    id: workflow.id,
    name: workflow.name,
    description: workflow.description,
    publishedDefinition: workflow.publishedDefinition,
    scheduleCron: workflow.scheduleCron,
    scheduleTimezone: workflow.scheduleTimezone,
    schedulePaused: workflow.schedulePaused,
    createdAt: workflow.createdAt,
    updatedAt: workflow.updatedAt,
  };
}

function toWorkflowRunListItemDto(run: WorkflowRunListItem): WorkflowRunListItemDto {
  return {
    id: run.id,
    workflowId: run.workflowId,
    status: run.status,
    triggeredBy: run.triggeredBy,
    triggeredByUserId: run.triggeredByUserId,
    input: run.input,
    output: run.output,
    error: run.error,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
  };
}

function toWorkflowRunDto(run: WorkflowRun): WorkflowRunDto {
  return { ...toWorkflowRunListItemDto(run), definition: run.definition };
}

function toWorkflowRunStepDto(step: WorkflowRunStep): WorkflowRunStepDto {
  return {
    id: step.id,
    runId: step.runId,
    nodeId: step.nodeId,
    status: step.status,
    input: step.input,
    output: step.output,
    trace: step.trace,
    error: step.error,
    startedAt: step.startedAt,
    finishedAt: step.finishedAt,
    createdAt: step.createdAt,
    updatedAt: step.updatedAt,
  };
}

function toWorkflowRunDetailDto(run: WorkflowRunWithSteps): WorkflowRunDetailDto {
  return { ...toWorkflowRunDto(run), steps: run.steps.map(toWorkflowRunStepDto) };
}

export interface WorkflowResponse {
  workflow: WorkflowDto;
}

export interface WorkflowDetailResponse {
  workflow: WorkflowDetailDto;
}

export interface WorkflowListResponse {
  workflows: WorkflowListItemDto[];
  meta: ListWorkflowsResult['meta'];
}

export interface WorkflowRunResponse {
  run: WorkflowRunDto;
}

export interface WorkflowRunListResponse {
  runs: WorkflowRunListItemDto[];
}

export interface WorkflowRunDetailResponse {
  run: WorkflowRunDetailDto;
}

export function toWorkflowResponse(workflow: Workflow): WorkflowResponse {
  return { workflow: toWorkflowDto(workflow) };
}

export function toWorkflowDetailResponse(
  workflow: WorkflowWithSchedulePaused,
): WorkflowDetailResponse {
  return { workflow: toWorkflowDetailDto(workflow) };
}

export function toWorkflowListResponse({
  workflows,
  meta,
}: ListWorkflowsResult): WorkflowListResponse {
  return {
    workflows: workflows.map(toWorkflowListItemDto),
    meta: { totalCount: meta.totalCount },
  };
}

export function toWorkflowRunResponse(run: WorkflowRun): WorkflowRunResponse {
  return { run: toWorkflowRunDto(run) };
}

export function toWorkflowRunListResponse(runs: WorkflowRunListItem[]): WorkflowRunListResponse {
  return { runs: runs.map(toWorkflowRunListItemDto) };
}

export function toWorkflowRunDetailResponse(run: WorkflowRunWithSteps): WorkflowRunDetailResponse {
  return { run: toWorkflowRunDetailDto(run) };
}
