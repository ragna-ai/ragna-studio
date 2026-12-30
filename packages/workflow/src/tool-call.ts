export type WorkflowTokenUsage = {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
};

/** Persisted with the completed step, with no live updates. */
export type WorkflowToolCall = {
  toolName: string;
  input: unknown;
  output: unknown;
  error?: string;
  /** Team delegate calls only. */
  calls?: WorkflowToolCall[];
  /** Team delegate calls only. */
  durationMs?: number;
  /** Team delegate calls only. */
  usage?: WorkflowTokenUsage;
};

/** One entry per AI SDK step of the node's agent loop. */
export type WorkflowAgentTraceStep = {
  text?: string;
  usage?: WorkflowTokenUsage;
  toolCalls: WorkflowToolCall[];
};
