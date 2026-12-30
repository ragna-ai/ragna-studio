export type CloudDriveItemKind = 'folder' | 'file';

export interface CloudDriveItem {
  /** Opaque, only valid with its connection. */
  id: string;
  name: string;
  kind: CloudDriveItemKind;
  mimeType: string | null;
  sizeBytes: number | null;
  modifiedAt: Date;
  webUrl: string;
}

export interface CloudDrivePage {
  items: CloudDriveItem[];
  /** Opaque: a page token or next link. */
  nextCursor: string | null;
}

export interface CloudDriveFileContent {
  item: CloudDriveItem;
  /** After export, for vendor-native files. */
  mimeType: string;
  bytes: Buffer;
}

export type CloudDriveFileFormat = 'markdown' | 'text' | 'csv';

export interface SearchCloudDriveParams {
  query: string;
  cursor?: string;
}

export interface ListCloudDriveFolderParams {
  /** `null` is the drive root. */
  folderId: string | null;
  cursor?: string;
}

export interface GetCloudDriveItemParams {
  itemId: string;
}

export interface ReadCloudDriveContentParams {
  itemId: string;
  maxBytes: number;
}

export interface CreateCloudDriveFileParams {
  name: string;
  /** `null` is the drive root. */
  folderId: string | null;
  format: CloudDriveFileFormat;
  content: string;
}

export interface UpdateCloudDriveFileParams {
  itemId: string;
  content: string;
}

export interface CloudDriveProvider {
  search(params: SearchCloudDriveParams): Promise<CloudDrivePage>;
  listFolder(params: ListCloudDriveFolderParams): Promise<CloudDrivePage>;
  getItem(params: GetCloudDriveItemParams): Promise<CloudDriveItem>;
  readContent(params: ReadCloudDriveContentParams): Promise<CloudDriveFileContent>;
  createFile(params: CreateCloudDriveFileParams): Promise<CloudDriveItem>;
  updateFileContent(params: UpdateCloudDriveFileParams): Promise<CloudDriveItem>;
}

/** Providers never refresh or cache tokens. */
export interface CloudDriveProviderOptions {
  getAccessToken: () => Promise<string>;
  sleep?: (ms: number) => Promise<void>;
}

export type ResolvedCloudDrive =
  | { status: 'ready'; provider: CloudDriveProvider; connectionId: string }
  | { status: 'not_connected' }
  | { status: 'needs_reauth'; connectionId: string };
