const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function toEuropeanDate(value: string): string {
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) {
    return value;
  }

  const [, year, month, day] = match;
  return `${day}.${month}.${year}`;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** For display only: filenames stay ISO so they sort. */
export function toEuropeanDateTime(date: Date): string {
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const year = date.getFullYear();
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());

  return `${day}.${month}.${year} ${hours}:${minutes}`;
}
