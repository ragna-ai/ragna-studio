import { describe, expect, test } from 'bun:test';
import { getNextCronOccurrences, isValidCronExpression } from '../src/cron';
import {
  buildScheduleCron,
  DEFAULT_SCHEDULE_FIELDS,
  parseScheduleCron,
} from '../src/schedule-choices';
import type { ScheduleFields, ScheduleRepeats } from '../src/schedule-choices';

const fields = (overrides: Partial<ScheduleFields> = {}): ScheduleFields => ({
  ...DEFAULT_SCHEDULE_FIELDS,
  ...overrides,
});

describe('buildScheduleCron', () => {
  const cases: [ScheduleRepeats, Partial<ScheduleFields>, string][] = [
    ['hour', {}, '0 * * * *'],
    ['day', { time: '09:00' }, '0 9 * * *'],
    ['day', { time: '18:30' }, '30 18 * * *'],
    ['weekdays', { time: '07:00' }, '0 7 * * 1-5'],
    ['week', { weekdays: [1], time: '09:00' }, '0 9 * * 1'],
    ['week', { weekdays: [4, 1] }, '0 9 * * 1,4'],
    ['week', { weekdays: [0, 6, 6] }, '0 9 * * 0,6'],
    ['month', { dayOfMonth: 3 }, '0 9 3 * *'],
    ['month', { dayOfMonth: 'last', time: '23:45' }, '45 23 L * *'],
  ];

  test.each(cases)('%s %j writes "%s"', (repeats, overrides, expected) => {
    expect(buildScheduleCron(repeats, fields(overrides))).toBe(expected);
  });

  test.each(cases)('%s %j is a valid cron with upcoming runs', (repeats, overrides) => {
    const cron = buildScheduleCron(repeats, fields(overrides));
    expect(isValidCronExpression(cron)).toBe(true);
    expect(getNextCronOccurrences(cron, 'Europe/Berlin', 3)).toHaveLength(3);
  });

  test('refuses a weekly schedule without a weekday', () => {
    expect(() => buildScheduleCron('week', fields({ weekdays: [] }))).toThrow();
  });
});

describe('parseScheduleCron', () => {
  test.each(cases())('reads back what buildScheduleCron wrote', (repeats, overrides) => {
    const input = fields(overrides);
    const parsed = parseScheduleCron(buildScheduleCron(repeats, input));
    expect(parsed.repeats).toBe(repeats);
    if (repeats !== 'hour') {
      expect(parsed.time).toBe(input.time);
    }
    if (repeats === 'week') {
      expect(parsed.weekdays).toEqual([...new Set(input.weekdays)].sort());
    }
    if (repeats === 'month') {
      expect(parsed.dayOfMonth).toBe(input.dayOfMonth);
    }
  });

  test.each([
    '*/15 * * * *',
    '30 * * * *',
    '0 9 * * 1-3',
    '0 9 * * 7',
    '0 9 29 * *',
    '0 9 1,15 * *',
    '0 9 * 6 *',
    '0 25 * * *',
    '60 9 * * *',
    '0 0 9 * * *',
    'nonsense',
  ])('treats "%s" as custom', (cron) => {
    expect(parseScheduleCron(cron).repeats).toBe('custom');
  });

  test('tolerates extra whitespace', () => {
    expect(parseScheduleCron('  0   9 * *  * ').repeats).toBe('day');
  });
});

function cases(): [ScheduleRepeats, Partial<ScheduleFields>][] {
  return [
    ['hour', {}],
    ['day', { time: '18:30' }],
    ['weekdays', { time: '07:00' }],
    ['week', { weekdays: [4, 1], time: '09:15' }],
    ['month', { dayOfMonth: 28 }],
    ['month', { dayOfMonth: 'last', time: '23:45' }],
  ];
}
