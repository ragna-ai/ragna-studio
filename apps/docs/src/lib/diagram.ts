/** Geometry shared by the hand-drawn SVG diagrams. Their look is in `styles/diagram.css`. */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Label extends Box {
  text: string;
}

export type ArrowDirection = 'up' | 'down' | 'left' | 'right';

export function centerX({ x, width }: Box): number {
  return x + width / 2;
}

/** Keeps the 1px outline inside the box, so it lands on whole pixels. */
export function outlined({ x, y, width, height }: Box, radius: number) {
  return { x: x + 0.5, y: y + 0.5, width: width - 1, height: height - 1, rx: radius - 0.5 };
}

const ARROW_HEADS: Record<ArrowDirection, string> = {
  up: 'l-5 9h10z',
  down: 'l-5-9h10z',
  left: 'l9-5v10z',
  right: 'l-9-5v10z',
};

export function arrowHead(
  [x, y]: [x: number, y: number],
  direction: ArrowDirection = 'down',
): string {
  return `M${x} ${y}${ARROW_HEADS[direction]}`;
}
