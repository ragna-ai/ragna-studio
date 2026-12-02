import type { CronWeekday, TriggerConfig } from '@repo/workflow';
import { parseScheduleCron } from '@repo/workflow';

export type TranslateWords = (
  key: string,
  named?: Record<string, string | number>,
) => string;

/** Monday first, as people read a week; the cron value of Sunday is 0. */
export const WEEKDAY_DISPLAY_ORDER: readonly CronWeekday[] = [
  1, 2, 3, 4, 5, 6, 0,
];

/** A trigger in words: "When you click Run", "Every Monday at 09:00", "Custom schedule". */
export function describeTrigger(
  config: TriggerConfig,
  translate: TranslateWords,
  locale: string,
): string {
  if (config.kind === 'manual') {
    return translate('workflow.trigger.words.manual');
  }
  const choices = parseScheduleCron(config.cron);
  const { time } = choices;
  switch (choices.repeats) {
    case 'hour':
      return translate('workflow.trigger.words.hour');
    case 'day':
      return translate('workflow.trigger.words.day', { time });
    case 'weekdays':
      return translate('workflow.trigger.words.weekdays', { time });
    case 'week': {
      const dayNames = WEEKDAY_DISPLAY_ORDER.filter((day) =>
        choices.weekdays.includes(day),
      ).map((day) => translate(`workflow.trigger.weekdayLong.${day}`));
      const days = new Intl.ListFormat(locale, {
        style: 'long',
        type: 'conjunction',
      }).format(dayNames);
      return translate('workflow.trigger.words.week', { days, time });
    }
    case 'month':
      return choices.dayOfMonth === 'last'
        ? translate('workflow.trigger.words.monthLast', { time })
        : translate('workflow.trigger.words.month', {
            day: choices.dayOfMonth,
            time,
          });
    case 'custom':
      return translate('workflow.trigger.words.custom');
  }
}
