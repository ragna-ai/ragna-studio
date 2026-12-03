import type { FlowSize, WorkflowNode } from '@repo/workflow';

const NODE_WIDTH = 340;

export const TRIGGER_SIZE: FlowSize = { width: NODE_WIDTH, height: 40 };
export const STEP_SIZE: FlowSize = { width: NODE_WIDTH, height: 64 };

/** Box of the end slot node: the "+" row of the layout (24) above a short line and the end dot. */
export const END_SLOT_SIZE: FlowSize = { width: 24, height: 40 };

export function sizeOfNode(node: Pick<WorkflowNode, 'type'>): FlowSize {
  return node.type === 'trigger' ? TRIGGER_SIZE : STEP_SIZE;
}
