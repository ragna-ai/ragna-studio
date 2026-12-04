/** Engine-side handle of an ingested file. Opaque to the core. */
export type EngineFileRef = string;

export interface IngestInput {
  workspaceId: string;
  knowledgeBaseId: string;
  fileId: string;
  name: string;
  mimeType: string;
  readFile: () => Promise<Buffer>;
  /** The text the core already extracted, as Markdown. */
  readText: () => Promise<string>;
  /** Aborts the engine work on this file. */
  signal?: AbortSignal;
}

export type IngestProgress =
  | { state: 'done'; engineRef: EngineFileRef }
  | { state: 'running'; engineRef: EngineFileRef }
  | { state: 'failed'; reason: string };

export interface IndexedFile {
  fileId: string;
  engineRef: EngineFileRef;
}

export interface RetrieveInput {
  workspaceId: string;
  knowledgeBaseIds: string[];
  fileIds?: string[];
  query: string;
  limit: number;
}

export interface ReadPassagesInput {
  workspaceId: string;
  knowledgeBaseIds: string[];
  fileId: string;
  position: number;
  before: number;
  after: number;
}

export interface KnowledgePassage {
  fileId: string;
  position: number;
  content: string;
  headingPath: string[];
}

export interface KnowledgeEngine {
  startIngest(input: IngestInput): Promise<IngestProgress>;
  getIngestProgress(ref: EngineFileRef): Promise<IngestProgress>;
  removeFile(ref: EngineFileRef): Promise<void>;
  listIndexedFiles(knowledgeBaseId: string): Promise<IndexedFile[]>;
  retrieve(input: RetrieveInput): Promise<KnowledgePassage[]>;
  readPassages(input: ReadPassagesInput): Promise<KnowledgePassage[]>;
}
