import { CronExpressionParser } from 'cron-parser';

const CRON_FIELD_COUNT = 5;

/** cron-parser also accepts 6 fields, so count them explicitly. */
export function isValidCronExpression(cron: string): boolean {
  if (cron.trim().split(/\s+/).length !== CRON_FIELD_COUNT) {
    return false;
  }

  try {
    CronExpressionParser.parse(cron);
    return true;
  } catch {
    return false;
  }
}

export function getNextCronOccurrences(cron: string, timezone: string, count: number): Date[] {
  const interval = CronExpressionParser.parse(cron, { tz: timezone });

  return Array.from({ length: count }, () => interval.next().toDate());
}
