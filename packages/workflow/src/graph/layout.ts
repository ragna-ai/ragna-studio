import type { WorkflowNode } from '../definition.schema';
import { incomingEdgesByNode, outgoingEdgesByNode } from './adjacency';
import type { WorkflowGraph } from './adjacency';

export interface FlowSize {
  width: number;
  height: number;
}

export interface FlowPoint {
  x: number;
  y: number;
}

/** An open end where the "+" and the end dot go: a node without an outgoing edge, or a condition handle without one. */
export interface FlowEndSlot {
  id: string;
  sourceId: string;
  sourceHandle?: 'true' | 'false';
  /** Centre x and top y of the "+" button, half a row gap below the node (below the branch header for a condition). */
  position: FlowPoint;
}

export interface FlowLayout {
  /** Top-left of every node. */
  positions: Record<string, FlowPoint>;
  endSlots: FlowEndSlot[];
  /** Node ids in reading order: by layer, then left to right. */
  order: string[];
}

export interface FlowLayoutOptions {
  rowGap?: number;
  branchGap?: number;
  columnGap?: number;
  branchHeaderHeight?: number;
}

const DEFAULT_OPTIONS: Required<FlowLayoutOptions> = {
  rowGap: 44,
  branchGap: 100,
  columnGap: 40,
  branchHeaderHeight: 46,
};

const END_BUTTON_SIZE = 24;

type BranchHandle = 'true' | 'false';
const BRANCH_HANDLES: BranchHandle[] = ['true', 'false'];

type TreeColumn =
  | { kind: 'node'; id: string }
  | { kind: 'empty'; sourceId: string; handle: BranchHandle };

