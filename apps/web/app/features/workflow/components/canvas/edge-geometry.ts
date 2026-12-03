export interface EdgePoint {
  x: number;
  y: number;
}

export interface EdgeEnds {
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  /** An edge leaving a condition: its elbow sits close to the node, above the branch label. */
  isBranch: boolean;
}

export interface EdgeGeometry {
  path: string;
  /** Centre of the "+" button. */
  plusPosition: EdgePoint;
  /** Centre of the Yes / No label. */
  labelPosition: EdgePoint;
}

/** Height the layout reserves below a condition for the Yes / No header. */
const BRANCH_HEADER_HEIGHT = 46;
const BRANCH_ELBOW_OFFSET = 12;
const BRANCH_LABEL_CENTRE_OFFSET = 35;

/** Orthogonal route from a node's bottom to the next node's top: down, across, down. */
export function computeEdgeGeometry(ends: EdgeEnds): EdgeGeometry {
  const { sourceX, sourceY, targetX, targetY, isBranch } = ends;
  const isStraight = sourceX === targetX;
  const elbowY = isBranch
    ? sourceY + BRANCH_ELBOW_OFFSET
    : (sourceY + targetY) / 2;
  const path = isStraight
    ? `M ${sourceX} ${sourceY} V ${targetY}`
    : `M ${sourceX} ${sourceY} V ${elbowY} H ${targetX} V ${targetY}`;

  const lastColumnTop = isBranch
    ? sourceY + BRANCH_HEADER_HEIGHT
    : isStraight
      ? sourceY
      : elbowY;
  return {
    path,
    plusPosition: { x: targetX, y: (lastColumnTop + targetY) / 2 },
    labelPosition: { x: targetX, y: sourceY + BRANCH_LABEL_CENTRE_OFFSET },
  };
}
