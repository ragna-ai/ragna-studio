import type {
  AgentMarkIcon,
  AgentMarkTone,
  AgentToolGrant,
} from '@repo/ai/client';

export interface AgentAiModelRef {
  provider: string;
  model: string;
  displayName: string;
}

export type AgentReasoningEffort = 'none' | 'low' | 'medium' | 'high';

export interface AgentSettings {
  temperature?: number | null;
  maxOutputTokens?: number | null;
  reasoning?: AgentReasoningEffort | null;
}

/** Unset fields fall back to the id-derived look. */
export interface AgentMarkFields {
  icon?: string | null;
  tone?: string | null;
  imageUrl?: string | null;
}

export interface AgentLockUser {
  id: string;
  name: string;
}

export interface AgentLockApproval {
  approvedBy: AgentLockUser | null;
  approvedAt: string;
}

export interface AgentLock {
  versionId: string;
  versionNumber: number;
  lockedBy: AgentLockUser | null;
  lockedAt: string;
  approval: AgentLockApproval | null;
}

/** The API decides, the web only renders. */
export interface AgentLockActions {
  canLock: boolean;
  canUnlock: boolean;
  canApprove: boolean;
  canRevoke: boolean;
}

export interface AgentVersion {
  id: string;
  versionNumber: number;
  lockedBy: AgentLockUser | null;
  lockedAt: string;
  approvedBy: AgentLockUser | null;
  approvedAt: string | null;
  revokedBy: AgentLockUser | null;
  revokedAt: string | null;
  unlockedBy: AgentLockUser | null;
  unlockedAt: string | null;
}

export interface AgentVersionManyResponse {
  versions: AgentVersion[];
}

export interface AgentUsage {
  workflowCount: number;
  assignedTaskCount: number;
}

export interface Agent extends AgentMarkFields {
  id: string;
  userId: string | null;
  workspaceId: string;
  aiModelId: string;
  name: string;
  systemPrompt: string;
  description?: string;
  context?: string | null;
  toolGrants?: AgentToolGrant[];
  settings?: AgentSettings | null;
  aiModel?: AgentAiModelRef;
  /** Soft pin, injected into the system prompt when the `datasets` tool is enabled. */
  defaultDatasetId?: string | null;
  imageMediaId?: string | null;
  lock?: AgentLock | null;
  /** Only on the agent detail. */
  lockActions?: AgentLockActions;
}

export interface AgentTemplate {
  id: string;
  name: string;
  description: string;
  aiModel: { displayName: string };
}

export interface AgentTemplateManyResponse {
  templates: AgentTemplate[];
}

export interface AgentResponse {
  agent: Agent;
}

export interface AgentManyResponse {
  agents: Agent[];
  meta: {
    totalCount: number;
  };
}

/** workspaceId comes from the path, never the body. */
export type CreateAgentRequest = Omit<
  Agent,
  | 'id'
  | 'userId'
  | 'workspaceId'
  | 'aiModel'
  | 'imageUrl'
  | 'lock'
  | 'lockActions'
>;

export type UpdateAgentRequest = Partial<CreateAgentRequest> &
  Pick<Agent, 'icon' | 'tone' | 'imageMediaId'>;

/** `imageUrl` is only for the preview and never sent. */
export interface AgentMarkValue {
  icon: AgentMarkIcon | null;
  tone: AgentMarkTone | null;
  imageMediaId: string | null;
  imageUrl: string | null;
}

export interface UploadedAgentImage {
  mediaId: string;
}

export interface AgentMemory {
  content: string;
}

export interface AgentMemoryResponse {
  memory: AgentMemory;
}

export type UpdateAgentMemoryRequest = AgentMemory;

export type AgentContextDocumentStatus =
  | 'pending'
  | 'ingesting'
  | 'ready'
  | 'failed';

export interface AgentContextDocument {
  id: string;
  name: string;
  mimeType: string;
  fileSize: number;
  charCount: number;
  status: AgentContextDocumentStatus;
  isTruncated: boolean;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Picked by total ready extracted text against injectionThreshold. */
export type AgentContextDocumentMode = 'inject' | 'retrieval';

export interface AgentContextDocumentSummary {
  totalReadyChars: number;
  injectionThreshold: number;
  mode: AgentContextDocumentMode;
}

export interface AgentContextDocumentManyResponse {
  documents: AgentContextDocument[];
  summary: AgentContextDocumentSummary;
}

export interface AgentContextDocumentResponse {
  document: AgentContextDocument;
}
