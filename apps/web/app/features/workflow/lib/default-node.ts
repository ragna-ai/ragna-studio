import type { WorkflowNode, WorkflowNodeType } from '@repo/workflow';
import { nanoid } from 'nanoid';
import { NODE_TYPE_LABEL_KEYS } from '~/features/workflow/types/node-data';

export function createWorkflowNode(
  type: WorkflowNodeType,
  position: { x: number; y: number },
  t: (key: string) => string,
): WorkflowNode {
  const id = `node-${nanoid(8)}`;
  const label =
    type === 'agent'
      ? t('workflow.addStep.agent.title')
      : t(NODE_TYPE_LABEL_KEYS[type]);

  // A switch lets TypeScript narrow each object against its WorkflowNode union member.
  switch (type) {
    case 'trigger':
      return {
        id,
        type,
        position,
        data: { label, config: { kind: 'manual' } },
      };
    case 'agent':
      return {
        id,
        type,
        position,
        data: { label, config: { agentId: '', prompt: '{{input}}' } },
      };
    case 'tool':
      return {
        id,
        type,
        position,
        data: { label, config: { tool: 'placeholder', input: '{{input}}' } },
      };
    case 'condition':
      return {
        id,
        type,
        position,
        data: { label, config: { left: '{{input}}', operator: 'isNotEmpty' } },
      };
    case 'transform':
      return {
        id,
        type,
        position,
        data: { label, config: { template: '{{input}}' } },
      };
    case 'team':
      return {
        id,
        type,
        position,
        data: {
          label,
          config: {
            mode: 'delegate',
            leadAgentId: '',
            prompt: '{{input}}',
            members: [{ agentId: '', role: '' }],
          },
        },
      };
  }
}

const VERTICAL_SPACING = 180;
const ORIGIN = { x: 80, y: 80 };

/** Stacks nodes down the left side, so new ones don't land under the config panel. */
export function nextFreePosition(existingNodes: WorkflowNode[]): {
  x: number;
  y: number;
} {
  const lastNode = existingNodes.at(-1);
  if (!lastNode) {
    return { ...ORIGIN };
  }
  return {
    x: lastNode.position.x,
    y: lastNode.position.y + VERTICAL_SPACING,
  };
}
