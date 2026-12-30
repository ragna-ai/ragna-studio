export type MediaKind =
  | 'png'
  | 'jpeg'
  | 'webp'
  | 'pdf'
  | 'docx'
  | 'pptx'
  | 'xlsx'
  | 'csv'
  | 'txt'
  | 'md';

/** Consumers accept sets, not hand-kept lists. */
export const IMAGE_KINDS: readonly MediaKind[] = ['png', 'jpeg', 'webp'];

export const DOCUMENT_KINDS: readonly MediaKind[] = [
  'pdf',
  'docx',
  'pptx',
  'xlsx',
  'csv',
  'txt',
  'md',
];

export const MIME_TYPE_BY_MEDIA_KIND: Record<MediaKind, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  txt: 'text/plain',
  md: 'text/markdown',
};

export interface SniffedMedia {
  kind: MediaKind;
  mimeType: string;
}
