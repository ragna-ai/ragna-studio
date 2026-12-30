import type { WorkflowDefinition, WorkflowEdge, WorkflowNode } from './definition.schema';

type ExecutionNode = {
  id: WorkflowNode['id'];
  type: WorkflowNode['type'];
  config: WorkflowNode['data']['config'];
};

type ExecutionEdge = {
  source: WorkflowEdge['source'];
  target: WorkflowEdge['target'];
  sourceHandle: WorkflowEdge['sourceHandle'] | null;
};

function toExecutionNodes(nodes: WorkflowNode[]): ExecutionNode[] {
  return nodes
    .map((node) => ({ id: node.id, type: node.type, config: node.data.config }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

function toExecutionEdges(edges: WorkflowEdge[]): ExecutionEdge[] {
  return edges
    .map((edge) => ({
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle ?? null,
    }))
    .sort(
      (a, b) =>
        a.source.localeCompare(b.source) ||
        a.target.localeCompare(b.target) ||
        (a.sourceHandle ?? '').localeCompare(b.sourceHandle ?? ''),
    );
}

// jsonb and Zod reorder keys, so sort them. Array order still matters.
function toStableJson(value: unknown): string {
  return JSON.stringify(value, (_key, node: unknown) => {
    if (typeof node !== 'object' || node === null || Array.isArray(node)) {
      return node;
    }
    const record = node as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, record[key]]),
    );
  });
}

/** Position, label and edge ids don't count. An unpublished workflow is never equivalent. */
export function isExecutionEquivalent(
  draft: WorkflowDefinition,
  published: WorkflowDefinition | null,
): boolean {
  if (published === null) {
    return false;
  }

  const draftShape = {
    nodes: toExecutionNodes(draft.nodes),
    edges: toExecutionEdges(draft.edges),
  };
  const publishedShape = {
    nodes: toExecutionNodes(published.nodes),
    edges: toExecutionEdges(published.edges),
  };

  return toStableJson(draftShape) === toStableJson(publishedShape);
}
