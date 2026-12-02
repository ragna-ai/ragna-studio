import type { WorkflowNodeType } from '@repo/workflow';

export type AddStepKey =
  | 'agent'
  | 'team'
  | 'condition'
  | 'transform'
  | 'approval';

export interface AddStepOption {
  key: AddStepKey;
  /** `null` while the step doesn't exist yet: the row shows but can't be picked. */
  type: WorkflowNodeType | null;
  icon: `hugeicons:${string}`;
}

export const ADD_STEP_OPTIONS: readonly AddStepOption[] = [
  { key: 'agent', type: 'agent', icon: 'hugeicons:robotic' },
  { key: 'team', type: 'team', icon: 'hugeicons:user-group' },
  { key: 'condition', type: 'condition', icon: 'hugeicons:git-branch' },
  { key: 'transform', type: 'transform', icon: 'hugeicons:shuffle' },
  { key: 'approval', type: null, icon: 'hugeicons:user-check-01' },
];
