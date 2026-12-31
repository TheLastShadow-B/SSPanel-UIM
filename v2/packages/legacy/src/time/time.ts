/** time(): whole seconds since 1970. */
export const phpTime = (at: Date): number => Math.floor(at.getTime() / 1000);

const twoDigits = (value: number): string => String(value).padStart(2, '0');

const inZone = (seconds: number, zone: string): Temporal.ZonedDateTime =>
  Temporal.Instant.fromEpochMilliseconds(seconds * 1000).toZonedDateTimeISO(zone);

/** date('Y-m-d H:i:s') at this moment, in the configured zone. */
export function phpDateTime(at: Date, zone: string): string {
  const { year, month, day, hour, minute, second } = inZone(phpTime(at), zone);
  const date = `${year < 0 ? '-' : ''}${String(Math.abs(year)).padStart(4, '0')}-${twoDigits(month)}-${twoDigits(day)}`;
  return `${date} ${twoDigits(hour)}:${twoDigits(minute)}:${twoDigits(second)}`;
}

/** date('H') at this moment, in the configured zone: "00" to "23". */
export const phpHour = (at: Date, zone: string): string => twoDigits(inZone(phpTime(at), zone).hour);

const dateTimeText = /^(\d{4})-(0\d|1[0-2])-([0-2]\d|3[01]) ([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/;

/** The seconds since 1970 of a local time, as if the zone were UTC. */
function localSeconds(text: string): number {
  const match = dateTimeText.exec(text);
  if (!match) throw new TypeError('not the text of a DATETIME column, such as 2026-03-01 09:30:00');
  const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] = match.slice(1).map(Number);
  // Both PHP and setUTCFullYear carry over: day 0 is the last day of the month before, and
  // 0000-00-00 is 30 November of the year before the year 0.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getTime() / 1000 + hour * 3600 + minute * 60 + second;
}

/**
 * strtotime() of the text of a DATETIME column, in the configured zone. An empty text gives false,
 * which the old panel then prints as nothing. PHP throws for null, and the type here excludes it.
 *
 * The skipped and the doubled hour are decided by do_adjust_timezone() in timelib's tm2unixtime.c.
 */
export function phpStrtotime(text: string, zone: string): number | false {
  if (text === '') return false;
  const local = localSeconds(text);
  const offsetAt = (seconds: number): number => inZone(seconds, zone).offsetNanoseconds / 1e9;

  // timelib guesses with the offset that holds when the local time is read as UTC, and looks again there
  const guess = offsetAt(local);
  const offset = offsetAt(local - guess);
  if (guess === offset) return local - guess;

  // when the zone began to have this offset; "previous" looks before the second it is given
  const began = inZone(local - guess + 1, zone).getTimeZoneTransition('previous');
  const start = began ? began.epochMilliseconds / 1000 : -Infinity;
  const inTransition = local - offset >= start + (guess - offset) && local - offset < start;
  return inTransition ? local - guess : local - offset;
}
