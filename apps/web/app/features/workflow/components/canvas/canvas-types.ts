import type { FlowInsertTarget, WorkflowNodeType } from '@repo/workflow';

export interface AddStepPayload {
  target: FlowInsertTarget;
  type: WorkflowNodeType;
}

export type BranchHandle = 'true' | 'false';

/** No `insertTarget` means no "+" (read-only canvas). */
export type CanvasEdgeData = {
  insertTarget?: FlowInsertTarget;
  branch?: BranchHandle;
  sourceLabel?: string;
};

/** No `insertTarget` means no "+" (read-only canvas). */
export type CanvasEndSlotData = {
  insertTarget?: FlowInsertTarget;
};

export const END_SLOT_NODE_TYPE = 'endSlot';
export const CANVAS_EDGE_TYPE = 'workflow';
