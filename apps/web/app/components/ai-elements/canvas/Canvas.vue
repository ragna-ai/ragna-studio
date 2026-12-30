<script setup lang="ts">
import type {
  ConnectionLineProps,
  EdgeProps,
  NodeProps,
  VueFlowEmits,
  VueFlowProps,
  VueFlowSlots,
} from '@xyflow/vue';
import { VueFlow } from '@xyflow/vue';
import '@xyflow/vue/base.css';
import { useForwardPropsEmits } from 'reka-ui';

// VueFlowProps types `onBeforeDelete` as `| null`, which breaks spreading onto <VueFlow>.
type CanvasProps = Omit<VueFlowProps, 'onBeforeDelete'>;

const props = withDefaults(defineProps<CanvasProps>(), {
  forceColorMode: 'light',
  proOptions: () => ({ hideAttribution: true }),
  elevateEdgesOnSelect: false,
  deleteKeyCode: () => ['Backspace', 'Delete'],
  fitViewOnInit: true,
  panOnDrag: false,
  panOnScroll: true,
  selectNodesOnDrag: true,
  zoomOnDoubleClick: false,
});

const emits = defineEmits<VueFlowEmits>();
const slots = defineSlots<VueFlowSlots>();

type EmitByName = (name: string, ...args: unknown[]) => void;
// oxlint-disable-next-line slop/no-chained-type-assertions -- relating VueFlowEmits' overloads to reka-ui's emit parameter took ~265 s of type-check time
const forwarded = useForwardPropsEmits(props, emits as unknown as EmitByName);

// VueFlow's slot props are mutually incompatible, so cast to what <slot> expects.
type ForwardedSlotProps = NodeProps & EdgeProps & ConnectionLineProps;
function forwardSlotProps(slotProps: unknown) {
  return slotProps as ForwardedSlotProps;
}
</script>

<template>
  <VueFlow data-slot="canvas" v-bind="forwarded">
    <!-- Forwards every slot, including the dynamic `node-<type>` and `edge-<type>` ones. -->
    <template
      v-for="(_, slotName) in slots"
      :key="slotName"
      #[slotName]="slotProps"
    >
      <slot :name="slotName" v-bind="forwardSlotProps(slotProps) ?? {}" />
    </template>
  </VueFlow>
</template>
