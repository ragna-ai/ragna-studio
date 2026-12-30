import type { TriggerConfig } from '@repo/workflow';
import { buildScheduleCron, DEFAULT_SCHEDULE_FIELDS } from '@repo/workflow';

export function createTriggerConfig(
  kind: TriggerConfig['kind'],
): TriggerConfig {
  if (kind === 'manual') return { kind: 'manual' };
  return {
    kind: 'schedule',
    cron: buildScheduleCron('day', DEFAULT_SCHEDULE_FIELDS),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}
