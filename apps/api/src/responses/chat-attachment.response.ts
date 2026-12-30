import { IMAGE_KINDS, toChatUploadImageUrl } from '@repo/media';
import type { MediaKind } from '@repo/media';
import type { UploadedChatAttachment } from '../services/media.service';

export interface ChatAttachmentDto {
  id: string;
  mediaId: string;
  filename: string;
  mediaType: string;
  size: number;
  url: string;
}

interface ChatAttachmentUrlSource {
  workspaceId: string;
  mediaId: string;
  kind: MediaKind;
}

// Only images have a public URL. Documents go through the authenticated download route.
function toChatAttachmentUrl({ workspaceId, mediaId, kind }: ChatAttachmentUrlSource): string {
  if (IMAGE_KINDS.includes(kind)) {
    return toChatUploadImageUrl({ ownerId: workspaceId, mediaId });
  }

  return `/workspace/${workspaceId}/media/${mediaId}/download`;
}

function toChatAttachmentDto(
  workspaceId: string,
  { kind, mediaRow, attachmentRow }: UploadedChatAttachment,
): ChatAttachmentDto {
  return {
    id: attachmentRow.id,
    mediaId: mediaRow.id,
    filename: mediaRow.filename,
    mediaType: mediaRow.mimeType,
    size: mediaRow.size,
    url: toChatAttachmentUrl({ workspaceId, mediaId: mediaRow.id, kind }),
  };
}

export interface ChatAttachmentListResponse {
  attachments: ChatAttachmentDto[];
}

export function toChatAttachmentListResponse(
  workspaceId: string,
  attachments: UploadedChatAttachment[],
): ChatAttachmentListResponse {
  return {
    attachments: attachments.map((attachment) => toChatAttachmentDto(workspaceId, attachment)),
  };
}
