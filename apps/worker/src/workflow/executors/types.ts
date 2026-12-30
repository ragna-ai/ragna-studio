import type { WorkflowAgentTraceStep, WorkflowNode } from '@repo/workflow';

/** Plus the user, to look up user-owned rows. */
export type ExecutorContext = {
  input: string;
  userId: string;
  workspaceId: string;
  /** Makes charge idempotencyKeys stable across retries. */
  runId: string;
};

/** `trace` is only set by agent and team executors. */
export type ExecutorResult = {
  output: string;
  trace?: WorkflowAgentTraceStep[];
};

export type Executor = (node: WorkflowNode, ctx: ExecutorContext) => Promise<ExecutorResult>;
