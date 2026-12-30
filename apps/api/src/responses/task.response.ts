import type {
  ActiveTaskRunSummary,
  Task,
  TaskPriority,
  TaskStatus,
  TaskWithBoardInfo,
  TaskWithDetails,
} from '@repo/database';
import { toTaskLabelDto } from './task-label.response';
import type { TaskLabelDto } from './task-label.response';

interface TaskDto {
  id: string;
  workspaceId: string;
  number: number;
  title: string;
  titleVersion: number;
  description: string;
  descriptionVersion: number;
  status: TaskStatus;
  priority: TaskPriority;
  sortOrder: string;
  dueDate: Date | null;
  remindDaysBeforeDue: number | null;
  parentTaskId: string | null;
  assignedAgentId: string | null;
  createdByUserId: string | null;
  createdByAgentId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface TaskActiveRunDto {
  id: string;
  status: ActiveTaskRunSummary['status'];
}

interface TaskAssignedAgentDto {
  id: string;
  name: string;
}

interface TaskBoardDto extends TaskDto {
  labels: TaskLabelDto[];
  activeRun: TaskActiveRunDto | null;
  assignedAgent: TaskAssignedAgentDto | null;
  subtaskCount: number;
  subtaskDoneCount: number;
}

interface TaskDetailDto extends TaskDto {
  labels: TaskLabelDto[];
  activeRun: TaskActiveRunDto | null;
  assignedAgent: TaskAssignedAgentDto | null;
  subtasks: TaskDto[];
}

function toTaskDto(task: Task): TaskDto {
  return {
    id: task.id,
    workspaceId: task.workspaceId,
    number: task.number,
    title: task.title,
    titleVersion: task.titleVersion,
    description: task.description,
    descriptionVersion: task.descriptionVersion,
    status: task.status,
    priority: task.priority,
    sortOrder: task.sortOrder,
    dueDate: task.dueDate,
    remindDaysBeforeDue: task.remindDaysBeforeDue,
    parentTaskId: task.parentTaskId,
    assignedAgentId: task.assignedAgentId,
    createdByUserId: task.createdByUserId,
    createdByAgentId: task.createdByAgentId,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

function toTaskActiveRunDto(run: ActiveTaskRunSummary): TaskActiveRunDto {
  return { id: run.id, status: run.status };
}

function toTaskAssignedAgentDto(agent: TaskAssignedAgentDto): TaskAssignedAgentDto {
  return { id: agent.id, name: agent.name };
}

function toTaskBoardDto(task: TaskWithBoardInfo): TaskBoardDto {
  return {
    ...toTaskDto(task),
    labels: task.labels.map(toTaskLabelDto),
    activeRun: task.activeRun && toTaskActiveRunDto(task.activeRun),
    assignedAgent: task.assignedAgent && toTaskAssignedAgentDto(task.assignedAgent),
    subtaskCount: task.subtaskCount,
    subtaskDoneCount: task.subtaskDoneCount,
  };
}

function toTaskDetailDto(task: TaskWithDetails): TaskDetailDto {
  return {
    ...toTaskDto(task),
    labels: task.labels.map(toTaskLabelDto),
    activeRun: task.activeRun && toTaskActiveRunDto(task.activeRun),
    assignedAgent: task.assignedAgent && toTaskAssignedAgentDto(task.assignedAgent),
    subtasks: task.subtasks.map(toTaskDto),
  };
}

export interface TaskResponse {
  task: TaskDto;
}

export interface TaskListResponse {
  tasks: TaskBoardDto[];
}

export interface TaskDetailResponse {
  task: TaskDetailDto;
}

export function toTaskResponse(task: Task): TaskResponse {
  return { task: toTaskDto(task) };
}

export function toTaskListResponse(tasks: TaskWithBoardInfo[]): TaskListResponse {
  return { tasks: tasks.map(toTaskBoardDto) };
}

export function toTaskDetailResponse(task: TaskWithDetails): TaskDetailResponse {
  return { task: toTaskDetailDto(task) };
}
