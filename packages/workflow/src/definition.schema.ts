import { z } from 'zod';
import {
  agentConfigSchema,
  conditionConfigSchema,
  teamConfigSchema,
  toolConfigSchema,
  transformConfigSchema,
  triggerConfigSchema,
} from './config.schema';

export const NODE_TYPES = ['trigger', 'agent', 'tool', 'condition', 'transform', 'team'] as const;
export type WorkflowNodeType = (typeof NODE_TYPES)[number];

const positionSchema = z.object({
  x: z.number(),
  y: z.number(),
});

// vue-flow node shape: id/type/position/data, with `data.config` typed per node type.
const workflowNodeSchema = z.discriminatedUnion('type', [
  z.object({
    id: z.string(),
    type: z.literal('trigger'),
    position: positionSchema,
    data: z.object({ label: z.string(), config: triggerConfigSchema }),
  }),
  z.object({
    id: z.string(),
    type: z.literal('agent'),
    position: positionSchema,
    data: z.object({ label: z.string(), config: agentConfigSchema }),
  }),
  z.object({
    id: z.string(),
    type: z.literal('tool'),
    position: positionSchema,
    data: z.object({ label: z.string(), config: toolConfigSchema }),
  }),
  z.object({
    id: z.string(),
    type: z.literal('condition'),
    position: positionSchema,
    data: z.object({ label: z.string(), config: conditionConfigSchema }),
  }),
  z.object({
    id: z.string(),
    type: z.literal('transform'),
    position: positionSchema,
    data: z.object({ label: z.string(), config: transformConfigSchema }),
  }),
  z.object({
    id: z.string(),
    type: z.literal('team'),
    position: positionSchema,
    data: z.object({ label: z.string(), config: teamConfigSchema }),
  }),
]);

/** Branching uses sourceHandle 'true'/'false' on edges leaving a condition node. */
export const workflowEdgeSchema = z.object({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  sourceHandle: z.enum(['true', 'false']).optional(),
});

export const workflowDefinitionSchema = z.object({
  nodes: z.array(workflowNodeSchema),
  edges: z.array(workflowEdgeSchema),
});

export type WorkflowNode = z.infer<typeof workflowNodeSchema>;
export type WorkflowEdge = z.infer<typeof workflowEdgeSchema>;
export type WorkflowDefinition = z.infer<typeof workflowDefinitionSchema>;

/** Where a node stores an agent id, as a path inside `node.data.config`. */
export interface NodeAgentReference {
  path: (string | number)[];
  agentId: string;
}

export function getNodeAgentReferences(node: WorkflowNode): NodeAgentReference[] {
  if (node.type === 'agent') {
    return [{ path: ['agentId'], agentId: node.data.config.agentId }];
  }
  if (node.type === 'team') {
    const { leadAgentId, members } = node.data.config;
    return [
      { path: ['leadAgentId'], agentId: leadAgentId },
      ...members.map((member, index) => ({
        path: ['members', index, 'agentId'],
        agentId: member.agentId,
      })),
    ];
  }
  return [];
}

/** Distinct agent ids referenced by any node of the definition. */
export function getWorkflowAgentIds(definition: WorkflowDefinition): string[] {
  const references = definition.nodes.flatMap(getNodeAgentReferences);
  return [...new Set(references.map((reference) => reference.agentId))];
}
