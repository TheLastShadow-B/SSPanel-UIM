/** A moment as the API writes it, such as "2026-03-01T09:29:40+08:00". It has the zone of the panel in it already. */
const written = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)(?:\.\d+)?(Z|[+-]\d\d:\d\d)$/;

/** That moment for people, in the zone of the panel: "2026-03-01 09:29:40". */
export function fullTime(text: string): string {
  const [, day, time] = written.exec(text) ?? [];
  return day === undefined || time === undefined ? text : `${day} ${time}`;
}

/** How far the zone of the panel is from UTC at that moment, in minutes. */
export function offsetOf(text: string): number | null {
  const offset = written.exec(text)?.[3];
  if (offset === undefined) return null;
  if (offset === 'Z') return 0;
  const [hours = 0, minutes = 0] = offset.slice(1).split(':').map(Number);
  return (offset.startsWith('-') ? -1 : 1) * (hours * 60 + minutes);
}

/** A moment of this browser, in milliseconds since 1970, in a zone that is so many minutes from UTC. */
export const momentIn = (milliseconds: number, offsetMinutes: number): string =>
  new Date(milliseconds + offsetMinutes * 60_000).toISOString().slice(0, 19).replace('T', ' ');
