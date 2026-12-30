import type { WorkflowDefinition } from './definition.schema';

export function getScheduleFromDefinition(
  definition: WorkflowDefinition,
): { cron: string; timezone: string } | null {
  const triggerNode = definition.nodes.find((node) => node.type === 'trigger');
  const config = triggerNode?.data.config;

  if (!config || config.kind !== 'schedule') {
    return null;
  }

  return { cron: config.cron, timezone: config.timezone };
}
