import type { VueFlowInstance, VueFlowState } from '@xyflow/vue';
import type { Ref } from 'vue';

export interface CanvasBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CanvasViewportOptions {
  flow: VueFlowInstance;
  /** Reactive flow state: viewport dimensions and the zoom limit. */
  flowState: VueFlowState;
  /** Flow-space box around every node and end slot. */
  contentBox: Readonly<Ref<CanvasBox | null>>;
  /** Flow-space box of the selected step, if any. */
  selectedBox: Readonly<Ref<CanvasBox | null>>;
  /** The Sheet covers the right side of the canvas while a step is open. */
  panelOpen: Readonly<Ref<boolean>>;
}

export interface CanvasViewport {
  /** Fits all content into the visible area. */
  fit: () => void;
  /** Pans, keeping the zoom, only if the selected step leaves the visible area. */
  revealSelection: () => void;
}

/** Space between the content and the canvas edges, in px: the chip row sits above the content. */
const FIT_SIDE_PADDING = 24;
const FIT_TOP_PADDING = 104;
const FIT_BOTTOM_PADDING = 24;
const FIT_MAX_ZOOM = 1;
const REVEAL_MARGIN = 24;
const ANIMATION_MS = 200;
/** Sheet width (`w-sheet`) plus the shell inset (`right-shell`), in rem. */
const PANEL_OVERLAP_REM = 36.5;

function rootFontSize(): number {
  return Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
}

/** Shift that brings `[start, end]` into `[min, max]`; the start wins when it doesn't fit. */
function shiftIntoRange(
  start: number,
  end: number,
  min: number,
  max: number,
): number {
  if (start < min) return min - start;
  if (end > max) return Math.max(max - end, min - start);
  return 0;
}

export function useCanvasViewport(
  options: CanvasViewportOptions,
): CanvasViewport {
  const { flow, flowState, contentBox, selectedBox, panelOpen } = options;

  function visibleSize() {
    const { width, height } = flowState.dimensions;
    const overlap = panelOpen.value ? PANEL_OVERLAP_REM * rootFontSize() : 0;
    return { width: Math.max(width - overlap, 0), height };
  }

  function fit() {
    const visible = visibleSize();
    if (!visible || !contentBox.value) return;
    const box = contentBox.value;
    const fitZoom = Math.min(
      (visible.width - 2 * FIT_SIDE_PADDING) / box.width,
      (visible.height - FIT_TOP_PADDING - FIT_BOTTOM_PADDING) / box.height,
    );
    const zoom = Math.min(Math.max(fitZoom, flowState.minZoom), FIT_MAX_ZOOM);
    const transform = {
      x: visible.width / 2 - (box.x + box.width / 2) * zoom,
      y: FIT_TOP_PADDING - box.y * zoom,
      zoom,
    };
    flow.setViewport(transform, { duration: ANIMATION_MS });
  }

  function revealSelection() {
    const visible = visibleSize();
    const box = selectedBox.value;
    if (!visible || !box) return;
    const { x, y, zoom } = flow.viewport.value;
    const left = box.x * zoom + x;
    const top = box.y * zoom + y;
    const shiftX = shiftIntoRange(
      left,
      left + box.width * zoom,
      REVEAL_MARGIN,
      visible.width - REVEAL_MARGIN,
    );
    const shiftY = shiftIntoRange(
      top,
      top + box.height * zoom,
      REVEAL_MARGIN,
      visible.height - REVEAL_MARGIN,
    );
    if (shiftX === 0 && shiftY === 0) return;
    flow.setViewport(
      { x: x + shiftX, y: y + shiftY, zoom },
      { duration: ANIMATION_MS },
    );
  }

  return { fit, revealSelection };
}
