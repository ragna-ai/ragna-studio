import type { TaskCommentWithPermissions } from '../services/task-comment.service';

interface TaskCommentUserAuthorDto {
  kind: 'user';
  id: string | null;
  name: string | null;
}

interface TaskCommentAgentAuthorDto {
  kind: 'agent';
  id: string | null;
  name: string | null;
  icon: string | null;
  tone: string | null;
}

interface TaskCommentDto {
  id: string;
  taskId: string;
  taskRunId: string | null;
  body: string;
  editedAt: Date | null;
  createdAt: Date;
  author: TaskCommentUserAuthorDto | TaskCommentAgentAuthorDto;
  canEdit: boolean;
  canDelete: boolean;
}

export interface TaskCommentResponse {
  comment: TaskCommentDto;
}

export interface TaskCommentListResponse {
  comments: TaskCommentDto[];
}

function toTaskCommentAuthorDto(
  comment: TaskCommentWithPermissions,
): TaskCommentUserAuthorDto | TaskCommentAgentAuthorDto {
  if (comment.authorKind === 'agent') {
    return {
      kind: 'agent',
      id: comment.authorAgentId,
      name: comment.authorAgentName,
      icon: comment.authorAgentIcon,
      tone: comment.authorAgentTone,
    };
  }
  return { kind: 'user', id: comment.authorUserId, name: comment.authorUserName };
}

function toTaskCommentDto(comment: TaskCommentWithPermissions): TaskCommentDto {
  return {
    id: comment.id,
    taskId: comment.taskId,
    taskRunId: comment.taskRunId,
    body: comment.body,
    editedAt: comment.editedAt,
    createdAt: comment.createdAt,
    author: toTaskCommentAuthorDto(comment),
    canEdit: comment.canEdit,
    canDelete: comment.canDelete,
  };
}

export function toTaskCommentResponse(comment: TaskCommentWithPermissions): TaskCommentResponse {
  return { comment: toTaskCommentDto(comment) };
}

export function toTaskCommentListResponse(
  comments: TaskCommentWithPermissions[],
): TaskCommentListResponse {
  return { comments: comments.map(toTaskCommentDto) };
}
