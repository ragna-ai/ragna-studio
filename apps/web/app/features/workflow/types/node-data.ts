import type {
  AgentConfig,
  ConditionConfig,
  TeamConfig,
  ToolConfig,
  TransformConfig,
  TriggerConfig,
  WorkflowNode,
  WorkflowNodeType,
  WorkflowStepStatus,
} from '@repo/workflow';

export type WorkflowNodeConfig =
  | TriggerConfig
  | AgentConfig
  | ToolConfig
  | ConditionConfig
  | TransformConfig
  | TeamConfig;

/** `stepStatus` and `stepToolCallCount` are only set on the read-only run view. */
export type WorkflowNodeData = {
  label: string;
  config: WorkflowNodeConfig;
  stepStatus?: WorkflowStepStatus;
  stepToolCallCount?: number;
};

/** Canvas-only rendering fields, so they stay out of `@repo/workflow`. */
export type RenderableWorkflowNode = WorkflowNode & {
  data: { stepStatus?: WorkflowStepStatus; stepToolCallCount?: number };
};

export const NODE_TYPE_LABEL_KEYS: Record<WorkflowNodeType, string> = {
  trigger: 'workflow.nodeType.trigger',
  agent: 'workflow.nodeType.agent',
  tool: 'workflow.nodeType.tool',
  condition: 'workflow.nodeType.condition',
  transform: 'workflow.nodeType.transform',
  team: 'workflow.nodeType.team',
};
