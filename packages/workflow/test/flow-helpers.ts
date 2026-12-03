import type { WorkflowEdge, WorkflowNode } from '../src/definition.schema';
import type { FlowSize } from '../src/graph/layout';

export const STEP_SIZE: FlowSize = { width: 340, height: 64 };

export function step(id: string): WorkflowNode {
  return {
    id,
    type: 'transform',
    position: { x: 0, y: 0 },
    data: { label: id, config: { template: '' } },
  };
}

export function condition(id: string): WorkflowNode {
  return {
    id,
    type: 'condition',
    position: { x: 0, y: 0 },
    data: { label: id, config: { left: '', operator: 'isEmpty' } },
  };
}

export function edge(
  source: string,
  target: string,
  sourceHandle?: 'true' | 'false',
): WorkflowEdge {
  const id = `${source}-${sourceHandle ?? 'out'}-${target}`;
  return sourceHandle === undefined ? { id, source, target } : { id, source, target, sourceHandle };
}

export function idCounter(): () => string {
  let next = 0;
  return () => `new-${next++}`;
}

export const sizeOfStep = () => STEP_SIZE;
