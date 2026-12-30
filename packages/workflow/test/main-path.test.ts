import { describe, expect, test } from 'bun:test';
import { findMainPath } from '../src/graph/main-path';
import type { MainPathRow } from '../src/graph/main-path';
import type { WorkflowNode } from '../src/definition.schema';
import { condition, edge, step } from './flow-helpers';

const trigger: WorkflowNode = {
  id: 'trigger',
  type: 'trigger',
  position: { x: 0, y: 0 },
  data: { label: 'trigger', config: { kind: 'manual' } },
};

function describeRows(rows: MainPathRow[]): string[] {
  return rows.map((row) =>
    row.kind === 'step'
      ? row.node.id
      : `${row.node.id}[${row.branches
          .map(
            (branch) =>
              `${branch.steps.map((node) => node.id).join('>')}${'+c'.repeat(branch.nestedConditionCount)}`,
          )
          .join('|')}]`,
  );
}

describe('findMainPath', () => {
  test('lists a straight chain without the trigger', () => {
    const rows = findMainPath({
      nodes: [trigger, step('a'), step('b')],
      edges: [edge('trigger', 'a'), edge('a', 'b')],
    });
    expect(describeRows(rows)).toEqual(['a', 'b']);
  });

  test('is empty for a trigger alone', () => {
    expect(findMainPath({ nodes: [trigger], edges: [] })).toEqual([]);
  });

  test('continues with the join after a condition', () => {
    const rows = findMainPath({
      nodes: [trigger, condition('c'), step('y'), step('n'), step('join'), step('after')],
      edges: [
        edge('trigger', 'c'),
        edge('c', 'y', 'true'),
        edge('c', 'n', 'false'),
        edge('y', 'join'),
        edge('n', 'join'),
        edge('join', 'after'),
      ],
    });
    expect(describeRows(rows)).toEqual(['c[y|n]', 'join', 'after']);
  });

  test('ends the path at a condition whose branches never meet', () => {
    const rows = findMainPath({
      nodes: [trigger, condition('c'), step('y1'), step('y2'), step('n')],
      edges: [
        edge('trigger', 'c'),
        edge('c', 'y1', 'true'),
        edge('y1', 'y2'),
        edge('c', 'n', 'false'),
      ],
    });
    expect(describeRows(rows)).toEqual(['c[y1>y2|n]']);
  });

  test('gives a branch without an edge no steps', () => {
    const rows = findMainPath({
      nodes: [trigger, condition('c'), step('y')],
      edges: [edge('trigger', 'c'), edge('c', 'y', 'true')],
    });
    expect(describeRows(rows)).toEqual(['c[y|]']);
  });

  test('counts a nested condition and does not enter it', () => {
    const rows = findMainPath({
      nodes: [trigger, condition('c'), step('y'), condition('inner'), step('deep'), step('n')],
      edges: [
        edge('trigger', 'c'),
        edge('c', 'y', 'true'),
        edge('y', 'inner'),
        edge('inner', 'deep', 'true'),
        edge('c', 'n', 'false'),
      ],
    });
    expect(describeRows(rows)).toEqual(['c[y+c|n]']);
  });

  test('lists every step of a long branch', () => {
    const rows = findMainPath({
      nodes: [trigger, condition('c'), step('a'), step('b'), step('d'), step('e')],
      edges: [
        edge('trigger', 'c'),
        edge('c', 'a', 'true'),
        edge('a', 'b'),
        edge('b', 'd'),
        edge('d', 'e'),
      ],
    });
    expect(describeRows(rows)).toEqual(['c[a>b>d>e|]']);
  });

  test('keeps a node with two parents outside a condition on the path', () => {
    const rows = findMainPath({
      nodes: [trigger, step('a'), step('b'), step('shared')],
      edges: [edge('trigger', 'a'), edge('trigger', 'b'), edge('a', 'shared'), edge('b', 'shared')],
    });
    expect(describeRows(rows)).toEqual(['a', 'shared']);
  });

  test('stops on a cycle', () => {
    const rows = findMainPath({
      nodes: [trigger, step('a'), step('b')],
      edges: [edge('trigger', 'a'), edge('a', 'b'), edge('b', 'a')],
    });
    expect(describeRows(rows)).toEqual(['a', 'b']);
  });
});
