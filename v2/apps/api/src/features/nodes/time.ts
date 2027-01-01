/** A moment, in seconds since 1970, as text with the offset of the configured zone: 2026-12-31T09:00:12+08:00. */
export const timeIn = (zone: string, seconds: number): string =>
  Temporal.Instant.fromEpochMilliseconds(seconds * 1000)
    .toZonedDateTimeISO(zone)
    .toString({ timeZoneName: 'never', smallestUnit: 'second' });
