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

// onBeforeDelete is `| null` in VueFlowProps, which clashes with the `on*` handler signature when spreading onto <VueFlow>.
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
// Through unknown on purpose: letting TS relate VueFlowEmits' dozens of overloads to reka-ui's
// emit parameter took ~265 s of type-check time. Runtime forwarding is unchanged.
const forwarded = useForwardPropsEmits(props, emits as unknown as EmitByName);

// VueFlow's dynamic slots each carry a different, mutually incompatible props
// shape, so the union can't be assigned to any single slot's expected type.
// Casting through the intersection <slot> actually expects keeps this typed
// without resorting to `any`.
type ForwardedSlotProps = NodeProps & EdgeProps & ConnectionLineProps;
function forwardSlotProps(slotProps: unknown) {
  return slotProps as ForwardedSlotProps;
}
</script>

<template>
  <VueFlow data-slot="canvas" v-bind="forwarded">
    <!--
      Forward every slot passed to Canvas (default, connection-line, zoom-pane,
      and the dynamic `node-<type>` / `edge-<type>` slots VueFlow looks up by
      name) straight through to VueFlow. A static list would need editing
      every time a new node/edge type is added.
    -->
    <template
      v-for="(_, slotName) in slots"
      :key="slotName"
      #[slotName]="slotProps"
    >
      <slot :name="slotName" v-bind="forwardSlotProps(slotProps) ?? {}" />
    </template>
  </VueFlow>
</template>
