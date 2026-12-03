import type {
  WorkflowEdge,
  WorkflowNode,
  WorkflowStepStatus,
} from '@repo/workflow';
import { layoutFlow } from '@repo/workflow';
import { sizeOfNode } from '~/features/workflow/components/canvas/canvas-size';

interface HasStatus {
  status: WorkflowStepStatus;
}

const NOT_RUN_STATUSES: readonly WorkflowStepStatus[] = ['pending', 'skipped'];

/** The nodes top to bottom, left to right: the order the canvas draws them in. */
export function orderNodesByLayout<Node extends WorkflowNode>(
  nodes: readonly Node[],
  edges: readonly WorkflowEdge[],
): Node[] {
  const { positions } = layoutFlow(
    { nodes: [...nodes], edges: [...edges] },
    sizeOfNode,
  );
  const positionOf = (node: Node) => positions[node.id] ?? node.position;
  return [...nodes].sort((a, b) => {
    const first = positionOf(a);
    const second = positionOf(b);
    return first.y - second.y || first.x - second.x;
  });
}

/** The step to show first: the failed one, else the running one, else the last that ran. */
export function pickStepToOpen(
  orderedNodes: readonly WorkflowNode[],
  stepByNodeId: ReadonlyMap<string, HasStatus>,
): string | null {
  const withStatus = orderedNodes.flatMap((node) => {
    const step = stepByNodeId.get(node.id);
    return step ? [{ id: node.id, status: step.status }] : [];
  });
  const failed = withStatus.find((step) => step.status === 'failed');
  if (failed) return failed.id;
  const running = withStatus.find((step) => step.status === 'running');
  if (running) return running.id;
  const ran = withStatus.filter(
    (step) => !NOT_RUN_STATUSES.includes(step.status),
  );
  return ran.at(-1)?.id ?? null;
}
