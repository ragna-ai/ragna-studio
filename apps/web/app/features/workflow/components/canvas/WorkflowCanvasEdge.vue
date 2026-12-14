<script setup lang="ts">
import { EdgeLabelRenderer, type InternalNode } from '@xyflow/vue';
import WorkflowAddStepButton from '~/features/workflow/components/canvas/WorkflowAddStepButton.vue';
import { computeEdgeGeometry } from '~/features/workflow/components/canvas/edge-geometry';
import type {
  AddStepPayload,
  CanvasEdgeData,
} from '~/features/workflow/components/canvas/canvas-types';

// Imports

interface Props {
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  data?: CanvasEdgeData;
  sourceNode?: InternalNode;
}

defineOptions({ inheritAttrs: false });

// Props
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  (e: 'add-step', payload: AddStepPayload): void;
}>();

// Composables
const { t } = useI18n();

// Computed
const geometry = computed(() =>
  computeEdgeGeometry({
    sourceX: props.sourceX,
    sourceY: props.sourceY,
    targetX: props.targetX,
    targetY: props.targetY,
    isBranch: !!props.data?.branch,
  }),
);
const insertTarget = computed(() => props.data?.insertTarget);
const branchLabel = computed(() =>
  props.data?.branch === 'true'
    ? t('workflow.canvas.branchYes')
    : t('workflow.canvas.branchNo'),
);

const addStepLabel = computed(() =>
  t('workflow.addStep.after', { name: props.sourceNode?.data.label ?? '' }),
);

// Functions
function positionStyle(point: { x: number; y: number }) {
  return {
    transform: `translate(-50%, -50%) translate(${point.x}px, ${point.y}px)`,
  };
}
</script>

<template>
  <g class="group">
    <path
      :d="geometry.path"
      class="fill-none stroke-transparent stroke-[12px]"
    />
    <path
      :d="geometry.path"
      class="fill-none stroke-border-strong stroke-1 group-hover:stroke-foreground"
    />
  </g>
  <EdgeLabelRenderer>
    <Badge
      v-if="data?.branch"
      variant="neutral"
      class="pointer-events-none absolute"
      :style="positionStyle(geometry.labelPosition)"
    >
      {{ branchLabel }}
    </Badge>
    <div
      v-if="insertTarget"
      class="pointer-events-auto absolute"
      :style="positionStyle(geometry.plusPosition)"
    >
      <WorkflowAddStepButton
        :target="insertTarget"
        :label="addStepLabel"
        @add-step="emit('add-step', $event)"
      />
    </div>
  </EdgeLabelRenderer>
</template>
