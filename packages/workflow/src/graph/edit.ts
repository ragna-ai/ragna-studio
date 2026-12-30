import type { WorkflowEdge, WorkflowNode } from '../definition.schema';
import { outgoingEdgesByNode, reachableFrom } from './adjacency';
import type { WorkflowGraph } from './adjacency';

export type FlowInsertTarget =
  | { kind: 'edge'; edgeId: string }
  | { kind: 'end'; sourceId: string; sourceHandle?: 'true' | 'false' };

export interface RemoveStepPlan {
  nodeId: string;
  /** The node itself plus the No-branch steps that go with a condition. */
  removedIds: string[];
  /** Only the No-branch steps, for the confirmation. Empty means no confirmation is needed. */
  branchStepIds: string[];
  /** The step that takes the node's place, or null. */
  replacementId: string | null;
}

function createEdge(
  id: string,
  source: string,
  target: string,
  sourceHandle?: 'true' | 'false',
): WorkflowEdge {
  return sourceHandle === undefined ? { id, source, target } : { id, source, target, sourceHandle };
}

export function insertStep(
  definition: WorkflowGraph,
  target: FlowInsertTarget,
  node: WorkflowNode,
  createEdgeId: () => string,
): WorkflowGraph {
  if (target.kind === 'end') {
    const edge = createEdge(createEdgeId(), target.sourceId, node.id, target.sourceHandle);
    return { nodes: [...definition.nodes, node], edges: [...definition.edges, edge] };
  }
  const split = definition.edges.find((edge) => edge.id === target.edgeId);
  if (!split) {
    return { nodes: [...definition.nodes], edges: [...definition.edges] };
  }
  const intoNode = createEdge(createEdgeId(), split.source, node.id, split.sourceHandle);
  const outOfNode = createEdge(
    createEdgeId(),
    node.id,
    split.target,
    node.type === 'condition' ? 'true' : undefined,
  );
  return {
    nodes: [...definition.nodes, node],
    edges: [...definition.edges.filter((edge) => edge.id !== split.id), intoNode, outOfNode],
  };
}

/** Targets of the edges leaving `handle` of a condition (or all edges when no handle is given). */
function targetsOf(edges: WorkflowEdge[], handle?: 'true' | 'false'): string[] {
  return edges
    .filter((edge) => handle === undefined || edge.sourceHandle === handle)
    .map((edge) => edge.target);
}

/** The steps that move up into the removed node's place. */
function stepsThatTakePlace(definition: WorkflowGraph, nodeId: string): string[] {
  const edges = outgoingEdgesByNode(definition).get(nodeId) ?? [];
  const node = definition.nodes.find((candidate) => candidate.id === nodeId);
  if (node?.type !== 'condition') {
    return targetsOf(edges);
  }
  const yes = targetsOf(edges, 'true');
  return yes.length > 0 ? yes : targetsOf(edges, 'false');
}

export function planRemoveStep(definition: WorkflowGraph, nodeId: string): RemoveStepPlan {
  const node = definition.nodes.find((candidate) => candidate.id === nodeId);
  const kept = stepsThatTakePlace(definition, nodeId);
  const replacementId = kept[0] ?? null;
  const outgoing = outgoingEdgesByNode(definition);
  const edges = outgoing.get(nodeId) ?? [];
  const noStarts = targetsOf(edges, 'false');
  const bothBranchesUsed =
    node?.type === 'condition' && targetsOf(edges, 'true').length > 0 && noStarts.length > 0;
  if (!bothBranchesUsed) {
    return { nodeId, removedIds: [nodeId], branchStepIds: [], replacementId };
  }

  const hasIncoming = new Set(definition.edges.map((edge) => edge.target));
  const roots = definition.nodes
    .map((candidate) => candidate.id)
    .filter((id) => !hasIncoming.has(id));
  const stillReached = reachableFrom(
    roots,
    outgoing,
    (edge) => edge.source === nodeId && edge.sourceHandle === 'false',
  );
  const noBranch = reachableFrom(noStarts, outgoing);
  const branchStepIds = definition.nodes
    .map((candidate) => candidate.id)
    .filter((id) => id !== nodeId && noBranch.has(id) && !stillReached.has(id));
  return { nodeId, removedIds: [nodeId, ...branchStepIds], branchStepIds, replacementId };
}

export function removeStep(
  definition: WorkflowGraph,
  plan: RemoveStepPlan,
  createEdgeId: () => string,
): WorkflowGraph {
  const removed = new Set(plan.removedIds);
  const takers = stepsThatTakePlace(definition, plan.nodeId).filter((id) => !removed.has(id));
  const edges = definition.edges.filter(
    (edge) => !removed.has(edge.source) && !removed.has(edge.target),
  );
  const incoming = definition.edges.filter(
    (edge) => edge.target === plan.nodeId && !removed.has(edge.source),
  );

  for (const parentEdge of incoming) {
    for (const target of takers) {
      const exists = edges.some(
        (edge) =>
          edge.source === parentEdge.source &&
          edge.target === target &&
          edge.sourceHandle === parentEdge.sourceHandle,
      );
      if (!exists) {
        edges.push(createEdge(createEdgeId(), parentEdge.source, target, parentEdge.sourceHandle));
      }
    }
  }

  return { nodes: definition.nodes.filter((node) => !removed.has(node.id)), edges };
}
