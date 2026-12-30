import type { WorkflowTool } from '../config.schema';
import type { WorkflowToolContext } from './workflow-tool-context';

// The mapped type fails type-checking when a WorkflowTool lacks an implementation.
type WorkflowTools = {
  [K in WorkflowTool]: (input: string, ctx: WorkflowToolContext) => Promise<unknown>;
};

export const workflowTools: WorkflowTools = {
  placeholder: async () => {
    return { message: 'This is a placeholder tool. No action taken.' };
  },
};
