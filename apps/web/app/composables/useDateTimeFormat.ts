import { firstToUpperCase } from '~/lib/utils';

const DAY_SECONDS = 86400;
const RELATIVE_UNITS: { name: Intl.RelativeTimeFormatUnit; seconds: number }[] =
  [
    { name: 'week', seconds: 7 * 86400 },
    { name: 'day', seconds: 86400 },
    { name: 'hour', seconds: 3600 },
    { name: 'minute', seconds: 60 },
  ];

export function useDateTimeFormat() {
  const formatLocale = useFormatLocale();

  const dateTimeFormatter = computed(
    () =>
      new Intl.DateTimeFormat(formatLocale.value, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
  );

  const shortDateTimeFormatter = computed(
    () =>
      new Intl.DateTimeFormat(formatLocale.value, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
  );

  const shortDateTimeWithYearFormatter = computed(
    () =>
      new Intl.DateTimeFormat(formatLocale.value, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
  );

  const dateFormatter = computed(
    () =>
      new Intl.DateTimeFormat(formatLocale.value, {
        dateStyle: 'medium',
      }),
  );

  const shortDateFormatter = computed(
    () =>
      new Intl.DateTimeFormat(formatLocale.value, {
        day: 'numeric',
        month: 'short',
      }),
  );

  const shortDateWithYearFormatter = computed(
    () =>
      new Intl.DateTimeFormat(formatLocale.value, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
  );

  const timeFormatter = computed(
    () =>
      new Intl.DateTimeFormat(formatLocale.value, {
        hour: '2-digit',
        minute: '2-digit',
      }),
  );

  const calendarDayFormatter = computed(
    () => new Intl.RelativeTimeFormat(formatLocale.value, { numeric: 'auto' }),
  );

  const relativeFormatter = computed(
    () =>
      new Intl.RelativeTimeFormat(formatLocale.value, {
        numeric: 'auto',
        style: 'short',
      }),
  );

  function formatDateTime(isoDate: string | Date) {
    return dateTimeFormatter.value.format(new Date(isoDate));
  }

  function formatShortDateTime(isoDate: string | Date) {
    const date = new Date(isoDate);
    const isCurrentYear = date.getFullYear() === new Date().getFullYear();
    const formatter = isCurrentYear
      ? shortDateTimeFormatter.value
      : shortDateTimeWithYearFormatter.value;
    return formatter.format(date);
  }

  function formatShortDate(isoDate: string | Date) {
    const date = new Date(isoDate);
    const isCurrentYear = date.getFullYear() === new Date().getFullYear();
    const formatter = isCurrentYear
      ? shortDateFormatter.value
      : shortDateWithYearFormatter.value;
    return formatter.format(date);
  }

  /** For a day without a time zone, which would otherwise be read as UTC. */
  function formatShortDay(isoDay: string) {
    return formatShortDate(`${isoDay.slice(0, 10)}T00:00:00`);
  }

  function recentDayOffset(date: Date): 0 | -1 | null {
    const day = date.toDateString();
    const reference = new Date();
    if (day === reference.toDateString()) return 0;
    reference.setDate(reference.getDate() - 1);
    return day === reference.toDateString() ? -1 : null;
  }

  function formatCalendarDay(dayOffset: 0 | -1) {
    return firstToUpperCase(
      calendarDayFormatter.value.format(dayOffset, 'day'),
    );
  }

  function formatListTime(isoDate: string | Date) {
    const date = new Date(isoDate);
    const dayOffset = recentDayOffset(date);
    if (dayOffset === 0) return timeFormatter.value.format(date);
    if (dayOffset === -1) return formatCalendarDay(dayOffset);
    return formatShortDate(date);
  }

  function formatDayTime(isoDate: string | Date) {
    const date = new Date(isoDate);
    const dayOffset = recentDayOffset(date);
    if (dayOffset === null) return formatShortDateTime(date);
    return `${formatCalendarDay(dayOffset)}, ${timeFormatter.value.format(date)}`;
  }

  function formatDate(isoDate: string | Date) {
    return dateFormatter.value.format(new Date(isoDate));
  }

  function formatRelative(isoDate: string | Date) {
    const date = new Date(isoDate);
    const elapsedSeconds = (date.getTime() - Date.now()) / 1000;
    const ageSeconds = Math.abs(elapsedSeconds);
    if (ageSeconds >= 2 * DAY_SECONDS) {
      return shortDateFormatter.value.format(date);
    }
    const unit = RELATIVE_UNITS.find(
      (candidate) => ageSeconds >= candidate.seconds,
    );
    if (!unit) {
      return relativeFormatter.value.format(0, 'second');
    }
    return relativeFormatter.value.format(
      Math.round(elapsedSeconds / unit.seconds),
      unit.name,
    );
  }

  return {
    formatDateTime,
    formatShortDateTime,
    formatShortDate,
    formatShortDay,
    formatListTime,
    formatDayTime,
    formatDate,
    formatRelative,
  };
}
