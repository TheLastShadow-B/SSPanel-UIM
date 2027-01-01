export interface ZoneClock {
  /** A moment as the panel writes it, with how far the zone is from UTC. */
  readonly text: (seconds: number) => string;
  /** The hour of the day there, from 0 to 23. */
  readonly hour: (seconds: number) => number;
}

/** What the clocks in a zone show. Intl says it here; the panel asks Temporal. */
export function clockIn(zone: string): ZoneClock {
  const two = '2-digit';
  const format = new Intl.DateTimeFormat('en-US', {
    ...{ timeZone: zone, hourCycle: 'h23', timeZoneName: 'longOffset' },
    ...{ year: 'numeric', month: two, day: two, hour: two, minute: two, second: two },
  });
  const partsOf = (seconds: number) => {
    const parts = new Map(format.formatToParts(seconds * 1000).map(({ type, value }) => [type, value]));
    return (type: Intl.DateTimeFormatPartTypes): string => parts.get(type) ?? '';
  };
  return {
    text: (seconds) => {
      const part = partsOf(seconds);
      const offset = part('timeZoneName').replace('GMT', '') || '+00:00';
      const day = `${part('year')}-${part('month')}-${part('day')}`;
      return `${day}T${part('hour')}:${part('minute')}:${part('second')}${offset}`;
    },
    hour: (seconds) => Number(partsOf(seconds)('hour')),
  };
}