export function layoutFlow(
  definition: WorkflowGraph,
  sizeOf: (node: WorkflowNode) => FlowSize,
  options: FlowLayoutOptions = {},
): FlowLayout {
  const { rowGap, branchGap, columnGap, branchHeaderHeight } = { ...DEFAULT_OPTIONS, ...options };
  const nodesById = new Map(definition.nodes.map((node) => [node.id, node]));
  const sizes = new Map(definition.nodes.map((node) => [node.id, sizeOf(node)]));
  const outgoing = outgoingEdgesByNode(definition);
  const incoming = incomingEdgesByNode(definition);

  const widthOf = (id: string) => sizes.get(id)?.width ?? 0;
  const heightOf = (id: string) => sizes.get(id)?.height ?? 0;

  const layerOf = computeLayers(definition, outgoing, incoming);
  const layers = groupByLayer(definition, layerOf);

  // Spanning tree: a node hangs under its first incoming edge.
  const treeParent = new Map<string, string>();
  for (const node of definition.nodes) {
    const first = incoming.get(node.id)?.find((edge) => edge.source !== node.id);
    if (first) {
      treeParent.set(node.id, first.source);
    }
  }

  const treeOrder = new Map<string, number>();
  const columnsOf = new Map<string, TreeColumn[]>();
  const roots: string[] = [];
  const visitTree = (id: string) => {
    treeOrder.set(id, treeOrder.size);
    const columns = collectColumns(id);
    for (const column of columns) {
      if (column.kind === 'node' && !treeOrder.has(column.id)) {
        visitTree(column.id);
      }
    }
    columnsOf.set(id, columns);
  };
  const collectColumns = (id: string): TreeColumn[] => {
    const edges = outgoing.get(id) ?? [];
    const owned = (edge: { target: string }) =>
      treeParent.get(edge.target) === id && !treeOrder.has(edge.target);
    const columns: TreeColumn[] = [];
    if (nodesById.get(id)?.type === 'condition') {
      for (const handle of BRANCH_HANDLES) {
        const onHandle = edges.filter((edge) => edge.sourceHandle === handle);
        if (onHandle.length === 0) {
          columns.push({ kind: 'empty', sourceId: id, handle });
        }
        columns.push(...onHandle.filter(owned).map((edge) => nodeColumn(edge.target)));
      }
      columns.push(
        ...edges
          .filter((edge) => edge.sourceHandle === undefined && owned(edge))
          .map((edge) => nodeColumn(edge.target)),
      );
    } else {
      columns.push(...edges.filter(owned).map((edge) => nodeColumn(edge.target)));
    }
    return dedupeNodeColumns(columns);
  };

  for (const node of definition.nodes) {
    if (!incoming.get(node.id)?.length && !treeOrder.has(node.id)) {
      roots.push(node.id);
      visitTree(node.id);
    }
  }
  for (const node of definition.nodes) {
    if (!treeOrder.has(node.id)) {
      roots.push(node.id);
      visitTree(node.id);
    }
  }

  const subtreeWidth = new Map<string, number>();
  const measure = (id: string): number => {
    const cached = subtreeWidth.get(id);
    if (cached !== undefined) {
      return cached;
    }
    const columns = columnsOf.get(id) ?? [];
    const columnWidths = columns.map((column) => (column.kind === 'node' ? measure(column.id) : 0));
    const childrenWidth = blockWidth(columnWidths, branchGap);
    const width = Math.max(widthOf(id), childrenWidth);
    subtreeWidth.set(id, width);
    return width;
  };

  const treeCentre = new Map<string, number>();
  const emptyColumnX = new Map<string, number>();
  const place = (id: string, left: number) => {
    const width = measure(id);
    treeCentre.set(id, left + width / 2);
    const columns = columnsOf.get(id) ?? [];
    const columnWidths = columns.map((column) => (column.kind === 'node' ? measure(column.id) : 0));
    let cursor = left + (width - blockWidth(columnWidths, branchGap)) / 2;
    columns.forEach((column, index) => {
      if (column.kind === 'node') {
        place(column.id, cursor);
      } else {
        emptyColumnX.set(slotKey(column.sourceId, column.handle), cursor);
      }
      cursor += (columnWidths[index] ?? 0) + branchGap;
    });
  };

  let rootCursor = 0;
  for (const rootId of roots) {
    place(rootId, rootCursor);
    rootCursor += measure(rootId) + branchGap;
  }

  // Layer by layer: merges centre under their parents, the rest follow their tree parent, then no overlaps.
  const centre = new Map<string, number>();
  const shiftOf = (id: string) => (centre.get(id) ?? 0) - (treeCentre.get(id) ?? 0);
  for (const layer of layers) {
    const desired = layer.map((id) => ({ id, centre: desiredCentre(id) }));
    desired.sort(
      (a, b) => a.centre - b.centre || (treeOrder.get(a.id) ?? 0) - (treeOrder.get(b.id) ?? 0),
    );
    let previousRight = Number.NEGATIVE_INFINITY;
    for (const { id, centre: wanted } of desired) {
      const left = Math.max(wanted - widthOf(id) / 2, previousRight + columnGap);
      centre.set(id, left + widthOf(id) / 2);
      previousRight = left + widthOf(id);
    }
  }

  function desiredCentre(id: string): number {
    const parents = [...new Set((incoming.get(id) ?? []).map((edge) => edge.source))].filter(
      (parent) => (layerOf.get(parent) ?? 0) < (layerOf.get(id) ?? 0),
    );
    if (parents.length > 1) {
      const sum = parents.reduce((total, parent) => total + (centre.get(parent) ?? 0), 0);
      return sum / parents.length;
    }
    const parent = treeParent.get(id);
    const parentIsPlaced = parent !== undefined && centre.has(parent);
    return (treeCentre.get(id) ?? 0) + (parentIsPlaced ? shiftOf(parent) : 0);
  }

  const rowTops = layers.map(() => 0);
  const rowHeights = layers.map((layer) => Math.max(0, ...layer.map(heightOf)));
  const rowHasCondition = layers.map((layer) =>
    layer.some((id) => nodesById.get(id)?.type === 'condition'),
  );
  for (let index = 1; index < layers.length; index++) {
    const previousTop = rowTops[index - 1] ?? 0;
    const header = rowHasCondition[index - 1] ? branchHeaderHeight : 0;
    rowTops[index] = previousTop + (rowHeights[index - 1] ?? 0) + header + rowGap;
  }

  const positions: Record<string, FlowPoint> = {};
  const order: string[] = [];
  layers.forEach((layer, index) => {
    const ordered = [...layer].sort((a, b) => (centre.get(a) ?? 0) - (centre.get(b) ?? 0));
    for (const id of ordered) {
      positions[id] = { x: (centre.get(id) ?? 0) - widthOf(id) / 2, y: rowTops[index] ?? 0 };
      order.push(id);
    }
  });

  const slotY = (id: string, header: number) =>
    (positions[id]?.y ?? 0) + heightOf(id) + header + rowGap / 2 - END_BUTTON_SIZE / 2;

  const endSlots: FlowEndSlot[] = [];
  for (const id of order) {
    const edges = outgoing.get(id) ?? [];
    if (nodesById.get(id)?.type === 'condition') {
      for (const handle of BRANCH_HANDLES) {
        if (edges.some((edge) => edge.sourceHandle === handle)) {
          continue;
        }
        const x = (emptyColumnX.get(slotKey(id, handle)) ?? 0) + shiftOf(id);
        endSlots.push({
          id: `end:${id}:${handle}`,
          sourceId: id,
          sourceHandle: handle,
          position: { x, y: slotY(id, branchHeaderHeight) },
        });
      }
    } else if (edges.length === 0) {
      endSlots.push({
        id: `end:${id}:out`,
        sourceId: id,
        position: { x: centre.get(id) ?? 0, y: slotY(id, 0) },
      });
    }
  }

  return { positions, endSlots, order };
}

