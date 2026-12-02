import type { WorkflowEdge, WorkflowNode } from '@repo/workflow';

interface GraphPart {
  nodes: readonly WorkflowNode[];
  edges: readonly WorkflowEdge[];
}

export interface BranchTargets {
  yes: string[];
  no: string[];
}

function nameOf(graph: GraphPart, nodeId: string): string[] {
  const node = graph.nodes.find((candidate) => candidate.id === nodeId);
  return node ? [node.data.label] : [];
}

/** The name of the one step that feeds this step. Several or none: undefined. */
export function findPreviousStepName(
  graph: GraphPart,
  nodeId: string,
): string | undefined {
  const names = graph.edges
    .filter((edge) => edge.target === nodeId)
    .flatMap((edge) => nameOf(graph, edge.source));
  return names.length === 1 ? names[0] : undefined;
}

/** The names of the steps a condition continues with on each branch. */
export function findBranchTargets(
  graph: GraphPart,
  nodeId: string,
): BranchTargets {
  const targetsOf = (handle: 'true' | 'false') =>
    graph.edges
      .filter((edge) => edge.source === nodeId && edge.sourceHandle === handle)
      .flatMap((edge) => nameOf(graph, edge.target));
  return { yes: targetsOf('true'), no: targetsOf('false') };
}
