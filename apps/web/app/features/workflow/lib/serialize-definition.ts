import type {
  WorkflowDefinition,
  WorkflowEdge,
  WorkflowNode,
} from '@repo/workflow';

/** Strips Vue Flow's bookkeeping. The node cast is safe: only the node type's own fields are picked. */
export function toWorkflowDefinition(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
): WorkflowDefinition {
  return {
    nodes: nodes.map(
      (node) =>
        ({
          id: node.id,
          type: node.type,
          position: { x: node.position.x, y: node.position.y },
          data: { label: node.data.label, config: node.data.config },
        }) as WorkflowNode,
    ),
    edges: edges.map((edge) => {
      const plain: WorkflowEdge = {
        id: edge.id,
        source: edge.source,
        target: edge.target,
      };
      return edge.sourceHandle
        ? { ...plain, sourceHandle: edge.sourceHandle }
        : plain;
    }),
  };
}
