import type { AttachmentItem, FileAttachment, Message } from '@microsoft/microsoft-graph-types';

export interface GraphODataCollection<T> {
  value: T[];
  '@odata.nextLink'?: string;
}

export interface GraphDeltaPage<T> extends GraphODataCollection<T> {
  '@odata.deltaLink'?: string;
}

export type GraphRemovedReason = 'changed' | 'deleted';

export type GraphDeltaMessage = Message & { '@removed'?: { reason?: GraphRemovedReason } };

export type GraphWellKnownFolderName =
  | 'inbox'
  | 'sentitems'
  | 'deleteditems'
  | 'junkemail'
  | 'drafts'
  | 'archive';

/** A folder absent from the mailbox is left out. */
export type GraphWellKnownFolderIds = Partial<Record<GraphWellKnownFolderName, string>>;

export type GraphSyncedFolderName = Exclude<GraphWellKnownFolderName, 'drafts'>;

export interface GraphSyncCursor {
  v: 1;
  folders: Partial<Record<GraphSyncedFolderName, string>>;
}

export type GraphAttachmentMetadata = Pick<
  FileAttachment,
  'id' | 'name' | 'contentType' | 'size' | 'isInline' | 'contentId'
>;

/** The package's `FileAttachment` has no `@odata.type`. */
export type GraphFileAttachmentCreate = Pick<
  FileAttachment,
  'name' | 'contentType' | 'contentBytes' | 'contentId' | 'isInline'
> & {
  '@odata.type': '#microsoft.graph.fileAttachment';
};

export interface GraphCreateUploadSessionRequest {
  AttachmentItem: AttachmentItem;
}

export type GraphUploadChunkOutcome =
  | { status: 'pending'; nextRangeStart: number }
  | { status: 'completed'; attachmentId: string };
