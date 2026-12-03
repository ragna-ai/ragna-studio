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

/** Where a step's `{{input}}` comes from: the run input, or the output of these steps. */
export type InputSource = { kind: 'run' } | { kind: 'steps'; names: string[] };

/**
 * Mirrors the engine: a step receives the outputs of the steps feeding it, looking through
 * conditions. Without any step feeding it (right after the trigger), it receives the run input.
 */
export function describeInputSource(
  graph: GraphPart,
  nodeId: string,
): InputSource {
  const feeders = new Set<string>();
  const visited = new Set<string>();
  const collect = (targetId: string) => {
    if (visited.has(targetId)) return;
    visited.add(targetId);
    for (const edge of graph.edges.filter(
      (candidate) => candidate.target === targetId,
    )) {
      const source = graph.nodes.find(
        (candidate) => candidate.id === edge.source,
      );
      if (!source || source.type === 'trigger') continue;
      if (source.type === 'condition') collect(source.id);
      else feeders.add(source.id);
    }
  };
  collect(nodeId);

  const names = graph.nodes
    .filter((node) => feeders.has(node.id))
    .map((node) => node.data.label)
    .filter((name, index, all) => all.indexOf(name) === index);
  return names.length === 0 ? { kind: 'run' } : { kind: 'steps', names };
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
