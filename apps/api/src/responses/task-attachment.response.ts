import type { TaskAttachmentWithMediaSummary } from '@repo/database';

interface TaskAttachmentDto {
  id: string;
  mediaId: string;
  filename: string;
  mediaType: string;
  size: number;
  url: string;
}

export interface TaskAttachmentListResponse {
  attachments: TaskAttachmentDto[];
}

interface WorkspaceTaskAttachments {
  workspaceId: string;
  attachments: TaskAttachmentWithMediaSummary[];
}

function buildTaskAttachmentDownloadUrl({
  workspaceId,
  mediaId,
}: {
  workspaceId: string;
  mediaId: string;
}): string {
  return `/workspace/${workspaceId}/media/${mediaId}/download`;
}

function toTaskAttachmentDto(
  workspaceId: string,
  attachment: TaskAttachmentWithMediaSummary,
): TaskAttachmentDto {
  return {
    id: attachment.id,
    mediaId: attachment.media.id,
    filename: attachment.media.filename,
    mediaType: attachment.media.mimeType,
    size: attachment.media.size,
    url: buildTaskAttachmentDownloadUrl({ workspaceId, mediaId: attachment.media.id }),
  };
}

export function toTaskAttachmentListResponse({
  workspaceId,
  attachments,
}: WorkspaceTaskAttachments): TaskAttachmentListResponse {
  return {
    attachments: attachments.map((attachment) => toTaskAttachmentDto(workspaceId, attachment)),
  };
}
