import type { ConditionOperator } from '@repo/workflow';

/** Operators in the order the panel lists them. */
export const CONDITION_OPERATOR_ORDER: readonly ConditionOperator[] = [
  'isEmpty',
  'isNotEmpty',
  'contains',
  'equals',
  'notEquals',
];

/** The words for each operator, shared by the canvas card and the panel. */
export const CONDITION_OPERATOR_WORD_KEYS: Record<ConditionOperator, string> = {
  isEmpty: 'workflow.node.operator.isEmpty',
  isNotEmpty: 'workflow.node.operator.isNotEmpty',
  contains: 'workflow.node.operator.contains',
  equals: 'workflow.node.operator.equals',
  notEquals: 'workflow.node.operator.notEquals',
};

/** The operators that compare against a value. */
export function operatorNeedsValue(operator: ConditionOperator): boolean {
  return operator !== 'isEmpty' && operator !== 'isNotEmpty';
}
