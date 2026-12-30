import type { WorkflowNode } from '../definition.schema';
import { outgoingEdgesByNode } from './adjacency';
import type { WorkflowGraph } from './adjacency';

type BranchHandle = 'true' | 'false';

/** The steps one branch of a condition walks through before it ends or meets the join. */
export interface MainPathBranch {
  handle: BranchHandle;
  steps: WorkflowNode[];
  /** Conditions met on the branch. The walk stops at the first one and doesn't enter it. */
  nestedConditionCount: number;
}

export interface MainPathStep {
  kind: 'step';
  node: WorkflowNode;
}

export interface MainPathDecision {
  kind: 'decision';
  node: WorkflowNode;
  /** Yes first, then No. */
  branches: [MainPathBranch, MainPathBranch];
}

export type MainPathRow = MainPathStep | MainPathDecision;

/** Node ids reachable from `startId` in breadth-first order, `startId` first. */
function breadthFirstOrder(
  startId: string | undefined,
  outgoing: ReturnType<typeof outgoingEdgesByNode>,
): string[] {
  if (startId === undefined) {
    return [];
  }
  const order: string[] = [];
  const seen = new Set<string>();
  const queue = [startId];
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    order.push(id);
    for (const edge of outgoing.get(id) ?? []) {
      queue.push(edge.target);
    }
  }
  return order;
}

/**
 * The first node both branches lead into, in the order the Yes branch reaches
 * it. Undefined when the branches never meet.
 */
function findJoin(
  yesStartId: string | undefined,
  noStartId: string | undefined,
  outgoing: ReturnType<typeof outgoingEdgesByNode>,
): string | undefined {
  const reachableFromNo = new Set(breadthFirstOrder(noStartId, outgoing));
  return breadthFirstOrder(yesStartId, outgoing).find((id) => reachableFromNo.has(id));
}

/**
 * The main path of a workflow: from the trigger's first child along the
 * first edge of each node. A condition becomes a decision with its two
 * branches, and the path goes on with the join, the node both branches lead
 * into. Without a join the path ends at the decision.
 */
export function findMainPath(graph: WorkflowGraph): MainPathRow[] {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const outgoing = outgoingEdgesByNode(graph);
  const firstTargetOf = (nodeId: string) => outgoing.get(nodeId)?.[0]?.target;
  const branchStartOf = (conditionId: string, handle: BranchHandle) =>
    outgoing.get(conditionId)?.find((edge) => edge.sourceHandle === handle)?.target;

  function walkBranch(
    handle: BranchHandle,
    startId: string | undefined,
    joinId: string | undefined,
  ): MainPathBranch {
    const steps: WorkflowNode[] = [];
    const seen = new Set<string>();
    let nestedConditionCount = 0;
    for (
      let id = startId;
      id !== undefined && id !== joinId && !seen.has(id);
      id = firstTargetOf(id)
    ) {
      seen.add(id);
      const node = nodeById.get(id);
      if (!node) {
        break;
      }
      if (node.type === 'condition') {
        nestedConditionCount += 1;
        break;
      }
      steps.push(node);
    }
    return { handle, steps, nestedConditionCount };
  }

  const trigger = graph.nodes.find((node) => node.type === 'trigger');
  const rows: MainPathRow[] = [];
  const seen = new Set<string>();
  let currentId = trigger ? firstTargetOf(trigger.id) : undefined;
  while (currentId !== undefined && !seen.has(currentId)) {
    seen.add(currentId);
    const node = nodeById.get(currentId);
    if (!node) {
      break;
    }
    if (node.type !== 'condition') {
      rows.push({ kind: 'step', node });
      currentId = firstTargetOf(node.id);
      continue;
    }
    const yesStartId = branchStartOf(node.id, 'true');
    const noStartId = branchStartOf(node.id, 'false');
    const joinId = findJoin(yesStartId, noStartId, outgoing);
    rows.push({
      kind: 'decision',
      node,
      branches: [walkBranch('true', yesStartId, joinId), walkBranch('false', noStartId, joinId)],
    });
    currentId = joinId;
  }
  return rows;
}
