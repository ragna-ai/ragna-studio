<script setup lang="ts">
import type {
  FlowEndSlot,
  FlowLayout,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeType,
} from '@repo/workflow';
import type { Edge, Node, NodeMouseEvent, NodeProps } from '@xyflow/vue';
import { setupVueFlow, useVueFlowStore } from '@xyflow/vue';
import { layoutFlow, NODE_TYPES } from '@repo/workflow';
import { Canvas } from '~/components/ai-elements/canvas';
import WorkflowCanvasControls from '~/features/workflow/components/canvas/WorkflowCanvasControls.vue';
import WorkflowCanvasEdge from '~/features/workflow/components/canvas/WorkflowCanvasEdge.vue';
import WorkflowEndSlotNode from '~/features/workflow/components/canvas/WorkflowEndSlotNode.vue';
import {
  CANVAS_EDGE_TYPE,
  END_SLOT_NODE_TYPE,
} from '~/features/workflow/components/canvas/canvas-types';
import type {
  AddStepPayload,
  CanvasEdgeData,
  CanvasEndSlotData,
} from '~/features/workflow/components/canvas/canvas-types';
import {
  END_SLOT_SIZE,
  sizeOfNode,
} from '~/features/workflow/components/canvas/canvas-size';
import { useCanvasViewport } from '~/features/workflow/components/canvas/useCanvasViewport';
import type { CanvasBox } from '~/features/workflow/components/canvas/useCanvasViewport';
import WorkflowFlowNode from '~/features/workflow/components/WorkflowFlowNode.vue';
import type { WorkflowNodeData } from '~/features/workflow/types/node-data';
import type { WorkflowFieldIssue } from '~/features/workflow/types/validation';

// Imports

interface Props {
  /** Read-only canvas of the run view: no "+", step status badges instead of issue icons. */
  readonly?: boolean;
  /** Validation issues per node id; the run view passes none. */
  nodeIssues?: ReadonlyMap<string, WorkflowFieldIssue[]>;
  selectedNodeId?: string | null;
  /** The Sheet covers the right part of the canvas; affects fit and pan. */
  panelOpen?: boolean;
}

// Props
const props = withDefaults(defineProps<Props>(), {
  readonly: false,
  nodeIssues: () => new Map(),
  selectedNodeId: null,
  panelOpen: false,
});

// Emits
const emit = defineEmits<{
  (e: 'select-node', nodeId: string | null): void;
  (e: 'add-step', payload: AddStepPayload): void;
}>();

// Refs
const nodes = defineModel<WorkflowNode[]>('nodes', { required: true });
const edges = defineModel<WorkflowEdge[]>('edges', { required: true });

// Computed
const layout = computed<FlowLayout>(() =>
  layoutFlow({ nodes: nodes.value, edges: edges.value }, sizeOfNode),
);

const displayNodes = computed<Node[]>(() => [
  ...nodes.value.map((node) => ({
    ...node,
    position: layout.value.positions[node.id] ?? node.position,
    selected: node.id === props.selectedNodeId,
  })),
  ...layout.value.endSlots.map(toEndSlotNode),
]);

const labelByNodeId = computed(
  () => new Map(nodes.value.map((node) => [node.id, node.data.label])),
);

const displayEdges = computed<Edge[]>(() => [
  ...edges.value.map((edge): Edge<CanvasEdgeData> => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle,
    type: CANVAS_EDGE_TYPE,
    data: {
      branch: edge.sourceHandle,
      sourceLabel: labelByNodeId.value.get(edge.source),
      insertTarget: props.readonly
        ? undefined
        : { kind: 'edge', edgeId: edge.id },
    },
  })),
  ...layout.value.endSlots.map((slot): Edge<CanvasEdgeData> => ({
    id: `${slot.id}-edge`,
    source: slot.sourceId,
    sourceHandle: slot.sourceHandle,
    target: slot.id,
    type: CANVAS_EDGE_TYPE,
    data: { branch: slot.sourceHandle },
  })),
]);

const contentBox = computed<CanvasBox | null>(() =>
  boxAround(displayNodes.value),
);
const selectedBox = computed<CanvasBox | null>(() => {
  const selected = displayNodes.value.find(
    (node) => node.id === props.selectedNodeId,
  );
  return selected ? boxOfNode(selected) : null;
});
const layoutKey = computed(() => JSON.stringify(layout.value.positions));