function nodeColumn(id: string): TreeColumn {
  return { kind: 'node', id };
}

function dedupeNodeColumns(columns: TreeColumn[]): TreeColumn[] {
  const seen = new Set<string>();
  return columns.filter((column) => {
    if (column.kind === 'empty') {
      return true;
    }
    if (seen.has(column.id)) {
      return false;
    }
    seen.add(column.id);
    return true;
  });
}

function slotKey(sourceId: string, handle: BranchHandle): string {
  return `${sourceId}:${handle}`;
}

function blockWidth(widths: number[], gap: number): number {
  if (widths.length === 0) {
    return 0;
  }
  return widths.reduce((total, width) => total + width, 0) + gap * (widths.length - 1);
}

/** Longest path from a root. Nodes a cycle keeps from resolving fall back to their parents' deepest layer + 1. */
function computeLayers(
  graph: WorkflowGraph,
  outgoing: ReturnType<typeof outgoingEdgesByNode>,
  incoming: ReturnType<typeof incomingEdgesByNode>,
): Map<string, number> {
  const layerOf = new Map<string, number>();
  const pendingParents = new Map(
    graph.nodes.map((node) => [node.id, incoming.get(node.id)?.length ?? 0]),
  );
  const queue = graph.nodes
    .filter((node) => pendingParents.get(node.id) === 0)
    .map((node) => node.id);
  for (const id of queue) {
    layerOf.set(id, layerOf.get(id) ?? 0);
  }
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index];
    if (id === undefined) {
      continue;
    }
    for (const edge of outgoing.get(id) ?? []) {
      const next = (layerOf.get(id) ?? 0) + 1;
      layerOf.set(edge.target, Math.max(layerOf.get(edge.target) ?? 0, next));
      const remaining = (pendingParents.get(edge.target) ?? 0) - 1;
      pendingParents.set(edge.target, remaining);
      if (remaining === 0) {
        queue.push(edge.target);
      }
    }
  }
  for (const node of graph.nodes) {
    if (layerOf.has(node.id)) {
      continue;
    }
    const parentLayers = (incoming.get(node.id) ?? []).map(
      (edge) => layerOf.get(edge.source) ?? -1,
    );
    layerOf.set(node.id, Math.max(-1, ...parentLayers) + 1);
  }
  return layerOf;
}

function groupByLayer(graph: WorkflowGraph, layerOf: Map<string, number>): string[][] {
  const deepest = Math.max(-1, ...layerOf.values());
  const layers: string[][] = Array.from({ length: deepest + 1 }, () => []);
  for (const node of graph.nodes) {
    layers[layerOf.get(node.id) ?? 0]?.push(node.id);
  }
  return layers;
}
