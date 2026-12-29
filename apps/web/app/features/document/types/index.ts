export interface Document {
  id: string;
  workspaceId: string;
  folderId: string | null;
  folderName: string | null;
  title: string;
  content: string;
  /** Missing from an API older than this build. */
  contentVersion?: number;
  createdByUserId: string | null;
  createdByUserName: string | null;
  createdByAgentId: string | null;
  createdByAgentName: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A document as the lists send it: without its text. */
export type DocumentListItem = Omit<Document, 'content'>;

export interface DocumentResponse {
  document: Document;
}

export interface DocumentManyResponse {
  documents: DocumentListItem[];
}

export type CreateDocumentRequest = {
  title: string;
  content?: string;
  folderId?: string | null;
};

export type UpdateDocumentRequest = {
  title?: string;
  content?: string;
  folderId?: string | null;
};

export type DocumentExportFormat = 'md' | 'txt' | 'pdf' | 'docx';

export interface Folder {
  id: string;
  workspaceId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  documentCount: number;
}

export interface FolderResponse {
  folder: Folder;
}

export interface FolderManyResponse {
  folders: Folder[];
}