// Composables
// Created here so the viewport helpers below can drive the flow that <Canvas> renders.
const flow = setupVueFlow();
const flowState = useVueFlowStore();
const { fit, revealSelection } = useCanvasViewport({
  flow,
  flowState,
  contentBox,
  selectedBox,
  panelOpen: toRef(props, 'panelOpen'),
});

// Functions
function toEndSlotNode(slot: FlowEndSlot): Node<CanvasEndSlotData> {
  return {
    id: slot.id,
    type: END_SLOT_NODE_TYPE,
    position: {
      x: slot.position.x - END_SLOT_SIZE.width / 2,
      y: slot.position.y,
    },
    data: {
      insertTarget: props.readonly
        ? undefined
        : {
            kind: 'end',
            sourceId: slot.sourceId,
            sourceHandle: slot.sourceHandle,
          },
    },
  };
}

function boxOfNode(node: Node): CanvasBox {
  const size =
    node.type === END_SLOT_NODE_TYPE
      ? END_SLOT_SIZE
      : sizeOfNode({ type: node.type as WorkflowNodeType });
  return { x: node.position.x, y: node.position.y, ...size };
}

function boxAround(items: Node[]): CanvasBox | null {
  if (items.length === 0) return null;
  const boxes = items.map(boxOfNode);
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function writePositionsBack() {
  if (props.readonly) return;
  const { positions } = layout.value;
  const isMoved = (node: WorkflowNode) => {
    const next = positions[node.id];
    return !!next && (next.x !== node.position.x || next.y !== node.position.y);
  };
  if (!nodes.value.some(isMoved)) return;
  nodes.value = nodes.value.map((node) =>
    isMoved(node)
      ? { ...node, position: positions[node.id] ?? node.position }
      : node,
  );
}

// Vue Flow types every `node-<type>` slot with a generic NodeProps; only workflow
// nodes reach these slots, so this narrows them back for the typed child.
function toWorkflowNodeProps(
  nodeProps: NodeProps,
): NodeProps<Node<WorkflowNodeData, WorkflowNodeType>> {
  return nodeProps as NodeProps<Node<WorkflowNodeData, WorkflowNodeType>>;
}

function onNodeClick({ node }: NodeMouseEvent) {
  if (node.type === END_SLOT_NODE_TYPE) return;
  emit('select-node', node.id);
}

function onPaneClick() {
  emit('select-node', null);
}

// Hooks
watch(layout, writePositionsBack, { immediate: true });
watch([layoutKey, () => props.selectedNodeId, () => props.panelOpen], () =>
  nextTick(revealSelection),
);
</script>

<template>
  <Canvas
    class="size-full bg-surface-subtle"
    :nodes="displayNodes"
    :edges="displayEdges"
    :nodes-draggable="false"
    :nodes-connectable="false"
    :elements-selectable="false"
    :delete-key-code="null"
    :fit-view-on-init="false"
    :min-zoom="0.2"
    @init="fit"
    @node-click="onNodeClick"
    @pane-click="onPaneClick"
  >
    <template
      v-for="nodeType in NODE_TYPES"
      :key="nodeType"
      #[`node-${nodeType}`]="nodeProps"
    >
      <WorkflowFlowNode
        v-bind="toWorkflowNodeProps(nodeProps)"
        :issues="nodeIssues.get(nodeProps.id) ?? []"
        :show-status="readonly"
        :show-indicator="!readonly"
      />
    </template>
    <template #[`node-${END_SLOT_NODE_TYPE}`]="endSlotProps">
      <WorkflowEndSlotNode
        :data="endSlotProps.data"
        @add-step="emit('add-step', $event)"
      />
    </template>
    <template #[`edge-${CANVAS_EDGE_TYPE}`]="edgeProps">
      <WorkflowCanvasEdge
        :source-x="edgeProps.sourceX"
        :source-y="edgeProps.sourceY"
        :target-x="edgeProps.targetX"
        :target-y="edgeProps.targetY"
        :data="edgeProps.data"
        @add-step="emit('add-step', $event)"
      />
    </template>
    <WorkflowCanvasControls @fit-view="fit" />
    <slot />
  </Canvas>
</template>
