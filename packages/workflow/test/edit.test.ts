import { describe, expect, test } from 'bun:test';
import { insertStep, planRemoveStep, removeStep } from '../src/graph/edit';
import { condition, edge, idCounter, step } from './flow-helpers';

const ids = (nodes: { id: string }[]) => nodes.map((node) => node.id).sort();
const pairs = (edges: { source: string; target: string; sourceHandle?: string }[]) =>
  edges.map((e) => `${e.source}${e.sourceHandle ? `.${e.sourceHandle}` : ''}>${e.target}`).sort();

describe('insertStep', () => {
  test('splits an edge into two and keeps the handle on the first half', () => {
    const before = { nodes: [condition('c'), step('t')], edges: [edge('c', 't', 'false')] };
    const after = insertStep(before, { kind: 'edge', edgeId: 'c-false-t' }, step('n'), idCounter());
    expect(pairs(after.edges)).toEqual(['c.false>n', 'n>t']);
    expect(before.edges).toHaveLength(1);
    expect(before.nodes).toHaveLength(2);
  });

  test('a condition inserted on an edge sends the rest down its Yes branch', () => {
    const before = { nodes: [step('a'), step('t')], edges: [edge('a', 't')] };
    const after = insertStep(
      before,
      { kind: 'edge', edgeId: 'a-out-t' },
      condition('c'),
      idCounter(),
    );
    expect(pairs(after.edges)).toEqual(['a>c', 'c.true>t']);
  });

  test('adds a step at an open end', () => {
    const before = { nodes: [condition('c')], edges: [] };
    const after = insertStep(
      before,
      { kind: 'end', sourceId: 'c', sourceHandle: 'false' },
      step('n'),
      idCounter(),
    );
    expect(pairs(after.edges)).toEqual(['c.false>n']);
    expect(ids(after.nodes)).toEqual(['c', 'n']);
  });

  test('adds a step after a plain node without a handle', () => {
    const after = insertStep(
      { nodes: [step('a')], edges: [] },
      { kind: 'end', sourceId: 'a' },
      step('n'),
      idCounter(),
    );
    expect(after.edges).toEqual([{ id: 'new-0', source: 'a', target: 'n' }]);
  });
});

describe('removeStep', () => {
  test('reconnects the parent to the child in a chain', () => {
    const definition = {
      nodes: [step('a'), step('b'), step('c')],
      edges: [edge('a', 'b'), edge('b', 'c')],
    };
    const plan = planRemoveStep(definition, 'b');
    expect(plan).toEqual({ nodeId: 'b', removedIds: ['b'], branchStepIds: [], replacementId: 'c' });
    const after = removeStep(definition, plan, idCounter());
    expect(pairs(after.edges)).toEqual(['a>c']);
    expect(ids(after.nodes)).toEqual(['a', 'c']);
  });

  test('keeps the parent handle when it reconnects', () => {
    const definition = {
      nodes: [condition('c'), step('b'), step('d')],
      edges: [edge('c', 'b', 'false'), edge('b', 'd')],
    };
    const after = removeStep(definition, planRemoveStep(definition, 'b'), idCounter());
    expect(pairs(after.edges)).toEqual(['c.false>d']);
  });

  test('removing the last step leaves no replacement', () => {
    const definition = { nodes: [step('a'), step('b')], edges: [edge('a', 'b')] };
    const plan = planRemoveStep(definition, 'b');
    expect(plan.replacementId).toBeNull();
    expect(pairs(removeStep(definition, plan, idCounter()).edges)).toEqual([]);
  });

  test('does not duplicate an edge that already exists', () => {
    const definition = {
      nodes: [step('a'), step('b'), step('c')],
      edges: [edge('a', 'b'), edge('b', 'c'), edge('a', 'c')],
    };
    const after = removeStep(definition, planRemoveStep(definition, 'b'), idCounter());
    expect(pairs(after.edges)).toEqual(['a>c']);
  });

  test('a condition with only a Yes branch hands over to that branch', () => {
    const definition = {
      nodes: [step('a'), condition('c'), step('y')],
      edges: [edge('a', 'c'), edge('c', 'y', 'true')],
    };
    const plan = planRemoveStep(definition, 'c');
    expect(plan).toEqual({ nodeId: 'c', removedIds: ['c'], branchStepIds: [], replacementId: 'y' });
    expect(pairs(removeStep(definition, plan, idCounter()).edges)).toEqual(['a>y']);
  });

  test('a condition with only a No branch keeps that branch', () => {
    const definition = {
      nodes: [step('a'), condition('c'), step('n')],
      edges: [edge('a', 'c'), edge('c', 'n', 'false')],
    };
    const plan = planRemoveStep(definition, 'c');
    expect(plan).toMatchObject({ removedIds: ['c'], branchStepIds: [], replacementId: 'n' });
    expect(pairs(removeStep(definition, plan, idCounter()).edges)).toEqual(['a>n']);
  });

  test('a condition without branches just disappears', () => {
    const definition = { nodes: [step('a'), condition('c')], edges: [edge('a', 'c')] };
    const plan = planRemoveStep(definition, 'c');
    expect(plan.replacementId).toBeNull();
    expect(ids(removeStep(definition, plan, idCounter()).nodes)).toEqual(['a']);
  });

  test('with both branches it keeps Yes and removes the No steps', () => {
    const definition = {
      nodes: [step('a'), condition('c'), step('y'), step('n1'), step('n2')],
      edges: [edge('a', 'c'), edge('c', 'y', 'true'), edge('c', 'n1', 'false'), edge('n1', 'n2')],
    };
    const plan = planRemoveStep(definition, 'c');
    expect(plan).toEqual({
      nodeId: 'c',
      removedIds: ['c', 'n1', 'n2'],
      branchStepIds: ['n1', 'n2'],
      replacementId: 'y',
    });
    const after = removeStep(definition, plan, idCounter());
    expect(ids(after.nodes)).toEqual(['a', 'y']);
    expect(pairs(after.edges)).toEqual(['a>y']);
  });

  test('a No step that the Yes branch also reaches stays', () => {
    const definition = {
      nodes: [condition('c'), step('y'), step('n1'), step('m'), step('n2')],
      edges: [
        edge('c', 'y', 'true'),
        edge('c', 'n1', 'false'),
        edge('y', 'm'),
        edge('n1', 'm'),
        edge('n1', 'n2'),
      ],
    };
    const plan = planRemoveStep(definition, 'c');
    expect(plan.branchStepIds).toEqual(['n1', 'n2']);
    expect(plan.removedIds).not.toContain('m');
    const after = removeStep(definition, plan, idCounter());
    expect(ids(after.nodes)).toEqual(['m', 'y']);
    expect(pairs(after.edges)).toEqual(['y>m']);
  });
});
