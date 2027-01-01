/** A moment as the API writes it, such as "2026-03-01T09:29:40+08:00". It has the zone of the panel in it already. */
const written = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)(?:\.\d+)?(Z|[+-]\d\d:\d\d)$/;

/** That moment for people, in the zone of the panel: "2026-03-01 09:29:40". */
export function fullTime(text: string): string {
  const [, day, time] = written.exec(text) ?? [];
  return day === undefined || time === undefined ? text : `${day} ${time}`;
}
