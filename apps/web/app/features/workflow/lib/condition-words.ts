import type { ConditionConfig, ConditionOperator } from '@repo/workflow';

export const CONDITION_OPERATOR_ORDER: readonly ConditionOperator[] = [
  'isEmpty',
  'isNotEmpty',
  'contains',
  'equals',
  'notEquals',
];

export const CONDITION_OPERATOR_WORD_KEYS: Record<ConditionOperator, string> = {
  isEmpty: 'workflow.node.operator.isEmpty',
  isNotEmpty: 'workflow.node.operator.isNotEmpty',
  contains: 'workflow.node.operator.contains',
  equals: 'workflow.node.operator.equals',
  notEquals: 'workflow.node.operator.notEquals',
};

export function operatorNeedsValue(operator: ConditionOperator): boolean {
  return operator !== 'isEmpty' && operator !== 'isNotEmpty';
}

type Translate = (key: string, params?: Record<string, string>) => string;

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
