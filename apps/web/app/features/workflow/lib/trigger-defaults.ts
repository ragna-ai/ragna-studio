import type { TriggerConfig } from '@repo/workflow';
import { buildScheduleCron, DEFAULT_SCHEDULE_FIELDS } from '@repo/workflow';

/** A new trigger of this kind; a schedule starts every day at 09:00 in the browser timezone. */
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
