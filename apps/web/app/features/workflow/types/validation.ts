import type { WorkflowGraphIssue } from '@repo/workflow';

export interface WorkflowFieldIssue {
  /** Dot path in the node config, e.g. `members.1.agentId`. Empty for the whole node. */
  field: string;
  messageKey: string;
  messageParams?: Readonly<Record<string, number>>;
}

export interface WorkflowDraftValidation {
  nodeIssues: Map<string, WorkflowFieldIssue[]>;
  definitionIssues: WorkflowFieldIssue[];
  graphIssues: WorkflowGraphIssue[];
  canSave: boolean;
  canPublish: boolean;
}

export interface WorkflowBlockingMessage {
  messageKey: string;
  count: number;
}
