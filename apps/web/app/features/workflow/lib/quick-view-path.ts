import { findMainPath } from '@repo/workflow';
import type {
  MainPathBranch,
  MainPathStep,
  WorkflowDefinition,
  WorkflowNode,
} from '@repo/workflow';

/** Rows the quick view may fill: a step is 1, a decision with its two branch lines is 3. */
export const QUICK_VIEW_ROW_BUDGET = 8;
const STEP_ROW_WEIGHT = 1;
const DECISION_ROW_WEIGHT = 3;
/** A branch with more steps than this shows its first step, then "+N steps". */
const BRANCH_STEP_CAP = 2;

export interface QuickViewBranch {
  /** The edge handle the branch leaves its condition on. */
  handle: 'true' | 'false';
  /** Labels of the steps shown on the branch line, in order. */
  shownLabels: string[];
  /** Steps of the branch that are not named on the line. */
  hiddenStepCount: number;
  nestedConditionCount: number;
  failedStepLabel: string | null;
}

export type QuickViewStepRow = MainPathStep;

export interface QuickViewDecisionRow {
  kind: 'decision';
  node: WorkflowNode;
  /** Yes first, then No. */
  branches: [QuickViewBranch, QuickViewBranch];
}

export type QuickViewRow = QuickViewStepRow | QuickViewDecisionRow;

export interface QuickViewPath {
  rows: QuickViewRow[];
  /** Main-path steps and decisions cut by the row budget. */
  hiddenRowCount: number;
}

function summariseBranch(
  branch: MainPathBranch,
  failedNodeIds: ReadonlySet<string>,
): QuickViewBranch {
  const { steps } = branch;
  const shownCount = steps.length > BRANCH_STEP_CAP ? 1 : steps.length;
  return {
    handle: branch.handle,
    shownLabels: steps.slice(0, shownCount).map((node) => node.data.label),
    hiddenStepCount: steps.length - shownCount,
    nestedConditionCount: branch.nestedConditionCount,
    failedStepLabel:
      steps.find((node) => failedNodeIds.has(node.id))?.data.label ?? null,
  };
}

function rowWeight(row: QuickViewRow): number {
  return row.kind === 'decision' ? DECISION_ROW_WEIGHT : STEP_ROW_WEIGHT;
}

/** The main path of a workflow as the quick view shows it: branches summarised, rows capped. */
export function buildQuickViewPath(
  definition: WorkflowDefinition,
  failedNodeIds: ReadonlySet<string>,
): QuickViewPath {
  const allRows = findMainPath(definition).map((row): QuickViewRow =>
    row.kind === 'step'
      ? row
      : {
          kind: 'decision',
          node: row.node,
          branches: [
            summariseBranch(row.branches[0], failedNodeIds),
            summariseBranch(row.branches[1], failedNodeIds),
          ],
        },
  );
  const rows: QuickViewRow[] = [];
  let usedWeight = 0;
  for (const row of allRows) {
    if (usedWeight + rowWeight(row) > QUICK_VIEW_ROW_BUDGET) break;
    usedWeight += rowWeight(row);
    rows.push(row);
  }
  return { rows, hiddenRowCount: allRows.length - rows.length };
}
