import type { FlowInsertTarget, WorkflowNodeType } from '@repo/workflow';

/** What the add-step menu hands back: where to insert and which step. */
export interface AddStepPayload {
  target: FlowInsertTarget;
  type: WorkflowNodeType;
}

export type BranchHandle = 'true' | 'false';

/** Vue Flow `data` of a canvas edge. No `insertTarget` means no "+" (read-only canvas). */
export type CanvasEdgeData = {
  insertTarget?: FlowInsertTarget;
  branch?: BranchHandle;
  /** Label of the edge's source step, used in the "+" button's aria-label. */
  sourceLabel?: string;
};

/** Vue Flow `data` of an end slot node. No `insertTarget` means no "+" (read-only canvas). */
export type CanvasEndSlotData = {
  insertTarget?: FlowInsertTarget;
};

export const END_SLOT_NODE_TYPE = 'endSlot';
export const CANVAS_EDGE_TYPE = 'workflow';
