import type { TaskLabel } from '@repo/database';

export interface TaskLabelDto {
  id: string;
  workspaceId: string;
  name: string;
  color: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export function toTaskLabelDto(taskLabel: TaskLabel): TaskLabelDto {
  return {
    id: taskLabel.id,
    workspaceId: taskLabel.workspaceId,
    name: taskLabel.name,
    color: taskLabel.color,
    createdAt: taskLabel.createdAt,
    updatedAt: taskLabel.updatedAt,
    deletedAt: taskLabel.deletedAt,
  };
}

export interface TaskLabelResponse {
  taskLabel: TaskLabelDto;
}

export interface TaskLabelListResponse {
  taskLabels: TaskLabelDto[];
}

export function toTaskLabelResponse(taskLabel: TaskLabel): TaskLabelResponse {
  return { taskLabel: toTaskLabelDto(taskLabel) };
}

export function toTaskLabelListResponse(taskLabels: TaskLabel[]): TaskLabelListResponse {
  return { taskLabels: taskLabels.map(toTaskLabelDto) };
}
