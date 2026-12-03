import type { ConditionConfig, ConditionOperator } from '@repo/workflow';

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

type Translate = (key: string, params?: Record<string, string>) => string;

/** The rule in words, as the canvas card and the quick view show it: "contains “Rechnung”", "is empty". */
export function describeConditionRule(
  config: ConditionConfig,
  t: Translate,
): string {
  const operatorWord = t(CONDITION_OPERATOR_WORD_KEYS[config.operator]);
  const value = config.right?.trim();
  if (!operatorNeedsValue(config.operator) || !value) {
    return operatorWord;
  }
  return t('workflow.node.operatorWithValue', {
    operator: operatorWord,
    value,
  });
}
