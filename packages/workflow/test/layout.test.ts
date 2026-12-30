import { describe, expect, test } from 'bun:test';
import { layoutFlow } from '../src/graph/layout';
import type { FlowLayout } from '../src/graph/layout';
import type { WorkflowNode } from '../src/definition.schema';
import { condition, edge, sizeOfStep, step } from './flow-helpers';

const centreX = (layout: FlowLayout, id: string) => (layout.positions[id]?.x ?? Number.NaN) + 170;

function expectNoOverlap(layout: FlowLayout) {
  const boxes = Object.values(layout.positions);
  for (const [index, a] of boxes.entries()) {
    for (const b of boxes.slice(index + 1)) {
      const apart = a.x + 340 <= b.x || b.x + 340 <= a.x || a.y + 64 <= b.y || b.y + 64 <= a.y;
      expect(apart).toBe(true);
    }
  }
}

describe('layoutFlow', () => {
  test('lays a chain out in one column with the row gap between steps', () => {
    const layout = layoutFlow(
      { nodes: [step('a'), step('b'), step('c')], edges: [edge('a', 'b'), edge('b', 'c')] },
      sizeOfStep,
    );
    expect(layout.positions['a']).toEqual({ x: 0, y: 0 });
    expect(layout.positions['b']).toEqual({ x: 0, y: 64 + 44 });
    expect(layout.positions['c']).toEqual({ x: 0, y: 2 * (64 + 44) });
    expect(layout.order).toEqual(['a', 'b', 'c']);
  });

  test('puts the end slot half a row gap below the last step, centred', () => {
    const layout = layoutFlow({ nodes: [step('a')], edges: [] }, sizeOfStep);
    expect(layout.endSlots).toEqual([
      { id: 'end:a:out', sourceId: 'a', position: { x: 170, y: 64 + 22 - 12 } },
    ]);
  });

  test('uses the size the caller reports and a row is as tall as its tallest node', () => {
    const sizeOf = (node: WorkflowNode) =>
      node.id === 'a' ? { width: 340, height: 40 } : { width: 340, height: 64 };
    const layout = layoutFlow({ nodes: [step('a'), step('b')], edges: [edge('a', 'b')] }, sizeOf);
    expect(layout.positions['b']?.y).toBe(40 + 44);
  });

  test('a fresh condition gets a Yes slot on the left and a No slot on the right', () => {
    const layout = layoutFlow({ nodes: [condition('c')], edges: [] }, sizeOfStep);
    const [yes, no] = layout.endSlots;
    expect(yes).toMatchObject({ id: 'end:c:true', sourceHandle: 'true' });
    expect(no).toMatchObject({ id: 'end:c:false', sourceHandle: 'false' });
    expect(yes?.position.x).toBeLessThan(170);
    expect(no?.position.x).toBeGreaterThan(170);
    expect(yes?.position.y).toBe(64 + 46 + 22 - 12);
    expect(yes?.position.y).toBe(no?.position.y ?? Number.NaN);
  });

  test('a condition with an empty No branch ends its No slot to the right of the Yes branch', () => {
    const layout = layoutFlow(
      { nodes: [condition('c'), step('y')], edges: [edge('c', 'y', 'true')] },
      sizeOfStep,
    );
    expect(layout.positions['y']?.x).toBeLessThan(layout.positions['c']?.x ?? Number.NaN);
    expect(layout.positions['y']?.y).toBe(64 + 46 + 44);
    const noSlot = layout.endSlots.find((slot) => slot.sourceHandle === 'false');
    expect(noSlot?.position.x).toBeGreaterThan(centreX(layout, 'y') + 170);
    expect(layout.endSlots.some((slot) => slot.sourceHandle === 'true')).toBe(false);
  });

  test('puts Yes on the left and No on the right, centred under the condition', () => {
    const layout = layoutFlow(
      {
        nodes: [condition('c'), step('n'), step('y')],
        edges: [edge('c', 'n', 'false'), edge('c', 'y', 'true')],
      },
      sizeOfStep,
    );
    expect(centreX(layout, 'y')).toBeLessThan(centreX(layout, 'n'));
    expect(centreX(layout, 'c')).toBe((centreX(layout, 'y') + centreX(layout, 'n')) / 2);
    expect(centreX(layout, 'n') - centreX(layout, 'y') - 340).toBe(100);
  });

  test('keeps nested conditions apart', () => {
    const layout = layoutFlow(
      {
        nodes: [condition('c1'), condition('c2'), step('a'), step('b'), step('c')],
        edges: [
          edge('c1', 'c2', 'true'),
          edge('c1', 'c', 'false'),
          edge('c2', 'a', 'true'),
          edge('c2', 'b', 'false'),
        ],
      },
      sizeOfStep,
    );
    expectNoOverlap(layout);
    expect(centreX(layout, 'a')).toBeLessThan(centreX(layout, 'b'));
    expect(centreX(layout, 'b')).toBeLessThan(centreX(layout, 'c'));
    expect(layout.positions['a']?.y).toBe(2 * (64 + 46 + 44));
  });

  test('centres a merge under its two parents without overlap', () => {
    const layout = layoutFlow(
      {
        nodes: [condition('c'), step('y'), step('n'), step('m')],
        edges: [edge('c', 'y', 'true'), edge('c', 'n', 'false'), edge('y', 'm'), edge('n', 'm')],
      },
      sizeOfStep,
    );
    expect(centreX(layout, 'm')).toBe((centreX(layout, 'y') + centreX(layout, 'n')) / 2);
    expect(layout.positions['m']?.y).toBe(64 + 46 + 44 + 64 + 44);
    expectNoOverlap(layout);
  });

  test('uses the longest path for a node that is reached twice', () => {
    const layout = layoutFlow(
      {
        nodes: [step('a'), step('b'), step('c')],
        edges: [edge('a', 'b'), edge('b', 'c'), edge('a', 'c')],
      },
      sizeOfStep,
    );
    expect(layout.positions['c']?.y).toBe(2 * (64 + 44));
  });

  test('places a second root to the right of the first', () => {
    const layout = layoutFlow(
      { nodes: [step('a'), step('b'), step('x')], edges: [edge('a', 'b')] },
      sizeOfStep,
    );
    expect(layout.positions['x']?.y).toBe(0);
    expect(layout.positions['x']?.x).toBeGreaterThan((layout.positions['a']?.x ?? 0) + 340);
    expectNoOverlap(layout);
  });

  test('terminates on a cycle', () => {
    const layout = layoutFlow(
      { nodes: [step('a'), step('b')], edges: [edge('a', 'b'), edge('b', 'a')] },
      sizeOfStep,
    );
    expect(Object.keys(layout.positions).sort()).toEqual(['a', 'b']);
  });
});
