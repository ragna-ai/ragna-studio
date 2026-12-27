import type { TaskRun, TaskRunWithRelations } from '@repo/database';
import type { CanceledTaskRunsCount } from '../services/task-run.service';

interface TaskRunAgentDto {
  id: string;
  name: string;
  icon: string | null;
  tone: string | null;
}

interface TaskRunAgentVersionDto {
  id: string;
  versionNumber: number;
}

interface TaskRunStarterDto {
  id: string;
  name: string;
}

interface TaskRunDto {
  id: string;
  taskId: string;
  status: TaskRun['status'];
  outcome: TaskRun['outcome'];
  error: string | null;
  agent: TaskRunAgentDto | null;
  agentVersion: TaskRunAgentVersionDto;
  startedBy: TaskRunStarterDto | null;
  trace: TaskRun['trace'];
  usage: TaskRun['usage'];
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

export interface TaskRunResponse {
  run: TaskRunDto;
}

export interface TaskRunListResponse {
  runs: TaskRunDto[];
}

export interface CanceledTaskRunsResponse {
  canceledCount: number;
}

function toTaskRunAgentDto(agent: TaskRunAgentDto): TaskRunAgentDto {
  return { id: agent.id, name: agent.name, icon: agent.icon, tone: agent.tone };
}

function toTaskRunStarterDto(user: TaskRunStarterDto): TaskRunStarterDto {
  return { id: user.id, name: user.name };
}

function toTaskRunDto(run: TaskRunWithRelations): TaskRunDto {
  return {
    id: run.id,
    taskId: run.taskId,
    status: run.status,
    outcome: run.outcome,
    error: run.error,
    agent: run.agent && toTaskRunAgentDto(run.agent),
    agentVersion: { id: run.agentVersion.id, versionNumber: run.agentVersion.versionNumber },
    startedBy: run.startedByUser && toTaskRunStarterDto(run.startedByUser),
    trace: run.trace,
    usage: run.usage,
    createdAt: run.createdAt,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
  };
}

export function toTaskRunResponse(run: TaskRunWithRelations): TaskRunResponse {
  return { run: toTaskRunDto(run) };
}

export function toTaskRunListResponse(runs: TaskRunWithRelations[]): TaskRunListResponse {
  return { runs: runs.map(toTaskRunDto) };
}

export function toCanceledTaskRunsResponse({
  canceledCount,
}: CanceledTaskRunsCount): CanceledTaskRunsResponse {
  return { canceledCount };
}
