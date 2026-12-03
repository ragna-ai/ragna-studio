export const SCHEDULE_REPEATS = ['hour', 'day', 'weekdays', 'week', 'month'] as const;
export type ScheduleRepeats = (typeof SCHEDULE_REPEATS)[number];

/** Days of the week as in cron: 0 is Sunday, 6 is Saturday. */
export type CronWeekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** The inputs of the "Repeats" choices that sit next to the repeat pattern itself. */
export interface ScheduleFields {
  /** "HH:mm", 24 hours. Ignored for every hour. */
  time: string;
  /** Used by every week; at least one. */
  weekdays: CronWeekday[];
  /** Used by every month: a day from 1 to 28, or the last day. */
  dayOfMonth: number | 'last';
}

export interface ScheduleChoices extends ScheduleFields {
  /** `custom` is a cron the choices can't show. */
  repeats: ScheduleRepeats | 'custom';
}

export const DEFAULT_SCHEDULE_FIELDS: ScheduleFields = {
  time: '09:00',
  weekdays: [1],
  dayOfMonth: 1,
};

const MAX_CHOICE_DAY_OF_MONTH = 28;
const HOURLY_CRON = '0 * * * *';
const WEEKDAYS_CRON_FIELD = '1-5';

const WEEKDAYS_PATTERN = /^(\d{1,2}) (\d{1,2}) \* \* 1-5$/;
const DAILY_PATTERN = /^(\d{1,2}) (\d{1,2}) \* \* \*$/;
const WEEKLY_PATTERN = /^(\d{1,2}) (\d{1,2}) \* \* ([0-6](?:,[0-6])*)$/;
const MONTHLY_PATTERN = /^(\d{1,2}) (\d{1,2}) (\d{1,2}|L) \* \*$/;

function formatTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function parseTime(time: string): { hour: number; minute: number } {
  const [hour, minute] = time.split(':').map(Number);
  return { hour: hour ?? 0, minute: minute ?? 0 };
}

function isTimeInRange(hour: number, minute: number): boolean {
  return hour <= 23 && minute <= 59;
}

function sortedUniqueWeekdays(weekdays: readonly CronWeekday[]): CronWeekday[] {
  return [...new Set(weekdays)].sort((a, b) => a - b);
}

/** Plain 5-field cron for a repeat pattern and its fields. */
export function buildScheduleCron(repeats: ScheduleRepeats, fields: ScheduleFields): string {
  if (repeats === 'hour') {
    return HOURLY_CRON;
  }
  const { hour, minute } = parseTime(fields.time);
  const clock = `${minute} ${hour}`;
  switch (repeats) {
    case 'day':
      return `${clock} * * *`;
    case 'weekdays':
      return `${clock} * * ${WEEKDAYS_CRON_FIELD}`;
    case 'week': {
      const weekdays = sortedUniqueWeekdays(fields.weekdays);
      if (weekdays.length === 0) {
        throw new Error('A weekly schedule needs at least one weekday');
      }
      return `${clock} * * ${weekdays.join(',')}`;
    }
    case 'month': {
      const day = fields.dayOfMonth === 'last' ? 'L' : fields.dayOfMonth;
      return `${clock} ${day} * *`;
    }
  }
}

/** Reads a cron back into the choices; anything the choices can't show is `custom`. */
export function parseScheduleCron(cron: string): ScheduleChoices {
  const normalized = cron.trim().replace(/\s+/g, ' ');
  const custom: ScheduleChoices = { ...DEFAULT_SCHEDULE_FIELDS, repeats: 'custom' };

  if (normalized === HOURLY_CRON) {
    return { ...DEFAULT_SCHEDULE_FIELDS, repeats: 'hour' };
  }

  const weekdaysMatch = WEEKDAYS_PATTERN.exec(normalized);
  const dailyMatch = DAILY_PATTERN.exec(normalized);
  const weeklyMatch = WEEKLY_PATTERN.exec(normalized);
  const monthlyMatch = MONTHLY_PATTERN.exec(normalized);
  const match = weekdaysMatch ?? dailyMatch ?? weeklyMatch ?? monthlyMatch;
  if (!match) {
    return custom;
  }

  const minute = Number(match[1]);
  const hour = Number(match[2]);
  if (!isTimeInRange(hour, minute)) {
    return custom;
  }
  const time = formatTime(hour, minute);

  if (weekdaysMatch) {
    return { ...DEFAULT_SCHEDULE_FIELDS, repeats: 'weekdays', time };
  }
  if (dailyMatch) {
    return { ...DEFAULT_SCHEDULE_FIELDS, repeats: 'day', time };
  }
  if (weeklyMatch) {
    const listed = (weeklyMatch[3] ?? '').split(',').map(Number) as CronWeekday[];
    const weekdays = sortedUniqueWeekdays(listed);
    return weekdays.length === listed.length
      ? { ...DEFAULT_SCHEDULE_FIELDS, repeats: 'week', time, weekdays }
      : custom;
  }
  const dayText = match[3] ?? '';
  const dayOfMonth = dayText === 'L' ? 'last' : Number(dayText);
  const isDayShown =
    dayOfMonth === 'last' || (dayOfMonth >= 1 && dayOfMonth <= MAX_CHOICE_DAY_OF_MONTH);
  return isDayShown ? { ...DEFAULT_SCHEDULE_FIELDS, repeats: 'month', time, dayOfMonth } : custom;
}
