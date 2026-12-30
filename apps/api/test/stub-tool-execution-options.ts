import type { ToolSet } from '@repo/ai';

type ToolExecute = NonNullable<ToolSet[string]['execute']>;

export const stubToolExecutionOptions: Parameters<ToolExecute>[1] = {
  toolCallId: 'call-1',
  messages: [],
  context: undefined,
};
