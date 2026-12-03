import type { WorkflowDefinition, WorkflowEdge } from '../definition.schema';

export type WorkflowGraph = Pick<WorkflowDefinition, 'nodes' | 'edges'>;

const HANDLE_RANK = { true: 0, false: 1 } as const;

function handleRank(edge: WorkflowEdge): number {
  return edge.sourceHandle === undefined ? 2 : HANDLE_RANK[edge.sourceHandle];
}

/** Edges between known nodes, grouped by source. A node's list reads Yes edges first, then No, then the rest. */
export function outgoingEdgesByNode(graph: WorkflowGraph): Map<string, WorkflowEdge[]> {
  const nodeIds = new Set(graph.nodes.map((node) => node.id));
  const outgoing = new Map<string, WorkflowEdge[]>(graph.nodes.map((node) => [node.id, []]));
  for (const edge of graph.edges) {
    if (nodeIds.has(edge.source) && nodeIds.has(edge.target)) {
      outgoing.get(edge.source)?.push(edge);
    }
  }
  for (const edges of outgoing.values()) {
    edges.sort((a, b) => handleRank(a) - handleRank(b));
  }
  return outgoing;
}

/** Edges between known nodes, grouped by target, in definition order. */
export function incomingEdgesByNode(graph: WorkflowGraph): Map<string, WorkflowEdge[]> {
  const nodeIds = new Set(graph.nodes.map((node) => node.id));
  const incoming = new Map<string, WorkflowEdge[]>(graph.nodes.map((node) => [node.id, []]));
  for (const edge of graph.edges) {
    if (nodeIds.has(edge.source) && nodeIds.has(edge.target)) {
      incoming.get(edge.target)?.push(edge);
    }
  }
  return incoming;
}

/** Ids reachable from `starts` (starts included), never following an edge `skipEdge` rejects. */
export function reachableFrom(
  starts: readonly string[],
  outgoing: Map<string, WorkflowEdge[]>,
  skipEdge: (edge: WorkflowEdge) => boolean = () => false,
): Set<string> {
  const reached = new Set<string>();
  const stack = [...starts];
  while (stack.length > 0) {
    const id = stack.pop();
    if (id === undefined || reached.has(id)) {
      continue;
    }
    reached.add(id);
    for (const edge of outgoing.get(id) ?? []) {
      if (!skipEdge(edge)) {
        stack.push(edge.target);
      }
    }
  }
  return reached;
}
